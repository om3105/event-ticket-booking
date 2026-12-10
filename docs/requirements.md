# Implementation checklist

I use this checklist to track the requirements in the assessment brief.

## Backend

- [ ] POST /api/auth/register
- [ ] POST /api/auth/login
- [ ] Token authentication and protected endpoints
- [ ] POST /api/events (admin)
- [ ] GET /api/events (upcoming)
- [ ] GET /api/events/search (name, venue, category, date, price)
- [ ] PUT /api/events/:id (admin)
- [ ] DELETE /api/events/:id (admin)
- [ ] POST /api/events/:id/book
- [ ] POST /api/events/:id/add-seats (admin)
- [ ] GET /api/bookings/me
- [ ] POST /api/bookings/:id/cancel

## Rules

- [ ] Unique event code on create and update
- [ ] Ticket quantity is a whole number of at least one
- [ ] Invalid booking leaves seats unchanged
- [ ] Booking cannot exceed available seats
- [ ] Past event cannot be booked
- [ ] Booking records user, event, quantity, price snapshot, time, status
- [ ] Only booking owner can cancel before event starts
- [ ] Cancellation restores seats exactly once
- [ ] Concurrent bookings cannot oversell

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

- [ ] Fresh repository with first commit after assessment receipt
- [ ] Tests-first commit history, especially for backend rules
- [ ] Public repository URL or verified Git bundle
- [ ] README with setup, screenshots, test report, and My AI Usage
- [ ] Complete AI conversations in prompts/ or complete public share links
- [ ] AI co-author trailer on every AI-assisted commit
- [ ] Form details, three written answers, and resume upload
- [ ] Accessible links checked before deadline
