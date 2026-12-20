// Public search endpoints (no login needed): airports, flights, hotels, itinerary research.
import { Router } from 'express';
import { z } from 'zod';
import { rateLimit as limit } from '../middleware/rateLimit.js';
import { AIRPORTS, searchAirports, byCode } from '../data/airports.js';
import {
  flightLinks, hotelLinks, distanceKm, estFlightMinutes,
  flightProvider, duffelSearch, hotelProvider, liteapiSearch,
} from '../lib/travel.js';
import { callAi } from '../lib/ai.js';

const r = Router();

const rateLimit = (n) => limit(n, 'Too many searches. Please wait a minute and try again.');

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const today = () => new Date().toISOString().slice(0, 10);

// Exchange rates for logging expenses in another currency. Free, no key; updated daily.
// Attribution required: "Rates by Exchange Rate API" (https://www.exchangerate-api.com).
const fxCache = new Map();
r.get('/fx', rateLimit(60), async (req, res) => {
  const q = z.object({ from: z.string().regex(/^[A-Za-z]{3}$/), to: z.string().regex(/^[A-Za-z]{3}$/) }).parse(req.query);
  const from = q.from.toUpperCase();
  const to = q.to.toUpperCase();
  if (from === to) return res.json({ from, to, rate: 1 });
  let hit = fxCache.get(from);
  if (!hit || Date.now() - hit.at > 6 * 3600 * 1000) {
    try {
      const r2 = await fetch(`https://open.er-api.com/v6/latest/${from}`, {
        headers: { 'user-agent': 'TripMate/0.1 (student portfolio project)' }, signal: AbortSignal.timeout(10000),
      });
      const d = await r2.json();
      if (d.result !== 'success') return res.status(404).json({ error: `No exchange rate for ${from}. Enter it by hand.` });
      hit = { at: Date.now(), rates: d.rates, updated: d.time_last_update_utc };
      fxCache.set(from, hit);
    } catch {
      return res.status(503).json({ error: "Couldn't fetch today's rate. Enter it by hand." });
    }
  }
  if (!hit.rates[to]) return res.status(404).json({ error: `No exchange rate for ${from} to ${to}. Enter it by hand.` });
  res.json({ from, to, rate: hit.rates[to], updated: hit.updated, source: 'https://www.exchangerate-api.com' });
});

r.get('/airports', (req, res) => {
  const near = /^(-?\d+(\.\d+)?),(-?\d+(\.\d+)?)$/.exec(String(req.query.near ?? ''));
  if (near) {
    const p = { lat: Number(near[1]), lng: Number(near[3]) };
    const list = AIRPORTS.map((a) => ({ ...a, distance_km: Math.round(distanceKm(p, a)) }))
      .sort((a, b) => a.distance_km - b.distance_km).slice(0, 3);
    return res.json({ airports: list });
  }
  res.json({ airports: searchAirports(String(req.query.q ?? '')) });
});

r.get('/flights', rateLimit(20), async (req, res) => {
  const q = z.object({
    from: z.string().length(3).transform((s) => s.toUpperCase()),
    to: z.string().length(3).transform((s) => s.toUpperCase()),
    date: iso,
    ret: iso.optional().or(z.literal('').transform(() => undefined)),
    adults: z.coerce.number().int().min(1).max(9).default(1),
    cabin: z.enum(['economy', 'premium_economy', 'business', 'first']).default('economy'),
  }).parse(req.query);
  if (q.from === q.to) return res.status(400).json({ error: 'Origin and destination are the same.' });
  if (q.date < today()) return res.status(400).json({ error: 'The departure date is in the past.' });
  if (q.ret && q.ret < q.date) return res.status(400).json({ error: 'The return date is before departure.' });

  const A = byCode[q.from];
  const B = byCode[q.to];
  const km = A && B ? Math.round(distanceKm(A, B)) : null;
  const provider = flightProvider();
  let offers = null;
  let providerError = null;
  if (provider) {
    try { offers = await duffelSearch(q); } catch (e) { providerError = e.message; }
  }
  res.json({
    route: { from: A ?? { code: q.from }, to: B ?? { code: q.to }, distance_km: km, est_duration_min: km ? estFlightMinutes(km) : null },
    provider, provider_error: providerError, offers,
    links: flightLinks(q),
  });
});

r.get('/hotels', rateLimit(20), async (req, res) => {
  const q = z.object({
    destination: z.string().min(2).max(100),
    checkin: iso, checkout: iso,
    adults: z.coerce.number().int().min(1).max(9).default(2),
  }).parse(req.query);
  if (q.checkout <= q.checkin) return res.status(400).json({ error: 'Check-out must be after check-in.' });
  const nights = Math.round((Date.parse(q.checkout) - Date.parse(q.checkin)) / 86400000);

  // Always look up the guide's hotels (gives us the place too); add live rates when configured.
  const guide = await callAi('/research/hotels', { destination: q.destination, limit: 40 }, { timeoutMs: 60000 });
  const place = guide.destination;
  const provider = hotelProvider();
  let live = null;
  let providerError = null;
  if (provider) {
    try { live = await liteapiSearch({ lat: place.lat, lng: place.lng, checkin: q.checkin, checkout: q.checkout, adults: q.adults }); }
    catch (e) { providerError = e.message; }
  }
  res.json({
    destination: place, nights, provider, provider_error: providerError,
    live, guide_hotels: guide.hotels, guide_source: guide.source,
    links: hotelLinks({ city: place.name, lat: place.lat, lng: place.lng, checkin: q.checkin, checkout: q.checkout, adults: q.adults }),
  });
});

r.post('/itinerary', rateLimit(6), async (req, res) => {
  const body = z.object({
    destination: z.string().min(2).max(100),
    start_date: iso, end_date: iso,
    pace: z.enum(['relaxed', 'balanced', 'packed']).default('balanced'),
    interests: z.array(z.string().max(30)).max(12).default([]),
    notes: z.string().trim().max(300).default(''),
  }).parse(req.body);
  if (body.end_date < body.start_date) return res.status(400).json({ error: 'The end date is before the start date.' });
  res.json(await callAi('/research/itinerary', body, { timeoutMs: 360000 }));   // local AI models can take minutes
});

export default r;
