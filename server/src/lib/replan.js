// Disruption Mode: re-plan one day of a trip after a delay, rain or "too tired".
// Shared by the one-tap buttons and the automatic weather watcher.
import { callAi, toAiStop } from './ai.js';
import { logActivity } from './db.js';

export const isoDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
export const nowHM = () => new Date().toTimeString().slice(0, 5);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Indoor places from the travel guide, per destination (the guide changes slowly).
const indoorCache = new Map();
async function guideIndoor(destination) {
  const key = norm(destination);
  const hit = indoorCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600 * 1000) return hit.places;
  try {
    const { places } = await callAi('/research/indoor', { destination, limit: 25 }, { timeoutMs: 60000 });
    indoorCache.set(key, { at: Date.now(), places });
    return places;
  } catch (e) {
    console.warn(`indoor places for ${destination} unavailable: ${e.message}`);
    return []; // unknown destination or guide offline: fall back to the group's own ideas only
  }
}

const userError = (msg) => Object.assign(new Error(msg), { status: 400 });

/**
 * @param db        a query-able (inside a transaction)
 * @param trip      trips row
 * @param kind      'delay' | 'rain' | 'tired'
 * @param dayIndex  0-based day of the trip
 * @param actor     { id, name } of the person, or { id: null, name: 'TripMate' } for automatic runs
 */
export async function replanDay(db, { trip, kind, dayIndex, delayMin = 0, now, actor, loadStops }) {
  const date = addDays(trip.start_date, dayIndex);
  const today = isoDay();
  if (dayIndex < 0 || date > trip.end_date) throw userError("That day isn't part of the trip.");
  if (date < today) throw userError(`Day ${dayIndex + 1} is already over.`);
  // A future day hasn't started yet: re-plan all of it from the morning, whatever the clock says.
  const from = date > today ? '09:00' : (now ?? nowHM()).slice(0, 5);

  const all = await loadStops(db, trip.id, actor.id);
  const remaining = all.filter((s) => s.day_index === dayIndex && s.status === 'planned'
    && (date > today || !s.start_time || s.start_time.slice(0, 5) >= from));
  if (!remaining.length) return { stops: [], changes: [], added: [] };

  // Indoor ideas: anything the group proposed or skipped, then famous indoor places from the guide.
  const alternatives = all.filter((s) => s.status !== 'planned' && s.indoor).map(toAiStop);
  if (kind === 'rain') {
    const taken = new Set(all.map((s) => norm(s.name)));
    (await guideIndoor(trip.destination))
      .filter((p) => !taken.has(norm(p.name)))
      .forEach((p, i) => alternatives.push({
        id: `guide:${i}`, name: p.name, lat: p.lat, lng: p.lng, indoor: true,
        duration_min: p.duration_min, priority: 2, category: p.category,
      }));
  }
  const guideById = Object.fromEntries(alternatives.filter((a) => a.id.startsWith('guide:')).map((a) => [a.id, a]));

  const out = await callAi('/replan', {
    kind, now: from, delay_min: delayMin, stops: remaining.map(toAiStop), alternatives,
  });

  const remainingIds = new Set(remaining.map((s) => s.id));
  const done = all.filter((s) => s.day_index === dayIndex && s.status === 'planned' && !remainingIds.has(s.id));
  const offset = done.reduce((m, s) => Math.max(m, s.position + 1), 0);
  const kept = new Set();
  const added = [];
  for (const [i, s] of out.stops.entries()) {
    if (s.id.startsWith('guide:')) {
      const g = guideById[s.id];
      await db.query(
        `INSERT INTO stops (trip_id, day_index, position, name, category, lat, lng, indoor, duration_min, start_time, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,'planned')`,
        [trip.id, dayIndex, offset + i, g.name, (g.category ?? 'sight').slice(0, 40), g.lat, g.lng, s.duration_min, s.start_time]);
      added.push(g.name);
    } else {
      kept.add(s.id);
      await db.query(
        "UPDATE stops SET day_index = $1, position = $2, start_time = $3, duration_min = $4, status = 'planned' WHERE id = $5",
        [dayIndex, offset + i, s.start_time, s.duration_min, s.id]);
    }
  }
  for (const s of remaining) if (!kept.has(s.id)) await db.query("UPDATE stops SET status = 'skipped', start_time = NULL WHERE id = $1", [s.id]);
  const fromGuide = new Set(added);
  const changes = out.changes.map((c) => {
    const to = c.type === 'swapped' ? c.detail.split(' -> ')[1]?.replace(/ \(indoor\)$/, '') : null;
    return to && fromGuide.has(to) ? { ...c, detail: c.detail.replace(/ \(indoor\)$/, ' (indoor, suggested by the travel guide)') } : c;
  });
  await logActivity(db, trip.id, actor.id, actor.id ? 'trip.replanned' : 'trip.auto_replanned',
    { kind, day: dayIndex + 1, changes, added, ...(actor.id ? {} : { by: actor.name }) });
  return { stops: out.stops, changes, added };
}
