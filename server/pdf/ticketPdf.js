// Builds the branded A4 reservation PDF with PDFKit (real, selectable text - not a screenshot).
// Layout follows the agency's reference document: title, booking panel, one card per flight,
// passenger table, terms. Branding is HSL's own (logo + colours).
const PDFDocument = require('pdfkit');
const config = require('../config');
const logoStore = require('../logoStore');
const airports = require('../airports');
const { logoForBooking } = require('../airlines');

// Colours taken from the HSL logo.
const C = {
  burgundy: '#542022',
  terracotta: '#8c4736',
  ochre: '#bf7041',
  ink: '#1c1917',
  muted: '#6b625d',
  line: '#e4dcd6',
  panel: '#f6f2ef',
  rowAlt: '#fcfaf8',
};
const STATUS_COLORS = {
  Confirmed: ['#e3f3e8', '#1f6b3a'],
  Ticketed: ['#e4ecf8', '#23497f'],
  'On Hold': ['#fbeed6', '#8a5a12'],
  Cancelled: ['#f8e1e1', '#9a2b2b'],
};
const TITLE_TEXT = { MR: 'Mr.', MRS: 'Mrs.', MS: 'Ms.', MSTR: 'Mstr.', MISS: 'Miss' };

const PAGE = { w: 595.28, h: 841.89, margin: 36 };
const CONTENT_W = PAGE.w - PAGE.margin * 2;
const FOOTER_H = 38;
const BOTTOM = PAGE.h - PAGE.margin - FOOTER_H;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Standard PDF fonts only cover Latin-1, so replace anything outside it instead of printing garbage. */
function clean(value) {
  return String(value ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\n\x20-\x7e\xa0-\xff–—•]/g, '?');
}

/** "Sun 08 Nov 2026" */
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${dow} ${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;
}

function fmtDateTimeNow() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

const place = (code) => (airports[code] ? `${airports[code]} (${code})` : code);

