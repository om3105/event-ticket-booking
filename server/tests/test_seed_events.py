"""Opt-in demo event setup."""

from contextlib import closing
from datetime import datetime, timedelta, timezone

from app.database import connect


def test_seed_creates_upcoming_events_without_accounts(tmp_path):
    from app.seed_events import main

    database = tmp_path / "demo.db"
    assert main(["--database", str(database)]) == 0

    with closing(connect(database)) as connection:
        assert connection.execute("SELECT count(*) FROM users").fetchone()[0] == 0
        events = connection.execute("SELECT * FROM events ORDER BY starts_at").fetchall()
    assert [event["code"] for event in events] == [
        "NEON", "LAUGH", "CLAY", "RUN", "INDIE", "ACT", "DESIGN", "JAZZ",
    ]
    starts = [datetime.fromisoformat(event["starts_at"]) for event in events]
    assert all(start > datetime.now(timezone.utc) for start in starts)
    assert all(start.utcoffset() == timedelta(0) for start in starts)
    india = timezone(timedelta(hours=5, minutes=30))
    assert starts[0].astimezone(india).hour == 19
    assert starts[-1].astimezone(india).weekday() == 6
    assert sum(event["seats_available"] == 0 for event in events) == 1
    assert sum(0 < event["seats_available"] <= 5 for event in events) == 1
    assert sum(event["price_paise"] == 0 for event in events) == 1


def test_repeated_seed_preserves_admin_edits_and_inventory(tmp_path):
    from app.seed_events import seed_events

    database = tmp_path / "demo.db"
    assert seed_events(database) == 8
    with closing(connect(database)) as connection:
        connection.execute(
            "UPDATE events SET code = 'CUSTOM', seats_available = 1 WHERE code = 'NEON'"
        )
        before = connection.execute("SELECT * FROM events ORDER BY id").fetchall()
        assert seed_events(database) == 0
        after = connection.execute("SELECT * FROM events ORDER BY id").fetchall()
    assert after == before
