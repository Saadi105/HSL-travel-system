const express = require('express');
const { db } = require('../db');
const { requireLogin } = require('../auth');
const logoStore = require('../logoStore');
const config = require('../config');
const airports = require('../airports');
const airlines = require('../airlines');

const router = express.Router();

// The logo is public on purpose: the sign-in page needs it before anyone is logged in.
router.get('/logo', (req, res) => {
  const logo = logoStore.current();
  res.setHeader('Content-Type', logo.mime);
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(logo.file);
});

router.get('/public', (req, res) => {
  res.json({
    agencyName: config.agencyName,
    terminalName: config.terminalName,
    terminalId: config.terminalId,
    agencyPhone: config.agencyPhone,
    agencyEmail: config.agencyEmail,
    agencyAddress: config.agencyAddress,
    customLogo: logoStore.current().custom,
    airports: Object.entries(airports).map(([code, city]) => ({ code, city })),
  });
});

// Upload a replacement logo (raw PNG or JPEG body, up to 2 MB).
router.post('/logo', requireLogin(db), express.raw({ type: ['image/png', 'image/jpeg'], limit: '2mb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Please choose a PNG or JPEG image (max 2 MB).' });
  }
  if (!logoStore.saveCustom(req.body)) {
    return res.status(400).json({ error: 'That file is not a valid PNG or JPEG image.' });
  }
  res.json({ ok: true });
});

router.delete('/logo', requireLogin(db), (req, res) => {
  logoStore.reset();
  res.json({ ok: true });
});

// ---- airline logos (printed on the PDF opposite the HSL logo) ----
// Files are named by the 2-3 character airline code: SV = Saudia, EK = Emirates, and so on.
router.get('/airlines', requireLogin(db), (req, res) => res.json(airlines.list()));

router.get('/airlines/:code/logo', requireLogin(db), (req, res) => {
  const logo = airlines.logoFor(String(req.params.code).toUpperCase());
  if (!logo) return res.status(404).json({ error: 'No logo for that airline.' });
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(logo.file);
});

router.post('/airlines/:code', requireLogin(db), express.raw({ type: ['image/png', 'image/jpeg'], limit: '2mb' }), (req, res) => {
  const code = String(req.params.code).toUpperCase();
  if (!airlines.isValidCode(code)) return res.status(400).json({ error: 'Airline code must be 2 or 3 letters/digits, like SV.' });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'Please choose a PNG or JPEG image (max 2 MB).' });
  if (!airlines.saveCustom(code, req.body)) return res.status(400).json({ error: 'That file is not a valid PNG or JPEG image.' });
  res.json({ ok: true });
});

// Removes an uploaded logo. The logo that ships with the project (if any) is used again.
router.delete('/airlines/:code', requireLogin(db), (req, res) => {
  const code = String(req.params.code).toUpperCase();
  if (!airlines.isValidCode(code)) return res.status(400).json({ error: 'Invalid airline code.' });
  airlines.reset(code);
  res.json({ ok: true });
});

module.exports = router;
