// Web server entry point: sets up security headers, API routes and static files.
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const { db, ensureAdmin } = require('./db');

ensureAdmin();

// Remove expired sign-in sessions now and then so the table doesn't grow forever.
const purgeSessions = () => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
purgeSessions();
setInterval(purgeSessions, 60 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.isProduction ? 1 : false);

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'img-src': ["'self'", 'data:'],
      'frame-src': ["'self'"],
      'object-src': ["'self'"],
      'frame-ancestors': ["'self'"],
      'upgrade-insecure-requests': config.cookieSecure ? [] : null,
    },
  },
}));

app.use(express.json({ limit: '200kb' }));

// Basic CSRF defence on top of SameSite=Strict cookies: state-changing requests must come from our own site.
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }
  }
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/bookings', require('./routes/bookings'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/settings', require('./routes/settings'));
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(config.root, 'public'), { extensions: ['html'], maxAge: config.isProduction ? '1h' : 0 }));

// Errors: log the details on the server, show a safe message to the browser.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large.' });
  console.error(`[error] ${req.method} ${req.originalUrl}:`, err.message);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`HSL Travel reservations running at http://localhost:${config.port}`);
  });
}

module.exports = app;
