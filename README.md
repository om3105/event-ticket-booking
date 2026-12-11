# Event Ticket Booking System

A full-stack event ticket booking project built for the Incubyte Software Craftsperson Apprenticeship assessment. The backend is implemented and tested. The React frontend is the next phase.

Public repository: [om3105/event-ticket-booking](https://github.com/om3105/event-ticket-booking).

## What works

- Registration and login with hashed passwords and JWT bearer tokens
- Admin-only event creation, updates, deletion, and seat additions
- Upcoming event listing and search by name, venue, category, date, and price
- Ticket booking with a saved price snapshot and transaction-safe seat changes
- Private booking history and owner-only cancellation before an event starts
- Soft deletion of events, preserving existing booking history

The backend uses Python, FastAPI, and a file-backed SQLite database. The UI will use React and Tailwind.

## Backend setup

Install Python 3.11 or newer and uv. Then, from the server directory:

    cd server
    uv sync --locked
    cp .env.example .env

Generate a secret:

    python3 -c 'import secrets; print(secrets.token_hex(32))'

Paste the generated value after JWT_SECRET= in server/.env. The file is ignored by Git. The default database path in the example is server/tickets.db.
The server requires a stable secret of at least 32 characters and will not start without it.

Start the API:

    uv run uvicorn app.main:app --reload --env-file .env

Open http://127.0.0.1:8000/docs for the interactive API documentation. The health endpoint is at http://127.0.0.1:8000/health.

To create the first admin account, run this from server. The command prompts for a password:

    uv run python -m app.seed_admin --database tickets.db --email admin@example.com

Public registration always creates a regular user. Use the admin account to create an upcoming event before testing bookings.

## Tests

Run the full backend suite from server:

    uv run pytest -q

The current local result is 50 passed, with one upstream Starlette/httpx deprecation warning. The tests cover authentication, admin access, event search and management, booking validation, price history, concurrent last-seat booking, owner-only cancellation, and concurrent double cancellation.

## API

| Method | Path | Access |
| --- | --- | --- |
| POST | /api/auth/register | Public |
| POST | /api/auth/login | Public |
| GET | /api/events | Signed-in user |
| GET | /api/events/search | Signed-in user |
| POST | /api/events | Admin |
| PUT | /api/events/{id} | Admin |
| DELETE | /api/events/{id} | Admin |
| POST | /api/events/{id}/add-seats | Admin |
| POST | /api/events/{id}/book | Signed-in user |
| GET | /api/bookings/me | Signed-in user |
| POST | /api/bookings/{id}/cancel | Booking owner |

Prices are integer paise. Event times are stored in UTC. Booking and cancellation use SQLite write transactions so seat changes and booking records commit together.

## Remaining work

- Build and test the responsive React and Tailwind frontend.
- Add application screenshots and frontend setup instructions.
- Review the completed app from a fresh checkout.
- Add the complete AI conversation history or complete public share links in prompts/.

## My AI Usage

I used ChatGPT to plan the work and generate the initial scaffold. It also helped write, test, and review the day-2 backend, including authentication, event management, booking, cancellation, and the admin setup command. ChatGPT made the AI-coauthored backend commits and pushed them after I completed GitHub sign-in. I will review the implementation, record any changes I make, and update this section with my own reflection before submission. The complete AI conversation history or complete public share links still need to be added to prompts/.
