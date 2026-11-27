// Airline logos shown on the PDF (top-right, opposite the HSL logo).
//
// How a logo is chosen for a flight:
//   1. the airline code at the start of the flight number ("SV723" -> SV), or
//   2. the airline name ("Saudi Airline" -> SV) when the flight number is just digits ("729").
// Then we look for a logo file for that code:
//   data/uploads/airlines/<CODE>.png|jpg   (uploaded from Settings - wins)
//   public/assets/airlines/<CODE>.png|jpg  (ships with the project; SV = Saudia)
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { detectType } = require('./logoStore');

const DEFAULT_DIR = path.join(config.root, 'public', 'assets', 'airlines');
const CUSTOM_DIR = path.join(config.uploadsDir, 'airlines');
const EXTS = ['png', 'jpg'];

// Used only to guess a code from the airline NAME. Add more lines here if you like.
const NAME_ALIASES = [
  // Pakistan
  ['PK', /pakistan international|\bpia\b/i],
  ['PA', /air\s?blue/i],
  ['ER', /serene/i],
  ['PF', /air\s?sial/i],
  ['9P', /fly\s?jinnah/i],
  // Saudi Arabia
  ['SV', /saudi/i],
  ['F3', /fly\s?adeal/i],
  ['XY', /fly\s?nas/i],
  ['RY', /riyadh air/i],
  // United Arab Emirates
  ['EK', /emirates/i],
  ['EY', /etihad/i],
  ['FZ', /fly\s?dubai/i],
  ['3L', /air arabia abu dhabi/i],   // must come before plain "Air Arabia"
  ['G9', /air arabia/i],
  // Other Gulf airlines
  ['QR', /qatar/i],
  ['GF', /gulf air/i],
  ['KU', /kuwait/i],
  ['J9', /jazeera/i],
  ['WY', /oman air/i],
  ['OV', /salam\s?air/i],
  // Others
  ['TK', /turkish/i],
];

const isValidCode = (code) => /^[A-Z0-9]{2,3}$/.test(code);

/** Works out the airline code for one flight segment, or null if we can't tell. */
function codeFor(flight) {
  const no = String(flight.flightNo || '').toUpperCase().replace(/\s+/g, '');
  const m = no.match(/^([A-Z0-9]{2})\d{1,4}[A-Z]?$/);
  if (m && /[A-Z]/.test(m[1])) return m[1];
  for (const [code, re] of NAME_ALIASES) if (re.test(flight.airline || '')) return code;
  return null;
}

function fileIn(dir, code) {
  for (const ext of EXTS) {
    const file = path.join(dir, `${code}.${ext}`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/** Returns { file, custom } for an airline code, or null if no logo exists for it. */
function logoFor(code) {
  if (!isValidCode(code)) return null;
  const custom = fileIn(CUSTOM_DIR, code);
  if (custom) return { file: custom, custom: true };
  const bundled = fileIn(DEFAULT_DIR, code);
  return bundled ? { file: bundled, custom: false } : null;
}

/** The logo to print on a booking's PDF: the first flight segment whose airline has a logo. */
function logoForBooking(booking) {
  for (const flight of booking.flights) {
    const code = codeFor(flight);
    const logo = code && logoFor(code);
    if (logo) return { ...logo, code };
  }
  return null;
}

function list() {
  const codes = new Set();
  for (const dir of [DEFAULT_DIR, CUSTOM_DIR]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      const m = name.match(/^([A-Z0-9]{2,3})\.(png|jpg)$/);
      if (m) codes.add(m[1]);
    }
  }
  return [...codes].sort().map((code) => ({
    code,
    custom: Boolean(fileIn(CUSTOM_DIR, code)),
    hasDefault: Boolean(fileIn(DEFAULT_DIR, code)),
  }));
}

function saveCustom(code, buf) {
  if (!isValidCode(code)) return false;
  const type = detectType(buf);
  if (!type) return false;
  fs.mkdirSync(CUSTOM_DIR, { recursive: true });
  reset(code);
  fs.writeFileSync(path.join(CUSTOM_DIR, `${code}.${type}`), buf);
  return true;
}

function reset(code) {
  if (!isValidCode(code)) return;
  for (const ext of EXTS) fs.rmSync(path.join(CUSTOM_DIR, `${code}.${ext}`), { force: true });
}

module.exports = { codeFor, logoFor, logoForBooking, list, saveCustom, reset, isValidCode };
