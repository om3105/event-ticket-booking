# Design decisions

## A local app with two processes

React and Tailwind CSS render the interface. Vite forwards requests under `/api` to FastAPI during development and preview. SQLite keeps local setup small and lets tests use separate connections against the same database file. The Python and JavaScript lockfiles pin the dependencies.

The [hosted demo](../deploy/vercel/README.md) serves the built client and FastAPI under one origin. The deployment imports the same routers as the local app. A small adapter runs their SQL on Turso. The deployment setup script creates missing tables and fills in missing sample data before a release.

## Accounts

Registration always creates a regular user. The local setup command prompts privately for an admin password. A deployment owner provisions hosted admins separately. Passwords are hashed with Argon2. The API requires a stable signing secret of at least 32 characters.

The browser keeps a one-hour bearer token in `sessionStorage` and calls `GET /api/auth/me` after a reload. The response determines which navigation links appear. FastAPI independently checks the caller's identity and role on protected routes.

## Time and money

- The API stores UTC timestamps with second precision. The UI uses the browser's time zone and includes the entire last day of a date filter. Both date fields accept years 0001 to 9999. Invalid dates stay in the form so the buyer can correct them without clearing other filters.
- Prices are integer paise. The UI displays rupees, including fractional prices. A zero price means the event is free.
- Each booking stores the unit price and total at confirmation. Later edits to the event price leave those amounts intact.
- The browser sends the price it displayed as `expected_unit_price_paise`. The server compares it with the stored price inside the booking transaction. A mismatch returns HTTP 409 without reserving any seats. The buyer sees the updated total before confirming again. API clients that omit the optional field book at the current price.

## Inventory and history

Each booking starts with `BEGIN IMMEDIATE` before reading inventory. SQLite serializes competing writers, so a second buyer sees the updated seat count after the first commits. The inventory reduction and the booking insert succeed or roll back together.

Cancellation checks the booking owner, status and current event start time in a write transaction. Only a confirmed booking for a future event that has not been checked in can release seats. Concurrent cancellation attempts return the seats once.

Event codes are unique and normalized to uppercase. Deleting an event hides it from discovery and leaves the record available for booking history and eligible cancellations. Admin edits send only changed fields. If two admins edit the same field, the last successful write wins.

## Numbered seats and holds

The full-screen plan shows all price sections together. A full row has ten seats with two aisles, leaving four seats in the centre and three on each side. A shorter final row stays together. The map and the seat finder use the same aisle positions. Each booking covers one price section. Tapping a seat in another section starts a new selection and updates the price. Standard uses the base price, Gold adds 25% and VIP adds 50%, rounded to the nearest paisa. The first increase in capacity records the existing layout size so additional rows keep the original prices stable. The map supports 2,000 seats and up to ten in one numbered booking. General admission uses a quantity.

A hold expires at the earlier of the start time and five minutes after selection. The list, search and checkout subtract open holds from stored inventory. Each query ignores expired holds, even if no cleanup job runs. The server returns the delay to the next release so the browser can refresh. Closing checkout releases the hold. Reloading the page lets the same account resume.

If an organiser changes the venue or start time, the update releases that event’s unconfirmed holds in the same transaction. An old confirmation can no longer reserve a ticket. The seat plan and the hold each return the current venue and start time, so the buyer can review the updated details. Edits to other programme fields leave the holds in place.

A confirmed hold points to its booking. Retrying the same confirmation returns the stored receipt. Simulated payment failures never submit a booking. The original quantity-only API remains available and respects other buyers’ holds.

## Admission

The QR contains a booking prefix and a signed code. The API checks ownership before issuing a pass. A staff member can confirm a scan or enter the code. A transaction and a unique booking ID prevent concurrent check-ins from admitting the same party twice. Removed events, cancelled tickets, used passes and ended shows fail validation. The demo allows early check-in so the whole flow can be exercised with future sample events.

## Client recovery

Search cancels obsolete requests as the query changes. Failed background refreshes keep the last list and any open edit form visible with a retry action. The browser rechecks availability when a booking conflicts with a newer price or seat count.

A slow confirmation can hide a completed purchase. After ten seconds without a reply, checkout offers **Check booking**. This action sends the same hold ID and returns the original receipt if the transaction has already committed. A lost capacity update prompts the organiser to check inventory before adding seats again.

## Limits

SQLite permits one writer at a time. The [concurrency tests](test-report.md) cover competing requests on a local database. A high-volume deployment would need load testing. This project records reservations and prices without processing payments. The hold ID makes the web checkout repeatable. Quantity-only bookings without a hold ID and admin capacity increases have no retry key. Check history or inventory before repeating either operation.
