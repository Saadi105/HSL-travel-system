// End-to-end API tests. Run with:  npm test
// They start the real server against a temporary database, so your real data is never touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsl-test-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_PASSWORD = 'test-password-123';
process.env.PORT = '0';

const app = require('../server/index.js');
let server; let base; let cookie = '';

const call = async (method, url, body, headers = {}) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
};

const sample = (over = {}) => ({
  pnr: 'abc123', status: 'Confirmed', agentName: 'HSL TRAVEL ISB', issuedBy: 'ADMIN', issueDate: '2026-10-26', terms: '1- Test terms',
  flights: [{ airline: 'Saudia', flightNo: 'SV723', origin: 'isb', destination: 'jed', statusCode: 'HK01', deptDate: '2026-10-29', deptTime: '10:30', arrDate: '2026-10-29', arrTime: '14:20', baggage: '2 PC', meal: 'Yes' }],
  passengers: [{ title: 'MR', firstName: 'Muhammad', middleName: '', lastName: 'Ahmed', type: 'Adult', passportNo: 'pk9281723', ticketNo: '065-4928172930', meal: 'Yes' }],
  ...over,
});

test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('API is locked until you sign in', async () => {
  assert.equal((await call('GET', '/api/bookings')).status, 401);
  assert.equal((await call('GET', '/api/bookings/stats')).status, 401);
  assert.equal((await call('GET', '/api/bookings/1/pdf')).status, 401);
});

test('wrong password is rejected, right password signs in', async () => {
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'nope' })).status, 401);
  const ok = await call('POST', '/api/auth/login', { username: 'admin', password: 'test-password-123' });
  assert.equal(ok.status, 200);
  assert.ok(cookie.startsWith('hsl_sid='));
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(ok.headers.get('set-cookie'), /SameSite=Strict/i);
  assert.equal((await call('GET', '/api/auth/me')).status, 200);
});

test('password is stored hashed, never in plain text', () => {
  const Database = require('better-sqlite3');
  const row = new Database(path.join(tmp, 'hsl.sqlite'), { readonly: true }).prepare('SELECT password_hash FROM users').get();
  assert.match(row.password_hash, /^scrypt\$/);
  assert.ok(!row.password_hash.includes('test-password-123'));
});

let bookingId;
test('create, read, list, search and stats', async () => {
  const created = await call('POST', '/api/bookings', sample());
  assert.equal(created.status, 201);
  bookingId = created.data.id;
  assert.equal(created.data.pnr, 'ABC123');
  assert.equal(created.data.flights[0].origin, 'ISB');
  assert.equal(created.data.passengers[0].firstName, 'MUHAMMAD');
  assert.match(created.data.bookingId, /^HSL-\d{6}$/);

  assert.equal((await call('GET', `/api/bookings/${bookingId}`)).data.pnr, 'ABC123');
  assert.equal((await call('GET', '/api/bookings?q=ahmed')).data.length, 1);
  assert.equal((await call('GET', '/api/bookings?q=zzzz')).data.length, 0);
  assert.equal((await call('GET', '/api/bookings?status=Ticketed')).data.length, 0);
  assert.equal((await call('GET', '/api/bookings/stats')).data.confirmed, 1);
});

test('duplicate PNR is refused', async () => {
  const dup = await call('POST', '/api/bookings', sample());
  assert.equal(dup.status, 409);
});

test('validation rejects bad input with readable messages', async () => {
  const bad = await call('POST', '/api/bookings', sample({
    pnr: 'x', status: 'Whatever', issueDate: '2026-13-45',
    flights: [{ airline: '', flightNo: '??', origin: 'ISBX', destination: 'ISB', deptDate: 'nope', deptTime: '25:99' }],
    passengers: [],
  }));
  assert.equal(bad.status, 400);
  assert.ok(bad.data.errors.length >= 6);
  const tooMany = await call('POST', '/api/bookings', sample({ pnr: 'MANY99', passengers: Array(10).fill(sample().passengers[0]) }));
  assert.equal(tooMany.status, 400);
  const script = await call('POST', '/api/bookings', sample({ pnr: 'XSS001', passengers: [{ ...sample().passengers[0], firstName: '<script>alert(1)</script>' }] }));
  assert.equal(script.status, 400);
});

