"""Event creation, discovery, and administration."""

from datetime import datetime, timezone
import sqlite3
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.auth import get_current_user, require_admin
from app.database import get_connection
from app.seating import MAX_RESERVED_SEATS, reservation_transaction, seating_mode, section_price


admin_router = APIRouter(prefix="/api/admin", tags=["admin"])
router = APIRouter(prefix="/api/events", tags=["events"])
Connection = Annotated[sqlite3.Connection, Depends(get_connection)]
CurrentUser = Annotated[dict, Depends(get_current_user)]
AdminUser = Annotated[dict, Depends(require_admin)]


def _canonical_utc(value: datetime) -> str:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Date and time must include a timezone")
    return value.astimezone(timezone.utc).isoformat(timespec="seconds")


def _now_utc() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clean_code(value: str) -> str:
    normalized = value.strip().upper()
    if not normalized:
        raise ValueError("Event code cannot be empty")
    return normalized


def _clean_text(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("This field cannot be empty")
    return cleaned


class Programme(BaseModel):
    seating: Literal["reserved", "general"] | None = None
    description: str | None = Field(None, max_length=2000)
    performer: str | None = Field(None, max_length=160)
    language: str | None = Field(None, max_length=100)
    duration_minutes: StrictInt | None = Field(None, ge=1, le=1440)
    age_limit: str | None = Field(None, max_length=60)


class EventCreate(Programme):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(max_length=64)
    name: str = Field(max_length=200)
    venue: str = Field(max_length=200)
    category: str = Field(max_length=80)
    starts_at: datetime
    price_paise: Annotated[StrictInt, Field(ge=0)]
    seats_available: Annotated[StrictInt, Field(ge=0)]

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str) -> str:
        return _clean_code(value)

    @field_validator("name", "venue", "category")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return _clean_text(value)

    @field_validator("starts_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        _canonical_utc(value)
        return value


class EventUpdate(Programme):
    model_config = ConfigDict(extra="forbid")

    code: str | None = Field(default=None, max_length=64)
    name: str | None = Field(default=None, max_length=200)
    venue: str | None = Field(default=None, max_length=200)
    category: str | None = Field(default=None, max_length=80)
    starts_at: datetime | None = None
    price_paise: Annotated[StrictInt, Field(ge=0)] | None = None

    @field_validator("code")
    @classmethod
    def normalize_code(cls, value: str | None) -> str | None:
        return None if value is None else _clean_code(value)

    @field_validator("name", "venue", "category")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return None if value is None else _clean_text(value)

    @field_validator("starts_at")
    @classmethod
    def require_timezone(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            _canonical_utc(value)
        return value


class AddSeats(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seats: Annotated[StrictInt, Field(ge=1)]


def _listings(connection, user_id, where, values):
    # One query for both search and browse, including the buyer's own open hold.
    now = _now_utc()
    rows = connection.execute(
        f"""
        SELECT e.id, e.code, e.name, e.venue, e.category, e.starts_at, e.price_paise,
               e.total_seats, e.seats_available, d.seating, d.layout_capacity,
               d.description, d.performer, d.language, d.duration_minutes, d.age_limit,
               COALESCE((SELECT SUM(h.tickets) FROM seat_holds h WHERE h.event_id=e.id
                         AND h.booking_id IS NULL AND h.expires_at > ?), 0) AS held,
               (SELECT unixepoch(MIN(h.expires_at)) - unixepoch(?) FROM seat_holds h
                WHERE h.event_id=e.id AND h.booking_id IS NULL AND h.expires_at > ?) AS refresh_after_seconds,
               EXISTS(SELECT 1 FROM seat_holds h WHERE h.event_id=e.id AND h.user_id=?
                      AND h.booking_id IS NULL AND h.expires_at > ?) AS has_hold,
               EXISTS(SELECT 1 FROM saved_events s WHERE s.event_id=e.id AND s.user_id=?) AS saved
        FROM events e LEFT JOIN event_details d ON d.event_id=e.id
        WHERE {where} ORDER BY e.starts_at, e.id
        """,
        (now, now, now, user_id, now, user_id, *values),
    ).fetchall()
    return [_public_event(dict(row)) for row in rows]


def _public_event(event):
    event["seats_available"] -= event.pop("held")
    event["seating"] = seating_mode(event["category"], event["seating"])
    event["saved"] = bool(event["saved"])
    event["has_hold"] = bool(event["has_hold"])
    rows = ((event.pop("layout_capacity") or event["total_seats"]) + 9) // 10
    if event["seating"] == "reserved":
        sections = ["Standard"]
        if rows >= 2:
            sections.append("Gold")
        if rows >= 3:
            sections.append("VIP")
        event["prices"] = {s: section_price(event["price_paise"], s) for s in sections}
    return event


def _event_or_404(connection, event_id, user_id):
    listings = _listings(connection, user_id, "e.id=? AND e.deleted_at IS NULL", [event_id])
    if not listings:
        raise HTTPException(status_code=404, detail="Event not found")
    return listings[0]


def _validate_capacity(mode, total):
    if mode == "reserved" and total > MAX_RESERVED_SEATS:
        raise HTTPException(422, f"Numbered seating supports up to {MAX_RESERVED_SEATS} seats")


def _write_programme(connection, event_id, details):
    # Only the explicitly allowed Programme columns reach this helper.
    columns = ", ".join(details)
    placeholders = ", ".join("?" for _ in details)
    assignments = ", ".join(f"{key} = excluded.{key}" for key in details)
    connection.execute(
        f"""INSERT INTO event_details (event_id, {columns}) VALUES (?, {placeholders})
            ON CONFLICT(event_id) DO UPDATE SET {assignments}""",
        (event_id, *details.values()),
    )


def _duplicate_code_error(error: sqlite3.IntegrityError) -> HTTPException:
    if "events.code" in str(error) or "UNIQUE constraint failed" in str(error):
        return HTTPException(status_code=409, detail="Event code already exists")
    return HTTPException(status_code=422, detail="Invalid event data")


@router.post("", status_code=status.HTTP_201_CREATED)
def create_event(payload: EventCreate, connection: Connection, _admin: AdminUser) -> dict:
    event_id = str(uuid4())
    now = _now_utc()
    mode = seating_mode(payload.category, payload.seating)
    _validate_capacity(mode, payload.seats_available)
    try:
        with reservation_transaction(connection):
            connection.execute(
                """
                INSERT INTO events (
                    id, code, name, venue, category, starts_at, price_paise,
                    total_seats, seats_available, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id, payload.code, payload.name, payload.venue,
                    payload.category, _canonical_utc(payload.starts_at),
                    payload.price_paise, payload.seats_available,
                    payload.seats_available, now,
                ),
            )
            details = payload.model_dump(include=set(Programme.model_fields))
            _write_programme(connection, event_id, {**details, "seating": mode})
    except sqlite3.IntegrityError as error:
        raise _duplicate_code_error(error) from error
    return _event_or_404(connection, event_id, _admin["id"])


@router.get("")
def list_events(connection: Connection, _user: CurrentUser) -> list[dict]:
    return _listings(connection, _user["id"], "deleted_at IS NULL AND starts_at > ?", [_now_utc()])


@router.get("/search")
def search_events(
    connection: Connection,
    _user: CurrentUser,
    name: str | None = None,
    venue: str | None = None,
    category: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    min_price: Annotated[int | None, Query(ge=0)] = None,
    max_price: Annotated[int | None, Query(ge=0)] = None,
) -> list[dict]:
    try:
        from_utc = _canonical_utc(date_from) if date_from is not None else None
        to_utc = _canonical_utc(date_to) if date_to is not None else None
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    if from_utc is not None and to_utc is not None and from_utc > to_utc:
        raise HTTPException(status_code=422, detail="date_from must precede date_to")
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(status_code=422, detail="min_price must not exceed max_price")

    clauses = ["deleted_at IS NULL", "starts_at > ?"]
    parameters: list[str | int] = [_now_utc()]
    for column, value in (("name", name), ("venue", venue)):
        if value:
            clauses.append(f"instr(lower({column}), lower(?)) > 0")
            parameters.append(value.strip())
    if category:
        clauses.append("category = ? COLLATE NOCASE")
        parameters.append(category.strip())
    if from_utc is not None:
        parameters.append(from_utc)
        clauses.append("starts_at >= ?")
    if to_utc is not None:
        parameters.append(to_utc)
        clauses.append("starts_at <= ?")
    if min_price is not None:
        clauses.append("price_paise >= ?")
        parameters.append(min_price)
    if max_price is not None:
        clauses.append("price_paise <= ?")
        parameters.append(max_price)

    return _listings(connection, _user["id"], " AND ".join(clauses), parameters)


@router.put("/{event_id}")
def update_event(
    event_id: str, payload: EventUpdate, connection: Connection, _admin: AdminUser
) -> dict:
    changes = payload.model_dump(exclude_unset=True)
    if not changes or any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Provide event details to update")
    if "starts_at" in changes:
        changes["starts_at"] = _canonical_utc(changes["starts_at"])
    details = {key: changes.pop(key) for key in Programme.model_fields if key in changes}
    try:
        with reservation_transaction(connection):
            event = _event_or_404(connection, event_id, _admin["id"])
            mode = details.setdefault("seating", event["seating"])
            _validate_capacity(mode, event["total_seats"])
            if mode != event["seating"]:
                if event["total_seats"] != event["seats_available"]:
                    raise HTTPException(409, "Seats are already booked or held")
                details["layout_capacity"] = None
            if any(key in changes and changes[key] != event[key] for key in ("venue", "starts_at")):
                # Release old offers in the same transaction as the edit. A converted
                # hold must survive so a lost booking response can still be retried.
                connection.execute(
                    "DELETE FROM seat_holds WHERE event_id = ? AND booking_id IS NULL",
                    (event_id,),
                )
            if changes:
                assignments = ", ".join(f"{column} = ?" for column in changes)
                connection.execute(
                    f"UPDATE events SET {assignments} WHERE id = ?",
                    [*changes.values(), event_id],
                )
            _write_programme(connection, event_id, details)
    except sqlite3.IntegrityError as error:
        raise _duplicate_code_error(error) from error
    return _event_or_404(connection, event_id, _admin["id"])


@router.delete("/{event_id}")
def delete_event(event_id: str, connection: Connection, _admin: AdminUser) -> dict:
    row = connection.execute(
        """
        UPDATE events SET deleted_at = ?
        WHERE id = ? AND deleted_at IS NULL
        RETURNING id
        """,
        (_now_utc(), event_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return {"id": row["id"], "deleted": True}


@router.post("/{event_id}/add-seats")
def add_seats(
    event_id: str, payload: AddSeats, connection: Connection, _admin: AdminUser
) -> dict:
    with reservation_transaction(connection):
        event = _event_or_404(connection, event_id, _admin["id"])
        _validate_capacity(event["seating"], event["total_seats"] + payload.seats)
        if event["seating"] == "reserved":
            connection.execute(
                """
                INSERT INTO event_details(event_id, layout_capacity) VALUES (?, ?)
                ON CONFLICT(event_id) DO UPDATE SET layout_capacity=excluded.layout_capacity
                WHERE COALESCE(event_details.layout_capacity, 0)=0
                """,
                (event_id, event["total_seats"] or payload.seats),
            )
        connection.execute(
            """UPDATE events SET total_seats = total_seats + ?,
                      seats_available = seats_available + ? WHERE id = ?""",
            (payload.seats, payload.seats, event_id),
        )
    return _event_or_404(connection, event_id, _admin["id"])


@router.put("/{event_id}/saved")
def save_event(event_id: str, connection: Connection, user: CurrentUser) -> dict:
    _event_or_404(connection, event_id, user["id"])
    connection.execute(
        "INSERT INTO saved_events(user_id, event_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
        (user["id"], event_id),
    )
    return {"saved": True}


@router.delete("/{event_id}/saved")
def unsave_event(event_id: str, connection: Connection, user: CurrentUser) -> dict:
    connection.execute("DELETE FROM saved_events WHERE user_id=? AND event_id=?", (user["id"], event_id))
    return {"saved": False}


@admin_router.get("/analytics")
def sales(connection: Connection, _admin: AdminUser) -> list[dict]:
    rows = connection.execute(
        """
        SELECT e.id, e.name, e.total_seats,
               SUM(CASE WHEN b.status='confirmed' THEN b.tickets ELSE 0 END) AS sold,
               SUM(CASE WHEN b.status='confirmed' THEN b.total_price_paise ELSE 0 END) AS gross_paise,
               SUM(CASE WHEN b.status='cancelled' THEN b.tickets ELSE 0 END) AS cancelled,
               SUM(CASE WHEN c.booking_id IS NOT NULL THEN b.tickets ELSE 0 END) AS checked_in
        FROM events e LEFT JOIN bookings b ON b.event_id=e.id
        LEFT JOIN check_ins c ON c.booking_id=b.id
        WHERE e.deleted_at IS NULL OR b.id IS NOT NULL
        GROUP BY e.id ORDER BY e.starts_at, e.id
        """
    ).fetchall()
    return [dict(row) for row in rows]
