"""Passes are private, signed, and admit a party exactly once."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
from threading import Barrier
from uuid import uuid4

from fastapi.testclient import TestClient
import jwt
import pytest

from app.database import connect
from app.main import create_app


SECRET = "admission-test-signing-key-at-least-thirty-two"
CHECK_IN = "/api/admin/check-in"


def auth(user):
    token = jwt.encode(
        {"sub": user, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        SECRET, algorithm="HS256",
    )
    return {"Authorization": "Bearer " + token}


@pytest.fixture
def party(tmp_path):
    database = tmp_path / "entrance.db"
    now = datetime.now(timezone.utc)
    start = now + timedelta(days=2)
    booking = str(uuid4())
    with TestClient(create_app(database, SECRET)) as client:
        with closing(connect(database)) as db:
            for name in ("buyer", "other", "admin"):
                db.execute(
                    "INSERT INTO users VALUES (?, ?, 'test-only', ?, ?)",
                    (name, f"{name}@example.test", "admin" if name == "admin" else "user", now.isoformat()),
                )
            db.execute(
                """
                INSERT INTO events (id, code, name, venue, category, starts_at, price_paise,
                    total_seats, seats_available, created_at)
                VALUES ('e', 'JAZZ', 'Jazz Club', 'Pune', 'Jazz', ?, 50000, 10, 8, ?)
                """,
                (start.isoformat(), now.isoformat()),
            )
            db.execute(
                """
                INSERT INTO bookings (id, user_id, event_id, tickets, unit_price_paise,
                    total_price_paise, booked_at, status)
                VALUES (?, 'buyer', 'e', 2, 50000, 100000, ?, 'confirmed')
                """,
                (booking, now.isoformat()),
            )
        yield client, database, booking


def pass_code(client, booking):
    response = client.get(f"/api/bookings/{booking}/pass", headers=auth("buyer"))
    assert response.status_code == 200, response.text
    assert "no-store" in response.headers["cache-control"]
    return response.json()["token"]


def scan(client, token, user="admin"):
    return client.post(CHECK_IN, json={"token": token}, headers=auth(user))


def test_only_owner_can_access_pass_and_only_admin_can_check_in(party):
    client, _, booking = party
    url = f"/api/bookings/{booking}/pass"
    assert client.get(url).status_code == 401
    assert client.get(url, headers=auth("other")).status_code == 404
    token = pass_code(client, booking)
    assert token == pass_code(client, booking)
    assert client.post(CHECK_IN, json={"token": token}).status_code == 401
    assert scan(client, token, user="buyer").status_code == 403
    result = scan(client, token.lower().replace("-", " "))
    assert result.status_code == 200
    assert result.json()["event_name"] == "Jazz Club"
    assert result.json()["tickets"] == 2
    assert result.json()["checked_at"]
    assert client.get(url, headers=auth("buyer")).status_code == 409


def test_forged_or_truncated_code_cannot_use_up_a_ticket(party):
    client, _, booking = party
    code = pass_code(client, booking)
    altered = code[:-1] + ("A" if code[-1] != "A" else "B")
    for invalid in [altered, booking, code[:10], "https://example.test/"]:
        assert scan(client, invalid).status_code == 422
    assert scan(client, code).status_code == 200


def test_parallel_scans_admit_one_party_once(party):
    client, database, booking = party
    code = pass_code(client, booking)
    start = Barrier(2)

    def at_gate():
        start.wait(timeout=5)
        return scan(client, code)

    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = [pool.submit(at_gate) for _ in range(2)]
        assert sorted(r.result().status_code for r in replies) == [200, 409]
    with closing(connect(database)) as db:
        row = db.execute("SELECT * FROM check_ins").fetchone()
        assert row["checked_by"] == "admin"
        assert row["booking_id"] == booking
        assert db.execute("SELECT seats_available FROM events").fetchone()[0] == 8


@pytest.mark.parametrize("reason", ["cancelled", "deleted", "ended"])
def test_a_downloaded_ticket_is_rechecked_against_live_status(party, reason):
    client, database, booking = party
    token = pass_code(client, booking)
    with closing(connect(database)) as db:
        if reason == "cancelled":
            db.execute("UPDATE bookings SET status='cancelled', cancelled_at=booked_at")
        elif reason == "deleted":
            db.execute("UPDATE events SET deleted_at=created_at")
        else:
            db.execute("UPDATE events SET starts_at='2001-01-01T00:00:00+00:00'")
    assert scan(client, token).status_code == 409
    assert client.get(f"/api/bookings/{booking}/pass", headers=auth("buyer")).status_code == 409
    with closing(connect(database)) as db:
        assert db.execute("SELECT COUNT(*) FROM check_ins").fetchone()[0] == 0
