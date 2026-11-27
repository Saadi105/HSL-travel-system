// Saved flights ("Flights & seats"): flights the agency holds seats on.
const express = require('express');
const { db } = require('../db');
const { requireLogin } = require('../auth');
const repo = require('../inventoryRepo');
const { validateInventory } = require('../validate');

const router = express.Router();
router.use(requireLogin(db));

const parseId = (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: 'Invalid flight id.' });
    return null;
  }
  return id;
};

const isDuplicate = (err) => err && String(err.code).startsWith('SQLITE_CONSTRAINT');
const DUPLICATE_MESSAGE = 'This flight is already saved (same flight number, date and route). Open it from the list to change it.';

router.get('/', (req, res) => {
  const scope = req.query.scope === 'all' ? 'all' : 'upcoming';
  const search = String(req.query.q || '').trim().slice(0, 60);
  res.json(repo.list({ search, scope }));
});

router.get('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const flight = repo.get(id);
  if (!flight) return res.status(404).json({ error: 'Flight not found.' });
  res.json({ ...flight, manifest: repo.manifest(id) });
});

router.post('/', (req, res) => {
  const result = validateInventory(req.body);
  if (result.errors) return res.status(400).json({ error: result.errors[0], errors: result.errors });
  try {
    res.status(201).json(repo.get(repo.create(result.value)));
  } catch (err) {
    if (isDuplicate(err)) return res.status(409).json({ error: DUPLICATE_MESSAGE });
    throw err;
  }
});

router.put('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const current = repo.get(id);
  if (!current) return res.status(404).json({ error: 'Flight not found.' });
  const result = validateInventory(req.body);
  if (result.errors) return res.status(400).json({ error: result.errors[0], errors: result.errors });
  if (result.value.totalSeats > 0 && result.value.totalSeats < current.seatsUsed) {
    return res.status(409).json({ error: `${current.seatsUsed} seats are already used, so the total can't be lower than ${current.seatsUsed}.` });
  }
  try {
    repo.save(id, result.value);
  } catch (err) {
    if (isDuplicate(err)) return res.status(409).json({ error: DUPLICATE_MESSAGE });
    throw err;
  }
  res.json(repo.get(id));
});

router.delete('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const flight = repo.get(id);
  if (!flight) return res.status(404).json({ error: 'Flight not found.' });
  if (flight.bookingsCount > 0) {
    return res.status(409).json({ error: `${flight.bookingsCount} booking(s) use this flight. Delete or change those bookings first.` });
  }
  repo.remove(id);
  res.json({ ok: true });
});

module.exports = router;
