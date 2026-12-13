# Frontrow test report

Verified on 13 December 2026 from a fresh GitHub checkout updated to [125ff0b](https://github.com/om3105/event-ticket-booking/commit/125ff0b). The checks ran locally on macOS with Python 3.15.2, Node.js 26.13.0 and Google Chrome. Dependencies came from `uv.lock` and `package-lock.json`.

| Check | Directory | Command | Result |
| --- | --- | --- | --- |
| API and business rules | `server` | `uv run --locked pytest -q` | 55 passed |
| Frontend rules | `client` | `npm test` | 4 passed |
| Browser journeys | `client` | `PW_CHANNEL=chrome npm run test:e2e` | 8 passed |
| Production build | `client` | `npm run build` | Passed |

The backend suite also reported five passing subtests and one Starlette warning about the deprecated use of `httpx` in its test client. The warning did not affect the results.

## What the tests check

- [Backend](../server/tests) checks registration, authentication, admin permissions, event search and updates, unique codes, price snapshots, invalid quantities and cancellation rules. Concurrent requests compete for the last seat or attempt to cancel the same booking. The assertions check the final inventory as well as the responses.
- [Frontend rules](../client/tests/format.test.js) check the event start boundary, sold-out state, cancellation eligibility, conversion between rupees and paise, and inclusive local dates.
- [Playwright](../client/e2e/booking.spec.js) exercises the React app against FastAPI with a temporary SQLite file. Test accounts and events are separate from the local development database.

## Browser scenarios

| Scenario | Observed result |
| --- | --- |
| Customer journey | Registered, searched, booked two tickets, reloaded, cancelled and signed out. |
| Mobile discovery | At 390 pixels wide, filtered for free events in Pune, recovered from an empty search and checked for horizontal page overflow. |
| Event management | Created an event, changed its name, added three seats and deleted the listing. |
| Price changed | An admin changed the price from ₹499 to ₹650 during checkout. The new amount required a second confirmation. |
| Lost booking reply | Dropped the response after a successful reservation. The user could check the single booking in their history. |
| Failed availability lookup | Simulated a conflict and a failed refresh. Retrying the lookup reopened confirmation without submitting a booking. |
| Interrupted edit | A failed background request preserved the text in the admin form. A subsequent refresh succeeded. |
| Lost seat update reply | Dropped the response after adding five seats. The admin could check that the new capacity was 75. |

The browser suite uses one Chrome worker and the Asia/Kolkata time zone. Mobile checks use a resized viewport. Physical devices, other browser engines and production load were outside this run.

See the [setup instructions](../README.md#run-locally) to repeat the checks.
