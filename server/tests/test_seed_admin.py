"""First-admin setup behavior."""

import sqlite3

import pytest
from pwdlib import PasswordHash

from app.database import initialize_database


def test_create_admin_stores_hash_without_exposing_password(tmp_path):
    from app.seed_admin import create_admin

    database_path = tmp_path / "tickets.db"
    initialize_database(database_path)

    admin_id = create_admin(
        database_path,
        email="  ADMIN@example.com ",
        password="StrongPass123!",
    )

    with sqlite3.connect(database_path) as connection:
        saved = connection.execute(
            "SELECT email, password_hash, role FROM users WHERE id = ?",
            (admin_id,),
        ).fetchone()
    assert saved[0] == "admin@example.com"
    assert saved[1] != "StrongPass123!"
    assert PasswordHash.recommended().verify("StrongPass123!", saved[1])
    assert saved[2] == "admin"


def test_create_admin_rejects_duplicate_email(tmp_path):
    from app.seed_admin import create_admin

    database_path = tmp_path / "tickets.db"
    initialize_database(database_path)
    create_admin(
        database_path,
        email="admin@example.com",
        password="StrongPass123!",
    )

    with pytest.raises(ValueError, match="already registered"):
        create_admin(
            database_path,
            email="ADMIN@example.com",
            password="StrongPass123!",
        )


def test_create_admin_rejects_short_password(tmp_path):
    from app.seed_admin import create_admin

    database_path = tmp_path / "tickets.db"
    initialize_database(database_path)

    with pytest.raises(ValueError, match="at least 8"):
        create_admin(database_path, email="admin@example.com", password="short")
