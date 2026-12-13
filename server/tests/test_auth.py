"""Authentication API behavior."""

import sqlite3

import jwt
import pytest
from fastapi.testclient import TestClient

from app import main
from app.database import initialize_database


TEST_SECRET = "test-secret-with-at-least-thirty-two-bytes"


@pytest.fixture
def client(tmp_path):
    database_path = tmp_path / "auth.db"
    initialize_database(database_path)
    factory = getattr(main, "create_app", None)
    if factory is None:
        application = main.app
        application.state.database_path = database_path
        application.state.jwt_secret = TEST_SECRET
    else:
        application = factory(database_path=database_path, jwt_secret=TEST_SECRET)

    with TestClient(application) as test_client:
        yield test_client, database_path


def register(client, *, email="user@example.com", password="StrongPass123!"):
    test_client, _ = client
    return test_client.post(
        "/api/auth/register",
        json={"email": email, "password": password},
    )


def test_register_creates_regular_user_with_hashed_password(client):
    response = register(client, email="  USER@example.com  ")

    assert response.status_code == 201
    user = response.json()
    assert user["email"] == "user@example.com"
    assert user["role"] == "user"
    assert user["id"]
    assert "password" not in user
    assert "password_hash" not in user

    _, database_path = client
    with sqlite3.connect(database_path) as connection:
        saved = connection.execute(
            "SELECT email, password_hash, role FROM users WHERE id = ?",
            (user["id"],),
        ).fetchone()
    assert saved[0] == "user@example.com"
    assert saved[1] != "StrongPass123!"
    assert saved[2] == "user"


def test_duplicate_email_is_rejected_case_insensitively(client):
    assert register(client).status_code == 201

    response = register(client, email="USER@EXAMPLE.COM")

    assert response.status_code == 409
    assert "email" in response.json()["detail"].lower()
    _, database_path = client
    with sqlite3.connect(database_path) as connection:
        count = connection.execute("SELECT count(*) FROM users").fetchone()[0]
    assert count == 1


def test_login_returns_signed_token_for_registered_user(client):
    registered = register(client).json()
    test_client, _ = client

    response = test_client.post(
        "/api/auth/login",
        json={"email": "USER@example.com", "password": "StrongPass123!"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["token_type"] == "bearer"
    assert data["access_token"]
    claims = jwt.decode(data["access_token"], TEST_SECRET, algorithms=["HS256"])
    assert claims["sub"] == registered["id"]
    assert "exp" in claims


def test_me_returns_current_database_role_and_rejects_removed_account(client):
    test_client, database_path = client
    user = register(client).json()
    token = test_client.post(
        "/api/auth/login",
        json={"email": user["email"], "password": "StrongPass123!"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    response = test_client.get("/api/auth/me", headers=headers)
    assert response.status_code == 200
    assert response.json() == {"id": user["id"], "email": user["email"], "role": "user"}

    with sqlite3.connect(database_path) as connection:
        connection.execute("UPDATE users SET role = 'admin' WHERE id = ?", (user["id"],))
    assert test_client.get("/api/auth/me", headers=headers).json()["role"] == "admin"

    with sqlite3.connect(database_path) as connection:
        connection.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    assert test_client.get("/api/auth/me", headers=headers).status_code == 401


def test_me_rejects_missing_invalid_and_expired_tokens(client):
    test_client, _ = client
    user = register(client).json()
    expired = jwt.encode({"sub": user["id"], "exp": 0}, TEST_SECRET, algorithm="HS256")

    for headers in (
        {},
        {"Authorization": "Bearer invalid"},
        {"Authorization": f"Bearer {expired}"},
    ):
        response = test_client.get("/api/auth/me", headers=headers)
        assert response.status_code == 401
        assert response.headers["WWW-Authenticate"] == "Bearer"


@pytest.mark.parametrize(
    "email,password",
    [
        ("user@example.com", "wrong-password"),
        ("missing@example.com", "StrongPass123!"),
    ],
)
def test_login_uses_same_error_for_wrong_or_unknown_credentials(
    client, email, password
):
    assert register(client).status_code == 201
    test_client, _ = client

    response = test_client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid email or password"


@pytest.mark.parametrize(
    "payload",
    [
        {"email": "not-an-email", "password": "StrongPass123!"},
        {"email": "user@example.com", "password": "short"},
        {"email": "user@example.com", "password": "StrongPass123!", "role": "admin"},
    ],
)
def test_register_rejects_invalid_input_and_self_assigned_role(client, payload):
    test_client, _ = client

    response = test_client.post("/api/auth/register", json=payload)

    assert response.status_code == 422
