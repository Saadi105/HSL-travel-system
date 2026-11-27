// Keeps track of the logo used in the app and in PDFs.
// Default: public/assets/logo.png (the official logo that ships with the project).
// Optional: a replacement uploaded from the Settings page, stored in data/uploads/.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const DEFAULT_LOGO = path.join(config.root, 'public', 'assets', 'logo.png');
const CUSTOM = { png: path.join(config.uploadsDir, 'logo.png'), jpg: path.join(config.uploadsDir, 'logo.jpg') };

/** Works out the image type from its first bytes, so a renamed file can't sneak through. */
function detectType(buf) {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}

function current() {
  for (const ext of ['png', 'jpg']) {
    if (fs.existsSync(CUSTOM[ext])) return { file: CUSTOM[ext], mime: ext === 'png' ? 'image/png' : 'image/jpeg', custom: true };
  }
  return { file: DEFAULT_LOGO, mime: 'image/png', custom: false };
}

function saveCustom(buf) {
  const type = detectType(buf);
  if (!type) return false;
  reset();
  fs.writeFileSync(CUSTOM[type], buf);
  return true;
}

function reset() {
  for (const ext of ['png', 'jpg']) fs.rmSync(CUSTOM[ext], { force: true });
}

module.exports = { current, saveCustom, reset, detectType };
