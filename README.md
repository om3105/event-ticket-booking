# Frontrow — Event Ticket Booking System

Frontrow lets people find events, reserve tickets and cancel before a show starts. Organisers manage listings and capacity from the same app. Built for the Incubyte Software Craftsperson Apprenticeship assessment with React, Tailwind CSS, FastAPI and SQLite.

[Live demo](https://frontrow-events-om3105.vercel.app/) · [Setup](#run-locally) · [Test report](docs/test-report.md) · [Design decisions](docs/decisions.md) · [My AI Usage](#my-ai-usage)

![Frontrow discovery page showing the featured concert and eight Pune events](docs/screenshots/discover.jpg)

[Sign in](docs/screenshots/login.jpg) · [Mobile discovery](docs/screenshots/mobile.jpg) · [Event details](docs/screenshots/details.jpg) · [Seat selection](docs/screenshots/booking-mobile.jpg) · [Checkout](docs/screenshots/review.jpg) · [Mobile checkout](docs/screenshots/review-mobile.jpg) · [My bookings](docs/screenshots/tickets.jpg) · [Manage events](docs/screenshots/admin.jpg) · [Mobile editor](docs/screenshots/admin-edit.jpg)

## Try the demo

Create a buyer account on [Frontrow](https://frontrow-events-om3105.vercel.app/). Use a test email and a unique password. The events and performers are sample listings. No money changes hands.

1. Open **Neon Nights** from the title or photo. Save the event with the heart, check the venue and compare the three ticket prices.
2. Select **Choose seats** to see the full venue. Tap any seat to pick its section. Use **+** and **−** on the map to zoom and **Fit map** to return to the overview. The ticket counter controls the group size. **Find seats together** looks for seats in one block and asks before splitting a group across an aisle.
3. Select **Continue** to hold your seats for up to five minutes. Check the date, venue and seats against the bill. For two VIP tickets, expand **2 tickets × ₹2,248.50** to see each seat. The total is ₹4,497 with no extra fees or taxes. **Edit** releases the hold and reopens the selection.
4. Choose UPI, card or net banking and select **Confirm booking**. You can also try **Simulate failure** and retry while the timer runs. Payments are simulated. The app never asks for payment credentials.
5. Open **My bookings** to download the QR ticket, add the show to a calendar or cancel. A single scan admits everyone on the booking. Treat the QR code like a ticket.
6. To try a different flow, **Clay & Coffee** uses general admission. **Design Assembly** skips the payment choices because tickets are free.

[Seat map](docs/screenshots/booking.jpg) · [Mobile details](docs/screenshots/details-mobile.jpg) · [Dark theme](docs/screenshots/dark.jpg) · [Vercel setup](deploy/vercel/README.md)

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

The optional seed command creates eight upcoming events in Pune, including free and sold-out listings. Running it again skips existing event codes. It creates no user accounts.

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

From `server/` run `uv run pytest -q`. From `client/` run

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

If Google Chrome is already installed, you can use `PW_CHANNEL=chrome npm run test:e2e` instead of the last two commands on macOS or Linux. The browser tests start their own servers on ports 5174 and 8011 and use a temporary database.

The [test report](docs/test-report.md) covers the last-seat race, cancellations, price changes during checkout and interrupted requests.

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

I used ChatGPT through Codex to plan the work, scaffold the project, write and review the FastAPI backend and React frontend, and create and run tests. I asked for a more individual visual design and small Git batches. Codex implemented the ticket layout, prepared the documentation and screenshots, and made and pushed the AI-assisted commits with co-author credit.

One gap in the first checkout flow was easy to miss. The price shown in the dialog could change before the buyer confirmed. A browser test now changes ₹499 to ₹650 through an admin session while the dialog is open. The API checks the displayed price inside the booking transaction and the buyer gets a chance to review the new total.

The [conversation record](prompts/README.md) still needs the complete history or share links. Personal review and reflection are pending.

[Photography, fonts and icon credits](docs/credits.md)
