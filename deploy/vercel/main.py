"""Vercel entrypoint. Static assets in public/ are served by the CDN."""

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse

from app import admission, auth, booking_routes, events
from app.database import get_connection
from remote import connection

app = FastAPI(title="Frontrow", docs_url=None, redoc_url=None, openapi_url=None)
app.state.jwt_secret = os.environ["JWT_SECRET"]
if len(app.state.jwt_secret) < 32:
    raise RuntimeError("JWT_SECRET must have at least 32 characters")
app.dependency_overrides[get_connection] = connection
app.include_router(auth.router)
app.include_router(events.router)
app.include_router(events.admin_router)
app.include_router(booking_routes.event_booking_router)
app.include_router(booking_routes.booking_router)
app.include_router(booking_routes.hold_router)
app.include_router(admission.router)


@app.get("/")
def home():
    return FileResponse(Path(__file__).with_name("index.html"))


@app.get("/health")
def health():
    return {"status": "ok"}
