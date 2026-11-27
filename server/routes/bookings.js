const express = require('express');
const { db } = require('../db');
const { requireLogin } = require('../auth');
const repo = require('../bookingsRepo');
const inventory = require('../inventoryRepo');
const { validateBooking, STATUSES } = require('../validate');
const { buildTicketPdf } = require('../pdf/ticketPdf');

const router = express.Router();
router.use(requireLogin(db));

const parseId = (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: 'Invalid booking id.' });
    return null;
  }
  return id;
};

/** Seats a booking takes: adults and children (infants sit on a lap). Cancelled bookings take none. */
const seatsNeeded = (b) => (b.status === 'Cancelled' ? 0 : b.passengers.filter((p) => p.type !== 'Infant').length);

/**
 * If the booking uses saved flights that track seats, check that it still fits.
 * Returns an error message, or null when everything is fine. `bookingId` is ignored when counting
 * (so editing a booking doesn't count its own seats twice).
 */
function seatProblem(booking, bookingId = null) {
  const need = seatsNeeded(booking);
  const ids = [...new Set(booking.flights.map((f) => f.inventoryId).filter(Boolean))];
  for (const id of ids) {
    const flight = inventory.get(id);
    if (!flight) return 'One of the saved flights no longer exists. Pick the flight again.';
    if (flight.totalSeats === 0) continue; // seats are not tracked for this flight
    const left = flight.totalSeats - inventory.seatsUsed(id, bookingId);
    if (need > left) {
      return `${flight.flightNo} on ${flight.deptDate} has only ${Math.max(0, left)} seat(s) left, but this booking needs ${need}.`;
    }
  }
  return null;
}

router.get('/stats', (req, res) => res.json(repo.stats()));

router.get('/upcoming', (req, res) => {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : new Date().toISOString().slice(0, 10);
  res.json(repo.upcoming(from));
});

router.get('/', (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const search = String(req.query.q || '').trim().slice(0, 60);
  res.json(repo.list({ search, status }));
});

router.get('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const booking = repo.get(id);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  res.json(booking);
});

router.post('/', (req, res) => {
  const result = validateBooking(req.body);
  if (result.errors) return res.status(400).json({ error: result.errors[0], errors: result.errors });
  if (repo.pnrOwner(result.value.pnr)) {
    return res.status(409).json({ error: `PNR ${result.value.pnr} already exists. Open it from All bookings to edit it.` });
  }
  const problem = seatProblem(result.value);
  if (problem) return res.status(409).json({ error: problem });
  const id = repo.create(result.value);
  res.status(201).json(repo.get(id));
});

router.put('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  if (!repo.get(id)) return res.status(404).json({ error: 'Booking not found.' });
  const result = validateBooking(req.body);
  if (result.errors) return res.status(400).json({ error: result.errors[0], errors: result.errors });
  const owner = repo.pnrOwner(result.value.pnr);
  if (owner && owner !== id) {
    return res.status(409).json({ error: `PNR ${result.value.pnr} is already used by another booking.` });
  }
  const problem = seatProblem(result.value, id);
  if (problem) return res.status(409).json({ error: problem });
  repo.update(id, result.value);
  res.json(repo.get(id));
});

// Quick status change from the list (no need to open the full form).
router.patch('/:id/status', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const booking = repo.get(id);
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  const status = String(req.body?.status || '');
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Choose a valid booking status.' });
  const problem = seatProblem({ ...booking, status }, id);
  if (problem) return res.status(409).json({ error: problem });
  repo.setStatus(id, status);
  res.json(repo.get(id));
});

router.delete('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  if (!repo.remove(id)) return res.status(404).json({ error: 'Booking not found.' });
  res.json({ ok: true });
});

router.get('/:id/pdf', async (req, res, next) => {
  try {
    const id = parseId(req, res); if (!id) return;
    const booking = repo.get(id);
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    const pdf = await buildTicketPdf(booking);
    const filename = `HSL-Reservation-${booking.pnr}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdf.length);
    res.setHeader('Content-Disposition', `${req.query.inline ? 'inline' : 'attachment'}; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    // A PDF is not a web page, and a page-level CSP can stop some browsers' built-in PDF viewer from loading.
    res.removeHeader('Content-Security-Policy');
    res.end(pdf);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
