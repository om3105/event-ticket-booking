# Implementation checklist

The [test report](test-report.md) covers the API, booking rules and browser journeys. The [design notes](decisions.md) explain how inventory changes during a hold, payment retry or cancellation.

## Backend

- [x] POST /api/auth/register
- [x] POST /api/auth/login
- [x] GET /api/auth/me for session recovery
- [x] Token authentication and protected endpoints
- [x] POST /api/events (admin)
- [x] GET /api/events (upcoming)
- [x] GET /api/events/search (name, venue, category, date, price)
- [x] PUT /api/events/:id (admin)
- [x] DELETE /api/events/:id (admin)
- [x] POST /api/events/:id/book
- [x] POST /api/events/:id/add-seats (admin)
- [x] GET /api/bookings/me
- [x] POST /api/bookings/:id/cancel

## Rules

- [x] Unique event code on create and update
- [x] Ticket quantity is a whole number of at least one
- [x] Invalid booking leaves seats unchanged
- [x] Booking cannot exceed available seats
- [x] Past event cannot be booked
- [x] Booking records user, event, quantity, price snapshot, time, status
- [x] Only booking owner can cancel before event starts
- [x] Cancellation restores seats exactly once
- [x] Concurrent bookings cannot oversell
- [x] Checkout detects a changed ticket price before reserving seats

## Frontend

- [x] Register, sign in, reload and sign out
- [x] Upcoming event homepage
- [x] Search by name and filter by category, venue, dates and price
- [x] Ticket quantity selector, total and booking confirmation
- [x] Disable booking when sold out or started
- [x] My bookings and eligible cancellation
- [x] Admin create, edit, delete, and add seats
- [x] Responsive layout, loading, empty, and error states
- [x] Check bookings and seat counts after a lost confirmation

## Additional demo features

- [x] Detailed event pages, directions, related shows, saved events and theme preference
- [x] Ticket sections, numbered seat map, adjacent suggestions and general admission
- [x] Five-minute holds, simulated payment, price revalidation and retry protection
- [x] QR ticket, PDF download, calendar export and one-time admin check-in
- [x] Organiser sales, occupancy, cancellations and attendance by event
- [x] [Hosted demo](https://frontrow-events-om3105.vercel.app/) and [deployment setup](../deploy/vercel/README.md)

## Submission

- [x] Fresh repository with first commit after assessment receipt
- [x] Tests-first commit history, especially for backend rules
- [x] Public repository URL or verified Git bundle
- [x] [README](../README.md) with setup, screenshots, test report and My AI Usage
- [x] [Build and tests](test-report.md) verified from a fresh checkout
- [x] Document AI assistance and the venue-change regression in [My AI Usage](../README.md#my-ai-usage)
- [ ] Include complete AI conversations or full public share links. The [current file](../prompts/00-frontrow.md) is a personal excerpt.
- [x] AI co-author trailer on every AI-assisted commit
- [x] Public GitHub repository and live demo links checked without sign-in
