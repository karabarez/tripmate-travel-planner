// Calendar (.ics) and Google Maps deep-link export.

const pad = (n) => String(n).padStart(2, '0');

/** Escape text per RFC 5545 section 3.3.11. */
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold lines longer than 75 octets (RFC 5545 section 3.1). */
function fold(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const out = [];
  let start = 0;
  let first = true;
  while (start < bytes.length) {
    let end = Math.min(start + (first ? 75 : 74), bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--; // don't split a UTF-8 char
    out.push((first ? '' : ' ') + bytes.subarray(start, end).toString('utf8'));
    start = end;
    first = false;
  }
  return out.join('\r\n');
}

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

const hhmm = (t) => t.slice(0, 5).replace(':', '');
const addMinutes = (t, m) => {
  const [h, mi] = t.split(':').map(Number);
  const total = Math.min(h * 60 + mi + m, 23 * 60 + 59);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

/**
 * Floating local times (no TZ suffix): the event shows at the stop's local wall-clock time
 * wherever the traveller's phone is, which is what you want for an itinerary.
 */
export function buildIcs(trip, stops, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TripMate//Itinerary//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${esc(trip.title)}`,
  ];
  const startDate = typeof trip.start_date === 'string' ? trip.start_date.slice(0, 10) : trip.start_date.toISOString().slice(0, 10);
  for (const s of stops) {
    if (!s.start_time || s.status === 'skipped' || s.status === 'proposed') continue;
    const day = addDays(startDate, s.day_index);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.id}@tripmate`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${day}T${hhmm(s.start_time)}00`,
      `DTEND:${day}T${hhmm(addMinutes(s.start_time, s.duration_min))}00`,
      `SUMMARY:${esc(s.name)}`,
      `GEO:${s.lat};${s.lng}`,
      `URL:${mapsPlaceUrl(s)}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export const mapsPlaceUrl = (s) =>
  `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`;

/** One Google Maps directions link for a whole day (origin -> waypoints -> destination). */
export function mapsDayRouteUrl(stops, travelmode = 'transit') {
  if (stops.length === 0) return null;
  if (stops.length === 1) return mapsPlaceUrl(stops[0]);
  const ll = (s) => `${s.lat},${s.lng}`;
  const params = new URLSearchParams({
    api: '1',
    origin: ll(stops[0]),
    destination: ll(stops.at(-1)),
    travelmode,
  });
  const mid = stops.slice(1, -1);
  if (mid.length) params.set('waypoints', mid.map(ll).join('|'));
  return `https://www.google.com/maps/dir/?${params}`;
}
