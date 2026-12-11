"""HTTP tests for event management and search."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest

from fastapi.testclient import TestClient
import jwt

from app.database import connect, initialize_database
from app.main import create_app


SECRET = "test-secret-not-used-outside-tests"


class EventApiTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.database_path = Path(directory.name) / "tickets.db"
        initialize_database(self.database_path)
        connection = connect(self.database_path)
        try:
            for user_id, role in (("admin-1", "admin"), ("user-1", "user")):
                connection.execute(
                    """
                    INSERT INTO users (id, email, password_hash, role, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        user_id, f"{user_id}@example.com", "unused-test-hash",
                        role, "2030-01-01T00:00:00+00:00",
                    ),
                )
        finally:
            connection.close()
        self.client = TestClient(
            create_app(database_path=self.database_path, jwt_secret=SECRET)
        )
        self.addCleanup(self.client.close)

    def headers(self, role: str) -> dict[str, str]:
        token = jwt.encode(
            {
                "sub": "admin-1" if role == "admin" else "user-1",
                "exp": datetime.now(timezone.utc) + timedelta(hours=1),
            },
            SECRET,
            algorithm="HS256",
        )
        return {"Authorization": f"Bearer {token}"}

    def event_body(self, code: str = "CONCERT-1", **changes: object) -> dict:
        body = {
            "code": code,
            "name": "Indie Night",
            "venue": "Pune Hall",
            "category": "concert",
            "starts_at": "2030-01-02T18:00:00+00:00",
            "price_paise": 120000,
            "seats_available": 5,
        }
        body.update(changes)
        return body

    def create_event(self, code: str = "CONCERT-1", **changes: object) -> dict:
        response = self.client.post(
            "/api/events",
            json=self.event_body(code, **changes),
            headers=self.headers("admin"),
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_admin_creates_event_and_code_is_normalized(self) -> None:
        event = self.create_event(" concert-1 ")
        self.assertEqual(event["code"], "CONCERT-1")
        self.assertEqual(event["total_seats"], 5)
        self.assertEqual(event["seats_available"], 5)
        self.assertEqual(event["price_paise"], 120000)
        self.assertTrue(event["id"])

    def test_event_writes_require_admin(self) -> None:
        self.assertEqual(
            self.client.post("/api/events", json=self.event_body()).status_code,
            401,
        )
        self.assertEqual(
            self.client.post(
                "/api/events",
                json=self.event_body(),
                headers=self.headers("user"),
            ).status_code,
            403,
        )
        event = self.create_event()
        event_id = event["id"]
        for method, path, body in (
            ("put", f"/api/events/{event_id}", {"name": "Changed"}),
            ("delete", f"/api/events/{event_id}", None),
            ("post", f"/api/events/{event_id}/add-seats", {"seats": 2}),
        ):
            response = self.client.request(
                method.upper(), path, json=body, headers=self.headers("user")
            )
            self.assertEqual(response.status_code, 403, response.text)

    def test_duplicate_code_is_rejected_on_create_and_update(self) -> None:
        first = self.create_event("SHOW-1")
        second = self.create_event("SHOW-2")
        duplicate = self.client.post(
            "/api/events",
            json=self.event_body(" show-1 "),
            headers=self.headers("admin"),
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.text)
        update = self.client.put(
            f"/api/events/{second['id']}",
            json={"code": "show-1"},
            headers=self.headers("admin"),
        )
        self.assertEqual(update.status_code, 409, update.text)
        connection = connect(self.database_path)
        try:
            self.assertEqual(
                connection.execute(
                    "SELECT code FROM events WHERE id = ?", (second["id"],)
                ).fetchone()["code"],
                "SHOW-2",
            )
            self.assertEqual(
                connection.execute("SELECT COUNT(*) FROM events").fetchone()[0], 2
            )
        finally:
            connection.close()
        self.assertNotEqual(first["id"], second["id"])

    def test_upcoming_list_excludes_started_and_deleted_events(self) -> None:
        upcoming = self.create_event()
        deleted = self.create_event("DELETE-ME")
        connection = connect(self.database_path)
        try:
            connection.execute(
                """
                INSERT INTO events (
                    id, code, name, venue, category, starts_at, price_paise,
                    total_seats, seats_available, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "past-1", "PAST-1", "Old Show", "Pune Hall", "concert",
                    "2020-01-01T18:00:00+00:00", 10000, 4, 4,
                    "2019-01-01T00:00:00+00:00",
                ),
            )
        finally:
            connection.close()
        response = self.client.delete(
            f"/api/events/{deleted['id']}", headers=self.headers("admin")
        )
        self.assertEqual(response.status_code, 200, response.text)
        listed = self.client.get("/api/events", headers=self.headers("user"))
        self.assertEqual(listed.status_code, 200, listed.text)
        self.assertEqual([item["id"] for item in listed.json()], [upcoming["id"]])
        self.assertEqual(self.client.get("/api/events").status_code, 401)

    def test_update_changes_details_without_changing_inventory(self) -> None:
        event = self.create_event()
        updated = self.client.put(
            f"/api/events/{event['id']}",
            json={"name": "New Name", "venue": "New Venue", "price_paise": 150000},
            headers=self.headers("admin"),
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(updated.json()["name"], "New Name")
        self.assertEqual(updated.json()["venue"], "New Venue")
        self.assertEqual(updated.json()["price_paise"], 150000)
        self.assertEqual(updated.json()["seats_available"], 5)
        attempted_inventory_edit = self.client.put(
            f"/api/events/{event['id']}",
            json={"seats_available": 100},
            headers=self.headers("admin"),
        )
        self.assertEqual(attempted_inventory_edit.status_code, 422)

    def test_add_seats_increases_total_and_available_together(self) -> None:
        event = self.create_event()
        added = self.client.post(
            f"/api/events/{event['id']}/add-seats",
            json={"seats": 3},
            headers=self.headers("admin"),
        )
        self.assertEqual(added.status_code, 200, added.text)
        self.assertEqual(added.json()["total_seats"], 8)
        self.assertEqual(added.json()["seats_available"], 8)
        invalid = self.client.post(
            f"/api/events/{event['id']}/add-seats",
            json={"seats": 0},
            headers=self.headers("admin"),
        )
        self.assertEqual(invalid.status_code, 422)
        connection = connect(self.database_path)
        try:
            seats = connection.execute(
                "SELECT total_seats, seats_available FROM events WHERE id = ?",
                (event["id"],),
            ).fetchone()
            self.assertEqual(tuple(seats), (8, 8))
        finally:
            connection.close()

    def test_delete_preserves_existing_booking_record(self) -> None:
        event = self.create_event()
        connection = connect(self.database_path)
        try:
            connection.execute(
                """
                INSERT INTO bookings (
                    id, user_id, event_id, tickets, unit_price_paise,
                    total_price_paise, booked_at, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "booking-1", "user-1", event["id"], 1, 120000, 120000,
                    "2030-01-01T00:00:00+00:00", "confirmed",
                ),
            )
        finally:
            connection.close()
        deleted = self.client.delete(
            f"/api/events/{event['id']}", headers=self.headers("admin")
        )
        self.assertEqual(deleted.status_code, 200, deleted.text)
        connection = connect(self.database_path)
        try:
            self.assertIsNotNone(
                connection.execute(
                    "SELECT deleted_at FROM events WHERE id = ?", (event["id"],)
                ).fetchone()["deleted_at"]
            )
            self.assertEqual(
                connection.execute(
                    "SELECT event_id FROM bookings WHERE id = 'booking-1'"
                ).fetchone()["event_id"],
                event["id"],
            )
        finally:
            connection.close()

    def test_search_combines_name_venue_category_date_and_price(self) -> None:
        selected = self.create_event()
        self.create_event(
            "CONFERENCE-1", name="Tech Forum", venue="Delhi Expo",
            category="conference", starts_at="2030-01-10T12:00:00+00:00",
            price_paise=45000,
        )
        self.create_event(
            "CONCERT-2", name="Indie Day", venue="Pune Garden",
            starts_at="2030-03-02T18:00:00+00:00", price_paise=80000,
        )
        response = self.client.get(
            "/api/events/search",
            params={
                "name": "indie",
                "venue": "pune",
                "category": "concert",
                "date_from": "2030-01-01T00:00:00+00:00",
                "date_to": "2030-02-01T00:00:00+00:00",
                "min_price": 100000,
                "max_price": 130000,
            },
            headers=self.headers("user"),
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([item["id"] for item in response.json()], [selected["id"]])

    def test_create_rejects_invalid_price_and_seats(self) -> None:
        for change in ({"price_paise": -1}, {"seats_available": -1}):
            response = self.client.post(
                "/api/events",
                json=self.event_body(**change),
                headers=self.headers("admin"),
            )
            self.assertEqual(response.status_code, 422, response.text)


if __name__ == "__main__":
    unittest.main()
