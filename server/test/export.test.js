import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, mapsDayRouteUrl } from '../src/lib/export.js';

const trip = { title: 'Jaipur, with friends', start_date: '2027-01-10' };
const stops = [
  { id: 's1', day_index: 1, name: 'Amer Fort; morning', lat: 26.98, lng: 75.85, start_time: '09:30:00', duration_min: 120, status: 'planned' },
  { id: 's2', day_index: 1, name: 'Proposed thing', lat: 1, lng: 1, start_time: '12:00:00', duration_min: 60, status: 'proposed' },
];

test('ics has correct dates, escaping, CRLF, and skips unconfirmed stops', () => {
  const ics = buildIcs(trip, stops, new Date('2027-01-01T00:00:00Z'));
  assert.match(ics, /DTSTART:20270111T093000\r\n/);
  assert.match(ics, /DTEND:20270111T113000\r\n/);
  assert.match(ics, /SUMMARY:Amer Fort\\; morning/);
  assert.match(ics, /X-WR-CALNAME:Jaipur\\, with friends/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
});

test('day route url puts middle stops in waypoints', () => {
  const url = new URL(mapsDayRouteUrl([
    { lat: 1, lng: 2 }, { lat: 3, lng: 4 }, { lat: 5, lng: 6 },
  ]));
  assert.equal(url.searchParams.get('origin'), '1,2');
  assert.equal(url.searchParams.get('waypoints'), '3,4');
  assert.equal(url.searchParams.get('destination'), '5,6');
});
