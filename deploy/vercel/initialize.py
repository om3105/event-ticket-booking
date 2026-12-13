"""Apply the additive schema and insert missing demo events, preserving prior sales."""

from contextlib import closing
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

import libsql

from app.database import SCHEMA_PATH
from app.seed_events import seed_events


EVENT_FIELDS = (
    "id, code, name, venue, category, starts_at, price_paise, "
    "total_seats, seats_available, created_at"
)
DETAIL_FIELDS = (
    "event_id, seating, description, performer, language, duration_minutes, age_limit"
)


def demo_rows():
    """Use the same deterministic event IDs and date rules as the local app."""
    with TemporaryDirectory() as directory:
        path = Path(directory) / "demo.db"
        seed_events(path)
        with closing(sqlite3.connect(path)) as local:
            events = local.execute(f"SELECT {EVENT_FIELDS} FROM events").fetchall()
            details = local.execute(f"SELECT {DETAIL_FIELDS} FROM event_details").fetchall()
            return events, details


def insert_batch(remote, statement, rows):
    if not rows:
        return
    group = "(" + ", ".join("?" for _ in rows[0]) + ")"
    values = ", ".join(group for _ in rows)
    params = tuple(value for row in rows for value in row)
    remote.execute(statement.format(values=values), params)


def initialize(remote):
    events, details = demo_rows()
    remote.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    remote.execute("BEGIN IMMEDIATE")
    try:
        insert_batch(remote, f"""
            INSERT INTO events ({EVENT_FIELDS}) VALUES {{values}}
            ON CONFLICT DO NOTHING
        """, events)
        # A matching code may belong to a different event. Only attach details
        # to the original demo ID, and leave deleted events and existing edits alone.
        insert_batch(remote, f"""
            WITH demo ({DETAIL_FIELDS}) AS (VALUES {{values}})
            INSERT INTO event_details ({DETAIL_FIELDS})
            SELECT demo.* FROM demo JOIN events ON events.id = demo.event_id
            WHERE events.deleted_at IS NULL
            ON CONFLICT(event_id) DO NOTHING
        """, details)
        remote.commit()
    except Exception:
        remote.rollback()
        raise


def main():
    url = os.environ.get("TURSO_DATABASE_URL")
    token = os.environ.get("TURSO_AUTH_TOKEN")
    if not url or not token:
        raise SystemExit("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for the target database.")
    with closing(libsql.connect(url, auth_token=token, isolation_level=None)) as remote:
        initialize(remote)
    print("Frontrow schema and demo event setup completed.")


if __name__ == "__main__":
    main()