function buildTicketPdf(booking) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin },
      bufferPages: true,
      info: {
        Title: `Electronic Ticket Reservation - PNR ${booking.pnr}`,
        Author: config.agencyName,
        Subject: `Reservation ${booking.bookingId}`,
        Creator: config.agencyName,
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      drawDocument(doc, booking);
      addFooters(doc, booking);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function ensureSpace(doc, y, needed) {
  if (y + needed > BOTTOM) {
    doc.addPage();
    return PAGE.margin;
  }
  return y;
}

// ---------------------------------------------------------------- header: HSL logo | title | airline logo
function drawHeader(doc, booking) {
  const top = PAGE.margin;
  const logo = logoStore.current();
  try {
    doc.image(logo.file, PAGE.margin, top, { fit: [90, 76], align: 'left', valign: 'top' });
  } catch {
    doc.font('Helvetica-Bold').fontSize(16).fillColor(C.burgundy).text(clean(config.agencyName), PAGE.margin, top + 24);
  }

  // Airline logo (e.g. Saudia) on the opposite side, only when the booking has a flight by that airline.
  const airlineLogo = logoForBooking(booking);
  if (airlineLogo) {
    try {
      doc.image(airlineLogo.file, PAGE.w - PAGE.margin - 100, top + 4, { fit: [100, 64], align: 'right', valign: 'center' });
    } catch { /* an unreadable logo file must never stop the PDF */ }
  }

  doc.font('Helvetica-Bold').fontSize(20).fillColor(C.burgundy)
    .text('Electronic Ticket Reservation', PAGE.margin + 100, top + 26, { width: CONTENT_W - 200, align: 'center' });

  const ruleY = top + 76 + 6;
  doc.rect(PAGE.margin, ruleY, CONTENT_W, 2.5).fill(C.burgundy);
  doc.rect(PAGE.margin, ruleY + 2.5, CONTENT_W * 0.28, 1.5).fill(C.ochre);
  return ruleY + 16;
}

// ---------------------------------------------------------------- booking info panel
function drawInfoPanel(doc, booking, y) {
  const rows = [
    ['Booking Reference Number (PNR)', booking.pnr],
    ['Booking ID', booking.bookingId],
    ['Issued By', booking.issuedBy || '-'],
    ['Agent Name', booking.agentName || config.terminalName],
    ['Date of Issue', fmtDate(booking.issueDate)],
    ['Status', booking.status],
  ];
  const rowH = 17;
  const h = rows.length * rowH + 10;
  doc.roundedRect(PAGE.margin, y, CONTENT_W, h, 6).fill(C.burgundy);

  const valueX = PAGE.margin + CONTENT_W * 0.5;
  rows.forEach(([label, value], i) => {
    const ry = y + 5 + i * rowH;
    if (i > 0) doc.moveTo(PAGE.margin + 12, ry).lineTo(PAGE.margin + CONTENT_W - 12, ry).lineWidth(0.4).strokeColor('#7a3a3c').stroke();
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff')
      .text(label, PAGE.margin + 14, ry + 4.5, { width: CONTENT_W * 0.5 - 20, lineBreak: false });

    if (label === 'Status') {
      const [bg, fg] = STATUS_COLORS[value] || STATUS_COLORS['On Hold'];
      doc.font('Helvetica-Bold').fontSize(8.5);
      const w = doc.widthOfString(value) + 14;
      doc.roundedRect(valueX, ry + 2, w, 14, 3).fill(bg);
      doc.fillColor(fg).text(value, valueX, ry + 5.5, { width: w, align: 'center', lineBreak: false });
    } else {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#ffffff')
        .text(clean(value), valueX, ry + 4.5, { width: CONTENT_W * 0.5 - 20, height: 12, ellipsis: true, lineBreak: false });
    }
  });
  return y + h + 18;
}

// ---------------------------------------------------------------- one card per flight
/** "Outbound" / "Return" for a two-flight round trip, otherwise "Flight 1", "Flight 2"... */
function legLabel(flights, index) {
  const [a, b] = flights;
  const roundTrip = flights.length === 2 && a.origin === b.destination && a.destination === b.origin;
  if (roundTrip) return index === 0 ? 'Outbound' : 'Return';
  return `Flight ${index + 1}`;
}

function drawFlight(doc, flight, index, y, label) {
  const heading = `${label} - ${place(flight.origin)} to ${place(flight.destination)}`;
  const cardH = 20 + 56 + 22;
  y = ensureSpace(doc, y, 22 + cardH);

  doc.font('Helvetica-Bold').fontSize(11.5).fillColor(C.muted).text(clean(heading), PAGE.margin, y, { width: CONTENT_W, lineBreak: false });
  y += 20;

  // card frame
  doc.roundedRect(PAGE.margin, y, CONTENT_W, cardH, 4).lineWidth(0.6).strokeColor(C.line).stroke();
  // label row
  doc.save();
  doc.roundedRect(PAGE.margin, y, CONTENT_W, 20, 4).clip();
  doc.rect(PAGE.margin, y, CONTENT_W, 20).fill(C.panel);
  doc.restore();

  const colX = {
    airline: PAGE.margin + 12,
    flight: PAGE.margin + 130,
    dep: PAGE.margin + 205,
    arrow: PAGE.margin + 335,
    arr: PAGE.margin + 392,
  };
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.muted);
  [['AIRLINE', colX.airline], ['FLIGHT #', colX.flight], ['DEPARTURE', colX.dep], ['ARRIVAL', colX.arr]]
    .forEach(([t, x]) => doc.text(t, x, y + 7, { lineBreak: false, characterSpacing: 0.5 }));

  // main row
  const my = y + 20 + 12;
  doc.font('Helvetica').fontSize(9).fillColor(C.ink)
    .text(clean(flight.airline), colX.airline, my + 2, { width: 112, height: 24 });
  doc.font('Helvetica-Bold').fontSize(9).fillColor(C.ink)
    .text(clean(flight.flightNo), colX.flight, my + 2, { width: 66, lineBreak: false });

  const endpoint = (x, time, code, date) => {
    doc.font('Helvetica-Bold').fontSize(11).fillColor(C.ink).text(time || '-', x, my - 2, { width: 150, lineBreak: false });
    doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(clean(place(code)), x, my + 13, { width: 150, lineBreak: false });
    doc.font('Helvetica').fontSize(8).fillColor(C.muted).text(clean(date), x, my + 24, { width: 150, lineBreak: false });
  };
  endpoint(colX.dep, flight.deptTime, flight.origin, fmtDate(flight.deptDate));
  endpoint(colX.arr, flight.arrTime, flight.destination, fmtDate(flight.arrDate));

  // arrow between departure and arrival
  const ay = my + 10;
  doc.moveTo(colX.arrow, ay).lineTo(colX.arrow + 34, ay).lineWidth(1.2).strokeColor(C.terracotta).stroke();
  doc.moveTo(colX.arrow + 28, ay - 4).lineTo(colX.arrow + 36, ay).lineTo(colX.arrow + 28, ay + 4).fillColor(C.terracotta).fill();

  // baggage / meal / status row
  const by = y + 20 + 56;
  doc.moveTo(PAGE.margin, by).lineTo(PAGE.margin + CONTENT_W, by).lineWidth(0.4).strokeColor(C.line).stroke();
  doc.rect(PAGE.margin + 0.3, by + 0.3, CONTENT_W - 0.6, 21).fill(C.rowAlt);
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.ink).text('Baggage: ', PAGE.margin + 12, by + 7, { continued: true, lineBreak: false });
  doc.font('Helvetica').text(clean(flight.baggage || 'As per airline policy'), { lineBreak: false });

  const extra = [flight.meal ? `Meal: ${flight.meal}` : '', flight.statusCode ? `Status: ${flight.statusCode}` : ''].filter(Boolean).join('    ');
  if (extra) {
    doc.font('Helvetica').fontSize(8).fillColor(C.muted)
      .text(clean(extra), PAGE.margin + CONTENT_W * 0.45, by + 7.5, { width: CONTENT_W * 0.55 - 12, align: 'right', lineBreak: false, ellipsis: true });
  }
  return y + cardH + 14;
}

