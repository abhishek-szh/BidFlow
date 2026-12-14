"""Load demonstration lanes with simulated historical timestamps in this process."""

from datetime import timedelta
from unittest.mock import patch
import app


def seed():
    app.initialize()
    with app.connect() as db:
        today = app.clock(db).replace(second=0, microsecond=0)
        refs = {r["reference"] for r in db.execute("SELECT reference FROM auctions")}

    def at(minutes):
        return today + timedelta(minutes=minutes)

    lanes = [
        ("Mumbai → Pune", -40, 25, 70, "Any bid"),
        ("Delhi → Jaipur", -55, 95, 180, "Rank change"),
        ("Chennai → Bengaluru", -61, 1, 29, "L1 change"),
        ("Kolkata → Patna", 35, 180, 240, "Any bid"),
        ("Ahmedabad → Surat", -250, -90, -30, "Rank change"),
        ("Hyderabad → Nagpur", -180, -45, -40, "Any bid"),
    ]
    for i, (name, start, close, forced, trigger) in enumerate(lanes):
        ref = f"RFQ-{1206-i}"
        if ref in refs:
            continue
        pickup = today.date() + timedelta(days=i + 2)
        with patch.object(app, "clock", return_value=at(min(start - 1, -1))):
            row = app.create(
                app.RFQ(
                    name=name,
                    reference=ref,
                    starts=at(start),
                    initial_close=at(close),
                    forced=at(forced),
                    pickup=pickup,
                    window_minutes=10,
                    extension=5,
                    trigger_type=trigger,
                )
            )
        if start > 0:
            continue
        for j, (name, amount) in enumerate(
            [
                ("Orbit Freight", 25400),
                ("Cedar Logistics", 23800),
                ("Summit Transport", 26800),
                ("Orbit Freight", 22900),
            ]
        ):
            minute = close - 3 if i in (2, 5) and j == 3 else start + 2 + j * 5
            with patch.object(app, "clock", return_value=at(minute)):
                app.submit(
                    row["id"],
                    app.Quote(
                        carrier=name,
                        freight=amount + i * 1150,
                        origin=750,
                        destination=450,
                        transit=j + 2,
                        validity=pickup,
                    ),
                )
    app.close_due()


if __name__ == "__main__":
    seed()
