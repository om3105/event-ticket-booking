"""Booking operations."""

from datetime import datetime, timezone
import sqlite3
from typing import Any
from uuid import uuid4


class BookingError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def book_tickets(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    event_id: str,
    tickets: int,
    now: datetime,
    expected_unit_price_paise: int | None = None,
) -> dict[str, Any]:
    """Book tickets atomically and return the saved booking.

    Check the event date and inventory, save the price at booking time, and
    leave the database unchanged if booking fails.
    """
    if type(tickets) is not int or tickets < 1:
        raise BookingError("invalid_quantity")
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")

    booked_at = now.astimezone(timezone.utc).isoformat(timespec="seconds")
    connection.execute("BEGIN IMMEDIATE")
    try:
        event = connection.execute(
            """
            SELECT id, starts_at, price_paise, seats_available
            FROM events
            WHERE id = ? AND deleted_at IS NULL
            """,
            (event_id,),
        ).fetchone()
        if event is None:
            raise BookingError("event_not_found")

        starts_at = datetime.fromisoformat(event["starts_at"])
        if starts_at.tzinfo is None:
            raise ValueError("event starts_at must include a timezone")
        if starts_at <= now:
            raise BookingError("event_started")
        if event["seats_available"] < tickets:
            raise BookingError("insufficient_seats")
        if expected_unit_price_paise is not None and event["price_paise"] != expected_unit_price_paise:
            raise BookingError("price_changed")

        booking_id = str(uuid4())
        connection.execute(
            "UPDATE events SET seats_available = seats_available - ? WHERE id = ?",
            (tickets, event_id),
        )
        connection.execute(
            """
            INSERT INTO bookings (
                id, user_id, event_id, tickets, unit_price_paise,
                total_price_paise, booked_at, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')
            """,
            (
                booking_id,
                user_id,
                event_id,
                tickets,
                event["price_paise"],
                event["price_paise"] * tickets,
                booked_at,
            ),
        )
        booking = connection.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking_id,)
        ).fetchone()
        connection.commit()
        return dict(booking)
    except Exception:
        connection.rollback()
        raise


def cancel_booking(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    booking_id: str,
    now: datetime,
) -> dict[str, Any]:
    """Cancel an eligible booking and restore its seats exactly once."""
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")

    cancelled_at = now.astimezone(timezone.utc).isoformat(timespec="seconds")
    connection.execute("BEGIN IMMEDIATE")
    try:
        booking = connection.execute(
            """
            SELECT b.*, e.starts_at
            FROM bookings AS b
            JOIN events AS e ON e.id = b.event_id
            WHERE b.id = ?
            """,
            (booking_id,),
        ).fetchone()
        if booking is None:
            raise BookingError("booking_not_found")
        if booking["user_id"] != user_id:
            raise BookingError("not_owner")
        if booking["status"] == "cancelled":
            raise BookingError("already_cancelled")

        starts_at = datetime.fromisoformat(booking["starts_at"])
        if starts_at.tzinfo is None:
            raise ValueError("event starts_at must include a timezone")
        if starts_at <= now:
            raise BookingError("event_started")

        updated = connection.execute(
            """
            UPDATE bookings
            SET status = 'cancelled', cancelled_at = ?
            WHERE id = ? AND status = 'confirmed'
            """,
            (cancelled_at, booking_id),
        )
        if updated.rowcount != 1:
            raise BookingError("already_cancelled")
        connection.execute(
            """
            UPDATE events
            SET seats_available = seats_available + ?
            WHERE id = ?
            """,
            (booking["tickets"], booking["event_id"]),
        )
        cancelled = connection.execute(
            "SELECT * FROM bookings WHERE id = ?", (booking_id,)
        ).fetchone()
        connection.commit()
        return dict(cancelled)
    except Exception:
        connection.rollback()
        raise
