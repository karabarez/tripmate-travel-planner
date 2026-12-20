// Weather watch: checks the forecast for each upcoming trip day, raises alerts for rain or
// extreme heat on days with outdoor plans, and, if the trip owner turned on automatic
// re-planning, swaps rainy days to indoor plans by itself and tells the group in real time.
import { query, tx } from './db.js';
import { callAi } from './ai.js';
import { emitTrip } from '../realtime.js';
import { replanDay, isoDay, addDays, dayDiff, nowHM } from './replan.js';

export const RAIN_MM = Number(process.env.RAIN_ALERT_MM ?? 5);    // daily total worth changing plans for
export const HEAT_C = Number(process.env.HEAT_ALERT_C ?? 38);
const FORECAST_DAYS = 15;
const CACHE_MS = 20 * 60 * 1000;
const cache = new Map(); // tripId -> { at, result }

const ALERTS_SQL = `SELECT id, day_index, day_date, kind, detail, status, handled_by, updated_at
                    FROM trip_alerts WHERE trip_id = $1 AND day_date >= $2 ORDER BY day_date, kind`;

/**
 * @param loadStops (db, tripId, userId) => stops; passed in to avoid a circular import with routes
 */
export async function checkTrip(tripId, { loadStops, force = false } = {}) {
  const hit = cache.get(tripId);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  const { rows: [trip] } = await query('SELECT * FROM trips WHERE id = $1', [tripId]);
  if (!trip) return null;
  const today = isoDay();
  const from = trip.start_date > today ? trip.start_date : today;
  const to = [trip.end_date, addDays(today, FORECAST_DAYS)].sort()[0];
  const base = { auto_replan: trip.auto_replan, checked_at: new Date().toISOString(), days: [] };

  const alertsNow = async () => (await query(ALERTS_SQL, [tripId, today])).rows;
  if (trip.status !== 'active' || from > to) {
    const result = { ...base, weather_kind: trip.end_date < today ? 'past' : 'too_far', alerts: await alertsNow(),
      forecast_from: addDays(trip.start_date, -FORECAST_DAYS) };
    cache.set(tripId, { at: Date.now(), result });
    return result;
  }

  const stops = await loadStops({ query }, tripId, trip.owner_id);
  let lat = trip.dest_lat;
  let lng = trip.dest_lng;
  if (lat == null && stops.length) {
    lat = stops.reduce((a, s) => a + s.lat, 0) / stops.length;
    lng = stops.reduce((a, s) => a + s.lng, 0) / stops.length;
  }
  if (lat == null) return { ...base, weather_kind: 'no_location', alerts: [] };

  const wx = await callAi('/weather/days', { lat, lng, start_date: from, end_date: to }, { timeoutMs: 30000 });
  const clock = nowHM();
  const days = [];
  for (const d of wx.days) {
    const dayIndex = dayDiff(d.date, trip.start_date);
    const outdoor = stops.filter((s) => s.day_index === dayIndex && s.status === 'planned' && !s.indoor
      && (d.date > today || !s.start_time || s.start_time.slice(0, 5) >= clock)).map((s) => s.name);
    days.push({ ...d, day_index: dayIndex, outdoor_stops: outdoor.length });
    for (const [kind, hitIt] of [['rain', d.rain_mm >= RAIN_MM], ['heat', d.tmax >= HEAT_C]]) {
      if (hitIt && outdoor.length) {
        await query(
          `INSERT INTO trip_alerts (trip_id, day_index, day_date, kind, detail) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (trip_id, day_date, kind) DO UPDATE SET detail = EXCLUDED.detail, day_index = EXCLUDED.day_index, updated_at = now()`,
          [tripId, dayIndex, d.date, kind, { rain_mm: d.rain_mm, tmax: d.tmax, tmin: d.tmin, outdoor }]);
      } else {
        // Forecast improved, or nothing outdoors any more: an open alert no longer applies.
        await query("DELETE FROM trip_alerts WHERE trip_id = $1 AND day_date = $2 AND kind = $3 AND status = 'open'", [tripId, d.date, kind]);
      }
    }
  }

  // Automatic mode: fix rainy days now and tell everyone.
  if (trip.auto_replan) {
    for (const a of (await alertsNow()).filter((x) => x.kind === 'rain' && x.status === 'open')) {
      try {
        const out = await tx(async (db) => {
          const r = await replanDay(db, { trip, kind: 'rain', dayIndex: a.day_index, actor: { id: null, name: 'TripMate' }, loadStops });
          await db.query("UPDATE trip_alerts SET status = 'handled', handled_by = 'auto', updated_at = now() WHERE id = $1", [a.id]);
          return r;
        });
        emitTrip(tripId, 'stops:changed', { by: 'TripMate', replan: `rain on day ${a.day_index + 1}, automatically`, changes: out.changes });
      } catch (e) {
        console.error(`auto re-plan failed for trip ${tripId} day ${a.day_index + 1}:`, e.message);
      }
    }
  }

  const result = { ...base, weather_kind: 'forecast', days, alerts: await alertsNow() };
  const before = JSON.stringify(hit?.result.alerts.map((x) => [x.id, x.status]) ?? []);
  cache.set(tripId, { at: Date.now(), result });
  if (before !== JSON.stringify(result.alerts.map((x) => [x.id, x.status]))) emitTrip(tripId, 'alerts:changed', {});
  return result;
}

export const forgetTrip = (tripId) => cache.delete(tripId);

/** Background loop over trips that start within the forecast window. */
export function startWeatherWatch({ loadStops }) {
  if (process.env.WEATHER_WATCH === 'off') return;
  const minutes = Math.max(5, Number(process.env.WEATHER_WATCH_MIN ?? 60));
  const run = async () => {
    const today = isoDay();
    const { rows } = await query(
      "SELECT id FROM trips WHERE status = 'active' AND end_date >= $1 AND start_date <= $2",
      [today, addDays(today, FORECAST_DAYS)]);
    for (const { id } of rows) {
      await checkTrip(id, { loadStops, force: true }).catch((e) => console.error(`weather check failed for trip ${id}:`, e.message));
    }
  };
  setTimeout(() => run().catch(() => {}), 20_000).unref();
  setInterval(() => run().catch(() => {}), minutes * 60_000).unref();
  console.log(`weather watch: checking upcoming trips every ${minutes} min`);
}
