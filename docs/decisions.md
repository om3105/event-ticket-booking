# Design decisions

These are the starting choices for my implementation. I will update them as
I test the booking rules and connect the frontend to the API.

## Stack

- I plan to use Python and FastAPI for the REST API because I have used them
  in previous projects.
- I plan to use a persistent SQLite database with Python's sqlite3 module
  so I can control transaction boundaries explicitly.
- I plan to use React and Tailwind for the single-page application.

## Data and business rules

- I will store timestamps as UTC ISO 8601 values with a consistent format
  (YYYY-MM-DDTHH:MM:SS+00:00). Convert to local time only in the interface.
- I will normalize event codes to uppercase with no leading or trailing whitespace
  before storing them.
- I will store ticket prices as integer paise. Each booking will copy the
  event's price so later price changes do not alter booking history.
- I will keep total seats and available seats separately. A booking reduces only
  available seats; adding seats increases both values.
- I will soft-delete events so booking history remains available.
- Registration will create regular users only. I will provide a local setup
  command for the first admin account.

## Booking transaction

I will reject bookings with an invalid quantity, a missing or deleted event,
a past event, or insufficient seats. The seat decrement and booking insert
must commit together. Two requests for the final seat must not both succeed.
I will handle cancellation in a separate transaction that changes the
booking status and restores seats only once.

## Open questions

- Will events with a zero ticket price be allowed?
- Should date-range search use inclusive bounds?
- How should the API distinguish sold out, started, and missing events?
- What should happen when an admin changes an event after bookings exist?

I will record the answers here as I implement and test these cases.
