"""Issue a signed code for a booking and admit its entire party in one scan."""

from base64 import b32encode
from datetime import datetime, timedelta, timezone
import hmac
import re
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.auth import get_current_user, require_admin
from app.database import get_connection


router = APIRouter(prefix="/api", tags=["admission"])
PASS_DETAILS = """
    SELECT b.id, b.event_id, b.tickets, b.status, e.name AS event_name, e.starts_at,
           e.deleted_at, c.checked_at, COALESCE(d.duration_minutes, 120) AS duration_minutes
    FROM bookings b
    JOIN events e ON e.id = b.event_id
    LEFT JOIN event_details d ON d.event_id = e.id
    LEFT JOIN check_ins c ON c.booking_id = b.id
"""


class Scan(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=90)


def _signature(secret: str, booking) -> str:
    message = f"frontrow/admission/v1/{booking['event_id']}/{booking['id']}"
    digest = hmac.digest(secret.encode(), message.encode(), "sha256")
    return b32encode(digest[:10]).decode("ascii")


def _validate(booking, now: datetime) -> None:
    if booking["status"] != "confirmed":
        raise HTTPException(409, "This booking was cancelled.")
    if booking["deleted_at"]:
        raise HTTPException(409, "This event is no longer available.")
    if booking["checked_at"]:
        raise HTTPException(409, "This party has already checked in.")
    end = datetime.fromisoformat(booking["starts_at"]) + timedelta(minutes=booking["duration_minutes"])
    if now >= end:
        raise HTTPException(409, "This event has ended.")


@router.get("/bookings/{booking_id}/pass")
def issue_pass(
    booking_id: str,
    request: Request,
    response: Response,
    user: dict = Depends(get_current_user),
    connection: sqlite3.Connection = Depends(get_connection),
) -> dict:
    booking = connection.execute(
        PASS_DETAILS + "WHERE b.id = ? AND b.user_id = ?", (booking_id, user["id"])
    ).fetchone()
    if booking is None:
        raise HTTPException(404, "Booking not found")
    _validate(booking, datetime.now(timezone.utc))
    signature = _signature(request.app.state.jwt_secret, booking)
    groups = [signature[i:i + 4] for i in range(0, len(signature), 4)]
    response.headers["Cache-Control"] = "private, no-store"
    return {"token": "-".join(["FR", booking_id[:8].upper(), *groups])}


@router.post("/admin/check-in")
def check_in(
    scan: Scan,
    request: Request,
    admin: dict = Depends(require_admin),
    connection: sqlite3.Connection = Depends(get_connection),
) -> dict:
    code = re.sub(r"[-\s]", "", scan.token).upper()
    invalid = HTTPException(422, "Invalid admission code. Check the ticket and try again.")
    if not re.fullmatch(r"FR[0-9A-F]{8}[A-Z2-7]{16}", code):
        raise invalid

    connection.execute("BEGIN IMMEDIATE")
    try:
        candidates = connection.execute(
            PASS_DETAILS + "WHERE b.id GLOB ?", (code[2:10].lower() + "*",)
        ).fetchall()
        secret = request.app.state.jwt_secret
        booking = next(
            (b for b in candidates if hmac.compare_digest(_signature(secret, b), code[10:])),
            None,
        )
        if booking is None:
            raise invalid
        now = datetime.now(timezone.utc)
        _validate(booking, now)
        checked_at = now.isoformat(timespec="seconds")
        connection.execute(
            "INSERT INTO check_ins (booking_id, checked_at, checked_by) VALUES (?, ?, ?)",
            (booking["id"], checked_at, admin["id"]),
        )
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    return {
        "event_name": booking["event_name"],
        "starts_at": booking["starts_at"],
        "reference": code[2:10],
        "tickets": booking["tickets"],
        "checked_at": checked_at,
    }
