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


# Sample listings for the Pune demo. Keep organiser edits when seeding again.
PROGRAMME = {
    "NEON": ("reserved", "A night of live synths and house music under the lights at Mahalaxmi Lawns. Arrive early for Tara’s vinyl set, followed by the full band at dusk.", "Tara Kale & The Night Shift", "Hindi, English", 180, "16+"),
    "LAUGH": ("reserved", "Three Pune comics test new material about flatmates, family group chats and the daily ride across University Road. The room is small, so expect a little crowd work.", "Aditi Joshi, Kabir Shah & Neil Bose", "Hindi, English", 90, "18+"),
    "CLAY": ("general", "Start with a lump of stoneware and shape a cup by hand over coffee. The studio provides the clay, tools and glaze. Collect your fired piece two weeks later.", "Meera Patil", "English, Marathi", 120, "12+"),
    "RUN": ("general", "A timed 10K out and back from the stadium. Meet at the main gate 30 minutes before the flag-off for bib collection and a group warm-up.", "West Pune Runners", "Marathi, English", 150, "16+"),
    "INDIE": ("general", "An intimate standing gig with two local bands. Paper Boats open with an acoustic set before a full electric set from The Monsoon Club.", "Paper Boats & The Monsoon Club", "English, Hindi", 135, "21+"),
    "ACT": ("reserved", "On the last night of a travelling theatre company, its lead actor goes missing. A backstage comedy in two acts, with a short interval.", "The Deccan Players", "Marathi", 115, "12+"),
    "DESIGN": ("general", "A morning of short talks and portfolio reviews with Pune designers. Bring a project for the open critique or join the audience for the studio talks.", "Pune Design Circle", "English", 240, "All ages"),
    "JAZZ": ("reserved", "A small-room set for piano, upright bass and drums. The trio plays a handful of standards before a second set of original compositions.", "The Vera D’Souza Trio", "Instrumental", 105, "All ages"),
}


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
        connection.executemany(
            """
            INSERT INTO event_details
                (event_id, seating, description, performer, language, duration_minutes, age_limit)
            SELECT id, ?, ?, ?, ?, ?, ? FROM events WHERE id = ?
            ON CONFLICT DO NOTHING
            """,
            [(*PROGRAMME[code], event_id) for event_id, code, *_ in rows],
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
