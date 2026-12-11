"""Cancellation service tests."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import tempfile
from threading import Barrier
import unittest

from app.booking import BookingError, book_tickets, cancel_booking
from app.database import connect, initialize_database


class CancellationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.database_path = Path(self.directory.name) / "tickets.db"
        initialize_database(self.database_path)
        self.connection = connect(self.database_path)
        self.addCleanup(self.connection.close)
        for user_id, email in (
            ("user-1", "owner@example.com"),
            ("user-2", "other@example.com"),
        ):
            self.connection.execute(
                "INSERT INTO users (id, email, password_hash, role, created_at) "
                "VALUES (?, ?, ?, 'user', ?)",
                (user_id, email, "test-only-hash", "2030-01-01T00:00:00+00:00"),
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
        self.booking = book_tickets(
            self.connection,
            user_id="user-1",
            event_id="event-1",
            tickets=2,
            now=datetime(2030, 1, 1, 12, tzinfo=timezone.utc),
        )
        self.cancel_time = datetime(2030, 1, 1, 13, tzinfo=timezone.utc)

    def seats(self) -> int:
        return self.connection.execute(
            "SELECT seats_available FROM events WHERE id = 'event-1'"
        ).fetchone()[0]

    def status(self) -> str:
        return self.connection.execute(
            "SELECT status FROM bookings WHERE id = ?", (self.booking["id"],)
        ).fetchone()[0]

    def test_owner_can_cancel_and_get_seats_back(self) -> None:
        cancelled = cancel_booking(
            self.connection,
            user_id="user-1",
            booking_id=self.booking["id"],
            now=self.cancel_time,
        )
        self.assertEqual(cancelled["status"], "cancelled")
        self.assertIsNotNone(cancelled["cancelled_at"])
        self.assertEqual(self.status(), "cancelled")
        self.assertEqual(self.seats(), 5)

    def test_other_user_cannot_cancel(self) -> None:
        with self.assertRaises(BookingError) as raised:
            cancel_booking(
                self.connection,
                user_id="user-2",
                booking_id=self.booking["id"],
                now=self.cancel_time,
            )
        self.assertEqual(raised.exception.code, "not_owner")
        self.assertEqual(self.status(), "confirmed")
        self.assertEqual(self.seats(), 3)

    def test_cannot_cancel_after_event_starts(self) -> None:
        self.connection.execute(
            "UPDATE events SET starts_at = ? WHERE id = ?",
            ("2030-01-01T12:30:00+00:00", "event-1"),
        )
        with self.assertRaises(BookingError) as raised:
            cancel_booking(
                self.connection,
                user_id="user-1",
                booking_id=self.booking["id"],
                now=self.cancel_time,
            )
        self.assertEqual(raised.exception.code, "event_started")
        self.assertEqual(self.status(), "confirmed")
        self.assertEqual(self.seats(), 3)

    def test_second_cancellation_does_not_restore_seats_twice(self) -> None:
        cancel_booking(
            self.connection,
            user_id="user-1",
            booking_id=self.booking["id"],
            now=self.cancel_time,
        )
        with self.assertRaises(BookingError) as raised:
            cancel_booking(
                self.connection,
                user_id="user-1",
                booking_id=self.booking["id"],
                now=self.cancel_time,
            )
        self.assertEqual(raised.exception.code, "already_cancelled")
        self.assertEqual(self.seats(), 5)

    def test_can_cancel_a_booking_for_deleted_event(self) -> None:
        self.connection.execute(
            "UPDATE events SET deleted_at = ? WHERE id = ?",
            ("2030-01-01T12:30:00+00:00", "event-1"),
        )
        cancel_booking(
            self.connection,
            user_id="user-1",
            booking_id=self.booking["id"],
            now=self.cancel_time,
        )
        self.assertEqual(self.seats(), 5)

    def test_missing_booking_is_rejected(self) -> None:
        with self.assertRaises(BookingError) as raised:
            cancel_booking(
                self.connection,
                user_id="user-1",
                booking_id="missing",
                now=self.cancel_time,
            )
        self.assertEqual(raised.exception.code, "booking_not_found")

    def test_two_cancellation_requests_restore_seats_once(self) -> None:
        start = Barrier(2)

        def attempt() -> str:
            connection = connect(self.database_path)
            try:
                start.wait(timeout=5)
                try:
                    cancel_booking(
                        connection,
                        user_id="user-1",
                        booking_id=self.booking["id"],
                        now=self.cancel_time,
                    )
                    return "cancelled"
                except BookingError as error:
                    return error.code
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(lambda _: attempt(), range(2)))

        self.assertCountEqual(outcomes, ("cancelled", "already_cancelled"))
        self.assertEqual(self.status(), "cancelled")
        self.assertEqual(self.seats(), 5)
