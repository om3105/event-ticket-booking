"""Authenticated booking and cancellation endpoints."""

from datetime import datetime, timezone
import json
import sqlite3
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from app.auth import get_current_user
from app.booking import BookingError, book_tickets, cancel_booking
from app.database import get_connection
from app.seating import MAX_RESERVED_SEATS, availability, release, reserve


event_booking_router = APIRouter(prefix="/api/events", tags=["bookings"])
booking_router = APIRouter(prefix="/api/bookings", tags=["bookings"])
hold_router = APIRouter(prefix="/api/holds", tags=["bookings"])
Connection = Annotated[sqlite3.Connection, Depends(get_connection)]
CurrentUser = Annotated[dict[str, str], Depends(get_current_user)]


class HoldRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tickets: Annotated[StrictInt, Field(ge=1)]
    seats: list[str] = Field(max_length=10)
    expected_unit_price_paise: Annotated[StrictInt, Field(ge=0)]


class BookTicketsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tickets: Annotated[StrictInt, Field(ge=1)]
    expected_unit_price_paise: Annotated[StrictInt, Field(ge=0)] | None = None
    hold_id: str | None = Field(default=None, min_length=1, max_length=64)
    payment_method: Literal["upi", "card", "netbanking", "free"] | None = None


def _as_http_error(error: BookingError) -> HTTPException:
    responses = {
        "layout_too_large": (422, f"Numbered seating supports up to {MAX_RESERVED_SEATS:,} seats"),
        "invalid_seats": (422, "Choose up to 10 distinct seats in one section for numbered events"),
        "invalid_payment": (422, "Choose a payment method valid for your reservation"),
        "seat_taken": (409, "Someone else reserved these seats. Please choose again."),
        "hold_exists": (409, "You already have a reservation. Release it to change your seats."),
        "hold_expired": (409, "Your reservation expired. Please choose again."),
        "hold_not_found": (404, "Reservation not found"),
        "hold_mismatch": (409, "Your reservation details changed. Please review them."),
        "checked_in": (409, "This booking has already been checked in"),
        "invalid_quantity": (422, "Ticket quantity must be a whole number of at least one"),
        "event_not_found": (404, "Event not found"),
        "event_started": (409, "Event has already started"),
        "insufficient_seats": (409, "Not enough seats available"),
        "price_changed": (409, "Ticket price changed. Review the new total before confirming."),
        "booking_not_found": (404, "Booking not found"),
        "not_owner": (403, "You can only cancel your own booking"),
        "already_cancelled": (409, "Booking is already cancelled"),
    }
    status_code, detail = responses[error.code]
    return HTTPException(status_code=status_code, detail=detail)


@event_booking_router.get("/{event_id}/seats")
def get_seats(
    event_id: str, response: Response, connection: Connection, user: CurrentUser,
) -> dict:
    response.headers["Cache-Control"] = "private, no-store"
    try:
        return availability(
            connection, event_id=event_id, user_id=user["id"], now=datetime.now(timezone.utc)
        )
    except BookingError as error:
        raise _as_http_error(error) from error


@event_booking_router.post("/{event_id}/holds", status_code=status.HTTP_201_CREATED)
def create_hold(
    event_id: str, payload: HoldRequest, connection: Connection, user: CurrentUser,
) -> dict:
    try:
        return reserve(
            connection,
            event_id=event_id,
            user_id=user["id"],
            tickets=payload.tickets,
            seats=payload.seats,
            expected_unit_price_paise=payload.expected_unit_price_paise,
        )
    except BookingError as error:
        raise _as_http_error(error) from error


@hold_router.delete("/{hold_id}")
def release_hold(hold_id: str, connection: Connection, user: CurrentUser) -> dict:
    try:
        return release(connection, user_id=user["id"], hold_id=hold_id)
    except BookingError as error:
        raise _as_http_error(error) from error


@event_booking_router.post("/{event_id}/book", status_code=status.HTTP_201_CREATED)
def create_booking(
    event_id: str,
    payload: BookTicketsRequest,
    connection: Connection,
    user: CurrentUser,
) -> dict:
    try:
        return book_tickets(
            connection,
            hold_id=payload.hold_id,
            payment_method=payload.payment_method,
            user_id=user["id"],
            event_id=event_id,
            tickets=payload.tickets,
            expected_unit_price_paise=payload.expected_unit_price_paise,
        )
    except BookingError as error:
        raise _as_http_error(error) from error


@booking_router.get("/me")
def my_bookings(connection: Connection, user: CurrentUser) -> list[dict]:
    rows = connection.execute(
        """
        SELECT
            b.id, b.user_id, b.event_id, b.tickets, b.unit_price_paise,
            b.total_price_paise, b.booked_at, b.status, b.cancelled_at,
            e.code AS event_code, e.name AS event_name, e.venue, e.deleted_at IS NOT NULL AS event_removed,
            e.category, e.starts_at, COALESCE(h.seats, '[]') AS seats,
            COALESCE(h.tier, 'General') AS section, h.payment_method, c.checked_at,
            COALESCE(d.duration_minutes, 120) AS duration_minutes
        FROM bookings AS b
        JOIN events AS e ON e.id = b.event_id
        LEFT JOIN seat_holds AS h ON h.booking_id = b.id
        LEFT JOIN check_ins AS c ON c.booking_id = b.id
        LEFT JOIN event_details AS d ON d.event_id = b.event_id
        WHERE b.user_id = ?
        ORDER BY b.booked_at DESC, b.id DESC
        """,
        (user["id"],),
    ).fetchall()
    return [{**dict(row), "seats": json.loads(row["seats"])} for row in rows]


@booking_router.post("/{booking_id}/cancel")
def cancel_my_booking(
    booking_id: str,
    connection: Connection,
    user: CurrentUser,
) -> dict:
    try:
        return cancel_booking(
            connection,
            user_id=user["id"],
            booking_id=booking_id,
        )
    except BookingError as error:
        raise _as_http_error(error) from error
