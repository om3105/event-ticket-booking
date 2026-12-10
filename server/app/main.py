"""FastAPI application."""

from fastapi import FastAPI


app = FastAPI(title="Event Ticket Booking API")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
