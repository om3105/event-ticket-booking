"""Seat maps and five-minute reservations shared by the booking and event APIs."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import json
import sqlite3
from uuid import uuid4


MAX_RESERVED_SEATS = 2000


class BookingError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def seating_mode(category: str, override: str | None = None) -> str:
    if override:
        return override
    if category.strip().casefold() in {"comedy", "music", "concert", "theatre", "jazz"}:
        return "reserved"
    return "general"


@contextmanager
def reservation_transaction(connection: sqlite3.Connection):
    """One writer decides which seats are free before changing inventory."""
    connection.execute("BEGIN IMMEDIATE")
    try:
        yield
        connection.commit()
    except Exception:
        connection.rollback()
        raise


def utc_time(value: datetime) -> str:
    if value.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    return value.astimezone(timezone.utc).isoformat(timespec="seconds")


def event_for_sale(connection, event_id: str, now: datetime) -> dict:
    row = connection.execute(
        """
        SELECT e.starts_at, e.venue, e.total_seats, e.seats_available, e.price_paise,
               e.category, d.seating,
               COALESCE(NULLIF(d.layout_capacity, 0), e.total_seats) AS layout_capacity,
               COALESCE((SELECT SUM(h.tickets) FROM seat_holds AS h
                         WHERE h.event_id = e.id AND h.booking_id IS NULL
                           AND h.expires_at > ?), 0) AS held
        FROM events AS e LEFT JOIN event_details AS d ON d.event_id = e.id
        WHERE e.id = ? AND e.deleted_at IS NULL
        """,
        (utc_time(now), event_id),
    ).fetchone()
    if row is None:
        raise BookingError("event_not_found")
    starts_at = datetime.fromisoformat(row["starts_at"])
    if starts_at.tzinfo is None:
        raise ValueError("event starts_at must include a timezone")
    if starts_at <= now:
        raise BookingError("event_started")
    return {
        **dict(row),
        "mode": seating_mode(row["category"], row["seating"]),
        "available": row["seats_available"] - row["held"],
    }


def section_price(base: int, section: str) -> int:
    quarters = {"VIP": 6, "Gold": 5, "Standard": 4, "General": 4}
    return (base * quarters[section] + 2) // 4


def _row_name(index: int) -> str:
    label = ""
    while index:
        index, letter = divmod(index - 1, 26)
        label = chr(ord("A") + letter) + label
    return label


def _map(event: dict, held: set[str], sold: set[str]) -> list[dict]:
    if event["mode"] == "general":
        return []
    total = event["total_seats"]
    if total > MAX_RESERVED_SEATS:
        raise BookingError("layout_too_large")
    # Adding capacity must not move existing seats into more expensive sections.
    rows = (event["layout_capacity"] + 9) // 10
    seats = []
    for position in range(total):
        row, offset = divmod(position, 10)
        section = "VIP" if row < rows // 3 else "Gold" if row < 2 * rows // 3 else "Standard"
        label = _row_name(row + 1)
        seat_id = label + str(offset + 1)
        seats.append({
            "id": seat_id, "row": label, "number": offset + 1,
            "section": section, "price_paise": section_price(event["price_paise"], section),
            "status": "booked" if seat_id in sold else "held" if seat_id in held else "available",
        })

    # Older quantity-only bookings consume capacity without specifying seat IDs.
    remaining = total - event["seats_available"] - len(sold)
    for seat in reversed(seats):
        if remaining <= 0:
            break
        if seat["status"] == "available":
            seat["status"] = "booked"
            remaining -= 1
    return seats


def _public_hold(hold, now: datetime, event: dict) -> dict:
    return {
        "id": hold["id"], "tickets": hold["tickets"],
        "venue": event["venue"], "starts_at": event["starts_at"],
        "seats": json.loads(hold["seats"]), "section": hold["tier"],
        "unit_price_paise": hold["unit_price_paise"],
        "total_price_paise": hold["unit_price_paise"] * hold["tickets"],
        "expires_at": hold["expires_at"], "server_time": utc_time(now),
    }


def availability(connection, *, event_id: str, user_id: str, now: datetime) -> dict:
    event = event_for_sale(connection, event_id, now)
    holds = connection.execute(
        """
        SELECT h.* FROM seat_holds AS h
        LEFT JOIN bookings AS b ON b.id = h.booking_id
        WHERE h.event_id = ? AND (
            (h.booking_id IS NULL AND h.expires_at > ?) OR b.status = 'confirmed'
        )
        """,
        (event_id, utc_time(now)),
    ).fetchall()
    held, sold, active = set(), set(), None
    for hold in holds:
        if hold["booking_id"]:
            sold.update(json.loads(hold["seats"]))
        else:
            held.update(json.loads(hold["seats"]))
            if hold["user_id"] == user_id:
                active = _public_hold(hold, now, event)

    return {
        "mode": event["mode"], "venue": event["venue"], "starts_at": event["starts_at"],
        "available": event["available"], "price_paise": event["price_paise"],
        "seats": _map(event, held, sold), "active_hold": active,
    }


def _selected_section(layout: dict, seats: list[str], tickets: int) -> str:
    if layout["mode"] == "general":
        if seats:
            raise BookingError("invalid_seats")
        return "General"
    if not 1 <= tickets <= 10 or len(seats) != tickets or len(set(seats)) != tickets:
        raise BookingError("invalid_seats")
    selected = [seat for seat in layout["seats"] if seat["id"] in seats]
    if len(selected) != tickets or len({seat["section"] for seat in selected}) != 1:
        raise BookingError("invalid_seats")
    if any(seat["status"] != "available" for seat in selected):
        raise BookingError("seat_taken")
    return selected[0]["section"]


def reserve(
    connection, *, event_id: str, user_id: str, tickets: int,
    seats: list[str], expected_unit_price_paise: int, now: datetime | None = None,
) -> dict:
    if type(tickets) is not int or tickets < 1:
        raise BookingError("invalid_quantity")
    with reservation_transaction(connection):
        now = now or datetime.now(timezone.utc)
        layout = availability(connection, event_id=event_id, user_id=user_id, now=now)
        active = layout["active_hold"]
        if active:
            if (active["tickets"] == tickets and sorted(active["seats"]) == sorted(seats)
                    and active["unit_price_paise"] == expected_unit_price_paise):
                return active
            raise BookingError("hold_exists")

        section = _selected_section(layout, seats, tickets)
        if tickets > layout["available"]:
            raise BookingError("insufficient_seats")
        price = section_price(layout["price_paise"], section)
        if price != expected_unit_price_paise:
            raise BookingError("price_changed")
        expires = min(now + timedelta(minutes=5), datetime.fromisoformat(layout["starts_at"]))
        hold = connection.execute(
            """
            INSERT INTO seat_holds (
                id, user_id, event_id, tickets, seats, tier, unit_price_paise, expires_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, event_id) WHERE booking_id IS NULL
            DO UPDATE SET id = excluded.id, tickets = excluded.tickets, seats = excluded.seats,
                          tier = excluded.tier, unit_price_paise = excluded.unit_price_paise,
                          expires_at = excluded.expires_at
            RETURNING *
            """,
            (
                str(uuid4()), user_id, event_id, tickets, json.dumps(seats), section,
                price, utc_time(expires),
            ),
        ).fetchone()
        return _public_hold(hold, now, layout)


def release(connection, *, user_id: str, hold_id: str) -> dict:
    deleted = connection.execute(
        "DELETE FROM seat_holds WHERE id=? AND user_id=? AND booking_id IS NULL RETURNING id",
        (hold_id, user_id),
    ).fetchone()
    if deleted is None:
        raise BookingError("hold_not_found")
    return {"released": True}
