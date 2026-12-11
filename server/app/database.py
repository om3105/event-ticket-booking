"""SQLite connection and schema setup.

Each request should open its own connection and close it after use.
Transactions for booking and cancellation belong in their service functions.
"""

from pathlib import Path
import sqlite3

from fastapi import Request


SCHEMA_PATH = Path(__file__).with_name("schema.sql")


def connect(database_path: str | Path) -> sqlite3.Connection:
    connection = sqlite3.connect(
        database_path,
        timeout=5.0,
        isolation_level=None,
        check_same_thread=False,
    )
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 5000")
    return connection


def initialize_database(database_path: str | Path) -> None:
    Path(database_path).parent.mkdir(parents=True, exist_ok=True)
    connection = connect(database_path)
    try:
        connection.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    finally:
        connection.close()


def get_connection(request: Request):
    connection = connect(request.app.state.database_path)
    try:
        yield connection
    finally:
        connection.close()
