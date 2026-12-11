# Design decisions

## Stack

The API uses Python and FastAPI, with SQLite stored in a local file. The frontend will use React and Tailwind. A file-backed database makes the booking and cancellation tests exercise real transaction behavior.
The backend dependencies are recorded in server/uv.lock for repeatable local setup.

## Data and time

- Event codes are normalized to uppercase and are unique in the database.
- Timestamps are stored as UTC ISO 8601 strings with a consistent format.
- Prices are stored as integer paise. Each booking saves the unit price and total paid, so later event price changes do not rewrite purchase history.
- Events store total seats and currently available seats separately.
- Deleted events are hidden from discovery, but remain in the database so bookings can still be shown and cancelled when eligible.
- Public registration creates regular users only. The first admin is created through a local command that asks for a password.
- JWT signing requires a stable secret of at least 32 characters supplied through configuration; the app does not generate a replacement secret at startup.

## Booking and cancellation

Each booking takes a SQLite write transaction before reading inventory. It rejects a missing or deleted event, an event that has started, an invalid ticket count, or insufficient seats. The seat decrease and booking insert commit together.

Cancellation also uses a write transaction. It checks ownership and the event start time, changes a confirmed booking to cancelled, and returns its seats exactly once. Tests start competing requests together for the final seat and for the same cancellation.

## API choices

- Free events are allowed; prices must be zero or greater.
- Event listing and search require authentication, following the brief's protected events section.
- Search date and price bounds are inclusive.
- Missing resources return 404, invalid request bodies return 422, forbidden actions return 403, and booking state conflicts return 409.
- Admins may update event details after bookings exist. A booking keeps its original price. Cancellation eligibility follows the event's current start time.

## Current limitations

The frontend is still to be built. SQLite is appropriate for this local assessment and has a single-writer model; a production deployment with higher write traffic would need a database and operational design suited to that load.
