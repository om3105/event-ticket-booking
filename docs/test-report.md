# Frontrow test report

**121 tests passed and the production build succeeded on 13 December 2026.**

The first run used a fresh GitHub checkout at [374bdab](https://github.com/om3105/event-ticket-booking/commit/374bdabe2ac720d0a20a5ace8417212bc1806635). The checks ran locally on macOS with Python 3.15.2, Node.js 26.13.0 and Google Chrome. Dependencies came from `uv.lock` and `package-lock.json`.

A second run used a clean archive of [dc7a327](https://github.com/om3105/event-ticket-booking/commit/dc7a327ddaa6c3f919ed90117dcb6520a744617f) and the same locked dependencies. All three suites passed again. All 24 files from that build matched the existing local build byte for byte.

| Check | Directory | Command | Result |
| --- | --- | --- | --- |
| API and business rules | `server` | `uv run --locked pytest -q` | 85 passed |
| Frontend rules | `client` | `npm test` | 15 passed |
| Browser journeys | `client` | `PW_CHANNEL=chrome npm run test:e2e` | 21 passed |
| Production build | `client` | `npm run build` | Passed |

The backend tests reached 92% combined statement and branch coverage for `server/app`. To repeat the measurement from `server/`, run `uv run --locked --with coverage python -m coverage run --branch --source=app -m pytest -q` followed by `uv run --locked --with coverage python -m coverage report`.

The generated JavaScript, CSS, fonts and HTML matched the files staged for Vercel byte for byte. The backend suite also reported five passing subtests and one Starlette warning about the deprecated use of `httpx` in its test client. The warning did not affect the results.

## What the tests check

- [Backend](../server/tests) checks registration, authentication, admin permissions, event search and updates, unique codes, price snapshots, invalid quantities and cancellation rules. Concurrent requests compete for the last seat or attempt to cancel the same booking. The assertions check the final inventory as well as the responses.
- [Frontend rules](../client/tests) check the event start boundary, sold-out state, cancellation eligibility, conversion between rupees and paise, inclusive local dates, adjacent-seat suggestions, hold timing and calendar formatting.
- [Playwright](../client/e2e) exercises the React app against FastAPI with a temporary SQLite file. Test accounts and events are separate from the local development database.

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
| Mobile seat selection | Selected adjacent VIP seats A1 and A2, declined a simulated card payment and retried successfully with one hold and one booking. |
| Lost hold response | Reopened a held seat after reload. Another buyer saw it become selectable when the first buyer released it. |
| Admission and exports | Booked two free tickets, decoded the QR, checked the PDF and calendar, admitted both guests and rejected the second scan. Confirmed the organiser totals and removed the cancellation option. |
| Saved events | Reopened event details in dark mode, checked the directions link and removed the saved event on a phone-sized screen. |
| Slow confirmation | Withheld a successful server reply. After ten seconds the recovery button reused the original hold ID. Booking history showed one purchase. |
| [Date filters](../client/e2e/date-filters.spec.js) | Both fields rejected a five-digit year. After correcting the dates, the buyer could search with the same venue and no browser errors. |
| [Venue changed](../client/e2e/schedule.spec.js) | The original hold became invalid when an admin moved a show. The buyer reviewed the new venue before placing one booking. |
| Start time changed | An admin rescheduled the show without changing the venue or price. The seat became available again and the buyer had to review the new date and time. |
| [Payment review](../client/e2e/payment.spec.js) | Expanded the VIP ticket line to verify ₹2,248.50 per seat, ₹4,497 in total and zero additional charges. Changed methods without entering payment details and reopened the same two seats. |
| Small phone checkout | At 320×568, changed the general admission quantity to two and checked the ₹1,798 bill and buyer account. The confirm button stayed visible while scrolling. |
| [Whole venue](../client/e2e/venue.spec.js) | Displayed 180 seats, switched from Standard to VIP by tapping A1 and A2 and kept both seats after editing the hold. |
| Zoom and fit | Selected G1, zoomed and returned to the overview. Checked the first row, back row and Continue button at phone, landscape and laptop sizes. |
| Aisle boundaries | Requested five adjacent tickets. The buyer had to allow separate seats before checkout could proceed. |

The browser suite uses one Chrome worker and the Asia/Kolkata time zone. Mobile checks use a resized viewport. Physical devices, other browser engines and production load were outside this run.

## Live verification

On the current release, both date fields rejected year 10000 and accepted corrections without dropping the venue filter. A browser test supplied a stale venue and start time only in its local copy of a seat plan. The live hold returned the current details and checkout displayed the change notice. Editing released the seat and restored availability to 177. The tests that actually moved and rescheduled events ran against an isolated database.

A production browser run stalled while waiting for a booking acknowledgement. This prompted the slow-confirmation regression test above. On the [hosted checkout](https://frontrow-events-om3105.vercel.app/), a signed-in test buyer opened the event, saved and removed it, searched, held a seat, retried a simulated decline and received confirmation. The booking survived a reload. The ticket PDF and calendar downloaded successfully. Neon Nights showed 180 available seats before booking, 179 after booking and 180 after cancellation.

The full-screen release was checked on the public site in Chrome at 390×844, 1366×768, 1440×960, 667×375 and 375×812. All three sections appeared on one map. The test buyer held two VIP seats for ₹4,497, reopened the selection and released both seats. The available count returned to its starting value.

The [payment page](screenshots/review.jpg) was checked on the public site at 1440×960, 1280×720, [390×844](screenshots/review-mobile.jpg), 320×568 and 667×375. Expanding the bill showed both VIP seats. The total was ₹4,497 with zero additional charges. A simulated card decline offered a retry with the original hold. Editing released the hold and restored the available count to 177. This check stopped before placing an order.

The hosted admin account could read the sales totals for eight events. The browser also opened the create, edit, add-seats, delete and check-in forms. The automated event edits and one-time admission test used an isolated database. A signed-out request to `/api/events` returned HTTP 401.

See the [setup instructions](../README.md#run-locally) to repeat the checks.
