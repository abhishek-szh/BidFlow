import asyncio
import logging
import os
from contextlib import asynccontextmanager
from datetime import date, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Literal, Annotated
import psycopg
from psycopg.rows import dict_row
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, AwareDatetime, model_validator


ROOT = Path(__file__).resolve().parent


def connect():
    url = os.getenv("DATABASE_URL")
    if not url:
        password = (ROOT / ".db-password").read_text().strip()
        url = f"postgresql://postgres:{password}@127.0.0.1:55449/postgres"
    return psycopg.connect(url, row_factory=dict_row, options="-c timezone=UTC")


def clock(db):
    return db.execute("SELECT clock_timestamp() AS t").fetchone()["t"]


def initialize():
    with connect() as db:
        db.execute((ROOT / "schema.sql").read_text(encoding="utf8"))


def close_due():
    with connect() as db:
        db.execute(
            """WITH finished AS (
        UPDATE auctions SET closed=true WHERE NOT closed AND closes<=%s
        RETURNING id,closes,forced)
        INSERT INTO events(auction_id,occurred,kind,message)
        SELECT id,closes,'Closure',CASE WHEN closes=forced THEN 'Force Closed' ELSE 'Closed' END FROM finished""",
            (clock(db),),
        )


async def monitor():
    while True:
        try:
            await asyncio.to_thread(close_due)
        except psycopg.Error:
            logging.exception("Closure check failed")
        await asyncio.sleep(2)


@asynccontextmanager
async def lifespan(app):
    initialize()
    task = asyncio.create_task(monitor())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="BidFlow RFQ API", lifespan=lifespan)


@app.exception_handler(psycopg.Error)
async def failure(request, exc):
    if isinstance(exc, psycopg.errors.UniqueViolation):
        return JSONResponse({"detail": "Reference already exists"}, 409)
    return JSONResponse({"detail": "Database operation failed"}, 503)


class Input(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


Minutes = Annotated[int, Field(ge=1, le=10080)]
Label = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[^\x00-\x1f]+$")]
Charge = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]


class RFQ(Input):
    name: Label
    reference: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,40}$")
    starts: AwareDatetime
    initial_close: AwareDatetime
    forced: AwareDatetime
    pickup: date
    enabled: bool = True
    window_minutes: Minutes
    extension: Minutes
    trigger_type: Literal["Any bid", "Rank change", "L1 change"]

    @model_validator(mode="after")
    def check_schedule(self):
        try:
            self.starts = self.starts.astimezone(timezone.utc)
            self.initial_close = self.initial_close.astimezone(timezone.utc)
            self.forced = self.forced.astimezone(timezone.utc)
        except OverflowError as exc:
            raise ValueError("Timestamp outside the supported UTC range") from exc
        if not self.starts < self.initial_close < self.forced:
            raise ValueError("Require start < initial close < forced close")
        return self


class Quote(Input):
    carrier: Label
    freight: Charge
    origin: Charge
    destination: Charge
    transit: int = Field(ge=1, le=3650)
    validity: date


def status(row, now):
    if now < row["starts"]:
        return "Upcoming"
    if now < row["closes"]:
        return "Active"
    return "Force Closed" if row["closes"] == row["forced"] else "Closed"


def log_event(db, auction_id, timestamp, kind, message, old=None, new=None):
    db.execute(
        "INSERT INTO events(auction_id,occurred,kind,message,previous_close,updated_close) VALUES(%s,%s,%s,%s,%s,%s)",
        (auction_id, timestamp, kind, message, old, new),
    )


@app.post("/api/auctions", status_code=201)
def create(rfq: RFQ):
    with connect() as db:
        row = db.execute(
            """INSERT INTO auctions (
                name, reference, starts, initial_close, closes, forced, pickup,
                enabled, window_minutes, extension, trigger_type
            ) VALUES (
                %(name)s, upper(%(reference)s), %(starts)s, %(initial_close)s,
                %(initial_close)s, %(forced)s, %(pickup)s, %(enabled)s,
                %(window_minutes)s, %(extension)s, %(trigger_type)s
            ) RETURNING *""",
            rfq.model_dump(),
        ).fetchone()
        log_event(db, row["id"], clock(db), "Created", "RFQ created")
        return row


