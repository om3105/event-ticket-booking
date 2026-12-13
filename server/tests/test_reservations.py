"""Seat selection, simulated checkout and hold expiry on a real SQLite database."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
from threading import Barrier

from fastapi.testclient import TestClient
import jwt
import pytest

from app.database import connect, initialize_database
from app.main import create_app


SECRET = "reservation-test-secret-only-32-characters"


def headers(user="alice"):
    token = jwt.encode(
        {"sub": user, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
        SECRET,
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def api(tmp_path):
    path = tmp_path / "reservations.db"
    initialize_database(path)
    now = datetime.now(timezone.utc)
    with closing(connect(path)) as db:
        for user in ("alice", "bob"):
            db.execute(
                "INSERT INTO users (id,email,password_hash,role,created_at) VALUES (?,?,?,'user',?)",
                (user, f"{user}@example.test", "unused-test-hash", now.isoformat()),
            )
        for event, category, seats, price in (
            ("gig", "Music", 30, 10000),
            ("pottery", "Workshop", 3, 5000),
            ("talk", "Conference", 1, 0),
        ):
            db.execute(
                """
                INSERT INTO events (
                    id, code, name, venue, category, starts_at, price_paise,
                    seats_available, total_seats, created_at
                ) VALUES (?, ?, ?, 'Pune', ?, ?, ?, ?, ?, ?)
                """,
                (
                    event, event.upper(), event, category,
                    (now + timedelta(days=1)).isoformat(timespec="seconds"),
                    price, seats, seats, now.isoformat(),
                ),
            )
        with TestClient(create_app(database_path=path, jwt_secret=SECRET)) as client:
            yield client, db


def seating(client, event="gig", user="alice"):
    result = client.get(f"/api/events/{event}/seats", headers=headers(user))
    assert result.status_code == 200, result.text
    return result.json()


def hold(client, seats=("A5", "A6"), *, price=15000, tickets=2, event="gig", user="alice"):
    return client.post(
        f"/api/events/{event}/holds",
        json={"tickets": tickets, "seats": seats, "expected_unit_price_paise": price},
        headers=headers(user),
    )


def checkout(client, reservation, *, user="alice", event="gig", method="upi", **changes):
    return client.post(
        f"/api/events/{event}/book",
        headers=headers(user),
        json={
            "tickets": reservation["tickets"],
            "hold_id": reservation["id"],
            "payment_method": method,
            "expected_unit_price_paise": reservation["unit_price_paise"],
            **changes,
        },
    )


def test_map_prices_and_seat_numbers_are_computed_server_side(api):
    client, db = api
    db.execute("UPDATE events SET price_paise = 10003 WHERE id='gig'")
    layout = seating(client)
    assert layout["mode"] == "reserved"
    assert layout["available"] == 30
    assert len(layout["seats"]) == 30
    assert layout["seats"][0] == {
        "id": "A1", "row": "A", "number": 1, "status": "available",
        "section": "VIP", "price_paise": 15005,
    }
    assert layout["seats"][10]["section"] == "Gold"
    assert layout["seats"][10]["price_paise"] == 12504
    assert layout["seats"][-1]["section"] == "Standard"
    assert layout["seats"][-1]["price_paise"] == 10003
    assert seating(client, "pottery")["seats"] == []


def test_duplicate_hold_is_recoverable_and_private(api):
    client, _ = api
    request = hold(client)
    assert request.status_code == 201, request.text
    saved = request.json()
    start = datetime.fromisoformat(saved["server_time"])
    assert datetime.fromisoformat(saved["expires_at"]) == start + timedelta(minutes=5)
    assert saved["total_price_paise"] == 30000
    assert saved["seats"] == ["A5", "A6"]
    assert hold(client).json()["id"] == saved["id"]
    assert seating(client)["active_hold"]["id"] == saved["id"]
    other = seating(client, user="bob")
    assert other["available"] == 28
    assert other["seats"][4]["status"] == "held"
    assert other["active_hold"] is None
    assert hold(client, user="bob").status_code == 409
    assert checkout(client, saved, user="bob").status_code in (403, 404)
    url = "/api/holds/" + saved["id"]
    assert client.delete(url, headers=headers("bob")).status_code in (403, 404)
    assert client.delete(url, headers=headers()).status_code == 200
    assert seating(client, user="bob")["available"] == 30
    assert hold(client, user="bob").status_code == 201


@pytest.mark.parametrize("seats", [[], ["A1"], ["A1", "A1"], ["A1", "C3"], ["A5", "Z3"]])
def test_invalid_selections_do_not_block_inventory(api, seats):
    client, _ = api
    assert hold(client, seats=seats).status_code == 422
    assert seating(client)["available"] == 30


def test_expired_hold_cannot_be_used_and_frees_seats_immediately(api):
    client, db = api
    saved = hold(client).json()
    db.execute("UPDATE seat_holds SET expires_at=?", (saved["server_time"],))
    assert seating(client)["available"] == 30
    assert checkout(client, saved).status_code == 409
    assert hold(client, user="bob").status_code == 201


def test_hold_totals_cannot_be_overridden_or_applied_to_another_event(api):
    client, db = api
    assert hold(client, price=1).status_code == 409
    saved = hold(client).json()
    assert checkout(client, saved, event="pottery").status_code in (404, 409)
    assert checkout(client, saved, method="free").status_code == 422
    assert checkout(client, saved, tickets=1).status_code == 409
    assert checkout(client, saved, expected_unit_price_paise=1).status_code == 409
    db.execute("UPDATE events SET price_paise=20000 WHERE id='gig'")
    assert checkout(client, saved).status_code == 409
    assert db.execute("SELECT count(*) FROM bookings").fetchone()[0] == 0


def test_general_admission_counts_active_holds_on_direct_bookings(api):
    client, _ = api
    assert hold(client, event="pottery", price=5000).status_code == 422
    saved = hold(client, event="pottery", price=5000, seats=[]).json()
    assert saved["section"] == "General"
    assert seating(client, "pottery")["available"] == 1
    response = client.post(
        "/api/events/pottery/book", headers=headers("bob"), json={"tickets": 2}
    )
    assert response.status_code == 409
    booking = checkout(client, saved, event="pottery", method="card").json()
    assert booking["total_price_paise"] == 10000
    assert booking["seats"] == []


def test_free_event_checkout(api):
    client, _ = api
    saved = hold(client, event="talk", price=0, seats=[], tickets=1).json()
    booking = checkout(client, saved, event="talk", method="free").json()
    assert booking["total_price_paise"] == 0
    assert seating(client, "talk")["available"] == 0


def test_cancellation_restores_named_seats_without_losing_receipt(api):
    client, _ = api
    saved = hold(client).json()
    booking = checkout(client, saved, method="netbanking").json()
    assert booking["seats"] == ["A5", "A6"]
    assert booking["total_price_paise"] == 30000
    assert seating(client)["seats"][4]["status"] == "booked"
    assert hold(client, user="bob").status_code == 409
    response = client.post(f"/api/bookings/{booking['id']}/cancel", headers=headers())
    assert response.status_code == 200
    assert seating(client)["seats"][4]["status"] == "available"
    receipt, = client.get("/api/bookings/me", headers=headers()).json()
    assert receipt["section"] == "VIP"
    assert receipt["seats"] == ["A5", "A6"]
    assert receipt["payment_method"] == "netbanking"
    assert hold(client, user="bob").status_code == 201


def test_checked_in_reservation_is_not_cancellable(api):
    client, db = api
    booking = checkout(client, hold(client).json()).json()
    db.execute(
        "INSERT INTO check_ins(booking_id, checked_at, checked_by) VALUES (?, ?, ?)",
        (booking["id"], booking["booked_at"], "bob"),
    )
    assert client.post(
        f"/api/bookings/{booking['id']}/cancel", headers=headers()
    ).status_code == 409
    assert seating(client)["available"] == 28


def race(operation):
    start = Barrier(2)

    def attempt(user):
        start.wait(timeout=5)
        return operation(user)

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(attempt, ("alice", "bob")))


def test_competing_holds_and_repeated_checkout_reserve_seats_once(api):
    client, db = api
    first, second = race(lambda user: hold(client, user=user))
    assert sorted([first.status_code, second.status_code]) == [201, 409]
    owner, saved = ("alice", first.json()) if first.is_success else ("bob", second.json())
    left, right = race(lambda _: checkout(client, saved, user=owner))
    assert left.status_code == right.status_code == 201
    assert left.json()["id"] == right.json()["id"]
    assert db.execute("SELECT COUNT(*) FROM bookings").fetchone()[0] == 1
    assert seating(client)["available"] == 28


def test_adding_rows_preserves_the_original_tiers_and_held_price(api):
    client, db = api
    saved = hold(client, seats=["B1", "B2"], price=12500).json()
    initial = seating(client)["seats"]
    db.execute("INSERT INTO event_details(event_id,layout_capacity) VALUES ('gig',30)")
    db.execute("UPDATE events SET total_seats=60,seats_available=60 WHERE id='gig'")
    expanded = seating(client)["seats"]
    assert expanded[:30] == initial
    assert {seat["section"] for seat in expanded[30:]} == {"Standard"}
    assert checkout(client, saved).json()["total_price_paise"] == 25000


def test_reserved_seat_limit_does_not_restrict_general_admission(api):
    client, db = api
    db.execute("UPDATE events SET total_seats=2001,seats_available=2001 WHERE id='gig'")
    result = client.get("/api/events/gig/seats", headers=headers())
    assert result.status_code == 422
    db.execute("INSERT INTO event_details(event_id,seating) VALUES ('gig','general')")
    assert seating(client)["available"] == 2001
    assert seating(client)["seats"] == []
