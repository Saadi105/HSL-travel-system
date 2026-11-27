// App start-up: sign-in, simple hash router, navigation, toasts, confirm dialog, install support.
(() => {
  const $ = (id) => document.getElementById(id);
  const ctx = { settings: {}, user: null, installPrompt: null, toast, confirm: confirmDialog };

  // ---------- toasts ----------
  function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  // ---------- friendly confirm box (falls back to the browser's own if <dialog> is unsupported) ----------
  function confirmDialog(message, { ok = 'OK', danger = false } = {}) {
    const dlg = $('confirmDialog');
    if (typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(message));
    $('confirmText').textContent = message;
    const okBtn = $('confirmOk');
    okBtn.textContent = ok;
    okBtn.className = `btn ${danger ? 'btn-danger-fill' : 'btn-primary'}`;
    return new Promise((resolve) => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
      dlg.returnValue = 'cancel';
      dlg.showModal();
      $('confirmCancel').focus();
    });
  }

  // ---------- screens ----------
  function showLogin() {
    $('appScreen').hidden = true;
    $('loginScreen').hidden = false;
    $('loginPass').value = '';
    $('loginUser').focus();
  }

  function showApp(user) {
    ctx.user = user;
    $('loginScreen').hidden = true;
    $('appScreen').hidden = false;
    $('userName').textContent = `Signed in as ${user.username}`;
    $('terminalName').textContent = ctx.settings.terminalName || user.terminalName || '';
    $('footerAgency').textContent = ctx.settings.agencyName || 'HSL TRAVEL & TOURS';
    const contact = [ctx.settings.agencyPhone, ctx.settings.agencyEmail, ctx.settings.agencyAddress].filter(Boolean).join(' | ');
    $('footerContact').textContent = contact;
    $('footerContact').hidden = !contact;
    $('year').textContent = new Date().getFullYear();
    route();
  }

  // ---------- router ----------
  const TITLES = {
    dashboard: 'Dashboard',
    flights: 'Flights and seats',
    flightNew: 'Add flight with seats',
    flightEdit: 'Edit flight',
    flight: 'Flight',
    bookings: 'All bookings',
    new: 'New booking',
    edit: 'Edit booking',
    preview: 'Reservation PDF',
    settings: 'Settings',
  };
  const NAV_OF = { flightNew: 'flights', flightEdit: 'flights', flight: 'flights', edit: 'bookings', preview: 'bookings' };

  function setActive(name) {
    const nav = NAV_OF[name] || name;
    document.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  async function route() {
    if ($('appScreen').hidden) return;
    closeMenu();
    const [path, queryText = ''] = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?');
    const parts = path.split('/');
    const query = new URLSearchParams(queryText);
    const num = (i) => Number(parts[i]);
    let name; let run;

    if (parts[0] === 'flights' && parts[1] === 'new') { name = 'flightNew'; run = () => views.flightForm(ctx); }
    else if (parts[0] === 'flights' && parts[1] && parts[2] === 'edit') { name = 'flightEdit'; run = () => views.flightForm(ctx, num(1)); }
    else if (parts[0] === 'flights' && parts[1] && parts[2] === 'book') { name = 'new'; run = () => views.bookingForm(ctx, null, { inventoryId: num(1) }); }
    else if (parts[0] === 'flights' && parts[1]) { name = 'flight'; run = () => views.flightDetail(ctx, num(1)); }
    else if (parts[0] === 'flights') { name = 'flights'; run = () => views.flightsList(ctx, query); }
    else if (parts[0] === 'bookings' && parts[1] === 'new') { name = 'new'; run = () => views.bookingForm(ctx); }
    else if (parts[0] === 'bookings' && parts[1] && parts[2] === 'edit') { name = 'edit'; run = () => views.bookingForm(ctx, num(1)); }
    else if (parts[0] === 'bookings' && parts[1]) { name = 'preview'; run = () => views.preview(ctx, num(1)); }
    else if (parts[0] === 'bookings') { name = 'bookings'; run = () => views.bookings(ctx, query); }
    else if (parts[0] === 'settings') { name = 'settings'; run = () => views.settings(ctx); }
    else { name = 'dashboard'; run = () => views.dashboard(ctx); }

    $('pageTitle').textContent = TITLES[name];
    document.title = `${TITLES[name]} | HSL Travel & Tours`;
    setActive(name);
    try {
      await run();
      window.scrollTo(0, 0);
    } catch (err) {
      if (err.status === 401) return;
      $('main').innerHTML = `<div class="panel"><div class="alert alert-error" style="margin:0 0 14px">${views.esc(err.message)}</div>
        <a class="btn" href="#/dashboard">Back to dashboard</a></div>`;
    }
  }
  window.addEventListener('hashchange', route);

  // ---------- quick search in the top bar ----------
  $('quickSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('quickSearchInput').value.trim();
    location.hash = q ? `#/bookings?q=${encodeURIComponent(q)}` : '#/bookings';
    $('quickSearchInput').value = '';
  });

  // ---------- mobile menu ----------
  function openMenu() { document.body.classList.add('menu-open'); $('scrim').hidden = false; $('menuBtn').setAttribute('aria-expanded', 'true'); }
  function closeMenu() { document.body.classList.remove('menu-open'); $('scrim').hidden = true; $('menuBtn').setAttribute('aria-expanded', 'false'); }
  $('menuBtn').addEventListener('click', () => (document.body.classList.contains('menu-open') ? closeMenu() : openMenu()));
  $('scrim').addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  // ---------- auth ----------
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('loginError');
    err.hidden = true;
    const btn = $('loginBtn');
    btn.disabled = true; btn.textContent = 'Signing in...';
    try {
      const user = await api.post('/api/auth/login', { username: $('loginUser').value, password: $('loginPass').value });
      location.hash = '#/dashboard';
      showApp(user);
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Sign in';
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    try { await api.post('/api/auth/logout'); } catch { /* ignore */ }
    showLogin();
  });

  window.addEventListener('auth:expired', () => {
    if (!$('appScreen').hidden) { toast('Your session has expired. Please sign in again.', 'err'); showLogin(); }
  });

  // ---------- install as an app + offline hints ----------
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ctx.installPrompt = e; });
  window.addEventListener('offline', () => toast("You're offline. Changes can't be saved until the connection is back.", 'err'));
  window.addEventListener('online', () => toast("You're back online.", 'ok'));
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { /* app works without it */ }));
  }

  // ---------- suggestions for airline and airport fields ----------
  const AIRLINES = [
    // Pakistan
    'Pakistan International Airlines', 'Airblue', 'Serene Air', 'AirSial', 'Fly Jinnah',
    // Saudi Arabia
    'Saudia', 'flyadeal', 'flynas', 'Riyadh Air',
    // United Arab Emirates
    'Emirates', 'Etihad Airways', 'flydubai', 'Air Arabia', 'Air Arabia Abu Dhabi',
    // Other Gulf airlines
    'Qatar Airways', 'Gulf Air', 'Kuwait Airways', 'Jazeera Airways', 'Oman Air', 'SalamAir',
    // Others
    'Turkish Airlines',
  ];
  function fillSuggestions() {
    $('airlines').innerHTML = AIRLINES.map((a) => `<option value="${views.esc(a)}"></option>`).join('');
    $('airports').innerHTML = (ctx.settings.airports || []).map((a) => `<option value="${views.esc(a.code)}">${views.esc(a.city)}</option>`).join('');
  }

  // Decorative seat strip on the sign-in screen.
  function drawLoginSeats() {
    const el = $('loginSeats');
    if (el) el.innerHTML = Array.from({ length: 50 }, (_, i) => `<i${[2, 3, 4, 9, 10, 17, 18, 19, 25, 26, 31, 38, 39, 44].includes(i) ? ' class="taken"' : ''}></i>`).join('');
  }

  // ---------- start ----------
  (async function start() {
    $('startupNotice').hidden = true;
    drawLoginSeats();
    try { ctx.settings = await api.get('/api/settings/public'); } catch { /* use defaults */ }
    fillSuggestions();
    try {
      showApp(await api.get('/api/auth/me'));
    } catch {
      showLogin();
    }
  })();
})();
