"""Programme, saved events and organiser reporting over the public API."""

from datetime import datetime, timedelta, timezone
from contextlib import closing

from fastapi.testclient import TestClient
import jwt
import pytest

from app.database import connect
from app.main import create_app
from app.seed_events import seed_events


@pytest.fixture()
def session(tmp_path):
    path = tmp_path / "shows.db"
    key = "programme-tests-use-a-separate-key"
    now = datetime.now(timezone.utc)
    seed_events(path)
    with closing(connect(path)) as db:
        for role in ["user", "admin"]:
            db.execute("INSERT INTO users VALUES (?,?,?,?,?)",
                       (role, role + "@example.test", "unused", role, now.isoformat()))

    def headers(role):
        token = jwt.encode({"sub": role, "exp": now + timedelta(hours=1)}, key, algorithm="HS256")
        return {"Authorization": f"Bearer {token}"}

    with TestClient(create_app(path, key)) as client:
        yield client, headers("user"), headers("admin")


def test_details_and_partial_edits(session):
    http, user, admin = session
    listings = http.get("/api/events", headers=user).json()
    assert all(e["description"] and e["performer"] and e["duration_minutes"] for e in listings)
    neon, _, clay = listings[:3]
    assert neon["seating"] == "reserved"
    assert clay["seating"] == "general"
    url = "/api/events/" + neon["id"]
    edits = {"language": "Marathi", "duration_minutes": 90}
    assert http.put(url, json=edits, headers=user).status_code == 403
    changed = http.put(url, json=edits, headers=admin).json()
    assert changed["language"] == "Marathi"
    assert changed["performer"] == neon["performer"]
    assert http.put(url, json={"duration_minutes": -5}, headers=admin).status_code == 422
    assert http.put(url, json={"seating": "invalid"}, headers=admin).status_code == 422
    assert http.get("/api/events/search?name=Neon", headers=user).json()[0]["duration_minutes"] == 90


def test_favourites_are_private_repeatable_and_reversible(session):
    http, user, admin = session
    def show(headers):
        return http.get("/api/events/search?name=Clay", headers=headers).json()[0]
    path = "/api/events/" + show(user)["id"] + "/saved"
    assert http.put(path).status_code == 401
    assert http.put("/api/events/unknown/saved", headers=user).status_code == 404
    for _ in range(2):
        assert http.put(path, headers=user).json() == {"saved": True}
    assert show(user)["saved"]
    assert not show(admin)["saved"]
    assert http.delete(path, headers=user).json() == {"saved": False}
    assert not show(user)["saved"]


def test_sales_use_original_price_and_cancellations_restore_totals(session):
    http, user, admin = session
    report = "/api/admin/analytics"
    assert http.get(report, headers=user).status_code == 403
    clay = http.get("/api/events/search?name=Clay", headers=user).json()[0]
    event = "/api/events/" + clay["id"]
    booking = http.post(event + "/book", headers=user, json={"tickets": 2}).json()
    assert http.put(event, headers=admin, json={"price_paise": 500}).status_code == 200
    assert http.put(event, headers=admin, json={"seating": "reserved"}).status_code == 409
    def sales():
        return next(r for r in http.get(report, headers=admin).json() if r["id"] == clay["id"])
    assert sales()["sold"] == 2
    assert sales()["gross_paise"] == 179800
    assert sales()["checked_in"] == 0
    http.post("/api/bookings/" + booking["id"] + "/cancel", headers=user)
    assert sales()["gross_paise"] == 0
    assert sales()["cancelled"] == 2


def test_active_hold_counts_in_search_and_discovery(session):
    http, user, admin = session
    clay = http.get("/api/events/search?name=Clay", headers=user).json()[0]
    url = "/api/events/" + clay["id"]
    payload = {"tickets": 4, "seats": [], "expected_unit_price_paise": clay["price_paise"]}
    hold = http.post(url + "/holds", json=payload, headers=user).json()
    listing = http.get("/api/events/search?name=Clay", headers=admin).json()[0]
    assert listing["seats_available"] == 0
    assert 0 < listing["refresh_after_seconds"] <= 300
    assert next(e for e in http.get("/api/events", headers=user).json() if e["id"] == clay["id"])["has_hold"]
    assert http.delete("/api/holds/" + hold["id"], headers=user).is_success
    released = http.get("/api/events/search?name=Clay", headers=admin).json()[0]
    assert released["seats_available"] == 4
    assert released["refresh_after_seconds"] is None


@pytest.mark.parametrize("field", ["venue", "starts_at"])
def test_schedule_edits_release_open_holds_but_preserve_confirmed_receipts(session, field):
    http, user, admin = session
    show = http.get("/api/events/search?name=Neon", headers=user).json()[0]
    url = "/api/events/" + show["id"]
    price = show["prices"]["VIP"]

    def reserve(seat):
        response = http.post(url + "/holds", headers=user, json={
            "tickets": 1, "seats": [seat], "expected_unit_price_paise": price,
        })
        assert response.status_code == 201
        return response.json()

    def confirm(hold):
        return http.post(url + "/book", headers=user, json={
            "hold_id": hold["id"], "tickets": 1, "payment_method": "upi",
            "expected_unit_price_paise": price,
        })

    sold = reserve("A1")
    receipt = confirm(sold)
    assert receipt.status_code == 201
    pending = reserve("A2")
    # Submitting the same schedule or editing the programme leaves the hold intact.
    unchanged = {field: show[field], "language": "Marathi"}
    assert http.put(url, headers=admin, json=unchanged).is_success
    assert http.get(url + "/seats", headers=user).json()["active_hold"]["id"] == pending["id"]

    later = datetime.fromisoformat(show["starts_at"]) + timedelta(days=1)
    value = "New Hall, Mumbai" if field == "venue" else later.isoformat()
    updated = http.put(url, headers=admin, json={field: value})
    assert updated.status_code == 200
    assert updated.json()["seats_available"] == show["seats_available"] - 1
    assert confirm(pending).status_code == 404
    assert confirm(sold).json()["id"] == receipt.json()["id"]
    assert len(http.get("/api/bookings/me", headers=user).json()) == 1

    plan = http.get(url + "/seats", headers=user).json()
    assert plan["active_hold"] is None
    assert plan[field] == value
    fresh = reserve("A2")
    assert fresh[field] == value
    assert confirm(fresh).status_code == 201


def test_removed_event_stays_in_history_but_loses_its_pass(session):
    http, user, admin = session
    show = http.get("/api/events/search?name=Clay", headers=user).json()[0]
    event = "/api/events/" + show["id"]
    booking = http.post(event + "/book", headers=user, json={"tickets": 1}).json()
    assert http.delete(event, headers=admin).is_success
    assert http.get("/api/bookings/me", headers=user).json()[0]["event_removed"]
    assert not http.get("/api/bookings/" + booking["id"] + "/pass", headers=user).is_success
    assert http.post("/api/bookings/" + booking["id"] + "/cancel", headers=user).is_success


def test_adding_rows_does_not_reprice_seats(session):
    http, user, admin = session
    jazz = http.get("/api/events/search?name=Jazz", headers=user).json()[0]
    url = "/api/events/" + jazz["id"]
    before = http.get(url + "/seats", headers=user).json()["seats"]
    assert http.post(url + "/add-seats", headers=admin, json={"seats": 2000}).status_code == 422
    assert http.post(url + "/add-seats", headers=admin, json={"seats": 70}).is_success
    after = http.get(url + "/seats", headers=user).json()["seats"]
    assert len(after) == len(before) + 70
    assert after[:len(before)] == before