test('SQL injection text is treated as plain data', async () => {
  const r = await call('GET', `/api/bookings?q=${encodeURIComponent("' OR 1=1; DROP TABLE bookings;--")}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.length, 0);
  assert.equal((await call('GET', '/api/bookings')).data.length, 1);
});

test('update keeps the same booking and replaces flights/passengers', async () => {
  const body = sample({ status: 'Ticketed', passengers: [sample().passengers[0], { ...sample().passengers[0], firstName: 'Fatima', title: 'MRS' }] });
  const res = await call('PUT', `/api/bookings/${bookingId}`, body);
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'Ticketed');
  assert.equal(res.data.passengers.length, 2);
  assert.equal((await call('GET', '/api/bookings')).data.length, 1);
});

test('PDF is a real, valid, multi-field document', async () => {
  const res = await call('GET', `/api/bookings/${bookingId}/pdf`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/pdf/);
  assert.match(res.headers.get('content-disposition'), /attachment; filename="HSL-Reservation-ABC123\.pdf"/);
  assert.equal(res.data.subarray(0, 5).toString(), '%PDF-');
  assert.ok(res.data.length > 5000);
  const inline = await call('GET', `/api/bookings/${bookingId}/pdf?inline=1`);
  assert.match(inline.headers.get('content-disposition'), /^inline/);
});

test('logo upload accepts real images only, and can be reset', async () => {
  const png = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'logo.png'));
  const fake = await call('POST', '/api/settings/logo', Buffer.from('<svg onload=alert(1)>'), { 'Content-Type': 'image/png' });
  assert.equal(fake.status, 400);
  const svg = await call('POST', '/api/settings/logo', Buffer.from('<svg/>'), { 'Content-Type': 'image/svg+xml' });
  assert.equal(svg.status, 400);
  const ok = await call('POST', '/api/settings/logo', png, { 'Content-Type': 'image/png' });
  assert.equal(ok.status, 200);
  assert.ok(fs.existsSync(path.join(tmp, 'uploads', 'logo.png')));
  assert.equal((await call('GET', '/api/settings/public')).data.customLogo, true);
  assert.equal((await call('DELETE', '/api/settings/logo')).status, 200);
  assert.equal((await call('GET', '/api/settings/public')).data.customLogo, false);
});

test('cross-site writes are blocked', async () => {
  const r = await call('POST', '/api/bookings', sample({ pnr: 'EVIL01' }), { Origin: 'https://evil.example' });
  assert.equal(r.status, 403);
});

test('security headers are present', async () => {
  const r = await call('GET', '/api/health');
  assert.ok(r.headers.get('content-security-policy'));
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('delete removes the booking and its children', async () => {
  assert.equal((await call('DELETE', `/api/bookings/${bookingId}`)).status, 200);
  assert.equal((await call('GET', `/api/bookings/${bookingId}`)).status, 404);
  const Database = require('better-sqlite3');
  const db = new Database(path.join(tmp, 'hsl.sqlite'), { readonly: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM flights').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM passengers').get().n, 0);
});

test('data survives a restart (stored in the SQLite file, not in memory)', async () => {
  await call('POST', '/api/bookings', sample({ pnr: 'KEEP01' }));
  const Database = require('better-sqlite3');
  const fresh = new Database(path.join(tmp, 'hsl.sqlite'), { readonly: true });
  assert.equal(fresh.prepare("SELECT COUNT(*) n FROM bookings WHERE pnr='KEEP01'").get().n, 1);
});

// ---------------------------------------------------------------- flights & seats
const flightBody = (over = {}) => ({
  airline: 'Saudia', flightNo: 'SV723', origin: 'ISB', destination: 'JED', statusCode: 'HK01',
  deptDate: '2030-12-08', deptTime: '17:45', arrDate: '', arrTime: '', baggage: '2 PC', meal: 'Yes', totalSeats: 5, notes: '', ...over,
});
const person = (n, over = {}) => ({ title: 'MR', firstName: `Person${String.fromCharCode(65 + n)}`, middleName: '', lastName: 'Test', type: 'Adult', passportNo: '', ticketNo: '', meal: 'Yes', ...over });
const seatBooking = (inventoryId, pnr, people, over = {}) => sample({
  pnr, passengers: people,
  flights: [{ ...sample().flights[0], flightNo: 'SV723', deptDate: '2030-12-08', inventoryId }], ...over,
});

test('saved flights: create, duplicate refused, list shows seats left', async () => {
  await call('POST', '/api/auth/login', { username: 'admin', password: 'test-password-123' });
  const made = await call('POST', '/api/inventory', flightBody());
  assert.equal(made.status, 201);
  assert.equal(made.data.totalSeats, 5);
  assert.equal(made.data.seatsLeft, 5);
  assert.equal((await call('POST', '/api/inventory', flightBody())).status, 409);
  assert.equal((await call('POST', '/api/inventory', flightBody({ totalSeats: -1, flightNo: 'SV724' }))).status, 400);
  const list = await call('GET', '/api/inventory');
  assert.equal(list.data.find((f) => f.id === made.data.id).seatsLeft, 5);
});

test('seats: passengers use seats, infants and cancelled bookings do not, oversell is blocked', async () => {
  const flightId = (await call('GET', '/api/inventory')).data.find((f) => f.flightNo === 'SV723').id;
  const seatsLeft = async () => (await call('GET', `/api/inventory/${flightId}`)).data.seatsLeft;

  // 3 adults + 1 infant = 3 seats
  const a = await call('POST', '/api/bookings', seatBooking(flightId, 'SEAT01', [person(0), person(1), person(2), person(3, { type: 'Infant' })]));
  assert.equal(a.status, 201);
  assert.equal(await seatsLeft(), 2);

  // 3 more people don't fit in the 2 seats left
  const over = await call('POST', '/api/bookings', seatBooking(flightId, 'SEAT02', [person(4), person(5), person(6)]));
  assert.equal(over.status, 409);
  assert.match(over.data.error, /only 2 seat/);

  // 2 do fit, and the flight is then full
  const b = await call('POST', '/api/bookings', seatBooking(flightId, 'SEAT02', [person(4), person(5)]));
  assert.equal(b.status, 201);
  assert.equal(await seatsLeft(), 0);

  // cancelling a booking gives its seats back; re-confirming it is checked again
  assert.equal((await call('PATCH', `/api/bookings/${b.data.id}/status`, { status: 'Cancelled' })).status, 200);
  assert.equal(await seatsLeft(), 2);
  await call('POST', '/api/bookings', seatBooking(flightId, 'SEAT03', [person(7), person(8)]));
  assert.equal(await seatsLeft(), 0);
  assert.equal((await call('PATCH', `/api/bookings/${b.data.id}/status`, { status: 'Confirmed' })).status, 409);

  // the saved flight can't be shrunk below what is used, or deleted while bookings use it
  assert.equal((await call('PUT', `/api/inventory/${flightId}`, flightBody({ totalSeats: 3 }))).status, 409);
  assert.equal((await call('DELETE', `/api/inventory/${flightId}`)).status, 409);
  assert.equal((await call('GET', `/api/inventory/${flightId}`)).data.manifest.length >= 5, true);
});

test('a plain booking is capped at 9 passengers, a saved flight is not', async () => {
  const ten = Array.from({ length: 10 }, (_, i) => person(i));
  assert.equal((await call('POST', '/api/bookings', sample({ pnr: 'BIG001', passengers: ten }))).status, 400);
  const id = (await call('POST', '/api/inventory', flightBody({ flightNo: 'SV800', totalSeats: 60 }))).data.id;
  const ok = await call('POST', '/api/bookings', sample({
    pnr: 'BIG002', passengers: ten, flights: [{ ...sample().flights[0], flightNo: 'SV800', deptDate: '2030-12-08', inventoryId: id }],
  }));
  assert.equal(ok.status, 201);
});

test('e-ticket number is optional, but must look right when given', async () => {
  const none = await call('POST', '/api/bookings', sample({ pnr: 'NOTKT1', passengers: [person(0, { ticketNo: '' })] }));
  assert.equal(none.status, 201);
  const bad = await call('POST', '/api/bookings', sample({ pnr: 'NOTKT2', passengers: [person(0, { ticketNo: 'abc' })] }));
  assert.equal(bad.status, 400);
  const pdf = await call('GET', `/api/bookings/${none.data.id}/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 4).toString(), '%PDF');
});

