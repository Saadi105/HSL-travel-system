// Each function here draws one screen into <main> and wires up its buttons.
// Anything that came from the database or the user goes through esc() before it is placed in HTML,
// so stored text can never run as code.
const views = (() => {
  const main = () => document.getElementById('main');
  const STATUSES = ['On Hold', 'Confirmed', 'Ticketed', 'Cancelled'];

  // ------------------------------------------------------------ small helpers
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cls = (status) => String(status).replace(/\s+/g, '-');
  const badge = (status) => `<span class="badge badge-${cls(esc(status))}">${esc(status)}</span>`;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`; };
  const shortDate = (iso) => { const [, m, d] = iso.split('-'); return `${d} ${MONTHS[Number(m) - 1]}`; };
  const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the user's own timezone
  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const loading = (text = 'Loading...') => { main().innerHTML = `<div class="loading">${esc(text)}</div>`; };
  const arrow = (a, b) => `${esc(a)}<span>→</span>${esc(b)}`;
  const routeText = (flights) => flights.map((f) => `${esc(f.origin)}–${esc(f.destination)}`).join(' → ');
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /** One small square per seat: filled = taken, empty = free. */
  const seatStrip = (used, total, size = '') =>
    `<div class="seats ${size}" role="img" aria-label="${used} of ${total} seats taken">${Array.from({ length: total }, (_, i) => `<i${i < used ? ' class="taken"' : ''}></i>`).join('')}</div>`;

  const statusSelect = (b) =>
    `<select class="status-select status-${cls(esc(b.status))}" data-status="${b.id}" aria-label="Status of ${esc(b.pnr)}">${STATUSES.map((s) => `<option${s === b.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`;

  const DEFAULT_TERMS = [
    '1- Passenger should report at check-in counter at least 04:00 hours prior to flight.',
    '2- Tickets are non-refundable and non-changeable any time.',
  ].join('\n');

  /** Shows a list of problems inside an error box. */
  function showErrors(box, err) {
    const list = err.details?.length ? err.details : [err.message];
    box.innerHTML = `<b>Please fix ${list.length === 1 ? 'this' : 'these'}:</b><ul>${list.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /** Wires status dropdowns inside `root` so a change is saved straight away. */
  function wireStatusSelects(root, ctx, onDone) {
    root.addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-status]');
      if (!sel) return;
      const previous = [...sel.options].find((o) => o.defaultSelected)?.value;
      try {
        await api.patch(`/api/bookings/${sel.dataset.status}/status`, { status: sel.value });
        ctx.toast(`Status changed to ${sel.value}.`, 'ok');
        onDone();
      } catch (err) {
        ctx.toast(err.message, 'err');
        if (previous) sel.value = previous;
      }
    });
  }

  // ------------------------------------------------------------ dashboard
  async function dashboard(ctx) {
    loading();
    const [stats, flights, upcoming, recent] = await Promise.all([
      api.get('/api/bookings/stats'), api.get('/api/inventory?scope=upcoming'), api.get(`/api/bookings/upcoming?from=${today()}`), api.get('/api/bookings'),
    ]);
    const tracked = flights.filter((f) => f.seatsLeft !== null);
    const hour = new Date().getHours();
    const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const seatsLeft = tracked.reduce((n, f) => n + f.seatsLeft, 0);

    main().innerHTML = `
      <div class="page-head">
        <div><h2>${greet}, ${esc(ctx.user?.username || '')}.</h2>
          <p>${stats.total ? `${plural(stats.total, 'booking', 'bookings')}${tracked.length ? ` and ${seatsLeft} unsold seat${seatsLeft === 1 ? '' : 's'} on ${plural(tracked.length, 'flight', 'flights')}` : ''}.` : 'Nothing here yet. Save a flight with its seats, or start a booking.'}</p></div>
        <div class="actions-row">
          <a class="btn" href="#/flights/new">Add flight with seats</a>
          <a class="btn btn-primary" href="#/bookings/new">New booking</a>
        </div>
      </div>

      <div class="strip">
        <div><div class="num">${stats.total}</div><div class="lbl">Bookings</div></div>
        <div><div class="num">${stats.confirmed}</div><div class="lbl">Confirmed</div></div>
        <div><div class="num">${stats.ticketed}</div><div class="lbl">Ticketed</div></div>
        <div><div class="num">${stats.onHold}</div><div class="lbl">On hold</div></div>
      </div>

      <div class="two-col">
        <section class="panel">
          <div class="panel-head"><div><h3>Next departures</h3><p>From your live bookings</p></div></div>
          ${upcoming.length ? `<ul class="board">${upcoming.map((u) => `
            <li><a href="#/bookings/${u.id}" style="display:contents">
              <div class="when">${esc(u.deptTime)}<small>${esc(shortDate(u.deptDate))}</small></div>
              <div><div class="route">${arrow(u.origin, u.destination)}</div><div class="meta">${esc(u.airline)} ${esc(u.flightNo)} · <span class="mono">${esc(u.pnr)}</span> · ${plural(u.passengers, 'passenger', 'passengers')}</div></div>
              ${badge(u.status)}
            </a></li>`).join('')}</ul>`
            : `<div class="empty-box"><h3>No upcoming departures</h3><p>Flights from your bookings show up here, earliest first.</p></div>`}
        </section>

        <section class="panel">
          <div class="panel-head"><div><h3>Flights and seats</h3><p>Seats you hold and what is still free</p></div><a class="btn btn-sm" href="#/flights">See all</a></div>
          ${tracked.length ? tracked.slice(0, 4).map((f) => `
            <div class="mini-block">
              <div class="line"><a href="#/flights/${f.id}">${arrow(f.origin, f.destination)} · ${esc(f.flightNo)} · ${esc(shortDate(f.deptDate))}</a><span><b>${f.seatsLeft}</b> left of ${f.totalSeats}</span></div>
              ${seatStrip(f.seatsUsed, f.totalSeats, 'seats-sm')}
            </div>`).join('')
            : `<div class="empty-box"><h3>No seats saved yet</h3><p>Hold 50 seats on a flight? Save the flight once with its seat count, then add passenger names whenever you have them.</p><a class="btn btn-primary" href="#/flights/new">Add flight with seats</a></div>`}
        </section>
      </div>

      <section class="panel">
        <div class="panel-head"><div><h3>Recent bookings</h3></div><a class="btn btn-sm" href="#/bookings">See all</a></div>
        <div class="table-wrap"><table>
          <thead><tr><th>PNR</th><th>Passengers</th><th>Route</th><th>Status</th><th></th></tr></thead>
          <tbody id="recentBody">${recent.length ? recent.slice(0, 5).map((b) => `<tr>
            <td><a class="pnr" href="#/bookings/${b.id}">${esc(b.pnr)}</a><span class="sub">${esc(b.bookingId)}</span></td>
            <td><b>${esc(b.passengers[0] ? `${b.passengers[0].firstName} ${b.passengers[0].lastName}` : '-')}</b>${b.passengers.length > 1 ? `<span class="sub">+${b.passengers.length - 1} more</span>` : ''}</td>
            <td class="nowrap">${routeText(b.flights)}</td>
            <td>${statusSelect(b)}</td>
            <td class="actions"><a class="btn btn-sm" href="#/bookings/${b.id}">Open</a></td></tr>`).join('')
            : `<tr><td colspan="5" class="empty">No bookings yet. Use <b>New booking</b> to create the first one.</td></tr>`}</tbody>
        </table></div>
      </section>`;
    wireStatusSelects(document.getElementById('recentBody'), ctx, () => dashboard(ctx));
  }

  // ------------------------------------------------------------ flights & seats: list
  const seatsLine = (f) => (f.seatsLeft === null
    ? `<p class="muted">Seats are not counted for this flight.</p>`
    : `${seatStrip(f.seatsUsed, f.totalSeats)}<div class="count"><b>${f.seatsLeft}</b> seat${f.seatsLeft === 1 ? '' : 's'} left <span class="muted">of ${f.totalSeats}</span></div>`);

  async function flightsList(ctx, query) {
    main().innerHTML = `
      <div class="page-head">
        <div><h2>Flights and seats</h2><p>Save a flight with the seats you hold. Add passenger names whenever you have them.</p></div>
        <a class="btn btn-primary" href="#/flights/new">Add flight with seats</a>
      </div>
      <div class="toolbar">
        <input id="flSearch" type="search" placeholder="Search flight, route or passenger" aria-label="Search flights" value="${esc(query.get('q') || '')}">
        <select id="flScope" aria-label="Which flights"><option value="upcoming">Upcoming flights</option><option value="all"${query.get('scope') === 'all' ? ' selected' : ''}>All flights</option></select>
      </div>
      <div id="flList"><div class="loading">Loading...</div></div>`;
    const list = document.getElementById('flList');
    const search = document.getElementById('flSearch');
    const scope = document.getElementById('flScope');

    async function load() {
      try {
        const rows = await api.get(`/api/inventory?scope=${scope.value}&q=${encodeURIComponent(search.value)}`);
        if (!rows.length) {
          list.innerHTML = `<section class="panel"><div class="empty-box"><h3>${search.value ? 'No flights match that search' : 'No saved flights yet'}</h3>
            <p>${search.value ? 'Try a different flight number or name.' : 'Bought 50 seats on SV723? Save the flight once with 50 seats, then add passengers as you get their details.'}</p>
            ${search.value ? '' : '<a class="btn btn-primary" href="#/flights/new">Add your first flight</a>'}</div></section>`;
          return;
        }
        list.innerHTML = `<div class="block-list">${rows.map((f) => `
          <article class="block-card">
            <div><h3><a href="#/flights/${f.id}">${arrow(f.origin, f.destination)}</a></h3>
              <div class="meta">${esc(f.airline)} ${esc(f.flightNo)} · ${esc(fmtDate(f.deptDate))}, ${esc(f.deptTime)}</div></div>
            ${seatsLine(f)}
            <div class="row">
              ${f.seatsLeft === 0 ? '<span class="tag">Full</span>' : `<a class="btn btn-primary btn-sm" href="#/flights/${f.id}/book">Add passengers</a>`}
              <a class="btn btn-sm" href="#/flights/${f.id}">Open</a>
            </div>
          </article>`).join('')}</div>`;
      } catch (err) { list.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`; }
    }
    search.addEventListener('input', debounce(load));
    scope.addEventListener('change', load);
    load();
  }

  // ------------------------------------------------------------ flights & seats: detail
  async function flightDetail(ctx, id) {
    loading();
    const f = await api.get(`/api/inventory/${id}`);
    const hasTickets = f.manifest.some((m) => m.ticketNo);
    main().innerHTML = `
      <div class="page-head">
        <div><h2>${arrow(f.origin, f.destination)}</h2>
          <p>${esc(f.airline)} ${esc(f.flightNo)} · ${esc(fmtDate(f.deptDate))}, ${esc(f.deptTime)}${f.arrTime ? ` to ${esc(f.arrTime)}` : ''}${f.baggage ? ` · ${esc(f.baggage)}` : ''}</p></div>
        <div class="actions-row">
          <a class="btn" href="#/flights/${f.id}/edit">Edit flight</a>
          <button class="btn btn-danger" type="button" id="delFlight">Delete</button>
          ${f.seatsLeft === 0 ? '' : `<a class="btn btn-primary" href="#/flights/${f.id}/book">Add passengers</a>`}
        </div>
      </div>

      <section class="panel">
        ${f.seatsLeft === null
          ? `<div class="panel-head"><div><h3>Seats are not counted</h3><p>Edit the flight and enter how many seats you hold to start counting.</p></div></div>`
          : `<div class="panel-head"><div><h3><span style="font-size:30px">${f.seatsLeft}</span> seat${f.seatsLeft === 1 ? '' : 's'} left</h3>
              <p>${f.seatsUsed} of ${f.totalSeats} taken. Cancelled bookings and infants don't use a seat.</p></div></div>
            ${seatStrip(f.seatsUsed, f.totalSeats, 'seats-lg')}
            <div class="legend"><span class="t">Taken</span><span>Free</span></div>`}
        ${f.notes ? `<p class="muted" style="margin-top:14px">${esc(f.notes)}</p>` : ''}
      </section>

      <section class="panel">
        <div class="panel-head"><div><h3>Passengers on this flight</h3><p>${f.manifest.length ? `${plural(f.manifest.length, 'passenger', 'passengers')} across ${plural(f.bookingsCount, 'booking', 'bookings')}` : 'No names added yet.'}</p></div>
          ${f.seatsLeft === 0 ? '' : `<a class="btn btn-sm btn-primary" href="#/flights/${f.id}/book">Add passengers</a>`}</div>
        ${f.manifest.length ? `<div class="table-wrap"><table>
          <thead><tr><th>Passenger</th><th>Type</th><th>PNR</th><th>Status</th>${hasTickets ? '<th>Ticket no.</th>' : ''}</tr></thead>
          <tbody>${f.manifest.map((m) => `<tr>
            <td><b>${esc(m.name)}</b></td><td>${esc(m.type)}${m.type === 'Infant' ? '<span class="sub">no seat</span>' : ''}</td>
            <td><a class="pnr" href="#/bookings/${m.bookingId}">${esc(m.pnr)}</a></td><td>${badge(m.status)}</td>
            ${hasTickets ? `<td class="mono">${esc(m.ticketNo || '-')}</td>` : ''}</tr>`).join('')}</tbody>
        </table></div>`
          : `<div class="empty-box"><h3>No passengers yet</h3><p>${f.seatsLeft === null ? 'Add passengers whenever you have them.' : `All ${f.totalSeats} seats are free. Add passengers now or come back later.`}</p>
              <a class="btn btn-primary" href="#/flights/${f.id}/book">Add passengers</a></div>`}
      </section>`;

    document.getElementById('delFlight').addEventListener('click', async () => {
      if (!(await ctx.confirm(`Delete the saved flight ${f.flightNo} on ${fmtDate(f.deptDate)}?`, { ok: 'Delete flight', danger: true }))) return;
      try { await api.del(`/api/inventory/${f.id}`); ctx.toast('Flight deleted.', 'ok'); location.hash = '#/flights'; }
      catch (err) { ctx.toast(err.message, 'err'); }
    });
  }

  // ------------------------------------------------------------ shared: flight cards inside a booking
  const field = (cls2, label, attrs = '', value = '', extra = '') =>
    `<div class="field ${extra}"><label>${label}</label><input class="${cls2}" value="${esc(value)}" ${attrs}></div>`;

  /** Label for the "saved flight" drop-down, e.g. "SV723 · ISB-JED · 08 Nov · 18 seats left". */
  const savedLabel = (s) => `${s.flightNo} · ${s.origin}-${s.destination} · ${shortDate(s.deptDate)}${s.seatsLeft === null ? '' : ` · ${s.seatsLeft} seat${s.seatsLeft === 1 ? '' : 's'} left`}`;

  function flightCard(f = {}, saved = []) {
    return `<div class="sub-card" data-flight data-inventory-id="${esc(f.inventoryId || '')}">
      <div class="sub-card-head"><span data-leg-label>Flight</span><button type="button" class="link-btn link-danger" data-remove>Remove</button></div>
      <div class="grid g4">
        ${saved.length ? `<div class="field span2"><label>Saved flight <span class="opt">(fills in the details and counts seats)</span></label>
          <select class="f-saved"><option value="">Type the flight details myself</option>${saved.map((s) => `<option value="${s.id}"${s.id === f.inventoryId ? ' selected' : ''}>${esc(savedLabel(s))}</option>`).join('')}</select></div><div class="span2"></div>` : ''}
        ${field('f-airline', 'Airline', 'required maxlength="60" list="airlines" autocomplete="off" placeholder="Saudia"', f.airline ?? '')}
        ${field('f-flightNo', 'Flight number', 'required maxlength="8" placeholder="SV723" autocomplete="off"', f.flightNo ?? '', 'caps')}
        ${field('f-origin', 'From (airport code)', 'required maxlength="3" list="airports" placeholder="ISB" autocomplete="off"', f.origin ?? '')}
        ${field('f-destination', 'To (airport code)', 'required maxlength="3" list="airports" placeholder="JED" autocomplete="off"', f.destination ?? '')}
        ${field('f-deptDate', 'Departure date', 'required type="date"', f.deptDate ?? '')}
        ${field('f-deptTime', 'Departure time', 'required type="time"', f.deptTime ?? '')}
        ${field('f-arrDate', 'Arrival date <span class="opt">(optional)</span>', 'type="date"', f.arrDate ?? '')}
        ${field('f-arrTime', 'Arrival time <span class="opt">(optional)</span>', 'type="time"', f.arrTime ?? '')}
        ${field('f-baggage', 'Baggage allowance', 'maxlength="80" placeholder="2 PC"', f.baggage ?? '', 'span2')}
        ${field('f-meal', 'Meal service', 'maxlength="80"', f.meal ?? '')}
        ${field('f-statusCode', 'Status code', 'maxlength="6" placeholder="HK01"', f.statusCode ?? 'HK01')}
      </div></div>`;
  }

  const val = (root, sel) => root.querySelector(sel).value.trim();
  const collectFlights = (container) => [...container.querySelectorAll('[data-flight]')].map((c) => ({
    airline: val(c, '.f-airline'), flightNo: val(c, '.f-flightNo'), origin: val(c, '.f-origin'), destination: val(c, '.f-destination'),
    statusCode: val(c, '.f-statusCode'), deptDate: val(c, '.f-deptDate'), deptTime: val(c, '.f-deptTime'),
    arrDate: val(c, '.f-arrDate'), arrTime: val(c, '.f-arrTime'), baggage: val(c, '.f-baggage'), meal: val(c, '.f-meal'),
    inventoryId: Number(c.dataset.inventoryId) || null,
  }));

  const SAMPLE_FLIGHTS = [
    { airline: 'Saudia', flightNo: 'SV723', origin: 'ISB', destination: 'JED', deptDate: '2026-11-08', deptTime: '17:45', arrDate: '2026-11-08', arrTime: '21:25', statusCode: 'HK01', baggage: '2 PC', meal: '' },
    { airline: 'Saudia', flightNo: 'SV726', origin: 'JED', destination: 'ISB', deptDate: '2026-11-29', deptTime: '18:10', arrDate: '2026-11-30', arrTime: '00:50', statusCode: 'HK01', baggage: '2 PC', meal: '' },
  ];

  // ------------------------------------------------------------ flights & seats: create / edit
  async function flightForm(ctx, id) {
    let existing = null;
    if (id) { loading(); existing = await api.get(`/api/inventory/${id}`); }
    const f = existing || { airline: '', flightNo: '', origin: '', destination: '', deptDate: '', deptTime: '', arrDate: '', arrTime: '', statusCode: 'HK01', baggage: '', meal: '', totalSeats: 50, notes: '' };

    main().innerHTML = `
      <form id="flightForm" class="form-wide" novalidate>
        <div class="page-head"><div><h2>${existing ? 'Edit flight' : 'Add a flight with seats'}</h2>
          <p>One flight and the seats you hold on it. A return flight is saved separately.</p></div></div>
        <div id="formErrors" class="alert alert-error" role="alert" hidden></div>
        <section class="panel">
          <div class="panel-head"><h3>Flight</h3></div>
          <div class="grid g4">
            ${field('i-airline', 'Airline', 'required maxlength="60" list="airlines" autocomplete="off" placeholder="Saudia"', f.airline)}
            ${field('i-flightNo', 'Flight number', 'required maxlength="8" placeholder="SV723" autocomplete="off"', f.flightNo, 'caps')}
            ${field('i-origin', 'From (airport code)', 'required maxlength="3" list="airports" placeholder="ISB" autocomplete="off"', f.origin)}
            ${field('i-destination', 'To (airport code)', 'required maxlength="3" list="airports" placeholder="JED" autocomplete="off"', f.destination)}
            ${field('i-deptDate', 'Departure date', 'required type="date"', f.deptDate)}
            ${field('i-deptTime', 'Departure time', 'required type="time"', f.deptTime)}
            ${field('i-arrDate', 'Arrival date <span class="opt">(optional)</span>', 'type="date"', f.arrDate)}
            ${field('i-arrTime', 'Arrival time <span class="opt">(optional)</span>', 'type="time"', f.arrTime)}
            ${field('i-baggage', 'Baggage allowance', 'maxlength="80" placeholder="2 PC"', f.baggage, 'span2')}
            ${field('i-meal', 'Meal service', 'maxlength="80"', f.meal)}
            ${field('i-statusCode', 'Status code', 'maxlength="6" placeholder="HK01"', f.statusCode)}
          </div>
        </section>
        <section class="panel">
          <div class="panel-head"><div><h3>Seats</h3><p>We count seats as passengers are added to bookings on this flight.</p></div></div>
          <div class="grid g3">
            <div class="field"><label for="i_seats">Seats you hold</label>
              <input id="i_seats" type="number" min="0" max="999" value="${esc(f.totalSeats)}">
              <p class="hint">Enter 0 if you don't want seats counted.${existing && existing.seatsUsed ? ` ${existing.seatsUsed} are already used.` : ''}</p></div>
            <div class="field span2"><label for="i_notes">Notes <span class="opt">(optional)</span></label>
              <input id="i_notes" maxlength="200" value="${esc(f.notes)}" placeholder="Name deadline, agent contact, anything useful"></div>
          </div>
        </section>
        <div class="form-actions">
          <a class="btn" href="${existing ? `#/flights/${existing.id}` : '#/flights'}">Cancel</a>
          <button class="btn btn-primary" type="submit" id="saveBtn">${existing ? 'Save changes' : 'Save flight'}</button>
        </div>
      </form>`;

    const form = document.getElementById('flightForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('formErrors');
      errBox.hidden = true;
      const payload = {
        airline: val(form, '.i-airline'), flightNo: val(form, '.i-flightNo'), origin: val(form, '.i-origin'), destination: val(form, '.i-destination'),
        deptDate: val(form, '.i-deptDate'), deptTime: val(form, '.i-deptTime'), arrDate: val(form, '.i-arrDate'), arrTime: val(form, '.i-arrTime'),
        baggage: val(form, '.i-baggage'), meal: val(form, '.i-meal'), statusCode: val(form, '.i-statusCode'),
        totalSeats: val(form, '#i_seats'), notes: val(form, '#i_notes'),
      };
      const btn = document.getElementById('saveBtn');
      btn.disabled = true;
      try {
        const saved = existing ? await api.put(`/api/inventory/${existing.id}`, payload) : await api.post('/api/inventory', payload);
        ctx.toast(existing ? 'Flight updated.' : `Flight saved${saved.totalSeats ? ` with ${saved.totalSeats} seats` : ''}.`, 'ok');
        location.hash = `#/flights/${saved.id}`;
      } catch (err) { showErrors(errBox, err); btn.disabled = false; }
    });
  }

  // ------------------------------------------------------------ bookings: list
  async function bookings(ctx, query) {
    main().innerHTML = `
      <div class="page-head"><div><h2>All bookings</h2><p>Search by PNR, passenger, ticket number or flight.</p></div>
        <a class="btn btn-primary" href="#/bookings/new">New booking</a></div>
      <div class="toolbar">
        <input id="allSearch" type="search" placeholder="Search bookings" aria-label="Search bookings" value="${esc(query.get('q') || '')}">
        <select id="allStatus" aria-label="Filter by status">
          <option value="">All statuses</option>${STATUSES.map((s) => `<option${query.get('status') === s ? ' selected' : ''}>${s}</option>`).join('')}
        </select>
      </div>
      <section class="panel" style="padding:0"><div class="table-wrap"><table>
        <thead><tr><th>PNR</th><th>Passengers</th><th>Route</th><th>Status</th><th></th></tr></thead>
        <tbody id="allBody"><tr><td colspan="5" class="empty">Loading...</td></tr></tbody>
      </table></div></section>`;

    const body = document.getElementById('allBody');
    const search = document.getElementById('allSearch');
    const status = document.getElementById('allStatus');

    async function load() {
      try {
        const rows = await api.get(`/api/bookings?q=${encodeURIComponent(search.value)}&status=${encodeURIComponent(status.value)}`);
        if (!rows.length) {
          body.innerHTML = `<tr><td colspan="5" class="empty">${search.value || status.value ? 'No bookings match that search.' : 'No bookings yet. <a href="#/bookings/new">Create the first one</a>.'}</td></tr>`;
          return;
        }
        body.innerHTML = rows.map((b) => `<tr>
          <td><a class="pnr" href="#/bookings/${b.id}">${esc(b.pnr)}</a><span class="sub">${esc(b.bookingId)}</span></td>
          <td><b>${esc(b.passengers.slice(0, 2).map((p) => `${p.firstName} ${p.lastName}`).join(', '))}</b><span class="sub">${plural(b.passengers.length, 'passenger', 'passengers')}${b.passengers.length > 2 ? ' (and others)' : ''}</span></td>
          <td class="nowrap">${routeText(b.flights)}<span class="sub">${esc(fmtDate(b.flights[0]?.deptDate))}</span></td>
          <td>${statusSelect(b)}</td>
          <td class="actions">
            <a class="btn btn-sm" href="#/bookings/${b.id}">PDF</a>
            <a class="btn btn-sm" href="#/bookings/${b.id}/edit">Edit</a>
            <button class="btn btn-sm btn-danger" data-delete="${b.id}" data-pnr="${esc(b.pnr)}" type="button">Delete</button>
          </td></tr>`).join('');
      } catch (err) {
        body.innerHTML = `<tr><td colspan="5" class="empty">${esc(err.message)}</td></tr>`;
      }
    }
    search.addEventListener('input', debounce(load));
    status.addEventListener('change', load);
    wireStatusSelects(body, ctx, load);
    body.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-delete]');
      if (!btn) return;
      if (!(await ctx.confirm(`Delete booking ${btn.dataset.pnr}? This can't be undone.`, { ok: 'Delete booking', danger: true }))) return;
      try { await api.del(`/api/bookings/${btn.dataset.delete}`); ctx.toast(`Booking ${btn.dataset.pnr} deleted.`, 'ok'); load(); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });
    load();
  }

  // ------------------------------------------------------------ bookings: create / edit
  function paxRow(p = {}) {
    const opts = (list, cur) => list.map((o) => `<option${o === cur ? ' selected' : ''}>${o}</option>`).join('');
    return `<div class="pax-row" data-passenger>
      <span class="no" data-pax-no></span>
      <div class="field c-title"><span class="cell-label">Title</span><select class="p-title" aria-label="Title">${opts(['MR', 'MRS', 'MS', 'MSTR', 'MISS'], p.title)}</select></div>
      <div class="field c-first"><span class="cell-label">First name</span><input class="p-firstName caps" aria-label="First name" maxlength="40" autocomplete="off" required value="${esc(p.firstName ?? '')}"></div>
      <div class="field c-mid"><span class="cell-label">Middle name</span><input class="p-middleName caps" aria-label="Middle name" maxlength="40" autocomplete="off" value="${esc(p.middleName ?? '')}"></div>
      <div class="field c-last"><span class="cell-label">Last name</span><input class="p-lastName caps" aria-label="Last name" maxlength="40" autocomplete="off" required value="${esc(p.lastName ?? '')}"></div>
      <div class="field c-type"><span class="cell-label">Type</span><select class="p-type" aria-label="Passenger type">${['Adult', 'Child', 'Infant'].map((t) => `<option value="${t}"${t === p.type ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field c-pass"><span class="cell-label">Passport no.</span><input class="p-passportNo caps" aria-label="Passport number" maxlength="20" autocomplete="off" value="${esc(p.passportNo ?? '')}"></div>
      <div class="field c-ticket"><span class="cell-label">E-ticket no. (optional)</span><input class="p-ticketNo" aria-label="E-ticket number, optional" maxlength="20" placeholder="Not needed" autocomplete="off" value="${esc(p.ticketNo ?? '')}"></div>
      <div class="field c-meal"><span class="cell-label">Meal</span><input class="p-meal" aria-label="Meal" maxlength="60" value="${esc(p.meal ?? 'Standard Halal')}"></div>
      <button type="button" class="x" data-remove aria-label="Remove this passenger">✕</button>
    </div>`;
  }

  const TITLE_WORDS = ['MR', 'MRS', 'MS', 'MSTR', 'MISS'];
  /** Turns pasted lines like "MRS AZIZ SABA, XV1856311" into passenger objects. */
  function parseNames(text) {
    const ok = []; const bad = [];
    text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line) => {
      const [namePart, passportPart = ''] = line.split(/[,;\t]/).map((x) => x.trim());
      const words = namePart.toUpperCase().replace(/[^A-Z'\- ]/g, ' ').split(/\s+/).filter(Boolean);
      let title = 'MR';
      if (TITLE_WORDS.includes(words[0])) title = words.shift();
      if (words.length < 2) { bad.push(line); return; }
      ok.push({ title, firstName: words[0], middleName: words.slice(1, -1).join(' '), lastName: words[words.length - 1],
        type: 'Adult', passportNo: passportPart.toUpperCase().replace(/[^A-Z0-9]/g, '') });
    });
    return { ok, bad };
  }

  async function bookingForm(ctx, id, opts = {}) {
    loading();
    const existing = id ? await api.get(`/api/bookings/${id}`) : null;
    const all = await api.get('/api/inventory?scope=all');
    const linkedIds = new Set((existing ? existing.flights : []).map((f) => f.inventoryId).filter(Boolean));
    // Offer upcoming saved flights, plus any flight this booking already uses.
    const saved = all.filter((s) => s.deptDate >= today() || linkedIds.has(s.id));
    const byId = new Map(all.map((s) => [s.id, s]));

    const fromFlight = opts.inventoryId ? byId.get(opts.inventoryId) : null;
    const asBookingFlight = (s) => ({ airline: s.airline, flightNo: s.flightNo, origin: s.origin, destination: s.destination, deptDate: s.deptDate,
      deptTime: s.deptTime, arrDate: s.arrDate, arrTime: s.arrTime, baggage: s.baggage, meal: s.meal, statusCode: s.statusCode, inventoryId: s.id });

    // Seats this booking already holds on each flight (so editing it doesn't count them twice).
    const ownSeats = existing && existing.status !== 'Cancelled' ? existing.passengers.filter((p) => p.type !== 'Infant').length : 0;
    const MAX_PLAIN = 9;

    const b = existing || {
      pnr: '', bookingId: '(assigned when saved)', status: 'On Hold', agentName: ctx.settings.terminalName || '',
      issuedBy: ctx.user?.username || '', issueDate: today(), terms: DEFAULT_TERMS,
      flights: fromFlight ? [asBookingFlight(fromFlight)] : [{}], passengers: [{}],
    };

    main().innerHTML = `
      <form id="bookingForm" class="form-wide" novalidate>
        <div class="page-head"><div><h2>${existing ? `Edit booking ${esc(existing.pnr)}` : 'New booking'}</h2>
          <p>${fromFlight ? 'Add the passengers you have now. You can add more later.' : 'Fill in the flights and passengers, then save to get the PDF.'}</p></div></div>
        ${fromFlight && fromFlight.seatsLeft !== null ? `<div class="banner">
          <div class="grow"><b>${esc(fromFlight.flightNo)} · ${esc(fromFlight.origin)} to ${esc(fromFlight.destination)}</b><div>${fromFlight.seatsLeft} seat${fromFlight.seatsLeft === 1 ? '' : 's'} available</div></div>
          ${seatStrip(fromFlight.seatsUsed, fromFlight.totalSeats, 'seats-sm')}</div>` : ''}
        <div id="formErrors" class="alert alert-error" role="alert" hidden></div>

        <section class="panel">
          <div class="panel-head"><h3>Booking details</h3></div>
          <div class="grid g3">
            <div class="field"><label for="b_pnr">PNR (airline reference)</label>
              <input id="b_pnr" class="mono caps" required maxlength="8" value="${esc(b.pnr)}" placeholder="9LSLAY" autocomplete="off"></div>
            <div class="field"><label for="b_id">Booking ID</label><input id="b_id" class="mono" readonly value="${esc(b.bookingId)}"></div>
            <div class="field"><label for="b_status">Status</label>
              <select id="b_status">${STATUSES.map((s) => `<option${s === b.status ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
            <div class="field"><label for="b_agent">Agent name</label><input id="b_agent" maxlength="80" value="${esc(b.agentName)}"></div>
            <div class="field"><label for="b_issuedBy">Issued by</label><input id="b_issuedBy" maxlength="80" value="${esc(b.issuedBy)}"></div>
            <div class="field"><label for="b_issueDate">Issue date</label><input id="b_issueDate" type="date" required value="${esc(b.issueDate)}"></div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><div><h3>Flights</h3><p>${saved.length ? 'Pick a saved flight to fill in the details and count its seats, or type a flight yourself.' : 'One card per flight. For a round trip, press Add return flight.'}</p></div>
            <div class="actions-row"><button type="button" class="btn btn-sm" id="loadSample">Fill example</button>
              <button type="button" class="btn btn-sm" id="addFlight">Add flight</button>
              <button type="button" class="btn btn-sm btn-primary" id="roundTrip" title="Adds the return flight with the airports swapped">Add return flight</button></div></div>
          <div id="flights">${b.flights.map((f) => flightCard(f, saved)).join('')}</div>
        </section>

        <section class="panel">
          <div class="panel-head"><div><h3>Passengers</h3>
            <p>Names as on the passport, letters only. <span class="counter" id="paxCounter"></span></p></div>
            <div class="actions-row"><button type="button" class="btn btn-sm" id="togglePaste">Paste a list</button>
              <button type="button" class="btn btn-sm btn-primary" id="addPax">Add passenger</button></div></div>
          <div class="paste-box" id="pasteBox" hidden>
            <label for="pasteText">One passenger per line, optional passport after a comma</label>
            <textarea id="pasteText" placeholder="MRS AZIZ SABA, XV1856311&#10;MR AKHTAR SHAMRAIZ, FC1353861"></textarea>
            <p class="hint">Start with MR, MRS, MS, MSTR or MISS. Without a title we use MR, so check the titles afterwards.</p>
            <div class="actions-row" style="margin-top:10px"><button type="button" class="btn btn-sm btn-primary" id="pasteGo">Add these passengers</button>
              <button type="button" class="btn btn-sm" id="pasteCancel">Cancel</button></div>
          </div>
          <div class="pax-head" aria-hidden="true"><span>#</span><span>Title</span><span>First name</span><span>Middle name</span><span>Last name</span><span>Type</span><span>Passport no.</span><span>E-ticket no. (optional)</span><span>Meal</span><span></span></div>
          <div id="passengers">${b.passengers.map(paxRow).join('')}</div>
        </section>

        <section class="panel">
          <div class="panel-head"><h3>Terms and conditions</h3></div>
          <label for="b_terms" style="position:absolute;left:-9999px">Terms and conditions</label>
          <textarea id="b_terms" maxlength="2000" rows="4">${esc(b.terms)}</textarea>
        </section>

        <div class="form-actions">
          <a class="btn" href="${existing ? `#/bookings/${existing.id}` : fromFlight ? `#/flights/${fromFlight.id}` : '#/dashboard'}">Cancel</a>
          <button class="btn btn-primary" type="submit" id="saveBtn">Save and view PDF</button>
        </div>
      </form>`;

    const form = document.getElementById('bookingForm');
    const flights = document.getElementById('flights');
    const pax = document.getElementById('passengers');
    const status = document.getElementById('b_status');

    const linkedCards = () => [...flights.querySelectorAll('[data-flight]')].filter((c) => c.dataset.inventoryId);
    const usesSavedFlight = () => linkedCards().length > 0;

    /** Updates the "x of y" line: seat availability for saved flights, or the 9-passenger limit. */
    const renumber = () => {
      const rows = [...pax.querySelectorAll('[data-passenger]')];
      rows.forEach((row, i) => { row.querySelector('[data-pax-no]').textContent = i + 1; row.querySelector('[data-remove]').hidden = rows.length === 1; });
      flights.querySelectorAll('[data-remove]').forEach((r) => { r.hidden = flights.children.length === 1; });

      // Label the flight cards: Outbound / Return for a round trip, otherwise Flight 1, Flight 2...
      const cards = [...flights.querySelectorAll('[data-flight]')];
      const at = (card, sel) => card.querySelector(sel).value.trim().toUpperCase();
      const isRound = cards.length === 2
        && at(cards[0], '.f-origin') !== '' && at(cards[0], '.f-origin') === at(cards[1], '.f-destination')
        && at(cards[0], '.f-destination') === at(cards[1], '.f-origin');
      cards.forEach((card, i) => {
        card.querySelector('[data-leg-label]').textContent = isRound ? (i === 0 ? 'Outbound' : 'Return') : `Flight ${i + 1}`;
      });
      document.getElementById('roundTrip').disabled = cards.length !== 1;

      const counter = document.getElementById('paxCounter');
      const need = status.value === 'Cancelled' ? 0 : rows.filter((r) => r.querySelector('.p-type').value !== 'Infant').length;
      const tracked = linkedCards().map((c) => byId.get(Number(c.dataset.inventoryId))).filter((s) => s && s.seatsLeft !== null);
      if (tracked.length) {
        const room = Math.min(...tracked.map((s) => s.seatsLeft + (linkedIds.has(s.id) ? ownSeats : 0)));
        const tight = tracked.find((s) => s.seatsLeft + (linkedIds.has(s.id) ? ownSeats : 0) === room);
        counter.textContent = `${need} of ${room} seats on ${tight.flightNo}.`;
        counter.classList.toggle('over', need > room);
      } else if (usesSavedFlight()) {
        counter.textContent = `${rows.length} passenger${rows.length === 1 ? '' : 's'}.`;
        counter.classList.remove('over');
      } else {
        counter.textContent = `${rows.length} of ${MAX_PLAIN}.`;
        counter.classList.remove('over');
      }
      document.getElementById('addPax').disabled = !usesSavedFlight() && rows.length >= MAX_PLAIN;
    };
    renumber();

    // flight cards: add, example, remove, pick a saved flight
    document.getElementById('addFlight').addEventListener('click', () => { flights.insertAdjacentHTML('beforeend', flightCard({}, saved)); renumber(); });
    // "Add return flight": a new card with the airports swapped and the same airline, ready for the return date.
    document.getElementById('roundTrip').addEventListener('click', () => {
      const out = flights.querySelector('[data-flight]');
      const get = (sel) => out.querySelector(sel).value.trim();
      if (!get('.f-origin') || !get('.f-destination')) return ctx.toast('Fill in the outbound flight first (From and To), then add the return.', 'err');
      flights.insertAdjacentHTML('beforeend', flightCard({ airline: get('.f-airline'), origin: get('.f-destination'), destination: get('.f-origin'), baggage: get('.f-baggage'), meal: get('.f-meal') }, saved));
      renumber();
      const back = flights.lastElementChild;
      (back.querySelector('.f-flightNo')).focus();
      ctx.toast('Return flight added. Enter its flight number, date and time.', 'ok');
    });
    document.getElementById('loadSample').addEventListener('click', async () => {
      if (flights.querySelector('.f-flightNo')?.value && !(await ctx.confirm('Replace the current flights with the example flights?', { ok: 'Replace' }))) return;
      flights.innerHTML = SAMPLE_FLIGHTS.map((f) => flightCard(f, saved)).join('');
      renumber();
    });
    const KEY_FIELDS = { '.f-flightNo': 'flightNo', '.f-origin': 'origin', '.f-destination': 'destination', '.f-deptDate': 'deptDate' };
    flights.addEventListener('change', (e) => {
      const pick = e.target.closest('.f-saved');
      if (!pick) return;
      const card = pick.closest('[data-flight]');
      const s = byId.get(Number(pick.value));
      if (!s) { card.dataset.inventoryId = ''; renumber(); return; }
      const f = asBookingFlight(s);
      const set = (sel, v) => { card.querySelector(sel).value = v ?? ''; };
      set('.f-airline', f.airline); set('.f-flightNo', f.flightNo); set('.f-origin', f.origin); set('.f-destination', f.destination);
      set('.f-deptDate', f.deptDate); set('.f-deptTime', f.deptTime); set('.f-arrDate', f.arrDate); set('.f-arrTime', f.arrTime);
      set('.f-baggage', f.baggage); set('.f-meal', f.meal); set('.f-statusCode', f.statusCode || 'HK01');
      card.dataset.inventoryId = String(s.id);
      renumber();
    });
    // Typing the airports can turn two flights into a round trip (or back), so refresh the labels.
    flights.addEventListener('input', (e) => { if (e.target.matches('.f-origin, .f-destination')) renumber(); });
    // If someone edits the flight number, route or date of a saved flight, it is no longer that flight.
    flights.addEventListener('input', (e) => {
      const card = e.target.closest('[data-flight]');
      const key = card && Object.keys(KEY_FIELDS).find((sel) => e.target.matches(sel));
      if (!key || !card.dataset.inventoryId) return;
      const s = byId.get(Number(card.dataset.inventoryId));
      if (s && e.target.value.trim().toUpperCase() !== String(s[KEY_FIELDS[key]]).toUpperCase()) {
        card.dataset.inventoryId = '';
        const pick = card.querySelector('.f-saved'); if (pick) pick.value = '';
        renumber();
      }
    });

    // passenger rows
    document.getElementById('addPax').addEventListener('click', () => {
      pax.insertAdjacentHTML('beforeend', paxRow());
      renumber();
      pax.lastElementChild.querySelector('.p-firstName').focus();
    });
    pax.addEventListener('change', renumber);
    status.addEventListener('change', renumber);
    form.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove]');
      if (btn) { btn.closest('[data-passenger], .sub-card').remove(); renumber(); }
    });

    // paste a list of names
    const pasteBox = document.getElementById('pasteBox');
    document.getElementById('togglePaste').addEventListener('click', () => { pasteBox.hidden = !pasteBox.hidden; if (!pasteBox.hidden) document.getElementById('pasteText').focus(); });
    document.getElementById('pasteCancel').addEventListener('click', () => { pasteBox.hidden = true; });
    document.getElementById('pasteGo').addEventListener('click', () => {
      const { ok, bad } = parseNames(document.getElementById('pasteText').value);
      const rows = [...pax.querySelectorAll('[data-passenger]')];
      const isBlank = (r) => !r.querySelector('.p-firstName').value && !r.querySelector('.p-lastName').value && !r.querySelector('.p-passportNo').value;
      const room = usesSavedFlight() ? Infinity : MAX_PLAIN - rows.filter((r) => !isBlank(r)).length;
      if (!ok.length) return ctx.toast('No passengers found. Put one full name per line.', 'err');
      if (ok.length > room) return ctx.toast(`Only ${room} more passenger(s) fit in a booking without a saved flight.`, 'err');
      rows.filter(isBlank).forEach((r) => r.remove());
      pax.insertAdjacentHTML('beforeend', ok.map(paxRow).join(''));
      renumber();
      document.getElementById('pasteText').value = '';
      pasteBox.hidden = true;
      ctx.toast(`Added ${plural(ok.length, 'passenger', 'passengers')}.${bad.length ? ` Skipped ${bad.length} line(s) without a first and last name.` : ''}`, bad.length ? '' : 'ok');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('formErrors');
      errBox.hidden = true;
      const payload = {
        pnr: val(form, '#b_pnr'), status: status.value, agentName: val(form, '#b_agent'), issuedBy: val(form, '#b_issuedBy'),
        issueDate: val(form, '#b_issueDate'), terms: val(form, '#b_terms'),
        flights: collectFlights(flights),
        passengers: [...pax.querySelectorAll('[data-passenger]')].map((c) => ({
          title: val(c, '.p-title'), firstName: val(c, '.p-firstName'), middleName: val(c, '.p-middleName'), lastName: val(c, '.p-lastName'),
          type: val(c, '.p-type'), passportNo: val(c, '.p-passportNo'), ticketNo: val(c, '.p-ticketNo'), meal: val(c, '.p-meal'),
        })),
      };
      const btn = document.getElementById('saveBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const saved2 = existing ? await api.put(`/api/bookings/${existing.id}`, payload) : await api.post('/api/bookings', payload);
        ctx.toast(`Booking ${saved2.pnr} saved.`, 'ok');
        location.hash = `#/bookings/${saved2.id}`;
      } catch (err) {
        showErrors(errBox, err);
        btn.disabled = false;
        btn.textContent = 'Save and view PDF';
      }
    });
  }

  // ------------------------------------------------------------ bookings: PDF preview
  async function preview(ctx, id) {
    loading();
    const b = await api.get(`/api/bookings/${id}`);
    const pdf = `/api/bookings/${b.id}/pdf`;
    // Phones and some browsers can't display a PDF inside a page; show buttons instead of a blank box.
    const canInline = navigator.pdfViewerEnabled !== false;
    main().innerHTML = `
      <div class="preview-bar">
        <div class="actions-row" style="align-items:center">
          <a href="#/bookings" class="btn btn-sm">← All bookings</a>
          <b class="pnr">${esc(b.pnr)}</b> ${badge(b.status)}
        </div>
        <div class="actions-row">
          <a class="btn" href="#/bookings/${b.id}/edit">Edit booking</a>
          <a class="btn" href="${pdf}?inline=1" target="_blank" rel="noopener">Open in new tab</a>
          <a class="btn btn-primary" href="${pdf}" download>Download PDF</a>
        </div>
      </div>
      ${canInline
        ? `<iframe class="pdf-frame" title="Reservation PDF preview for PNR ${esc(b.pnr)}" src="${pdf}?inline=1"></iframe>
           <p class="hint">This is the exact PDF you'll download. If it stays blank, use <b>Open in new tab</b> or <b>Download PDF</b>.</p>`
        : `<div class="panel empty-box"><h3>Your reservation PDF is ready</h3>
             <p>This browser can't show PDFs inside the page. Open it in a new tab or download it.</p>
             <p><a class="btn" href="${pdf}?inline=1" target="_blank" rel="noopener">Open PDF</a>
                <a class="btn btn-primary" href="${pdf}" download>Download PDF</a></p></div>`}
