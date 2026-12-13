"""Serve an isolated database for local browser tests."""

from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from app.main import create_app
from app.seed_admin import create_admin
from app.seed_events import seed_events


with TemporaryDirectory() as directory:
    database = Path(directory) / "e2e.db"
    seed_events(database)
    create_admin(database, email="admin@example.test", password="Browser-test-only")
    uvicorn.run(create_app(database), host="127.0.0.1", port=8011, log_level="warning")
