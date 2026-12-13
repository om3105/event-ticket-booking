CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL COLLATE NOCASE UNIQUE
        CHECK (length(trim(code)) > 0
               AND code COLLATE BINARY = upper(trim(code))),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    venue TEXT NOT NULL CHECK (length(trim(venue)) > 0),
    category TEXT NOT NULL CHECK (length(trim(category)) > 0),
    starts_at TEXT NOT NULL,
    price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
    total_seats INTEGER NOT NULL CHECK (total_seats >= 0),
    seats_available INTEGER NOT NULL
        CHECK (seats_available >= 0 AND seats_available <= total_seats),
    deleted_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    event_id TEXT NOT NULL REFERENCES events(id),
    tickets INTEGER NOT NULL CHECK (tickets >= 1),
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    total_price_paise INTEGER NOT NULL
        CHECK (total_price_paise >= 0
               AND total_price_paise = unit_price_paise * tickets),
    booked_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
    cancelled_at TEXT,
    CHECK (
        (status = 'confirmed' AND cancelled_at IS NULL)
        OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_events_upcoming
    ON events (deleted_at, starts_at);
CREATE INDEX IF NOT EXISTS idx_bookings_user
    ON bookings (user_id, booked_at DESC);

CREATE TABLE IF NOT EXISTS event_details (
    event_id TEXT PRIMARY KEY REFERENCES events(id),
    seating TEXT CHECK (seating IN ('reserved', 'general')),
    layout_capacity INTEGER,
    description TEXT,
    performer TEXT,
    language TEXT,
    duration_minutes INTEGER,
    age_limit TEXT
);

CREATE TABLE IF NOT EXISTS saved_events (
    user_id TEXT NOT NULL REFERENCES users(id),
    event_id TEXT NOT NULL REFERENCES events(id),
    PRIMARY KEY (user_id, event_id)
);

CREATE TABLE IF NOT EXISTS seat_holds (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    event_id TEXT NOT NULL REFERENCES events(id),
    tickets INTEGER NOT NULL CHECK (tickets >= 1),
    seats TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('VIP', 'Gold', 'Standard', 'General')),
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    expires_at TEXT NOT NULL,
    booking_id TEXT UNIQUE REFERENCES bookings(id),
    payment_method TEXT CHECK (payment_method IN ('upi', 'card', 'netbanking', 'free'))
);

CREATE INDEX IF NOT EXISTS idx_holds_event
    ON seat_holds (event_id, booking_id, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_hold_per_user_event
    ON seat_holds (user_id, event_id) WHERE booking_id IS NULL;

CREATE TABLE IF NOT EXISTS check_ins (
    booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
    checked_at TEXT NOT NULL,
    checked_by TEXT NOT NULL REFERENCES users(id)
);