`;
  }

  // ------------------------------------------------------------ settings
  async function settings(ctx) {
    const [info, airlineLogos] = await Promise.all([api.get('/api/settings/public'), api.get('/api/settings/airlines')]);
    main().innerHTML = `
      <div class="narrow">
        <div class="page-head"><div><h2>Settings</h2></div></div>
        <section class="panel">
          <div class="panel-head"><h3>Logo</h3></div>
          <p class="muted" style="margin-bottom:14px">The HSL logo is used on the sign-in page, the sidebar and every PDF. Upload a PNG or JPEG (up to 2 MB) to replace it. Airline logos, like Saudia, are added to a PDF automatically.</p>
          <div class="settings-row">
            <div class="logo-preview"><img id="logoPrev" src="/api/settings/logo?t=${Date.now()}" alt="Current logo"></div>
            <div>
              <input id="logoFile" type="file" accept="image/png,image/jpeg" aria-label="Choose logo image">
              <p class="hint">${info.customLogo ? 'A custom logo is in use.' : 'The default HSL logo is in use.'}</p>
              <button type="button" class="btn btn-sm btn-danger" id="logoReset" style="margin-top:8px"${info.customLogo ? '' : ' disabled'}>Use the default logo</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><div><h3>Airline logos</h3><p>Printed on the PDF, opposite the HSL logo, when a flight is on that airline.</p></div></div>
          ${airlineLogos.length ? `<div class="table-wrap"><table><thead><tr><th>Logo</th><th>Airline code</th><th>Source</th><th></th></tr></thead><tbody>
            ${airlineLogos.map((a) => `<tr><td><img src="/api/settings/airlines/${esc(a.code)}/logo?t=${Date.now()}" alt="${esc(a.code)} logo" style="height:32px;max-width:120px;object-fit:contain"></td>
              <td><b class="mono">${esc(a.code)}</b></td><td>${a.custom ? 'Uploaded by you' : 'Built in'}</td>
              <td class="actions">${a.custom ? `<button class="btn btn-sm btn-danger" data-airline-reset="${esc(a.code)}" type="button">${a.hasDefault ? 'Use built-in' : 'Remove'}</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">No airline logos yet.</p>'}
          <div class="settings-row" style="margin-top:16px">
            <div class="field" style="width:120px"><label for="al_code">Airline code</label><input id="al_code" class="caps" maxlength="3" placeholder="EK" autocomplete="off"></div>
            <div class="field"><label for="al_file">Logo image (PNG or JPEG)</label><input id="al_file" type="file" accept="image/png,image/jpeg"></div>
            <button class="btn btn-primary" id="al_add" type="button">Add logo</button>
          </div>
          <p class="hint">The code is the two or three letters at the start of the airline's flight numbers, like SV for Saudia or EK for Emirates.</p>
        </section>

        <section class="panel">
          <div class="panel-head"><div><h3>Use it like an app</h3><p>Installs the portal on this device with its own icon and window.</p></div></div>
          ${ctx.installPrompt ? '<button class="btn btn-primary" id="installBtn" type="button">Install the app</button>'
            : '<p class="muted">Your browser will offer this in its address bar or menu (look for Install or Add to Home Screen) when the site is opened over HTTPS or on this same computer.</p>'}
        </section>

        <section class="panel">
          <div class="panel-head"><h3>Change password</h3></div>
          <div id="pwMsg" class="alert" hidden></div>
          <form id="pwForm" novalidate>
            <div class="field" style="margin-bottom:14px"><label for="pw_cur">Current password</label><input id="pw_cur" type="password" autocomplete="current-password" required></div>
            <div class="field" style="margin-bottom:14px"><label for="pw_new">New password (at least 10 characters)</label><input id="pw_new" type="password" autocomplete="new-password" required minlength="10"></div>
            <button class="btn btn-primary" type="submit">Update password</button>
          </form>
        </section>
      </div>`;

    const refreshLogos = () => {
      const t = Date.now();
      document.querySelectorAll('img.brand-logo').forEach((img) => { img.src = `/api/settings/logo?t=${t}`; });
      document.getElementById('logoPrev').src = `/api/settings/logo?t=${t}`;
    };
    document.getElementById('logoFile').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!['image/png', 'image/jpeg'].includes(file.type)) return ctx.toast('Please choose a PNG or JPEG image.', 'err');
      if (file.size > 2 * 1024 * 1024) return ctx.toast('That image is larger than 2 MB.', 'err');
      try { await api.upload('/api/settings/logo', file); ctx.toast('Logo updated. New PDFs will use it.', 'ok'); settings(ctx); refreshLogos(); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });
    document.getElementById('logoReset').addEventListener('click', async () => {
      try { await api.del('/api/settings/logo'); ctx.toast('Default logo restored.', 'ok'); settings(ctx); refreshLogos(); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });
    document.getElementById('al_add').addEventListener('click', async () => {
      const code = document.getElementById('al_code').value.trim().toUpperCase();
      const file = document.getElementById('al_file').files[0];
      if (!/^[A-Z0-9]{2,3}$/.test(code)) return ctx.toast('Enter the airline code, 2 or 3 letters (for example EK).', 'err');
      if (!file) return ctx.toast('Choose a PNG or JPEG logo first.', 'err');
      if (!['image/png', 'image/jpeg'].includes(file.type)) return ctx.toast('Please choose a PNG or JPEG image.', 'err');
      if (file.size > 2 * 1024 * 1024) return ctx.toast('That image is larger than 2 MB.', 'err');
      try { await api.upload(`/api/settings/airlines/${code}`, file); ctx.toast(`${code} logo saved. New PDFs will use it.`, 'ok'); settings(ctx); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });
    document.querySelectorAll('[data-airline-reset]').forEach((btn) => btn.addEventListener('click', async () => {
      try { await api.del(`/api/settings/airlines/${btn.dataset.airlineReset}`); ctx.toast('Logo removed.', 'ok'); settings(ctx); }
      catch (err) { ctx.toast(err.message, 'err'); }
    }));
    document.getElementById('installBtn')?.addEventListener('click', async () => {
      ctx.installPrompt.prompt();
      await ctx.installPrompt.userChoice;
      ctx.installPrompt = null;
      settings(ctx);
    });
    document.getElementById('pwForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('pwMsg');
      try {
        await api.post('/api/auth/change-password', { currentPassword: document.getElementById('pw_cur').value, newPassword: document.getElementById('pw_new').value });
        msg.className = 'alert alert-ok'; msg.textContent = 'Password updated. Other devices were signed out.'; msg.hidden = false;
        e.target.reset();
      } catch (err) { msg.className = 'alert alert-error'; msg.textContent = err.message; msg.hidden = false; }
    });
  }

  return { dashboard, flightsList, flightDetail, flightForm, bookings, bookingForm, preview, settings, esc, seatStrip };
})();
