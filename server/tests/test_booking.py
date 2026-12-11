"""Booking service tests."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import tempfile
from threading import Barrier
import unittest

from app.booking import BookingError, book_tickets
from app.database import connect, initialize_database


class BookingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.database_path = Path(self.directory.name) / "tickets.db"
        initialize_database(self.database_path)
        self.connection = connect(self.database_path)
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

    def test_invalid_ticket_counts_leave_inventory_unchanged(self) -> None:
        for tickets in (0, -1, 1.5, "2", True):
            with self.subTest(tickets=tickets):
                with self.assertRaises(BookingError) as raised:
                    book_tickets(
                        self.connection,
                        user_id="user-1",
                        event_id="event-1",
                        tickets=tickets,
                        now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
                    )
                self.assertEqual(raised.exception.code, "invalid_quantity")
                self.assertEqual(
                    self.connection.execute(
                        "SELECT seats_available FROM events WHERE id = 'event-1'"
                    ).fetchone()[0],
                    5,
                )
                self.assertEqual(
                    self.connection.execute("SELECT count(*) FROM bookings").fetchone()[0],
                    0,
                )

    def test_past_event_cannot_be_booked(self) -> None:
        self.connection.execute(
            "UPDATE events SET starts_at = ? WHERE id = ?",
            ("2030-01-01T10:00:00+00:00", "event-1"),
        )
        with self.assertRaises(BookingError) as raised:
            book_tickets(
                self.connection,
                user_id="user-1",
                event_id="event-1",
                tickets=1,
                now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
            )
        self.assertEqual(raised.exception.code, "event_started")
        self.assertEqual(
            self.connection.execute(
                "SELECT seats_available FROM events WHERE id = 'event-1'"
            ).fetchone()[0],
            5,
        )

    def test_insufficient_seats_cannot_be_booked(self) -> None:
        with self.assertRaises(BookingError) as raised:
            book_tickets(
                self.connection,
                user_id="user-1",
                event_id="event-1",
                tickets=6,
                now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
            )
        self.assertEqual(raised.exception.code, "insufficient_seats")
        self.assertEqual(
            self.connection.execute(
                "SELECT seats_available FROM events WHERE id = 'event-1'"
            ).fetchone()[0],
            5,
        )

    def test_deleted_event_cannot_be_booked(self) -> None:
        self.connection.execute(
            "UPDATE events SET deleted_at = ? WHERE id = ?",
            ("2030-01-01T11:00:00+00:00", "event-1"),
        )
        with self.assertRaises(BookingError) as raised:
            book_tickets(
                self.connection,
                user_id="user-1",
                event_id="event-1",
                tickets=1,
                now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
            )
        self.assertEqual(raised.exception.code, "event_not_found")

    def test_booking_keeps_original_price_after_event_price_changes(self) -> None:
        booking = book_tickets(
            self.connection,
            user_id="user-1",
            event_id="event-1",
            tickets=2,
            now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
        )
        self.connection.execute(
            "UPDATE events SET price_paise = ? WHERE id = ?", (200000, "event-1")
        )
        saved = self.connection.execute(
            "SELECT unit_price_paise, total_price_paise FROM bookings WHERE id = ?",
            (booking["id"],),
        ).fetchone()
        self.assertEqual(tuple(saved), (120000, 240000))

    def test_two_users_cannot_book_the_same_final_seat(self) -> None:
        self.connection.execute(
            "UPDATE events SET total_seats = 1, seats_available = 1 WHERE id = ?",
            ("event-1",),
        )
        self.connection.execute(
            "INSERT INTO users (id, email, password_hash, role, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            ("user-2", "other@example.com", "test-only-hash", "user",
             "2030-01-01T00:00:00+00:00"),
        )

        start = Barrier(2)

        def attempt(user_id: str) -> str:
            connection = connect(self.database_path)
            try:
                start.wait(timeout=5)
                try:
                    book_tickets(
                        connection,
                        user_id=user_id,
                        event_id="event-1",
                        tickets=1,
                        now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
                    )
                    return "confirmed"
                except BookingError as error:
                    return error.code
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(attempt, ("user-1", "user-2")))

        self.assertCountEqual(outcomes, ("confirmed", "insufficient_seats"))
        self.assertEqual(
            self.connection.execute(
                "SELECT seats_available FROM events WHERE id = 'event-1'"
            ).fetchone()[0],
            0,
        )
        self.assertEqual(
            self.connection.execute(
                "SELECT count(*) FROM bookings WHERE status = 'confirmed'"
            ).fetchone()[0],
            1,
        )


if __name__ == "__main__":
    unittest.main()
