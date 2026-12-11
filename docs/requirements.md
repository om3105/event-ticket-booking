# Implementation checklist

I use this checklist to track the requirements in the assessment brief.

## Backend

- [x] POST /api/auth/register
- [x] POST /api/auth/login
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

## Frontend

- [ ] Register and log in
- [ ] Upcoming event homepage
- [ ] Search and filters
- [ ] Ticket quantity selector and booking action
- [ ] Disable booking when sold out or started
- [ ] My Bookings and eligible cancellation
- [ ] Admin create, edit, delete, and add seats
- [ ] Responsive layout, loading, empty, and error states

## Submission

- [x] Fresh repository with first commit after assessment receipt
- [x] Tests-first commit history, especially for backend rules
- [x] Public repository URL or verified Git bundle
- [ ] README with setup, screenshots, test report, and My AI Usage
- [ ] Complete AI conversations in prompts/ or complete public share links
- [x] AI co-author trailer on every AI-assisted commit
- [ ] Form details, three written answers, and resume upload
- [ ] Accessible links checked before deadline
