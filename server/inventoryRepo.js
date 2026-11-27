// Saved flights ("inventory"): flights the agency holds seats on.
// Seats used = adults + children on non-cancelled bookings linked to the flight (infants sit on a lap, so they don't count).
const { db } = require('./db');

const SEATS_USED = `(SELECT COUNT(DISTINCT p.id)
  FROM flights f
  JOIN bookings b ON b.id = f.booking_pk
  JOIN passengers p ON p.booking_pk = b.id
  WHERE f.inventory_id = i.id AND b.status <> 'Cancelled' AND p.pax_type <> 'Infant')`;

const BOOKINGS_LINKED = `(SELECT COUNT(DISTINCT f.booking_pk) FROM flights f WHERE f.inventory_id = i.id)`;

function toFlight(r) {
  const totalSeats = r.total_seats;
  const used = r.seats_used ?? 0;
  return {
    id: r.id, airline: r.airline, flightNo: r.flight_no, origin: r.origin, destination: r.destination,
    statusCode: r.status_code, deptDate: r.dept_date, deptTime: r.dept_time, arrDate: r.arr_date, arrTime: r.arr_time,
    baggage: r.baggage, meal: r.meal, totalSeats, notes: r.notes,
    seatsUsed: used,
    seatsLeft: totalSeats > 0 ? Math.max(totalSeats - used, 0) : null, // null = seats not tracked
    bookingsCount: r.bookings_linked ?? 0,
  };
}

const baseSelect = `SELECT i.*, ${SEATS_USED} AS seats_used, ${BOOKINGS_LINKED} AS bookings_linked FROM flight_inventory i`;

function get(id) {
  const row = db.prepare(`${baseSelect} WHERE i.id = ?`).get(id);
  return row ? toFlight(row) : null;
}

/** scope "upcoming" hides flights that left more than a day ago. Search also matches passenger details. */
function list({ search = '', scope = 'all' } = {}) {
  const where = [];
  const params = {};
  if (scope === 'upcoming') where.push("i.dept_date >= date('now', '-1 day')");
  if (search) {
    where.push(`(i.airline LIKE @s OR i.flight_no LIKE @s OR (i.origin || i.destination) LIKE @s OR i.notes LIKE @s
      OR EXISTS (SELECT 1 FROM flights f JOIN bookings b ON b.id = f.booking_pk
                 JOIN passengers p ON p.booking_pk = b.id
                 WHERE f.inventory_id = i.id AND (b.pnr LIKE @s
                   OR (p.first_name || ' ' || p.middle_name || ' ' || p.last_name) LIKE @s
                   OR p.passport_no LIKE @s OR p.ticket_no LIKE @s)))`);
    params.s = `%${search.replace(/[%_]/g, '')}%`;
  }
  const sql = `${baseSelect} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.dept_date, i.dept_time LIMIT 500`;
  return db.prepare(sql).all(params).map(toFlight);
}

/** Everyone travelling on a saved flight. */
function manifest(id) {
  return db.prepare(`
    SELECT DISTINCT b.id AS booking_id, b.pnr, b.status, p.id AS pid, p.position,
           p.title, p.first_name, p.middle_name, p.last_name, p.pax_type, p.ticket_no
    FROM flights f
    JOIN bookings b ON b.id = f.booking_pk
    JOIN passengers p ON p.booking_pk = b.id
    WHERE f.inventory_id = ?
    ORDER BY b.pnr, p.position`).all(id).map((r) => ({
    bookingId: r.booking_id, pnr: r.pnr, status: r.status, type: r.pax_type, ticketNo: r.ticket_no,
    name: [r.title, r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' '),
    takesSeat: r.pax_type !== 'Infant' && r.status !== 'Cancelled',
  }));
}

/** Seats currently taken on a flight, optionally ignoring one booking (used while editing that booking). */
function seatsUsed(id, excludeBookingId = null) {
  return db.prepare(`
    SELECT COUNT(DISTINCT p.id) AS n
    FROM flights f
    JOIN bookings b ON b.id = f.booking_pk
    JOIN passengers p ON p.booking_pk = b.id
    WHERE f.inventory_id = ? AND b.status <> 'Cancelled' AND p.pax_type <> 'Infant'
      AND (? IS NULL OR b.id <> ?)`).get(id, excludeBookingId, excludeBookingId).n;
}

const insert = db.prepare(`INSERT INTO flight_inventory
  (airline, flight_no, origin, destination, status_code, dept_date, dept_time, arr_date, arr_time, baggage, meal, total_seats, notes)
  VALUES (@airline, @flightNo, @origin, @destination, @statusCode, @deptDate, @deptTime, @arrDate, @arrTime, @baggage, @meal, @totalSeats, @notes)`);
const update = db.prepare(`UPDATE flight_inventory SET airline=@airline, flight_no=@flightNo, origin=@origin, destination=@destination,
  status_code=@statusCode, dept_date=@deptDate, dept_time=@deptTime, arr_date=@arrDate, arr_time=@arrTime, baggage=@baggage,
  meal=@meal, total_seats=@totalSeats, notes=@notes, updated_at=datetime('now') WHERE id=@id`);

const create = (flight) => insert.run(flight).lastInsertRowid;
const save = (id, flight) => update.run({ ...flight, id }).changes > 0;
const remove = (id) => db.prepare('DELETE FROM flight_inventory WHERE id = ?').run(id).changes > 0;
const exists = (id) => Boolean(db.prepare('SELECT 1 FROM flight_inventory WHERE id = ?').get(id));

module.exports = { get, list, manifest, seatsUsed, create, save, remove, exists };
