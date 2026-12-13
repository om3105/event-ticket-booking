"""FastAPI application and local configuration."""

from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI

from app import admission, auth, booking_routes, events
from app.database import initialize_database


def create_app(
    database_path: str | Path | None = None,
    jwt_secret: str | None = None,
) -> FastAPI:
    selected_database = Path(
        database_path or os.environ.get("DATABASE_PATH", "tickets.db")
    )
    selected_secret = jwt_secret if jwt_secret is not None else os.environ.get("JWT_SECRET")
    if selected_secret and len(selected_secret) < 32:
        raise ValueError("JWT secret must have at least 32 characters")

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        if not application.state.jwt_secret:
            raise RuntimeError(
                "JWT_SECRET must be set to a stable value of at least 32 characters"
            )
        initialize_database(application.state.database_path)
        yield

    application = FastAPI(title="Event Ticket Booking API", lifespan=lifespan)
    application.state.database_path = selected_database
    application.state.jwt_secret = selected_secret
    application.include_router(auth.router)
    application.include_router(events.router)
    application.include_router(events.admin_router)
    application.include_router(booking_routes.event_booking_router)
    application.include_router(booking_routes.booking_router)
    application.include_router(booking_routes.hold_router)
    application.include_router(admission.router)

    @application.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return application


app = create_app()
