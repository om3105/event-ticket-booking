"""Atomic checkout and cancellation for direct sales and timed reservations."""

from datetime import datetime, timezone
import json
import sqlite3
from typing import Any
from uuid import uuid4

from app.seating import (
    BookingError, event_for_sale, reservation_transaction, section_price, utc_time,
)


def _receipt(booking, hold, method: str | None) -> dict:
    return {
        **dict(booking),
        "seats": json.loads(hold["seats"]) if hold else [],
        "section": hold["tier"] if hold else "General",
        "payment_method": method,
    }


def book_tickets(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    event_id: str,
    tickets: int,
    now: datetime | None = None,
    expected_unit_price_paise: int | None = None,
    hold_id: str | None = None,
    payment_method: str | None = None,
) -> dict[str, Any]:
    """Convert a hold once, or sell from inventory left after all active holds."""
    if type(tickets) is not int or tickets < 1:
        raise BookingError("invalid_quantity")
    if hold_id is None and payment_method is not None:
        raise BookingError("invalid_payment")
    with reservation_transaction(connection):
        # The hold may have expired while waiting for another buyer's write.
        now = now or datetime.now(timezone.utc)
        booked_at = utc_time(now)
        hold = None
        if hold_id is not None:
            hold = connection.execute(
                "SELECT * FROM seat_holds WHERE id = ? AND user_id = ? AND event_id = ?",
                (hold_id, user_id, event_id),
            ).fetchone()
            if hold is None:
                raise BookingError("hold_not_found")
            if tickets != hold["tickets"] or expected_unit_price_paise != hold["unit_price_paise"]:
                raise BookingError("hold_mismatch")
            if hold["booking_id"]:
                # A retry after a dropped response must return the original receipt.
                original = connection.execute(
                    "SELECT * FROM bookings WHERE id = ?", (hold["booking_id"],)
                ).fetchone()
                return _receipt(original, hold, hold["payment_method"])
            if hold["expires_at"] <= booked_at:
                raise BookingError("hold_expired")
            methods = ("upi", "card", "netbanking") if hold["unit_price_paise"] else ("free",)
            if payment_method not in methods:
                raise BookingError("invalid_payment")

        event = event_for_sale(connection, event_id, now)
        if hold and (hold["tier"] == "General") != (event["mode"] == "general"):
            raise BookingError("hold_mismatch")
        available = event["available"] + (hold["tickets"] if hold else 0)
        if available < tickets:
            raise BookingError("insufficient_seats")
        unit_price = section_price(event["price_paise"], hold["tier"] if hold else "General")
        if expected_unit_price_paise is not None and expected_unit_price_paise != unit_price:
            raise BookingError("price_changed")

        booking_id = str(uuid4())
        connection.execute(
            "UPDATE events SET seats_available = seats_available - ? WHERE id = ?",
            (tickets, event_id),
        )
        booking = connection.execute(
            """
            INSERT INTO bookings (
                id, user_id, event_id, tickets, unit_price_paise,
                total_price_paise, booked_at, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')
            RETURNING *
            """,
            (booking_id, user_id, event_id, tickets, unit_price, unit_price * tickets, booked_at),
        ).fetchone()
        if hold:
            connection.execute(
                "UPDATE seat_holds SET booking_id = ?, payment_method = ? WHERE id = ?",
                (booking_id, payment_method, hold_id),
            )
        return _receipt(booking, hold, payment_method)


def cancel_booking(
    connection: sqlite3.Connection,
    *,
    user_id: str,
    booking_id: str,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Cancel an eligible booking and restore its seats exactly once."""
    with reservation_transaction(connection):
        now = now or datetime.now(timezone.utc)
        cancelled_at = utc_time(now)
        booking = connection.execute(
            """
            SELECT b.*, e.starts_at, c.checked_at
            FROM bookings AS b
            JOIN events AS e ON e.id = b.event_id
            LEFT JOIN check_ins AS c ON c.booking_id = b.id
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
        if booking["checked_at"]:
            raise BookingError("checked_in")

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
        return dict(cancelled)