// ---------------------------------------------------------------- passenger table (multi-page, repeating header)
function drawTable(doc, columns, rows, startY, headerFill) {
  const totalW = columns.reduce((s, c) => s + c.width, 0);
  const scale = CONTENT_W / totalW;
  const cols = columns.map((c) => ({ ...c, w: c.width * scale }));
  const padX = 8;
  const padY = 6;
  let y = startY;

  const drawHeaderRow = () => {
    doc.rect(PAGE.margin, y, CONTENT_W, 22).fill(headerFill);
    let x = PAGE.margin;
    cols.forEach((c) => {
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#ffffff')
        .text(c.label, x + padX, y + 7, { width: c.w - padX * 2, lineBreak: false });
      x += c.w;
    });
    y += 22;
  };

  drawHeaderRow();
  rows.forEach((row, idx) => {
    const cells = cols.map((c) => clean(c.render(row, idx)));
    let rowH = 0;
    cells.forEach((text, i) => {
      doc.font(cols[i].font || 'Helvetica').fontSize(8.5);
      rowH = Math.max(rowH, doc.heightOfString(text || ' ', { width: cols[i].w - padX * 2 }));
    });
    rowH += padY * 2;

    if (y + rowH > BOTTOM) {
      doc.addPage();
      y = PAGE.margin;
      drawHeaderRow();
    }
    if (idx % 2 === 1) doc.rect(PAGE.margin, y, CONTENT_W, rowH).fill(C.rowAlt);
    let x = PAGE.margin;
    cells.forEach((text, i) => {
      doc.font(cols[i].font || 'Helvetica').fontSize(8.5).fillColor(C.ink)
        .text(text || ' ', x + padX, y + padY, { width: cols[i].w - padX * 2 });
      x += cols[i].w;
    });
    doc.moveTo(PAGE.margin, y + rowH).lineTo(PAGE.margin + CONTENT_W, y + rowH).lineWidth(0.5).strokeColor(C.line).stroke();
    y += rowH;
  });
  doc.moveTo(PAGE.margin, startY).lineTo(PAGE.margin, y).moveTo(PAGE.margin + CONTENT_W, startY).lineTo(PAGE.margin + CONTENT_W, y)
    .lineWidth(0.5).strokeColor(C.line).stroke();
  return y + 16;
}

