# Where your data is stored

**Short version:** everything lives in one SQLite file on the server: `data/hsl.sqlite`
(plus optional uploaded logos in `data/uploads/`). Nothing important is kept in the browser.

> The original single-file version stored bookings in the browser's `localStorage`. That meant data was only
> visible on one computer in one browser and vanished if the browser data was cleared. This version replaces that
> with real server-side storage. Old browser-only data is **not** imported automatically (the old file only
> contained a demo booking).

## What is saved, and where

| Data | Location | Notes |
|---|---|---|
| Bookings (PNR, status, agent, dates, terms) | `data/hsl.sqlite` -> table `bookings` | One row per reservation |
| Saved flights and seat counts | table `flight_inventory` | One row per flight you hold seats on (`total_seats`, 0 = not counted) |
| Flight segments | table `flights` | Linked to a booking, deleted with it. `inventory_id` points at the saved flight, if any |
| Passengers (names, passport, optional ticket no.) | table `passengers` | Linked to a booking, deleted with it |
| Staff accounts | table `users` | Password stored only as a scrypt hash |
| Sign-in sessions | table `sessions` | Only a SHA-256 of the cookie token is stored |
| Uploaded logo (optional) | `data/uploads/logo.png` or `logo.jpg` | If absent, `public/assets/logo.png` is used |
| Airline logos you add | `data/uploads/airlines/<CODE>.png` or `.jpg` | Built-in ones (Saudia `SV`) are in `public/assets/airlines/` |
| Generated PDFs | **Not stored** | Built in memory each time you open/download and sent to the browser |
| Browser cookie `hsl_sid` | Browser | Random sign-in token only (HttpOnly, SameSite=Strict) - no booking data |

The table definitions are in `database/schema.sql`. Code references: `server/db.js` (connection),
`server/bookingsRepo.js` and `server/inventoryRepo.js` (queries), `server/logoStore.js` and `server/airlines.js` (logo files).

## How saving works

1. You press **Save** -> the browser sends JSON to `POST /api/bookings` (or `PUT /api/bookings/:id` when editing).
2. `server/validate.js` checks and cleans every field (PNR format, dates, times, airport codes, names, limits).
3. `server/bookingsRepo.js` writes the booking, flights and passengers inside **one transaction** - either everything
   is saved or nothing is.
4. The server assigns the Booking ID (`HSL-` + 6 digits).

## How seats are counted

Seats used on a saved flight = passengers (not infants) on bookings linked to it that are not cancelled. Nothing is
stored twice: the number is worked out from the bookings each time, so it can't drift. The server checks it on every
save and status change and answers "only N seats left" instead of overselling.

## How loading works

The pages call `GET /api/bookings` (list/search), `GET /api/bookings/:id` (one booking) and
`GET /api/bookings/:id/pdf` (the PDF), and `GET /api/inventory` (saved flights with seats left). All of these require a signed-in session.

## Persistence

| Event | Data kept? |
|---|---|
| Page refresh / sign out / browser closed | Yes |
| Server restart / computer restart | Yes (it is a file on disk) |
| Deleting the `data/` folder | **No** - that deletes everything |
| Hosting on a service with a temporary disk (some free tiers) | **No** - use a persistent disk/volume |

## Looking at the data (administrators)

- Command line: `sqlite3 data/hsl.sqlite "SELECT pnr, status, booking_id FROM bookings;"`
- Or open `data/hsl.sqlite` with the free app **DB Browser for SQLite**.
- Change data through the portal where possible, so validation always applies.

## Backup and restore

Simplest (stop the server first so the files are consistent):

```bash
cp -r data data-backup-$(date +%F)
```

Online backup while the server is running (needs the `sqlite3` tool):

```bash
sqlite3 data/hsl.sqlite ".backup 'backup-$(date +%F).sqlite'"
```

Restore: stop the server, replace `data/hsl.sqlite` with the backup (delete `hsl.sqlite-wal` and
`hsl.sqlite-shm` if present), copy `data/uploads/` (logos) back, start the server.
Keep backups somewhere other than the same machine - they contain passport numbers.

## Security of stored data

- Passwords: scrypt with a random salt. The real password is never stored or logged.
- All SQL uses parameters, so typed text cannot change a query.
- Passport numbers are personal data: protect the `data/` folder and its backups, serve the site over HTTPS,
  and limit who has an account.
- The API refuses any request without a valid session. The logo image is the only public data (the sign-in page needs it).
- No secrets are in the front-end code or in these docs.

## Settings that control storage

| Variable | Meaning | Default |
|---|---|---|
| `DATA_DIR` | Folder holding `hsl.sqlite` and `uploads/` | `data` |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Account created on the very first start only | `admin` / random, printed once |
| `SESSION_HOURS` | How long a sign-in lasts | `12` |
| `COOKIE_SECURE` | `true` when served over HTTPS | `false` |
