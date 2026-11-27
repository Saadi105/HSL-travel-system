// Checks and cleans data coming from the browser.
// Each function returns { value } when everything is fine, or { errors: [...] } with readable messages.

const STATUSES = ['On Hold', 'Confirmed', 'Ticketed', 'Cancelled'];
const TITLES = ['MR', 'MRS', 'MS', 'MSTR', 'MISS'];
const PAX_TYPES = ['Adult', 'Child', 'Infant'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const NAME_RE = /^[A-Z][A-Z '\-]*$/;

const MAX_PAX_PLAIN = 9;      // a normal booking
const MAX_PAX_GROUP = 500;    // a booking that uses a saved flight (the flight's own seat count is the real limit)

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function isRealDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function cleanFlights(list, errors) {
  const flights = Array.isArray(list) ? list : [];
  if (flights.length < 1) errors.push('Add at least one flight segment.');
  if (flights.length > 12) errors.push('At most 12 flight segments are allowed.');
  return flights.slice(0, 12).map((f, i) => {
    const n = i + 1;
    const flight = {
      airline: str(f?.airline, 60),
      flightNo: str(f?.flightNo, 8).toUpperCase().replace(/\s+/g, ''),
      origin: str(f?.origin, 3).toUpperCase(),
      destination: str(f?.destination, 3).toUpperCase(),
      statusCode: str(f?.statusCode, 6).toUpperCase() || 'HK01',
      deptDate: str(f?.deptDate, 10),
      deptTime: str(f?.deptTime, 5),
      arrDate: str(f?.arrDate, 10),
      arrTime: str(f?.arrTime, 5),
      baggage: str(f?.baggage, 80),
      meal: str(f?.meal, 80),
      inventoryId: Number.isInteger(Number(f?.inventoryId)) && Number(f?.inventoryId) > 0 ? Number(f.inventoryId) : null,
    };
    if (!flight.airline) errors.push(`Flight ${n}: airline is required.`);
    if (!/^([A-Z0-9]{2})?\d{1,4}[A-Z]?$/.test(flight.flightNo)) errors.push(`Flight ${n}: flight number looks wrong (example: SV723 or 723).`);
    if (!/^[A-Z]{3}$/.test(flight.origin)) errors.push(`Flight ${n}: "from" must be a 3-letter airport code, like ISB.`);
    if (!/^[A-Z]{3}$/.test(flight.destination)) errors.push(`Flight ${n}: "to" must be a 3-letter airport code, like JED.`);
    if (flight.origin && flight.origin === flight.destination) errors.push(`Flight ${n}: origin and destination are the same.`);
    if (!isRealDate(flight.deptDate)) errors.push(`Flight ${n}: departure date is missing or invalid.`);
    if (!TIME_RE.test(flight.deptTime)) errors.push(`Flight ${n}: departure time must look like 10:30.`);
    if (flight.arrDate && !isRealDate(flight.arrDate)) errors.push(`Flight ${n}: arrival date is invalid.`);
    if (flight.arrTime && !TIME_RE.test(flight.arrTime)) errors.push(`Flight ${n}: arrival time must look like 14:20.`);
    return flight;
  });
}

/** True when two flights are a round trip: the second one flies the first one's route backwards. */
function isRoundTrip(flights) {
  return flights.length === 2
    && flights[0].origin !== '' && flights[0].origin === flights[1].destination
    && flights[0].destination === flights[1].origin;
}

function validateBooking(input) {
  const errors = [];
  const body = input && typeof input === 'object' ? input : {};

  const booking = {
    pnr: str(body.pnr, 10).toUpperCase(),
    status: str(body.status, 20),
    agentName: str(body.agentName, 80),
    issuedBy: str(body.issuedBy, 80),
    issueDate: str(body.issueDate, 10),
    terms: str(body.terms, 2000),
    flights: [],
    passengers: [],
  };

  if (!/^[A-Z0-9]{5,8}$/.test(booking.pnr)) errors.push('PNR must be 5 to 8 letters or digits.');
  if (!STATUSES.includes(booking.status)) errors.push('Choose a valid booking status.');
  if (!isRealDate(booking.issueDate)) errors.push('Issuance date is missing or not a valid date.');

  booking.flights = cleanFlights(body.flights, errors);
  if (isRoundTrip(booking.flights) && booking.flights[1].deptDate && booking.flights[0].deptDate
    && booking.flights[1].deptDate < booking.flights[0].deptDate) {
    errors.push('The return flight leaves before the outbound flight. Check the dates.');
  }

  // A booking that uses a saved flight with seats may be a big group; the flight's seat count is the real limit.
  const usesSavedFlight = booking.flights.some((f) => f.inventoryId);
  const maxPax = usesSavedFlight ? MAX_PAX_GROUP : MAX_PAX_PLAIN;
  const pax = Array.isArray(body.passengers) ? body.passengers : [];
  if (pax.length < 1) errors.push('Add at least one passenger.');
  if (pax.length > maxPax) errors.push(usesSavedFlight
    ? `At most ${maxPax} passengers per booking.`
    : `A booking can have at most ${MAX_PAX_PLAIN} passengers. For bigger groups, save the flight under Flights & seats and pick it in the booking.`);

  pax.slice(0, maxPax).forEach((p, i) => {
    const n = i + 1;
    const passenger = {
      title: str(p?.title, 5).toUpperCase(),
      firstName: str(p?.firstName, 40).toUpperCase(),
      middleName: str(p?.middleName, 40).toUpperCase(),
      lastName: str(p?.lastName, 40).toUpperCase(),
      type: str(p?.type, 10),
      passportNo: str(p?.passportNo, 20).toUpperCase(),
      ticketNo: str(p?.ticketNo, 20),   // optional
      meal: str(p?.meal, 60),
    };
    if (!TITLES.includes(passenger.title)) errors.push(`Passenger ${n}: choose a title.`);
    if (!NAME_RE.test(passenger.firstName)) errors.push(`Passenger ${n}: first name may only use letters (A-Z), spaces, hyphens and apostrophes.`);
    if (passenger.middleName && !NAME_RE.test(passenger.middleName)) errors.push(`Passenger ${n}: middle name has invalid characters.`);
    if (!NAME_RE.test(passenger.lastName)) errors.push(`Passenger ${n}: last name may only use letters (A-Z), spaces, hyphens and apostrophes.`);
    if (!PAX_TYPES.includes(passenger.type)) errors.push(`Passenger ${n}: choose a passenger type.`);
    if (passenger.passportNo && !/^[A-Z0-9]{5,20}$/.test(passenger.passportNo)) errors.push(`Passenger ${n}: passport number must be 5-20 letters/digits.`);
    if (passenger.ticketNo && !/^[0-9][0-9-]{9,18}$/.test(passenger.ticketNo)) errors.push(`Passenger ${n}: e-ticket number should look like 065-1234567890 (or leave it empty).`);
    booking.passengers.push(passenger);
  });

  return errors.length ? { errors } : { value: booking };
}

/** Validates a saved flight (flight inventory entry). */
function validateInventory(input) {
  const errors = [];
  const b = input && typeof input === 'object' ? input : {};
  const flight = {
    airline: str(b.airline, 60),
    flightNo: str(b.flightNo, 8).toUpperCase().replace(/\s+/g, ''),
    origin: str(b.origin, 3).toUpperCase(),
    destination: str(b.destination, 3).toUpperCase(),
    statusCode: str(b.statusCode, 6).toUpperCase() || 'HK01',
    deptDate: str(b.deptDate, 10),
    deptTime: str(b.deptTime, 5),
    arrDate: str(b.arrDate, 10),
    arrTime: str(b.arrTime, 5),
    baggage: str(b.baggage, 80),
    meal: str(b.meal, 80),
    totalSeats: Number(b.totalSeats === '' || b.totalSeats == null ? 0 : b.totalSeats),
    notes: str(b.notes, 200),
  };
  if (!flight.airline) errors.push('Airline is required.');
  if (!/^[A-Z0-9]{1,8}$/.test(flight.flightNo)) errors.push('Flight number may only use letters and digits (example: SV723 or 729).');
  if (!/^[A-Z]{3}$/.test(flight.origin)) errors.push('"From" must be a 3-letter airport code (example: ISB).');
  if (!/^[A-Z]{3}$/.test(flight.destination)) errors.push('"To" must be a 3-letter airport code (example: JED).');
  if (flight.origin && flight.origin === flight.destination) errors.push('Origin and destination are the same.');
  if (!isRealDate(flight.deptDate)) errors.push('Departure date is missing or invalid.');
  if (!TIME_RE.test(flight.deptTime)) errors.push('Departure time must look like 10:30.');
  if (flight.arrDate && !isRealDate(flight.arrDate)) errors.push('Arrival date is invalid.');
  if (flight.arrTime && !TIME_RE.test(flight.arrTime)) errors.push('Arrival time must look like 14:20.');
  if (!Number.isInteger(flight.totalSeats) || flight.totalSeats < 0 || flight.totalSeats > 999) errors.push('Number of seats must be a whole number from 0 to 999 (0 = do not track seats).');
  return errors.length ? { errors } : { value: flight };
}

module.exports = { validateBooking, validateInventory, STATUSES, MAX_PAX_PLAIN };
