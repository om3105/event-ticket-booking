# Design decisions

## A local app with two processes

React and Tailwind CSS render the interface. Vite forwards requests under `/api` to FastAPI during development and preview. SQLite keeps local setup small and lets tests use separate connections against the same database file. The Python and JavaScript lockfiles pin the dependencies.

## Accounts

Registration always creates a regular user. Creating an admin requires the local setup command and an interactive password prompt. Passwords are hashed with Argon2. The API requires a stable signing secret of at least 32 characters.

The browser keeps a one-hour bearer token in `sessionStorage` and calls `GET /api/auth/me` after a reload. The response determines which navigation links appear. FastAPI independently checks the caller's identity and role on protected routes.

## Time and money

- The API stores UTC timestamps with second precision. The UI uses the browser's time zone and includes the entire last day of a date filter.
- Prices are integer paise. The UI displays rupees, including fractional prices. A zero price means the event is free.
- Each booking stores the unit price and total at confirmation. Later edits to the event price leave those amounts intact.
- The browser sends the price it displayed as `expected_unit_price_paise`. The server compares it with the stored price inside the booking transaction. A mismatch returns HTTP 409 without reserving any seats. The buyer sees the updated total before confirming again. API clients that omit the optional field book at the current price.

## Inventory and history

Each booking starts with `BEGIN IMMEDIATE` before reading inventory. SQLite serializes competing writers, so a second buyer sees the updated seat count after the first commits. The inventory reduction and the booking insert succeed or roll back together.

Cancellation checks the booking owner, status and current event start time in a write transaction. Only a confirmed booking for a future event can release seats. Concurrent cancellation attempts return the seats once.

Event codes are unique and normalized to uppercase. Deleting an event hides it from discovery and leaves the record available for booking history and eligible cancellations. Admin edits send only changed fields. If two admins edit the same field, the last successful write wins.

## Client recovery

Search cancels obsolete requests as the query changes. Failed background refreshes keep the last list and any open edit form visible with a retry action. The browser rechecks availability when a booking conflicts with a newer price or seat count.

If a booking or seat update loses its response, the server may already have saved it. The UI directs the user to check booking history or inventory before repeating the action.

## Limits

SQLite permits one writer at a time. The [concurrency tests](test-report.md) cover competing requests on a local database. A high-volume deployment would need load testing. This project records reservations and prices without processing payments. It has no server-side idempotency key for repeated requests after a lost response.