// ---------------------------------------------------------------- whole document
function drawDocument(doc, booking) {
  let y = drawHeader(doc, booking);
  y = drawInfoPanel(doc, booking, y);

  booking.flights.forEach((f, i) => { y = drawFlight(doc, f, i, y, legLabel(booking.flights, i)); });

  y = ensureSpace(doc, y, 90);
  doc.font('Helvetica-Bold').fontSize(13).fillColor(C.muted).text('Passenger Information', PAGE.margin, y, { lineBreak: false });
  y += 22;
  const nameOf = (p) => `${TITLE_TEXT[p.title] || p.title} ${[p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')}`;
  // The ticket-number column only appears if at least one passenger has a ticket number.
  const hasTickets = booking.passengers.some((p) => p.ticketNo);
  const columns = [
    { label: 'Sr #', width: 34, render: (p, i) => String(i + 1) },
    { label: 'Passenger Name', width: hasTickets ? 170 : 230, render: nameOf },
  ];
  if (hasTickets) columns.push({ label: 'Ticket No', width: 100, render: (p) => p.ticketNo || '-', font: 'Courier' });
  columns.push(
    { label: 'Passport #', width: hasTickets ? 88 : 110, render: (p) => p.passportNo || '-', font: 'Courier' },
    { label: 'Type', width: 52, render: (p) => p.type },
    { label: 'Meal', width: hasTickets ? 58 : 70, render: (p) => p.meal || '-' },
  );
  y = drawTable(doc, columns, booking.passengers, y, C.burgundy);

  const terms = clean(booking.terms || '').trim();
  if (terms) {
    doc.font('Helvetica').fontSize(8.5);
    const textH = doc.heightOfString(terms, { width: CONTENT_W, lineGap: 3 });
    y = ensureSpace(doc, y, Math.min(textH + 22, 70));
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.burgundy).text('Terms & Conditions', PAGE.margin, y, { lineBreak: false });
    doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(terms, PAGE.margin, y + 15, { width: CONTENT_W, lineGap: 3 });
  }
}

// ---------------------------------------------------------------- footer on every page
function addFooters(doc, booking) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const y = PAGE.h - PAGE.margin - FOOTER_H + 10;
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // stop PDFKit adding a page when writing inside the bottom margin

    doc.moveTo(PAGE.margin, y).lineTo(PAGE.w - PAGE.margin, y).lineWidth(0.6).strokeColor(C.ochre).stroke();

    const contact = [config.agencyPhone, config.agencyEmail, config.agencyAddress].filter(Boolean).join('  |  ');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.burgundy)
      .text(clean(config.agencyName), PAGE.margin, y + 7, { lineBreak: false });
    doc.font('Helvetica').fontSize(7).fillColor(C.muted).text(
      clean(contact || 'Reservation record issued by the booking agency. Please verify flight details with the airline using the PNR.'),
      PAGE.margin, y + 17, { width: CONTENT_W - 130, lineBreak: false });
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
      .text(`Page ${i + 1} of ${range.count}`, PAGE.margin, y + 7, { width: CONTENT_W, align: 'right', lineBreak: false });
    doc.font('Helvetica').fontSize(7).fillColor(C.muted)
      .text(`Generated ${fmtDateTimeNow()}  |  PNR ${clean(booking.pnr)}`, PAGE.margin, y + 17, { width: CONTENT_W, align: 'right', lineBreak: false });

    doc.page.margins.bottom = oldBottom;
  }
}

module.exports = { buildTicketPdf };
