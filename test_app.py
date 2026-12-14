from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import socket
import subprocess
import threading
import time
import uuid
import uvicorn
import pytest
import app
from fastapi.testclient import TestClient

base = datetime(2030, 1, 1, tzinfo=timezone.utc)


def at(m):
    return base + timedelta(minutes=m)


def rfq(trigger="Any bid", **kw):
    return dict(
        dict(
            reference="ABC",
            name="Delhi",
            starts=at(0).isoformat(),
            initial_close=at(30).isoformat(),
            forced=at(42).isoformat(),
            pickup="2030-01-03",
            window_minutes=10,
            extension=5,
            trigger_type=trigger,
        ),
        **kw
    )


def quote(name, price):
    return dict(
        carrier=name,
        freight=price,
        origin=1,
        destination=2,
        validity="2030-01-03",
        transit=2,
    )


@pytest.fixture
def database(monkeypatch):
    original = app.connect
    schema = "test_" + uuid.uuid4().hex
    with original() as db:
        db.execute("CREATE SCHEMA " + schema)

    def isolated():
        db = original()
        db.execute("SET search_path TO " + schema)
        return db

    monkeypatch.setattr(app, "connect", isolated)
    try:
        yield
    finally:
        with original() as db:
            db.execute("DROP SCHEMA " + schema + " CASCADE")


@pytest.fixture
def client(database, monkeypatch):
    monkeypatch.setattr(app, "clock", lambda db: at(0))
    with TestClient(app.app) as c:
        c.time = lambda m: monkeypatch.setattr(app, "clock", lambda db: at(m))
        c.detail = lambda: c.get("/api/auctions/1").json()
        c.bid = lambda name, p: c.post(
            "/api/auctions/1/bids", json=quote(name, p)
        ).status_code
        yield c


def create(c, t="Any bid", **kwargs):
    assert c.post("/api/auctions", json=rfq(t, **kwargs)).status_code == 201


def test_validation(client):
    c = client
    for kwargs in [
        dict(starts=at(30).isoformat()),
        dict(forced=at(29).isoformat()),
        dict(extension=0),
        dict(window_minutes=-1),
        dict(name=" "),
    ]:
        assert c.post("/api/auctions", json=rfq(**kwargs)).status_code == 422
    create(c)
    assert c.post("/api/auctions", json=rfq()).status_code == 409
    c.time(-1)
    assert c.bid("A", 4) == 409 and c.detail()["status"] == "Upcoming"
    c.time(0)
    for p in [-1, "bad", "2.123"]:
        assert c.bid("A", p) == 422
    assert c.bid("A", 10) == 201 and c.bid("a", 10) == 409
    assert c.bid("B", 10) == 201
    assert [b["carrier"] for b in c.detail()["offers"]] == ["A", "B"]
    assert c.bid("b", 9) == 201
    assert len(c.detail()["history"]) == 3
    assert float(c.get("/api/auctions").json()["items"][0]["lowest"]) == 12
    c.time(30)
    assert c.bid("A", 1) == 409
    app.close_due()
    app.close_due()
    assert c.detail()["status"] == "Closed"
    assert sum(e["kind"] == "Closure" for e in c.detail()["events"]) == 1


@pytest.mark.parametrize(
    "trigger,expected", [("Any bid", 3), ("Rank change", 2), ("L1 change", 1)]
)
def test_triggers(client, trigger, expected):
    c = client
    create(c, trigger, forced=at(60).isoformat())
    for name, p in [("A", 10), ("B", 30), ("C", 50)]:
        assert c.bid(name, p) == 201
    assert len(c.detail()["events"]) == 4
    for name, p in [("C", 40), ("C", 20), ("B", 5)]:
        close = datetime.fromisoformat(c.detail()["closes"])
        c.time((close - base).total_seconds() / 60 - 10)
        assert c.bid(name, p) == 201
    d = c.detail()
    assert datetime.fromisoformat(d["closes"]) == at(30 + 5 * expected)
    assert sum(e["kind"] == "Rank" for e in d["events"]) == 5
    assert sum(e["kind"] == "Extension" for e in d["events"]) == expected
    assert trigger in d["events"][0]["message"]


def test_cap(client):
    c = client
    create(c)
    for m in [20, 25, 30, 39]:
        c.time(m)
        assert c.bid("A", 50 - m) == 201
    c.time(42)
    assert c.bid("B", 3) == 409
    app.close_due()
    d = c.detail()
    assert d["status"] == "Force Closed"
    ext = [e for e in d["events"] if e["kind"] == "Extension"]
    assert (
        len(ext) == 3
        and datetime.fromisoformat(ext[0]["previous_close"]) == at(40)
        and datetime.fromisoformat(ext[0]["updated_close"]) == at(42)
    )


def test_disabled(client):
    create(client, enabled=False)
    client.time(29)
    assert client.bid("A", 10) == 201
    assert datetime.fromisoformat(client.detail()["closes"]) == at(30)


def test_race(client):
    c = client
    create(c)
    c.time(28)
    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(lambda n: c.bid(n, 20), ["A", "a", "B", "C"])) == [
            201,
            201,
            201,
            409,
        ]
    d = c.detail()
    assert len(d["offers"]) == 3 and datetime.fromisoformat(d["closes"]) == at(40)
    assert sum(e["kind"] == "Bid" for e in d["events"]) == 3


def test_atomic(client):
    create(client)
    client.time(29)
    with app.connect() as db:
        db.execute("ALTER TABLE events ADD CHECK(kind<>'Extension')")
    assert client.bid("A", 2) == 503
    d = client.detail()
    assert (
        len(d["events"]) == 1
        and not d["history"]
        and datetime.fromisoformat(d["closes"]) == at(30)
    )


def test_reopen_and_persist(client):
    create(client)
    client.time(29)
    assert client.bid("A", 50) == 201
    app.initialize()
    client.time(31)
    app.close_due()
    assert client.detail()["status"] == "Active"
    assert client.bid("A", 45) == 201
    assert len(client.detail()["history"]) == 2
    client.time(41)
    assert client.bid("B", 10) == 409
    assert client.detail()["status"] == "Closed"


def test_invalid_text(client):
    assert client.post("/api/auctions", json=rfq(name="Bad\x00name")).status_code == 422
    create(client)
    assert client.bid("Bad\x00name", 3) == 422
    assert client.detail()["history"] == []


def test_close_near_datetime_limit(client):
    create(client, initial_close="9999-12-31T23:58:00Z", forced="9999-12-31T23:59:00Z")
    close = datetime(9999, 12, 31, 23, 58, tzinfo=timezone.utc)
    client.time((close - base - timedelta(minutes=1)) // timedelta(minutes=1))
    assert client.bid("A", 10) == 201
    assert client.detail()["closes"] == client.detail()["forced"]


@pytest.mark.parametrize("trigger", ["Rank change", "L1 change"])
def test_first_bid_and_tied_newcomer(client, trigger):
    create(client, trigger)
    client.time(28)
    assert client.bid("Atlas", 15) == 201
    assert client.bid("Blue", 15) == 201
    assert client.bid("Atlas", 14) == 201
    assert datetime.fromisoformat(client.detail()["closes"]) == at(30)


def test_browser(database):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app.app, log_level="warning"))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]})
        thread.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started:
                if not thread.is_alive() or time.monotonic() >= deadline:
                    pytest.fail("Browser test server failed to start")
                time.sleep(0.05)
            subprocess.run(
                ["node", Path(__file__).with_name("browser.mjs"), str(port)],
                check=True,
                timeout=90,
            )
        finally:
            server.should_exit = True
            thread.join()
