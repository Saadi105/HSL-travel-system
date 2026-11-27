// Central place for all settings. Values come from environment variables
// (optionally loaded from a .env file) so nothing secret lives in the code.
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // No .env file - that's fine, we fall back to real environment variables and defaults.
}

const root = path.join(__dirname, '..');
const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');

module.exports = {
  root,
  isProduction: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 3000,
  // 0.0.0.0 = reachable from other computers on the same network. Use 127.0.0.1 to allow only this computer.
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  dbPath: path.join(dataDir, 'hsl.sqlite'),
  uploadsDir: path.join(dataDir, 'uploads'),
  // Set COOKIE_SECURE=true when the site is served over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionHours: Number(process.env.SESSION_HOURS) || 12,
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  // Only used the very first time, to create the admin account.
  adminPassword: process.env.ADMIN_PASSWORD || '',
  agencyName: process.env.AGENCY_NAME || 'HSL TRAVEL & TOURS',
  terminalName: process.env.TERMINAL_NAME || 'HSL TRAVEL ISB',
  terminalId: process.env.TERMINAL_ID || 'HSL-ISB-01',
  // Contact details are optional and only shown where they are filled in.
  agencyPhone: process.env.AGENCY_PHONE || '',
  agencyEmail: process.env.AGENCY_EMAIL || '',
  agencyAddress: process.env.AGENCY_ADDRESS || '',
};
