# Event Ticket Booking System

This is my work-in-progress implementation of the Incubyte event ticket
booking kata.

## Progress

The database schema, API entry point, and first booking test are in place.
The booking service and required API routes are still to be implemented.
I track the remaining work in docs/requirements.md.

## Backend setup

From the server directory, install dependencies:

    uv sync

Start the API:

    uv run uvicorn app.main:app --reload

Run tests:

    uv run pytest

The booking test currently fails because the transaction has not been
implemented. It can also be run without installing dependencies:

    python3 -m unittest discover -s tests -v

The API health endpoint is at /health. Database initialization is available
through app.database.initialize_database. The API does not use the database
yet.

## Next steps

1. Finalize the choices in docs/decisions.md.
2. Add booking edge-case tests before implementing app.booking.book_tickets.
3. Implement authentication, events, booking, and cancellation through the
   required API paths.
4. Build the React frontend and document how to run it.
5. Add screenshots and a test report from the completed application.

## My AI Usage

I used ChatGPT Codex to break down the requirements and prepare the initial project scaffold, a draft database schema, and the first failing booking test. I will
review and revise that foundation as I implement the booking rules, the API,
and the React application. I will run the tests and make the Git commits
myself. As the project develops, I will record specific ways AI helped me
review decisions or debug problems, along with what I changed after checking
its suggestions. I will keep the complete AI conversation history in
prompts/ or provide complete public share links.
