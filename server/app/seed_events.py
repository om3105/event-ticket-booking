"""Add upcoming Pune events to a local demo database."""

import argparse
from calendar import FRIDAY
from contextlib import closing
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
from typing import NamedTuple
from uuid import NAMESPACE_URL, uuid5

from app.database import connect, initialize_database


IST = timezone(timedelta(hours=5, minutes=30))


class DemoEvent(NamedTuple):
    code: str
    name: str
    venue: str
    category: str
    day: int
    hour: int
    rupees: int
    seats: int


EVENTS = (
    DemoEvent("NEON", "Neon Nights", "Mahalaxmi Lawns, Pune", "Music", 0, 19, 1499, 180),
    DemoEvent("LAUGH", "Laugh Lines", "The Box, Pune", "Comedy", 1, 20, 499, 52),
    DemoEvent("CLAY", "Clay & Coffee", "Studio Pottery, Pune", "Workshop", 2, 11, 899, 4),
    DemoEvent("RUN", "City Run 10K", "Balewadi Stadium, Pune", "Sports", 9, 6, 599, 250),
    DemoEvent("INDIE", "Indie After Hours", "High Spirits, Pune", "Music", 14, 20, 799, 70),
    DemoEvent("ACT", "The Last Act", "Bal Gandharva, Pune", "Theatre", 15, 19, 399, 0),
    DemoEvent("DESIGN", "Design Assembly", "Balgandharva Art Gallery, Pune", "Conference", 16, 9, 0, 100),
    DemoEvent("JAZZ", "Sunday Jazz Club", "Shisha Jazz Cafe, Pune", "Music", 16, 18, 649, 36),
)


def seed_events(database_path: str | Path) -> int:
    initialize_database(database_path)
    now = datetime.now(timezone.utc)
    earliest = now.astimezone(IST).date() + timedelta(days=3)
    friday = earliest + timedelta(days=(FRIDAY - earliest.weekday()) % 7)
    rows = []
    for event in EVENTS:
        date = friday + timedelta(days=event.day)
        start = datetime.combine(date, time(event.hour), tzinfo=IST)
        event_id = uuid5(NAMESPACE_URL, f"urn:event-ticket-booking:demo:{event.code}")
        rows.append((
            str(event_id), event.code, event.name, event.venue, event.category,
            start.astimezone(timezone.utc).isoformat(timespec="seconds"),
            event.rupees * 100, event.seats, event.seats, now.isoformat(timespec="seconds"),
        ))

    with closing(connect(database_path)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        cursor = connection.executemany(
            """
            INSERT INTO events (
                id, code, name, venue, category, starts_at, price_paise,
                total_seats, seats_available, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING
            """,
            rows,
        )
        return cursor.rowcount


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    args = parser.parse_args(argv)
    print(f"Demo events added: {seed_events(args.database)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
