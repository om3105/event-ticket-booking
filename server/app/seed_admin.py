"""Create the first admin account without exposing public role selection."""

import argparse
from datetime import datetime, timezone
from getpass import getpass
from pathlib import Path
import sqlite3
from uuid import uuid4

from app.auth import _normalize_email, password_hash
from app.database import connect, initialize_database


def create_admin(
    database_path: str | Path,
    *,
    email: str,
    password: str,
) -> str:
    normalized_email = _normalize_email(email)
    if len(password) < 8:
        raise ValueError("Password must have at least 8 characters")
    if len(password) > 128:
        raise ValueError("Password must have at most 128 characters")

    path = Path(database_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    initialize_database(path)
    connection = connect(path)
    admin_id = str(uuid4())
    try:
        connection.execute(
            """
            INSERT INTO users (id, email, password_hash, role, created_at)
            VALUES (?, ?, ?, 'admin', ?)
            """,
            (
                admin_id,
                normalized_email,
                password_hash.hash(password),
                datetime.now(timezone.utc).isoformat(timespec="seconds"),
            ),
        )
    except sqlite3.IntegrityError as exc:
        if "users.email" in str(exc):
            raise ValueError("Email is already registered") from exc
        raise
    finally:
        connection.close()
    return admin_id


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create an admin account")
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--email", required=True)
    args = parser.parse_args(argv)
    password = getpass("Admin password: ")
    try:
        admin_id = create_admin(
            args.database,
            email=args.email,
            password=password,
        )
    except ValueError as exc:
        parser.exit(2, f"Error: {exc}\n")
    print(f"Admin account created: {admin_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
