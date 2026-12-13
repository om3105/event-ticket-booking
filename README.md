# Frontrow — Event Ticket Booking System

Frontrow is an event booking app for the Incubyte Software Craftsperson Apprenticeship. Buyers can choose seats, hold them for up to five minutes and download a QR ticket. Organisers can change a show, manage capacity and check people in.

[Try Frontrow](https://frontrow-events-om3105.vercel.app/) · [Local setup](#run-locally) · [Admin setup](#4-try-the-admin-view) · [121 passing tests](docs/test-report.md) · [Design decisions](docs/decisions.md) · [My AI Usage](#my-ai-usage)

The React and Tailwind client talks to a FastAPI backend. The API uses SQLite locally and Turso on Vercel. All payments are simulated.

![Frontrow discovery page showing the featured concert and eight Pune events](docs/screenshots/discover.jpg)

[Sign in](docs/screenshots/login.jpg) · [Mobile discovery](docs/screenshots/mobile.jpg) · [Event details](docs/screenshots/details.jpg) · [Seat selection](docs/screenshots/booking-mobile.jpg) · [Checkout](docs/screenshots/review.jpg) · [Mobile checkout](docs/screenshots/review-mobile.jpg) · [My bookings](docs/screenshots/tickets.jpg) · [Manage events](docs/screenshots/admin.jpg) · [Mobile editor](docs/screenshots/admin-edit.jpg)

## Try the demo

Open the [live demo](https://frontrow-events-om3105.vercel.app/), select **Create account** and use a test email and a unique password. After registration, the event list opens automatically. The programme is fictional and availability changes as people try the demo.

1. Open **Neon Nights** and select **Choose seats**. Choose two available VIP seats. **Find seats together** checks for adjacent seats in the same block.
2. Select **Continue** to hold the seats. With the sample prices, the expanded bill shows ₹2,248.50 per seat and ₹4,497 in total.
3. Choose a payment method and try **Simulate failure**. Retry with the same seats before the timer expires, then select **Confirm booking**. No payment credentials are needed.
4. Open **My bookings** to download a QR ticket or add the show to your calendar. Cancel the booking to release the seats for the next visitor.

**Clay & Coffee** uses general admission. **Design Assembly** is free and skips the payment choices. To create an event or try check-in, [set up an admin locally](#4-try-the-admin-view).

[Seat map](docs/screenshots/booking.jpg) · [Mobile details](docs/screenshots/details-mobile.jpg) · [Dark theme](docs/screenshots/dark.jpg) · [Vercel setup](deploy/vercel/README.md)

## What happens if two people want the last seat?

The API checks availability and writes the booking in one transaction. If two buyers try to book the final seat, one receives a ticket and the other sees that it is unavailable. The [last-seat test](server/tests/test_booking.py) starts both attempts together using separate database connections.

A second problem can happen after a sale. The server has saved the booking, but the buyer never receives the response. The web checkout retries with the same hold ID, so [the booking function](server/app/booking.py) returns the existing receipt. The [retry test](server/tests/test_reservations.py) checks that two simultaneous confirmations return the same booking ID and create one row.

Direct API bookings that omit a hold ID lack this retry protection. Check booking history before repeating a request.

## Run locally

Install Python 3.11 or newer, [uv](https://docs.astral.sh/uv/), Node.js 22.12 or newer and npm. Start with a fresh checkout.

```sh
git clone https://github.com/om3105/event-ticket-booking.git
cd event-ticket-booking
```

### 1. Start the API

From the repository root, create the local configuration and generate a random signing key.

```sh
cd server
uv sync --locked
cp .env.example .env
uv run python -c 'import secrets; print(secrets.token_hex(32))'
```

Paste the printed value after `JWT_SECRET=` in `server/.env`. Keep it private and reuse it on restart. The API needs at least 32 characters. Git ignores the environment file and the local database.

From the same terminal, add sample events and run the server.

```sh
uv run python -m app.seed_events --database tickets.db
uv run uvicorn app.main:app --reload --env-file .env
```

The seed command creates eight upcoming events in Pune, including free and sold-out listings. Running it again skips existing event codes. It creates no user accounts.

Check [API health](http://127.0.0.1:8000/health) or open the [interactive API docs](http://127.0.0.1:8000/docs).

### 2. Start the web app

In a second terminal at the repository root, run

```sh
cd client
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173) and select **Create account**. Enter an email and a password of at least eight characters. Vite forwards `/api` requests to the API on port 8000.

### 3. Try a booking

Search for **Clay & Coffee**. With fresh sample data, two tickets cost ₹1,798 and leave two of the four places available. Select **Continue**, confirm the booking, open **My bookings**, then cancel. Return to **Discover** to see the seats restored. The cancelled booking stays in your history.

### 4. Try the admin view

Registration creates a regular user. To create a separate admin, run the following from `server/` and choose a password at the prompt.

```sh
uv run python -m app.seed_admin --database tickets.db --email admin@example.com
```

Sign in as the admin in another browser profile and open **Manage events**. Create a show, choose numbered seats or general admission, edit the programme, add seats or remove a listing. **Ticket sales** shows sales and attendance for all events or one event at a time.

For a door check, copy the admission code from **View ticket** in the buyer’s window. Select **Check in** in the admin window and paste the code, or scan the QR with camera access. Confirm once. Scanning the same ticket again shows a warning. This ends cancellation eligibility for the booking.

Local and hosted accounts are separate. Public registration creates buyers only. Admin credentials are kept private. If you change `DATABASE_PATH`, pass the same path to both seed commands.

## Tests

The [test report](docs/test-report.md) covers 85 backend tests, 15 frontend unit tests and 21 browser tests. From `server/`, run `uv run --locked pytest -q`. From `client/`, run

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

If Google Chrome is already installed, you can use `PW_CHANNEL=chrome npm run test:e2e` instead of the last two commands on macOS or Linux. The browser tests start their own servers on ports 5174 and 8011 and use a temporary database.

## API

| Method | Path | Access |
| --- | --- | --- |
| POST | `/api/auth/register` | Public |
| POST | `/api/auth/login` | Public |
| GET | `/api/auth/me` | Signed-in user |
| GET | `/api/events` | Signed-in user |
| GET | `/api/events/search` | Signed-in user |
| POST | `/api/events` | Admin |
| PUT | `/api/events/{id}` | Admin |
| DELETE | `/api/events/{id}` | Admin |
| POST | `/api/events/{id}/add-seats` | Admin |
| PUT, DELETE | `/api/events/{id}/saved` | Signed-in user |
| GET | `/api/events/{id}/seats` | Signed-in user |
| POST | `/api/events/{id}/holds` | Signed-in user |
| DELETE | `/api/holds/{id}` | Hold owner |
| POST | `/api/events/{id}/book` | Signed-in user |
| GET | `/api/bookings/{id}/pass` | Booking owner |
| GET | `/api/admin/analytics` | Admin |
| POST | `/api/admin/check-in` | Admin |
| GET | `/api/bookings/me` | Signed-in user |
| POST | `/api/bookings/{id}/cancel` | Booking owner |

Search accepts a name, venue, category, date range and price range. The API uses UTC timestamps and integer paise. Booking and cancellation each update the seat count and booking record in one transaction. A booking saves the original price. The quantity-only request `{"tickets":2}` is still supported. The web checkout uses a hold ID for safe retries. No payment gateway is connected.

## My AI Usage

I used ChatGPT through Codex to build Frontrow. I wanted to see the whole venue before choosing seats and to know what each ticket cost before confirming. I asked for a full-screen seat map, an itemised bill and separate admin accounts for local testing and the hosted demo. I chose Vercel and asked for small commits so I could follow each change.

Codex planned the implementation with me, wrote most of the FastAPI and React code, wrote and ran tests, and deployed the demo. It also prepared the screenshots and documentation, made and pushed commits with AI co-author credit, and helped draft this reflection.

### What I learned

When I asked Codex to check the project against the brief again, the existing tests passed. Then a [new browser test](client/e2e/schedule.spec.js) moved a show from Pune to Mumbai while a buyer was checking out. The confirmation still showed Pune. **My bookings** showed Mumbai.

We already had a test for price changes, so I’d assumed checkout was covered. I hadn’t asked what else could change during the five-minute hold. I asked Codex to fix the mismatch. A change to the venue or start time now releases unconfirmed holds and asks buyers to review the new details. The test checks the released seat, the confirmation and the booking history.

Next time, I want to write the first failing test myself. For an availability filter, I’d start by reserving the last seat and checking that the event reappears when the hold expires. Then I’d ask Codex to review the cases I missed.

[Codex conversation excerpt](prompts/00-frontrow.md) · [What the excerpt covers](prompts/README.md)

[Photography, fonts and icon credits](docs/credits.md)