@app.get("/api/auctions")
def listing():
    with connect() as db:
        rows = db.execute(
            """SELECT a.*, min(b.total) AS lowest,count(distinct b.supplier_key) AS suppliers
        FROM auctions a LEFT JOIN bids b ON a.id=b.auction_id GROUP BY a.id ORDER BY a.id DESC"""
        ).fetchall()
        now = clock(db)
        return dict(now=now, items=[dict(r, status=status(r, now)) for r in rows])


def ranked_offers(db, id):
    # Keep each carrier's latest quote. The earlier accepted bid wins a price tie.
    rows = db.execute(
        """SELECT * FROM (
            SELECT DISTINCT ON (supplier_key) * FROM bids
            WHERE auction_id = %s ORDER BY supplier_key, id DESC
        ) AS current_offers ORDER BY total, id""",
        (id,),
    ).fetchall()
    return [dict(row, rank=i) for i, row in enumerate(rows, 1)]


def get_auction(db, id, write=False):
    lock = "FOR UPDATE" if write else "FOR SHARE"
    row = db.execute("SELECT * FROM auctions WHERE id=%s " + lock, (id,)).fetchone()
    if not row:
        raise HTTPException(404, "RFQ not found")
    return row


@app.get("/api/auctions/{id}")
def detail(id: int):
    with connect() as db:
        row = get_auction(db, id)
        now = clock(db)
        offers = ranked_offers(db, id)
        history = db.execute(
            "SELECT * FROM bids WHERE auction_id=%s ORDER BY total,id", (id,)
        ).fetchall()
        events = db.execute(
            "SELECT * FROM events WHERE auction_id=%s ORDER BY id DESC", (id,)
        ).fetchall()
        return dict(
            row,
            now=now,
            status=status(row, now),
            offers=offers,
            history=history,
            events=events,
        )


def next_close(auction, now, rank_changed, leader_changed):
    close = auction["closes"]
    if not auction["enabled"] or close - now > timedelta(
        minutes=auction["window_minutes"]
    ):
        return close
    trigger = auction["trigger_type"]
    if trigger == "Rank change" and not rank_changed:
        return close
    if trigger == "L1 change" and not leader_changed:
        return close

    # Clamp the duration first so even a deadline in year 9999 cannot overflow.
    remaining = auction["forced"] - close
    return close + min(timedelta(minutes=auction["extension"]), remaining)


@app.post("/api/auctions/{id}/bids", status_code=201)
def submit(id: int, quote: Quote):
    with connect() as db:
        auction = get_auction(db, id, write=True)
        # A competing bid can change the deadline while this request waits for the lock.
        now = clock(db)
        if status(auction, now) != "Active":
            raise HTTPException(409, "Auction is not active")

        key = " ".join(quote.carrier.casefold().split())
        before = ranked_offers(db, id)
        previous = {offer["supplier_key"]: offer for offer in before}
        total = quote.freight + quote.origin + quote.destination
        if key in previous and total >= previous[key]["total"]:
            raise HTTPException(409, "Submit a lower total than your previous quote")

        bid = db.execute(
            """INSERT INTO bids (
                auction_id, carrier, supplier_key, freight, origin,
                destination, transit, validity, placed
            ) VALUES (
                %(auction)s, %(carrier)s, %(key)s, %(freight)s, %(origin)s,
                %(destination)s, %(transit)s, %(validity)s, %(now)s
            ) RETURNING *""",
            dict(quote.model_dump(), auction=id, key=key, now=now),
        ).fetchone()
        log_event(db, id, now, "Bid", f"{quote.carrier} · INR {total:.2f}")

        after = ranked_offers(db, id)
        rank_changed = False
        for offer in after:
            old = previous.get(offer["supplier_key"])
            if old and old["rank"] != offer["rank"]:
                rank_changed = True
                log_event(
                    db,
                    id,
                    now,
                    "Rank",
                    f"{offer['carrier']} · L{old['rank']} → L{offer['rank']}",
                )

        leader_changed = bool(
            before and before[0]["supplier_key"] != after[0]["supplier_key"]
        )
        updated = next_close(auction, now, rank_changed, leader_changed)
        if updated > auction["closes"]:
            db.execute("UPDATE auctions SET closes=%s WHERE id=%s", (updated, id))
            log_event(
                db,
                id,
                now,
                "Extension",
                f"{auction['trigger_type']} within final {auction['window_minutes']} min · {quote.carrier}",
                auction["closes"],
                updated,
            )
        return bid


app.mount("/", StaticFiles(directory=ROOT / "dist", html=True, check_dir=False))
