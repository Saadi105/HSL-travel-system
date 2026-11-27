// Front-end smoke test: loads the real page + scripts in jsdom and drives the UI against the real server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsl-ui-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_PASSWORD = 'ui-test-password-1';
const app = require('../server/index.js');

let server; let base; let dom; let win; let doc;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = fn(); if (v) return v; } catch { /* keep waiting */ } await wait(25); }
  throw new Error(`Timed out waiting for: ${label}`);
}
const q = (sel) => doc.querySelector(sel);
const set = (sel, value) => { const el = q(sel); el.value = value; el.dispatchEvent(new win.Event('input', { bubbles: true })); el.dispatchEvent(new win.Event('change', { bubbles: true })); };

test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;

  let cookie = '';
  const jarFetch = async (url, opts = {}) => {
    const headers = { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) };
    const res = await fetch(new URL(url, base), { ...opts, headers });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return res;
  };
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  dom = new JSDOM(html, {
    url: `${base}/`, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  win = dom.window; doc = win.document;
  win.fetch = jarFetch;
  win.confirm = () => true;
  win.scrollTo = () => {};
  win.HTMLElement.prototype.scrollIntoView = () => {};
  // Real <script> tags share one global scope, so load the three files as a single unit.
  const code = ['api.js', 'views.js', 'app.js']
    .map((file) => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'))
    .join('\n;\n');
  win.eval(code);
});
test.after(() => { win.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('shows the sign-in screen first, with no credentials printed on it', async () => {
  await until(() => !q('#loginScreen').hidden, 'login screen');
  assert.ok(q('#appScreen').hidden);
  assert.ok(!doc.body.textContent.includes('admin123'));
  assert.equal(q('#loginPass').value, '');
  assert.match(q('.login-logo').getAttribute('src'), /\/api\/settings\/logo/);
});

test('wrong password shows an error, right password opens the dashboard', async () => {
  set('#loginUser', 'admin'); set('#loginPass', 'wrong');
  q('#loginForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  await until(() => !q('#loginError').hidden, 'login error');
  assert.match(q('#loginError').textContent, /Incorrect/);

  set('#loginPass', 'ui-test-password-1');
  q('#loginForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  await until(() => !q('#appScreen').hidden, 'app screen');
  await until(() => q('.strip'), 'dashboard stats');
  assert.match(q('#pageTitle').textContent, /Dashboard/);
  assert.equal(q('[data-nav="dashboard"]').getAttribute('aria-current'), 'page');
  assert.match(q('#recentBody').textContent, /No bookings yet/);
});

test('create form: client shows server validation messages', async () => {
  win.location.hash = '#/bookings/new';
  await until(() => q('#bookingForm'), 'booking form');
  assert.match(q('#b_terms').value, /04:00 hours/);
  q('#bookingForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  await until(() => !q('#formErrors').hidden, 'form errors');
  assert.match(q('#formErrors').textContent, /PNR/);
});

test('create a booking through the form and land on the PDF preview', async () => {
  set('#b_pnr', 'ui1234'); set('#b_status', 'Confirmed');
  set('.f-airline', 'Saudia'); set('.f-flightNo', 'sv723'); set('.f-origin', 'isb'); set('.f-destination', 'jed');
  set('.f-deptDate', '2026-11-08'); set('.f-deptTime', '17:45');
  set('.f-baggage', '"><img src=x onerror="window.__pwned=1">');
  set('.p-firstName', 'Ali'); set('.p-lastName', 'Khan');
  q('#addPax').dispatchEvent(new win.Event('click', { bubbles: true }));
  assert.equal(doc.querySelectorAll('[data-passenger]').length, 2);
  assert.match(q('#paxCounter').textContent, /2 of 9/);
  doc.querySelectorAll('[data-passenger]')[1].querySelector('[data-remove]').dispatchEvent(new win.Event('click', { bubbles: true }));
  assert.equal(doc.querySelectorAll('[data-passenger]').length, 1);

  q('#bookingForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  const frame = await until(() => q('iframe.pdf-frame'), 'pdf preview iframe');
  assert.match(frame.getAttribute('src'), /\/api\/bookings\/\d+\/pdf\?inline=1/);
  assert.match(q('.preview-bar a[download]').getAttribute('href'), /\/pdf$/);
  assert.match(q('.preview-bar').textContent, /UI1234/);
});

test('stored markup is escaped everywhere it is displayed (no XSS)', async () => {
  win.location.hash = '#/bookings';
  await until(() => q('#allBody .pnr'), 'bookings table');
  assert.match(q('#allBody').textContent, /UI1234/);
  assert.match(q('#allBody').textContent, /ALI KHAN/);

  win.location.hash = '#/bookings/1/edit';
  await until(() => q('#bookingForm .f-baggage'), 'edit form');
  assert.equal(q('.f-baggage').value, '"><img src=x onerror="window.__pwned=1">');
  assert.equal(win.__pwned, undefined);
  assert.equal(doc.querySelectorAll('img[src="x"]').length, 0);
  assert.equal(q('#b_pnr').value, 'UI1234');
});

test('list search filters results and delete removes the booking', async () => {
  win.location.hash = '#/bookings';
  await until(() => q('#allSearch'), 'search box');
  set('#allSearch', 'nothingmatches');
  await until(() => /No bookings (match that search|yet)/.test(q('#allBody').textContent), 'empty result');
  set('#allSearch', '');
  await until(() => q('[data-delete]'), 'delete button');
  q('[data-delete]').dispatchEvent(new win.Event('click', { bubbles: true }));
  await until(() => /No bookings (match that search|yet)/.test(q('#allBody').textContent), 'deleted');
});

test('save a flight with 50 seats, then add passengers from it and watch the seats drop', async () => {
  win.location.hash = '#/flights/new';
  await until(() => q('#flightForm'), 'flight form');
  set('.i-airline', 'Saudia'); set('.i-flightNo', 'sv900'); set('.i-origin', 'isb'); set('.i-destination', 'jed');
  set('.i-deptDate', '2026-12-08'); set('.i-deptTime', '17:45'); set('#i_seats', '50');
  q('#flightForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  await until(() => /#\/flights\/\d+$/.test(win.location.hash), 'flight page');
  await until(() => /50 seats left/.test(q('main').textContent), 'all seats free');

  const id = win.location.hash.match(/(\d+)$/)[1];
  win.location.hash = `#/flights/${id}/book`;
  await until(() => q('#bookingForm .f-saved'), 'booking form with saved flight');
  assert.equal(q('.f-flightNo').value, 'SV900');
  set('#b_pnr', 'seat01');
  set('.p-firstName', 'Sara'); set('.p-lastName', 'Noor');
  q('#bookingForm').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  await until(() => q('iframe.pdf-frame'), 'saved booking');

  win.location.hash = `#/flights/${id}`;
  await until(() => /49 seats left/.test(q('main').textContent), '49 seats left');
  assert.match(q('main').textContent, /SARA NOOR/);
});

test('settings page renders and navigation/footer links point at real routes', async () => {
  win.location.hash = '#/settings';
  await until(() => q('#logoFile'), 'settings');
  assert.ok(q('#pwForm'));
  const routes = new Set(['#/dashboard', '#/flights', '#/bookings/new', '#/bookings', '#/settings']);
  const links = [...doc.querySelectorAll('.nav a, .footer nav a')].map((a) => a.getAttribute('href'));
  assert.ok(links.length >= 8);
  assert.ok(q('#al_code'), 'airline logo form is there');
  links.forEach((h) => assert.ok(routes.has(h), `unexpected link ${h}`));
  assert.ok(q('#footerAgency').textContent.length > 0);
});

test('sign out returns to the sign-in screen', async () => {
  q('#logoutBtn').dispatchEvent(new win.Event('click', { bubbles: true }));
  await until(() => !q('#loginScreen').hidden && q('#appScreen').hidden, 'back to login');
});
