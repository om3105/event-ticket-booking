"""HTTP tests for booking, booking history, and cancellation."""

from contextlib import closing
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
import jwt
import pytest

from app.database import connect, initialize_database
from app.main import create_app


SECRET = "booking-api-test-secret-with-32-plus-bytes"


@pytest.fixture
def api(tmp_path):
    database_path = tmp_path / "booking-api.db"
    initialize_database(database_path)
    now = datetime.now(timezone.utc)
    created_at = now.isoformat(timespec="seconds")
    future = (now + timedelta(days=2)).isoformat(timespec="seconds")
    past = (now - timedelta(days=1)).isoformat(timespec="seconds")

    with closing(connect(database_path)) as connection:
        for user_id in ("user-1", "user-2"):
            connection.execute(
                """
                INSERT INTO users (id, email, password_hash, role, created_at)
                VALUES (?, ?, ?, 'user', ?)
                """,
                (user_id, f"{user_id}@example.com", "unused-test-hash", created_at),
            )
        for event_id, code, starts_at, total_seats, available in (
            ("future-1", "LIVE-1", future, 3, 3),
            ("sold-out-1", "SOLD-1", future, 2, 0),
            ("past-1", "PAST-1", past, 2, 2),
        ):
            connection.execute(
                """
                INSERT INTO events (
                    id, code, name, venue, category, starts_at, price_paise,
                    total_seats, seats_available, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id, code, "Live Session", "Pune Hall", "concert",
                    starts_at, 50000, total_seats, available, created_at,
                ),
            )

    with TestClient(
        create_app(database_path=database_path, jwt_secret=SECRET)
    ) as client:
        yield client, database_path, future


def headers(user_id: str) -> dict[str, str]:
    token = jwt.encode(
        {
            "sub": user_id,
            "exp": datetime.now(timezone.utc) + timedelta(hours=1),
        },
        SECRET,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


def book(api, *, user_id="user-1", event_id="future-1", tickets=1):
    client, _, _ = api
    return client.post(
        f"/api/events/{event_id}/book",
        json={"tickets": tickets},
        headers=headers(user_id),
    )


def available_seats(database_path, event_id="future-1") -> int:
    with closing(connect(database_path)) as connection:
        return connection.execute(
            "SELECT seats_available FROM events WHERE id = ?", (event_id,)
        ).fetchone()[0]


def test_booking_endpoints_require_authentication(api):
    client, _, _ = api
    assert client.post("/api/events/future-1/book", json={"tickets": 1}).status_code == 401
    assert client.get("/api/bookings/me").status_code == 401
    assert client.post("/api/bookings/missing/cancel").status_code == 401


def test_booking_saves_price_and_reduces_inventory(api):
    _, database_path, _ = api

    response = book(api, tickets=2)

    assert response.status_code == 201, response.text
    booking = response.json()
    assert booking["id"]
    assert booking["user_id"] == "user-1"
    assert booking["event_id"] == "future-1"
    assert booking["tickets"] == 2
    assert booking["unit_price_paise"] == 50000
    assert booking["total_price_paise"] == 100000
    assert booking["status"] == "confirmed"
    assert available_seats(database_path) == 1


@pytest.mark.parametrize("tickets", [0, -1, 1.5, "2", True])
def test_invalid_quantity_leaves_inventory_unchanged(api, tickets):
    _, database_path, _ = api

    response = book(api, tickets=tickets)

    assert response.status_code == 422, response.text
    assert available_seats(database_path) == 3
    with closing(connect(database_path)) as connection:
        assert connection.execute("SELECT count(*) FROM bookings").fetchone()[0] == 0


@pytest.mark.parametrize(
    "event_id,expected_status",
    [
        ("missing", 404),
        ("sold-out-1", 409),
        ("past-1", 409),
    ],
)
def test_missing_sold_out_and_past_events_are_rejected(api, event_id, expected_status):
    _, database_path, _ = api

    response = book(api, event_id=event_id)

    assert response.status_code == expected_status, response.text
    if event_id == "missing":
        assert response.json()["detail"] == "Event not found"
    assert available_seats(database_path) == 3
    with closing(connect(database_path)) as connection:
        assert connection.execute("SELECT count(*) FROM bookings").fetchone()[0] == 0


def test_history_is_private_and_keeps_event_details_after_soft_delete(api):
    client, database_path, starts_at = api
    first_response = book(api, user_id="user-1")
    second_response = book(api, user_id="user-2")
    assert first_response.status_code == 201, first_response.text
    assert second_response.status_code == 201, second_response.text
    first = first_response.json()
    second = second_response.json()

    with closing(connect(database_path)) as connection:
        connection.execute(
            "UPDATE events SET price_paise = ?, deleted_at = ? WHERE id = ?",
            (99999, datetime.now(timezone.utc).isoformat(timespec="seconds"), "future-1"),
        )

    response = client.get("/api/bookings/me", headers=headers("user-1"))
    assert response.status_code == 200, response.text
    history = response.json()
    assert len(history) == 1
    assert history[0]["id"] == first["id"]
    assert history[0]["event_name"] == "Live Session"
    assert history[0]["venue"] == "Pune Hall"
    assert history[0]["starts_at"] == starts_at
    assert history[0]["unit_price_paise"] == 50000
    assert history[0]["total_price_paise"] == 50000
    assert history[0]["status"] == "confirmed"

    other = client.get("/api/bookings/me", headers=headers("user-2"))
    assert other.status_code == 200
    assert [item["id"] for item in other.json()] == [second["id"]]


def test_only_owner_can_cancel_and_seats_return_once(api):
    client, database_path, _ = api
    booked = book(api, tickets=2)
    assert booked.status_code == 201, booked.text
    booking = booked.json()
    booking_id = booking["id"]

    forbidden = client.post(
        f"/api/bookings/{booking_id}/cancel", headers=headers("user-2")
    )
    assert forbidden.status_code == 403, forbidden.text
    assert available_seats(database_path) == 1

    cancelled = client.post(
        f"/api/bookings/{booking_id}/cancel", headers=headers("user-1")
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "cancelled"
    assert cancelled.json()["cancelled_at"] is not None
    assert available_seats(database_path) == 3

    again = client.post(
        f"/api/bookings/{booking_id}/cancel", headers=headers("user-1")
    )
    assert again.status_code == 409, again.text
    assert available_seats(database_path) == 3


def test_booking_history_starts_empty(api):
    client, _, _ = api
    response = client.get("/api/bookings/me", headers=headers("user-1"))
    assert response.status_code == 200
    assert response.json() == []


def test_price_changed_during_checkout_requires_reconfirmation(api):
    client, database_path, _ = api
    request = {"tickets": 2, "expected_unit_price_paise": 50000}
    with closing(connect(database_path)) as connection:
        connection.execute("UPDATE events SET price_paise = 55000 WHERE id = 'future-1'")

    url = "/api/events/future-1/book"
    conflict = client.post(url, headers=headers("user-1"), json=request)
    assert conflict.status_code == 409
    assert "price" in conflict.json()["detail"].lower()
    assert available_seats(database_path) == 3
    assert client.get("/api/bookings/me", headers=headers("user-1")).json() == []

    request["expected_unit_price_paise"] = 55000
    booked = client.post(url, headers=headers("user-1"), json=request)
    assert booked.status_code == 201
    assert booked.json()["total_price_paise"] == 110000
    assert available_seats(database_path) == 1
