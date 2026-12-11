"""FastAPI application and local configuration."""

from contextlib import asynccontextmanager
import os
from pathlib import Path
import secrets

from fastapi import FastAPI

from app import auth, booking_routes, events
from app.database import initialize_database


def create_app(
    database_path: str | Path | None = None,
    jwt_secret: str | None = None,
) -> FastAPI:
    selected_database = Path(
        database_path or os.environ.get("DATABASE_PATH", "tickets.db")
    )
    selected_secret = jwt_secret or os.environ.get("JWT_SECRET")
    if selected_secret is None:
        selected_secret = secrets.token_urlsafe(32)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        initialize_database(application.state.database_path)
        yield

    application = FastAPI(title="Event Ticket Booking API", lifespan=lifespan)
    application.state.database_path = selected_database
    application.state.jwt_secret = selected_secret
    application.include_router(auth.router)
    application.include_router(events.router)
    application.include_router(booking_routes.event_booking_router)
    application.include_router(booking_routes.booking_router)

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return application


app = create_app()
