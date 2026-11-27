const express = require('express');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const auth = require('../auth');
const config = require('../config');

const router = express.Router();

// Slow down password guessing: 10 attempts per 15 minutes per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

router.post('/login', loginLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  // Same message for "no such user" and "wrong password" so attackers learn nothing.
  if (!user || !auth.verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  auth.createSession(db, user.id, res);
  res.json({ username: user.username, terminalId: config.terminalId, terminalName: config.terminalName });
});

router.post('/logout', (req, res) => {
  auth.destroySession(db, req, res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = auth.currentUser(db, req);
  if (!user) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ username: user.username, terminalId: config.terminalId, terminalName: config.terminalName });
});

router.post('/change-password', auth.requireLogin(db), (req, res) => {
  const current = String(req.body?.currentPassword || '');
  const next = String(req.body?.newPassword || '');
  if (next.length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!auth.verifyPassword(current, row.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(auth.hashPassword(next), req.user.id);
  // Sign out every other device after a password change.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
  auth.createSession(db, req.user.id, res);
  res.json({ ok: true });
});

module.exports = router;
