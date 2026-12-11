"""Booking operations."""

from datetime import datetime
import sqlite3
from typing import Any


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
) -> dict[str, Any]:
    """Book tickets atomically and return the saved booking.

    Check the event date and inventory, save the price at booking time, and
    leave the database unchanged if booking fails.
    """
    raise NotImplementedError("Booking transaction is not implemented")
