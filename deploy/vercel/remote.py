"""Adapt the Turso libSQL client to the small SQLite interface used by Frontrow."""

from contextlib import closing
import os
import sqlite3
from threading import Lock

import libsql

_writer = Lock()


class Rows:
    def __init__(self, cursor):
        self.cursor = cursor
        self.rowcount = cursor.rowcount

    def _record(self, row):
        if row is None:
            return None
        return dict(zip((column[0] for column in self.cursor.description), row, strict=True))

    def fetchone(self):
        return self._record(self.cursor.fetchone())

    def fetchall(self):
        return [self._record(row) for row in self.cursor.fetchall()]


class TursoConnection:
    def __init__(self):
        self.writing = False
        self.client = libsql.connect(
            os.environ["TURSO_DATABASE_URL"],
            auth_token=os.environ["TURSO_AUTH_TOKEN"],
            isolation_level=None,
            _check_same_thread=False,
        )

    def execute(self, statement, params=()):
        begin = statement.strip().upper() == "BEGIN IMMEDIATE"
        if begin:
            _writer.acquire()
            self.writing = True
        try:
            return Rows(self.client.execute(statement, tuple(params)))
        except (libsql.Error, ValueError) as exc:
            if begin:
                self._release()
            if "constraint failed" in str(exc).lower():
                raise sqlite3.IntegrityError(str(exc)) from exc
            raise

    def _release(self):
        if self.writing:
            self.writing = False
            _writer.release()

    def commit(self):
        self.client.commit()
        self._release()

    def rollback(self):
        try:
            if self.client.in_transaction:
                self.client.rollback()
        finally:
            self._release()

    def close(self):
        try:
            self.client.close()
        finally:
            self._release()


def connection():
    with closing(TursoConnection()) as client:
        yield client
