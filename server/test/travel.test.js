import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightLinks, hotelLinks, distanceKm, estFlightMinutes } from '../src/lib/travel.js';
import { searchAirports, byCode } from '../src/data/airports.js';

test('airport search ranks code, then city prefix', () => {
  assert.equal(searchAirports('bom')[0].code, 'BOM');
  assert.equal(searchAirports('mum')[0].code, 'BOM');
  assert.ok(searchAirports('goa').every((a) => a.city === 'Goa'));
  assert.deepEqual(searchAirports('tokyo').map((a) => a.code).sort(), ['HND', 'NRT']);
});

test('DEL-BOM distance and flight time are realistic', () => {
  const km = distanceKm(byCode.DEL, byCode.BOM);
  assert.ok(km > 1100 && km < 1180, `got ${km}`);
  const mins = estFlightMinutes(km);
  assert.ok(mins > 100 && mins < 130, `got ${mins}`);
});

test('flight links: date-prefilled sites plus Indian route pages for domestic', () => {
  const links = flightLinks({ from: 'DEL', to: 'BOM', date: '2027-01-10', adults: 2 });
  const sky = links.find((l) => l.site === 'Skyscanner');
  assert.equal(sky.url, 'https://www.skyscanner.co.in/transport/flights/del/bom/270110/?adultsv2=2&cabinclass=economy&rtn=0');
  assert.equal(links.find((l) => l.site === 'Goibibo').url, 'https://www.goibibo.com/flights/new-delhi-to-mumbai-flights/');
  assert.equal(links.find((l) => l.site === 'MakeMyTrip').prefilled, false);
  const intl = flightLinks({ from: 'BOM', to: 'DXB', date: '2027-01-10', ret: '2027-01-15', adults: 1 });
  assert.ok(!intl.some((l) => l.site === 'Goibibo'));
  assert.match(intl.find((l) => l.site === 'Skyscanner').url, /270110\/270115\/\?adultsv2=1.*rtn=1/);
});

test('hotel links carry dates and guests', () => {
  const [booking] = hotelLinks({ city: 'Jaipur', lat: 26.9, lng: 75.8, checkin: '2027-01-10', checkout: '2027-01-12', adults: 2 });
  const u = new URL(booking.url);
  assert.equal(u.searchParams.get('ss'), 'Jaipur');
  assert.equal(u.searchParams.get('checkin'), '2027-01-10');
  assert.equal(u.searchParams.get('group_adults'), '2');
});
