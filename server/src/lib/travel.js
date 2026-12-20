// Flight + hotel search. Two layers:
//   - Always: route facts and links that open the search on well-known booking sites.
//   - When a key is configured: live results from a provider
//       flights -> Duffel (DUFFEL_TOKEN; test tokens return a test airline with test prices)
//       hotels  -> LiteAPI / Nuitée (LITEAPI_KEY; sandbox keys return realistic test rates)
import { byCode } from '../data/airports.js';

const R = 6371;
const toRad = (d) => (d * Math.PI) / 180;
export function distanceKm(a, b) {
  const h = Math.sin(toRad(b.lat - a.lat) / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Rough block time: ~800 km/h cruise + 30 min for taxi, climb and descent. */
export const estFlightMinutes = (km) => Math.round(km / 800 * 60 + 30);

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const yymmdd = (iso) => iso.slice(2).replace(/-/g, '');

/**
 * Links to compare on booking sites. `prefilled` says whether the link opens with the
 * date and travellers already filled in (Google Flights, Skyscanner) or a route page
 * where the user picks the date (Goibibo, MakeMyTrip: no documented search-URL format).
 */
export function flightLinks({ from, to, date, ret, adults }) {
  const A = byCode[from];
  const B = byCode[to];
  const q = `Flights from ${from} to ${to} on ${date}${ret ? ` returning ${ret}` : ''}${adults > 1 ? ` for ${adults} adults` : ''}`;
  const links = [
    { site: 'Google Flights', prefilled: true, url: `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}` },
    { site: 'Skyscanner', prefilled: true, url: `https://www.skyscanner.co.in/transport/flights/${from.toLowerCase()}/${to.toLowerCase()}/${yymmdd(date)}/${ret ? `${yymmdd(ret)}/` : ''}?adultsv2=${adults}&cabinclass=economy&rtn=${ret ? 1 : 0}` },
  ];
  if (A && B && A.country === 'IN' && B.country === 'IN') {
    links.push(
      { site: 'Goibibo', prefilled: false, url: `https://www.goibibo.com/flights/${slug(A.city)}-to-${slug(B.city)}-flights/` },
      { site: 'MakeMyTrip', prefilled: false, url: `https://www.makemytrip.com/flights/${slug(A.city)}-${slug(B.city)}-cheap-airtickets.html` },
    );
  }
  return links;
}

export function hotelLinks({ city, lat, lng, checkin, checkout, adults }) {
  const p = new URLSearchParams({ ss: city, checkin, checkout, group_adults: String(adults), no_rooms: '1' });
  return [
    { site: 'Booking.com', prefilled: true, url: `https://www.booking.com/searchresults.html?${p}` },
    { site: 'Google Maps', prefilled: false, url: lat != null ? `https://www.google.com/maps/search/hotels/@${lat},${lng},14z` : `https://www.google.com/maps/search/hotels+in+${encodeURIComponent(city)}` },
  ];
}

// ---------------------------------------------------------------- small TTL cache

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { until: Date.now() + ttlMs, value });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
}

// ---------------------------------------------------------------- Duffel flights

const isoMinutes = (d) => {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(d ?? '') ?? [];
  return (Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0);
};

export const flightProvider = () => {
  const t = process.env.DUFFEL_TOKEN;
  if (!t) return null;
  return t.startsWith('duffel_test_') ? 'duffel-test' : 'duffel';
};

export async function duffelSearch({ from, to, date, ret, adults, cabin = 'economy' }) {
  const slices = [{ origin: from, destination: to, departure_date: date }];
  if (ret) slices.push({ origin: to, destination: from, departure_date: ret });
  return cached(`duffel:${from}:${to}:${date}:${ret}:${adults}:${cabin}`, 5 * 60_000, async () => {
    const res = await fetch('https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=15000', {
      method: 'POST',
      headers: {
        'Accept-Encoding': 'gzip', Accept: 'application/json', 'Content-Type': 'application/json',
        'Duffel-Version': 'v2', Authorization: `Bearer ${process.env.DUFFEL_TOKEN}`,
      },
      body: JSON.stringify({ data: { slices, passengers: Array.from({ length: adults }, () => ({ type: 'adult' })), cabin_class: cabin } }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      const err = new Error(`Flight provider error (${res.status})`);
      err.status = 502;
      throw err;
    }
    const { data } = await res.json();
    return (data.offers ?? []).slice(0, 40).map((o) => ({
      id: o.id,
      price: Number(o.total_amount),
      currency: o.total_currency,
      airline: o.owner?.name,
      logo: o.owner?.logo_symbol_url ?? null,
      slices: o.slices.map((s) => {
        const segs = s.segments ?? [];
        return {
          from: segs[0]?.origin?.iata_code, to: segs.at(-1)?.destination?.iata_code,
          depart: segs[0]?.departing_at, arrive: segs.at(-1)?.arriving_at,
          duration_min: isoMinutes(s.duration), stops: Math.max(0, segs.length - 1),
          flights: segs.map((g) => `${g.marketing_carrier?.iata_code ?? ''}${g.marketing_carrier_flight_number ?? ''}`),
          operated_by: [...new Set(segs.map((g) => g.operating_carrier?.name).filter(Boolean))],
        };
      }),
    })).sort((a, b) => a.price - b.price);
  });
}

// ---------------------------------------------------------------- LiteAPI hotels

export const hotelProvider = () => {
  const k = process.env.LITEAPI_KEY;
  if (!k) return null;
  return k.startsWith('sand') ? 'liteapi-sandbox' : 'liteapi';
};

async function lite(path, { method = 'GET', query, body } = {}) {
  const url = new URL(`https://api.liteapi.travel/v3.0${path}`);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: { 'X-API-Key': process.env.LITEAPI_KEY, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    const err = new Error(`Hotel provider error (${res.status})`);
    err.status = 502;
    throw err;
  }
  return res.json();
}

export async function liteapiSearch({ lat, lng, checkin, checkout, adults, currency = 'INR' }) {
  return cached(`lite:${lat.toFixed(3)}:${lng.toFixed(3)}:${checkin}:${checkout}:${adults}:${currency}`, 10 * 60_000, async () => {
    const list = await lite('/data/hotels', { query: { latitude: lat, longitude: lng, radius: 8000, limit: 40 } });
    const hotels = list.data ?? [];
    if (!hotels.length) return [];
    const rates = await lite('/hotels/min-rates', {
      method: 'POST',
      body: { hotelIds: hotels.map((h) => h.id), checkin, checkout, currency, guestNationality: 'IN', occupancies: [{ adults, children: [] }], timeout: 12 },
    });
    const price = Object.fromEntries((rates.data ?? []).map((r) => [r.hotelId, r.price]));
    return hotels.map((h) => ({
      id: h.id, name: h.name, stars: h.stars ?? null, rating: h.rating ?? null, reviews: h.reviewCount ?? null,
      address: h.address, lat: h.latitude, lng: h.longitude, photo: h.main_photo || h.thumbnail || null,
      price_total: price[h.id] ?? null, currency,
      distance_km: Math.round(distanceKm({ lat, lng }, { lat: h.latitude, lng: h.longitude }) * 10) / 10,
    })).filter((h) => h.price_total != null).sort((a, b) => a.price_total - b.price_total);
  });
}
