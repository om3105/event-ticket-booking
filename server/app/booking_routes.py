"""Authenticated booking and cancellation endpoints."""

from datetime import datetime, timezone
import sqlite3
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from app.auth import get_current_user
from app.booking import BookingError, book_tickets, cancel_booking
from app.database import get_connection


event_booking_router = APIRouter(prefix="/api/events", tags=["bookings"])
booking_router = APIRouter(prefix="/api/bookings", tags=["bookings"])
Connection = Annotated[sqlite3.Connection, Depends(get_connection)]
CurrentUser = Annotated[dict[str, str], Depends(get_current_user)]


class BookTicketsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tickets: Annotated[StrictInt, Field(ge=1)]
    expected_unit_price_paise: Annotated[StrictInt, Field(ge=0)] | None = None


def _as_http_error(error: BookingError) -> HTTPException:
    responses = {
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
            user_id=user["id"],
            event_id=event_id,
            tickets=payload.tickets,
            expected_unit_price_paise=payload.expected_unit_price_paise,
            now=datetime.now(timezone.utc),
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
            e.code AS event_code, e.name AS event_name, e.venue,
            e.category, e.starts_at
        FROM bookings AS b
        JOIN events AS e ON e.id = b.event_id
        WHERE b.user_id = ?
        ORDER BY b.booked_at DESC, b.id DESC
        """,
        (user["id"],),
    ).fetchall()
    return [dict(row) for row in rows]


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
            now=datetime.now(timezone.utc),
        )
    except BookingError as error:
        raise _as_http_error(error) from error