test('airline logos: Saudia is built in, custom ones can be added and removed', async () => {
  const list = (await call('GET', '/api/settings/airlines')).data;
  assert.ok(list.find((a) => a.code === 'SV'));
  const png = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'logo.png'));
  assert.equal((await call('POST', '/api/settings/airlines/EK', Buffer.from('not an image'), { 'Content-Type': 'image/png' })).status, 400);
  assert.equal((await call('POST', '/api/settings/airlines/EK', png, { 'Content-Type': 'image/png' })).status, 200);
  assert.ok(fs.existsSync(path.join(tmp, 'uploads', 'airlines', 'EK.png')));
  assert.equal((await call('DELETE', '/api/settings/airlines/EK')).status, 200);
  assert.equal((await call('POST', '/api/settings/airlines/TOOLONG', png, { 'Content-Type': 'image/png' })).status, 400);
  // the Saudia booking PDF is bigger than the same booking on an airline with no logo (the logo image is embedded)
  const sv = (await call('POST', '/api/bookings', sample({ pnr: 'LOGO01' }))).data.id;
  const xx = (await call('POST', '/api/bookings', sample({ pnr: 'LOGO02', flights: [{ ...sample().flights[0], flightNo: 'ZZ123', airline: 'Zed Air' }] }))).data.id;
  const svPdf = (await call('GET', `/api/bookings/${sv}/pdf`)).data;
  const xxPdf = (await call('GET', `/api/bookings/${xx}/pdf`)).data;
  assert.ok(svPdf.length > xxPdf.length, 'Saudia logo should be embedded in the PDF');
});

test('sign out ends the session', async () => {
  await call('POST', '/api/auth/logout');
  assert.equal((await call('GET', '/api/bookings')).status, 401);
});
