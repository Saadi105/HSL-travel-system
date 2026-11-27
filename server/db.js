// Opens the SQLite database, applies the schema, and makes sure an admin exists.
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const config = require('./config');
const { hashPassword } = require('./auth');

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.uploadsDir, { recursive: true });

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(fs.readFileSync(path.join(config.root, 'database', 'schema.sql'), 'utf8'));

// Upgrade databases created by an earlier version: add the link from a booking's flight to a saved flight.
const flightColumns = db.prepare('PRAGMA table_info(flights)').all().map((c) => c.name);
if (!flightColumns.includes('inventory_id')) {
  db.exec('ALTER TABLE flights ADD COLUMN inventory_id INTEGER REFERENCES flight_inventory(id) ON DELETE SET NULL');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_flights_inventory ON flights(inventory_id)');

/** Creates the first admin user if the users table is empty. */
function ensureAdmin() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;

  let password = config.adminPassword;
  let generated = false;
  if (!password) {
    password = require('node:crypto').randomBytes(9).toString('base64url');
    generated = true;
  }
  db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
    .run(config.adminUsername, hashPassword(password));

  console.log(`\nFirst run: created admin user "${config.adminUsername}".`);
  if (generated) {
    console.log(`Temporary password (shown once, change it after signing in): ${password}\n`);
  } else {
    console.log('Password taken from ADMIN_PASSWORD in your environment.\n');
  }
}

module.exports = { db, ensureAdmin };
