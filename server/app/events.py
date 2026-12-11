"""Event creation, discovery, and administration."""

from datetime import datetime, timezone
import sqlite3
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.auth import get_current_user, require_admin
from app.database import get_connection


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


class EventCreate(BaseModel):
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


class EventUpdate(BaseModel):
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


def _public_event(row: sqlite3.Row) -> dict:
    return {
        key: row[key]
        for key in (
            "id", "code", "name", "venue", "category", "starts_at",
            "price_paise", "total_seats", "seats_available",
        )
    }


def _event_or_404(connection: sqlite3.Connection, event_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM events WHERE id = ? AND deleted_at IS NULL", (event_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return row


def _duplicate_code_error(error: sqlite3.IntegrityError) -> HTTPException:
    if "events.code" in str(error) or "UNIQUE constraint failed" in str(error):
        return HTTPException(status_code=409, detail="Event code already exists")
    return HTTPException(status_code=422, detail="Invalid event data")


@router.post("", status_code=status.HTTP_201_CREATED)
def create_event(payload: EventCreate, connection: Connection, _admin: AdminUser) -> dict:
    event_id = str(uuid4())
    now = _now_utc()
    try:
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
    except sqlite3.IntegrityError as error:
        raise _duplicate_code_error(error) from error
    return _public_event(_event_or_404(connection, event_id))


@router.get("")
def list_events(connection: Connection, _user: CurrentUser) -> list[dict]:
    rows = connection.execute(
        """
        SELECT * FROM events
        WHERE deleted_at IS NULL AND starts_at > ?
        ORDER BY starts_at, id
        """,
        (_now_utc(),),
    ).fetchall()
    return [_public_event(row) for row in rows]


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

    rows = connection.execute(
        f"SELECT * FROM events WHERE {' AND '.join(clauses)} ORDER BY starts_at, id",
        parameters,
    ).fetchall()
    return [_public_event(row) for row in rows]


@router.put("/{event_id}")
def update_event(
    event_id: str, payload: EventUpdate, connection: Connection, _admin: AdminUser
) -> dict:
    _event_or_404(connection, event_id)
    changes = payload.model_dump(exclude_unset=True)
    if not changes or any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Provide event details to update")
    if "starts_at" in changes:
        changes["starts_at"] = _canonical_utc(changes["starts_at"])
    assignments = ", ".join(f"{column} = ?" for column in changes)
    try:
        row = connection.execute(
            f"UPDATE events SET {assignments} WHERE id = ? AND deleted_at IS NULL RETURNING *",
            [*changes.values(), event_id],
        ).fetchone()
    except sqlite3.IntegrityError as error:
        raise _duplicate_code_error(error) from error
    if row is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return _public_event(row)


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
    row = connection.execute(
        """
        UPDATE events
        SET total_seats = total_seats + ?,
            seats_available = seats_available + ?
        WHERE id = ? AND deleted_at IS NULL
        RETURNING *
        """,
        (payload.seats, payload.seats, event_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return _public_event(row)
