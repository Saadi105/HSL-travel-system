// All database reading/writing for bookings lives here (parameterised queries only).
const crypto = require('node:crypto');
const { db } = require('./db');

function rowToFlight(r) {
  return {
    airline: r.airline, flightNo: r.flight_no, origin: r.origin, destination: r.destination,
    statusCode: r.status_code, deptDate: r.dept_date, deptTime: r.dept_time,
    arrDate: r.arr_date, arrTime: r.arr_time, baggage: r.baggage, meal: r.meal, inventoryId: r.inventory_id,
  };
}
function rowToPassenger(r) {
  return {
    title: r.title, firstName: r.first_name, middleName: r.middle_name, lastName: r.last_name,
    type: r.pax_type, passportNo: r.passport_no, ticketNo: r.ticket_no, meal: r.meal,
  };
}
function rowToBooking(b, flights, passengers) {
  return {
    id: b.id, pnr: b.pnr, bookingId: b.booking_id, status: b.status,
    agentName: b.agent_name, issuedBy: b.issued_by, issueDate: b.issue_date, terms: b.terms,
    createdAt: b.created_at, updatedAt: b.updated_at,
    flights: flights.map(rowToFlight), passengers: passengers.map(rowToPassenger),
  };
}

const q = {
  byId: db.prepare('SELECT * FROM bookings WHERE id = ?'),
  byPnr: db.prepare('SELECT id FROM bookings WHERE pnr = ?'),
  bookingIdExists: db.prepare('SELECT 1 FROM bookings WHERE booking_id = ?'),
  flights: db.prepare('SELECT * FROM flights WHERE booking_pk = ? ORDER BY position'),
  passengers: db.prepare('SELECT * FROM passengers WHERE booking_pk = ? ORDER BY position'),
  insertBooking: db.prepare(`INSERT INTO bookings (pnr, booking_id, status, agent_name, issued_by, issue_date, terms)
    VALUES (@pnr, @bookingId, @status, @agentName, @issuedBy, @issueDate, @terms)`),
  updateBooking: db.prepare(`UPDATE bookings SET pnr=@pnr, status=@status, agent_name=@agentName, issued_by=@issuedBy,
    issue_date=@issueDate, terms=@terms, updated_at=datetime('now') WHERE id=@id`),
  setStatus: db.prepare("UPDATE bookings SET status = ?, updated_at = datetime('now') WHERE id = ?"),
  upcoming: db.prepare(`SELECT f.airline, f.flight_no, f.origin, f.destination, f.dept_date, f.dept_time,
      b.id AS booking_pk, b.pnr, b.status, (SELECT COUNT(*) FROM passengers WHERE booking_pk = b.id) AS pax
    FROM flights f JOIN bookings b ON b.id = f.booking_pk
    WHERE b.status != 'Cancelled' AND f.dept_date >= ? ORDER BY f.dept_date, f.dept_time LIMIT 6`),
  insertFlight: db.prepare(`INSERT INTO flights (booking_pk, inventory_id, position, airline, flight_no, origin, destination, status_code,
    dept_date, dept_time, arr_date, arr_time, baggage, meal)
    VALUES (@pk, @inventoryId, @position, @airline, @flightNo, @origin, @destination, @statusCode, @deptDate, @deptTime, @arrDate, @arrTime, @baggage, @meal)`),
  insertPassenger: db.prepare(`INSERT INTO passengers (booking_pk, position, title, first_name, middle_name, last_name,
    pax_type, passport_no, ticket_no, meal)
    VALUES (@pk, @position, @title, @firstName, @middleName, @lastName, @type, @passportNo, @ticketNo, @meal)`),
  deleteFlights: db.prepare('DELETE FROM flights WHERE booking_pk = ?'),
  deletePassengers: db.prepare('DELETE FROM passengers WHERE booking_pk = ?'),
  deleteBooking: db.prepare('DELETE FROM bookings WHERE id = ?'),
};

function newBookingId() {
  for (let i = 0; i < 20; i++) {
    const id = `HSL-${crypto.randomInt(100000, 1000000)}`;
    if (!q.bookingIdExists.get(id)) return id;
  }
  throw new Error('Could not generate a unique booking id');
}

function get(id) {
  const b = q.byId.get(id);
  if (!b) return null;
  return rowToBooking(b, q.flights.all(id), q.passengers.all(id));
}

/** List with optional text search (PNR, booking id, passenger name, ticket number, route) and status filter. */
function list({ search = '', status = '' } = {}) {
  const where = [];
  const params = {};
  if (status) { where.push('b.status = @status'); params.status = status; }
  if (search) {
    where.push(`(b.pnr LIKE @s OR b.booking_id LIKE @s OR EXISTS (
      SELECT 1 FROM passengers p WHERE p.booking_pk = b.id AND
        (p.first_name || ' ' || p.middle_name || ' ' || p.last_name LIKE @s OR p.ticket_no LIKE @s))
      OR EXISTS (SELECT 1 FROM flights f WHERE f.booking_pk = b.id AND (f.flight_no LIKE @s OR f.origin || f.destination LIKE @s)))`);
    params.s = `%${search.replace(/[%_]/g, '')}%`;
  }
  const sql = `SELECT b.id FROM bookings b ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.updated_at DESC, b.id DESC LIMIT 500`;
  return db.prepare(sql).all(params).map((r) => get(r.id));
}

function stats() {
  const rows = db.prepare('SELECT status, COUNT(*) AS n FROM bookings GROUP BY status').all();
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return {
    total: rows.reduce((s, r) => s + r.n, 0),
    confirmed: by['Confirmed'] || 0,
    ticketed: by['Ticketed'] || 0,
    onHold: by['On Hold'] || 0,
    cancelled: by['Cancelled'] || 0,
  };
}

function writeChildren(pk, booking) {
  booking.flights.forEach((f, i) => q.insertFlight.run({ pk, position: i, ...f }));
  booking.passengers.forEach((p, i) => q.insertPassenger.run({ pk, position: i, ...p }));
}

const create = db.transaction((booking) => {
  const info = q.insertBooking.run({ ...booking, bookingId: newBookingId() });
  writeChildren(info.lastInsertRowid, booking);
  return info.lastInsertRowid;
});

const update = db.transaction((id, booking) => {
  q.updateBooking.run({ ...booking, id });
  q.deleteFlights.run(id);
  q.deletePassengers.run(id);
  writeChildren(id, booking);
});

const remove = (id) => q.deleteBooking.run(id).changes > 0;
const setStatus = (id, status) => q.setStatus.run(status, id).changes > 0;
const upcoming = (from) => q.upcoming.all(from).map((r) => ({
  id: r.booking_pk, pnr: r.pnr, status: r.status, passengers: r.pax, airline: r.airline, flightNo: r.flight_no,
  origin: r.origin, destination: r.destination, deptDate: r.dept_date, deptTime: r.dept_time,
}));
const pnrOwner = (pnr) => q.byPnr.get(pnr)?.id ?? null;

module.exports = { get, list, stats, create, update, remove, setStatus, upcoming, pnrOwner };
