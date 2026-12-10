"""Booking service tests."""

from datetime import datetime, timezone
from pathlib import Path
import tempfile
import unittest

from app.booking import book_tickets
from app.database import connect, initialize_database


class BookingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        database_path = Path(self.directory.name) / "tickets.db"
        initialize_database(database_path)
        self.connection = connect(database_path)
        self.addCleanup(self.connection.close)
        self.connection.execute(
            """
            INSERT INTO users (id, email, password_hash, role, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            ("user-1", "reader@example.com", "test-only-hash", "user",
             "2030-01-01T00:00:00+00:00"),
        )
        self.connection.execute(
            """
            INSERT INTO events (
                id, code, name, venue, category, starts_at, price_paise,
                total_seats, seats_available, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                "event-1", "CONCERT-1", "Sample Concert", "Pune Hall",
                "concert", "2030-01-02T18:00:00+00:00", 120000, 5, 5,
                "2030-01-01T00:00:00+00:00",
            ),
        )

    def test_booking_saves_price_and_reduces_available_seats(self) -> None:
        booking = book_tickets(
            self.connection,
            user_id="user-1",
            event_id="event-1",
            tickets=2,
            now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
        )

        seats = self.connection.execute(
            "SELECT seats_available FROM events WHERE id = ?", ("event-1",)
        ).fetchone()["seats_available"]
        saved = self.connection.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking["id"],)
        ).fetchone()

        self.assertEqual(seats, 3)
        self.assertIsNotNone(saved)
        self.assertEqual(saved["user_id"], "user-1")
        self.assertEqual(saved["event_id"], "event-1")
        self.assertEqual(saved["tickets"], 2)
        self.assertEqual(saved["unit_price_paise"], 120000)
        self.assertEqual(saved["total_price_paise"], 240000)
        self.assertEqual(saved["status"], "confirmed")


if __name__ == "__main__":
    unittest.main()
