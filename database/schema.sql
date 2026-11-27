-- HSL Travel & Tours - SQLite schema (applied automatically on startup).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,            -- scrypt hash, never the plain password
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie value
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL             -- unix ms
);

CREATE TABLE IF NOT EXISTS bookings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  pnr         TEXT NOT NULL UNIQUE,
  booking_id  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL CHECK (status IN ('On Hold','Confirmed','Ticketed','Cancelled')),
  agent_name  TEXT NOT NULL DEFAULT '',
  issued_by   TEXT NOT NULL DEFAULT '',
  issue_date  TEXT NOT NULL,              -- YYYY-MM-DD
  terms       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Saved flights ("inventory"): a flight the agency has seats on. Bookings can be linked to one
-- so the app can count seats used / left and list who is travelling on it.
CREATE TABLE IF NOT EXISTS flight_inventory (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  airline     TEXT NOT NULL,
  flight_no   TEXT NOT NULL,
  origin      TEXT NOT NULL,
  destination TEXT NOT NULL,
  status_code TEXT NOT NULL DEFAULT 'HK01',
  dept_date   TEXT NOT NULL,              -- YYYY-MM-DD
  dept_time   TEXT NOT NULL,              -- HH:MM
  arr_date    TEXT NOT NULL DEFAULT '',
  arr_time    TEXT NOT NULL DEFAULT '',
  baggage     TEXT NOT NULL DEFAULT '',
  meal        TEXT NOT NULL DEFAULT '',
  total_seats INTEGER NOT NULL DEFAULT 0, -- 0 = seats are not tracked for this flight
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (flight_no, dept_date, origin, destination)
);

CREATE TABLE IF NOT EXISTS flights (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_pk  INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  inventory_id INTEGER REFERENCES flight_inventory(id) ON DELETE SET NULL,
  position    INTEGER NOT NULL,
  airline     TEXT NOT NULL,
  flight_no   TEXT NOT NULL,
  origin      TEXT NOT NULL,              -- 3-letter airport code
  destination TEXT NOT NULL,
  status_code TEXT NOT NULL DEFAULT 'HK01',
  dept_date   TEXT NOT NULL,              -- YYYY-MM-DD
  dept_time   TEXT NOT NULL,              -- HH:MM
  arr_date    TEXT NOT NULL DEFAULT '',
  arr_time    TEXT NOT NULL DEFAULT '',
  baggage     TEXT NOT NULL DEFAULT '',
  meal        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS passengers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_pk  INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  title       TEXT NOT NULL,
  first_name  TEXT NOT NULL,
  middle_name TEXT NOT NULL DEFAULT '',
  last_name   TEXT NOT NULL,
  pax_type    TEXT NOT NULL CHECK (pax_type IN ('Adult','Child','Infant')),
  passport_no TEXT NOT NULL DEFAULT '',
  ticket_no   TEXT NOT NULL DEFAULT '',
  meal        TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_flights_booking    ON flights(booking_pk);
CREATE INDEX IF NOT EXISTS idx_passengers_booking ON passengers(booking_pk);
CREATE INDEX IF NOT EXISTS idx_bookings_status    ON bookings(status);
