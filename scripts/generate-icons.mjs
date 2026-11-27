// Builds the favicon, touch icons and social-share image from public/assets/logo.png.
// Run with:  npm run icons
// If you replace logo.png with a higher-resolution original, run this again.
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets');
const logoPath = path.join(assets, 'logo.png');
const out = (name) => path.join(assets, 'icons', name);

const meta = await sharp(logoPath).metadata();

// The "mark" (swoosh + plane) is the upper-right part of the logo. The lettering and tagline
// are unreadable at favicon sizes, so they are cropped out.
const left = Math.round(meta.width * 0.6);
const top = Math.round(meta.height * 0.03);
const mark = await sharp(logoPath)
  .extract({ left, top, width: meta.width - left, height: Math.round(meta.height * 0.55) })
  .toBuffer();

// Square, white canvas with a little breathing room.
async function squareIcon(size) {
  const inner = Math.round(size * 0.88);
  const resized = await sharp(mark).resize(inner, inner, { fit: 'contain', background: '#ffffff' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } })
    .composite([{ input: resized, gravity: 'center' }])
    .png()
    .toBuffer();
}

for (const size of [16, 32, 48, 192, 512]) {
  await writeFile(out(`icon-${size}.png`), await squareIcon(size));
}
await writeFile(out('apple-touch-icon.png'), await squareIcon(180));

// Social-share image 1200x630: full logo centred on white.
const logoForShare = await sharp(logoPath).resize({ height: 540, kernel: 'lanczos3' }).png().toBuffer();
await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ffffff' } })
  .composite([{ input: logoForShare, gravity: 'center' }])
  .png()
  .toFile(out('social-share.png'));

// favicon.ico (PNG-in-ICO) from the 16 / 32 / 48 renders.
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((s) => readFile(out(`icon-${s}.png`))));
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = pngs.map((png, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(sizes[i], 0);
  e.writeUInt8(sizes[i], 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(png.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += png.length;
  return e;
});
await writeFile(path.join(assets, '..', 'favicon.ico'), Buffer.concat([header, ...entries, ...pngs]));

console.log('Icons generated in public/assets/icons and public/favicon.ico');
