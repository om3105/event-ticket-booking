"""Application configuration checks."""

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def test_server_requires_a_stable_jwt_secret(monkeypatch, tmp_path):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    application = create_app(database_path=tmp_path / "tickets.db")

    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        with TestClient(application):
            pass


def test_short_jwt_secret_is_rejected(tmp_path):
    with pytest.raises(ValueError, match="at least 32"):
        create_app(database_path=tmp_path / "tickets.db", jwt_secret="too-short")


def test_configured_secret_allows_startup(tmp_path):
    application = create_app(
        database_path=tmp_path / "tickets.db",
        jwt_secret="test-secret-with-at-least-thirty-two-bytes",
    )
    with TestClient(application) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
