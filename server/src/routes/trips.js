import { Router } from 'express';
import { z } from 'zod';
import { query, tx, logActivity } from '../lib/db.js';
import { callAi, toAiStop } from '../lib/ai.js';
import { computeBalances, simplifyDebts, equalShares, weightedShares, exactShares, settlementAsExpense } from '../lib/settle.js';
import { replanDay, isoDay } from '../lib/replan.js';
import { checkTrip, forgetTrip } from '../lib/watch.js';
import { buildIcs, mapsDayRouteUrl, mapsPlaceUrl } from '../lib/export.js';
import { requireRole } from '../middleware/auth.js';
import { emitTrip } from '../realtime.js';

const r = Router();

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const TripInput = z.object({
  title: z.string().min(1).max(120),
  destination: z.string().min(1).max(120),
  dest_lat: z.number().min(-90).max(90).optional(),
  dest_lng: z.number().min(-180).max(180).optional(),
  start_date: day,
  end_date: day,
  pace: z.enum(['relaxed', 'balanced', 'packed']).default('balanced'),
  budget: z.number().positive().optional(),
  currency: z.string().length(3).default('INR'),
  constraints: z.object({
    dietary: z.array(z.string()).default([]),
    accessibility: z.array(z.string()).default([]),
    interests: z.array(z.string()).default([]),
    travellers: z.number().int().min(1).max(50).default(1),
  }).default({}),
}).refine((t) => t.end_date >= t.start_date, { message: 'end date is before start date' });

const StopInput = z.object({
  day_index: z.number().int().min(0),
  name: z.string().min(1).max(200),
  category: z.string().max(40).default('sight'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  indoor: z.boolean().default(false),
  duration_min: z.number().int().min(5).max(600).default(60),
  opens_at: time.nullish(),
  closes_at: time.nullish(),
  status: z.enum(['proposed', 'planned']).default('planned'),
});

const STOPS_SQL = `
  SELECT s.*, COALESCE(SUM(v.vote), 0)::int AS score,
         COUNT(v.*)::int AS votes,
         MAX(CASE WHEN v.user_id = $2 THEN v.vote END) AS my_vote
  FROM stops s LEFT JOIN stop_votes v ON v.stop_id = s.id
  WHERE s.trip_id = $1
  GROUP BY s.id
  ORDER BY s.day_index, s.position`;

export const loadStops = (db, tripId, userId) => db.query(STOPS_SQL, [tripId, userId]).then((r) => r.rows);

const tripDays = (t) => Math.round((Date.parse(t.end_date) - Date.parse(t.start_date)) / 86400000) + 1;

// ---------------------------------------------------------------- trips

r.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT t.*, m.role FROM trips t JOIN trip_members m ON m.trip_id = t.id
     WHERE m.user_id = $1 ORDER BY t.start_date DESC`,
    [req.user.id],
  );
  res.json({ trips: rows });
});

/** Insert a trip + owner membership. Runs inside a transaction. */
async function createTrip(db, userId, t) {
  const { rows: [trip] } = await db.query(
    `INSERT INTO trips (owner_id, title, destination, dest_lat, dest_lng, start_date, end_date, pace, budget, currency, constraints)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [userId, t.title, t.destination, t.dest_lat ?? null, t.dest_lng ?? null, t.start_date, t.end_date,
      t.pace, t.budget ?? null, t.currency.toUpperCase(), t.constraints],
  );
  await db.query("INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, 'owner')", [trip.id, userId]);
  await logActivity(db, trip.id, userId, 'trip.created', { title: trip.title });
  return trip;
}

r.post('/', async (req, res) => {
  const t = TripInput.parse(req.body);
  const trip = await tx((db) => createTrip(db, req.user.id, t));
  res.status(201).json({ trip });
});

/** Save a researched itinerary (from /api/travel/itinerary) as a normal, editable trip. */
r.post('/from-itinerary', async (req, res) => {
  const ItStop = z.object({
    name: z.string().min(1).max(200), lat: z.number(), lng: z.number(),
    category: z.string().max(40).default('sight'), indoor: z.boolean().default(false),
    duration_min: z.number().int().min(5).max(600), start_time: time.nullish(),
    notes: z.string().max(300).nullish(),
  });
  const body = z.object({
    title: z.string().min(1).max(120).optional(),
    destination: z.object({ name: z.string().min(1).max(120), lat: z.number(), lng: z.number() }),
    start_date: day, end_date: day,
    pace: z.enum(['relaxed', 'balanced', 'packed']).default('balanced'),
    interests: z.array(z.string()).default([]),
    travellers: z.number().int().min(1).max(50).default(2),
    days: z.array(z.object({ stops: z.array(ItStop).max(12) })).min(1).max(21),
  }).parse(req.body);

  const trip = await tx(async (db) => {
    const trip = await createTrip(db, req.user.id, {
      title: body.title ?? `${body.destination.name} trip`, destination: body.destination.name,
      dest_lat: body.destination.lat, dest_lng: body.destination.lng,
      start_date: body.start_date, end_date: body.end_date, pace: body.pace, currency: 'INR',
      constraints: { dietary: [], accessibility: [], interests: body.interests, travellers: body.travellers },
    });
    let n = 0;
    for (const [d, dayPlan] of body.days.entries()) {
      for (const [i, s] of dayPlan.stops.entries()) {
        await db.query(
          `INSERT INTO stops (trip_id, day_index, position, name, category, lat, lng, indoor, duration_min, start_time, status, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'planned',$11)`,
          [trip.id, d, i, s.name, s.category.slice(0, 40), s.lat, s.lng, s.indoor, s.duration_min, s.start_time ?? null, s.notes || null]);
        n++;
      }
    }
    await logActivity(db, trip.id, req.user.id, 'stops.imported', { count: n, from: 'research' });
    return trip;
  });
  res.status(201).json({ trip });
});

r.get('/:tripId', requireRole('viewer'), async (req, res) => {
  const { tripId } = req.params;
  const [{ rows: [trip] }, stops, { rows: members }] = await Promise.all([
    query('SELECT * FROM trips WHERE id = $1', [tripId]),
    loadStops({ query }, tripId, req.user.id),
    query(`SELECT u.id, u.name, u.email, u.upi_id, m.role FROM trip_members m JOIN users u ON u.id = m.user_id
           WHERE m.trip_id = $1 ORDER BY m.joined_at`, [tripId]),
  ]);
  res.json({ trip, stops, members, role: req.role, days: tripDays(trip) });
});

/** Delete a trip and everything in it (documents, photos, expenses...). Owner only; must type the title. */
r.delete('/:tripId', requireRole('owner'), async (req, res) => {
  const { tripId } = req.params;
  const { confirm } = z.object({ confirm: z.string() }).parse(req.body ?? {});
  const { rows: [t] } = await query('SELECT title FROM trips WHERE id = $1', [tripId]);
  if (confirm.trim() !== t.title.trim()) return res.status(400).json({ error: 'Type the trip name exactly to confirm.' });
  await query('DELETE FROM trips WHERE id = $1', [tripId]);   // cascades to every table that belongs to the trip
  forgetTrip(tripId);
  emitTrip(tripId, 'trip:deleted', { by: req.user.name });
  res.json({ ok: true });
});

r.patch('/:tripId/archive', requireRole('owner'), async (req, res) => {
  await query("UPDATE trips SET status = 'archived' WHERE id = $1", [req.params.tripId]);
  await logActivity({ query }, req.params.tripId, req.user.id, 'trip.archived');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- members & activity

r.post('/:tripId/members', requireRole('owner'), async (req, res) => {
  const { email, role } = z.object({
    email: z.string().email().transform((s) => s.toLowerCase()),
    role: z.enum(['editor', 'viewer']),
  }).parse(req.body);
  const { tripId } = req.params;
  const { rows: [user] } = await query('SELECT id, name FROM users WHERE email = $1', [email]);
  if (!user) return res.status(404).json({ error: 'No TripMate account with that email yet. Ask them to sign up first.' });
  await tx(async (db) => {
    const { rows: [existing] } = await db.query('SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, user.id]);
    if (existing?.role === 'owner') {
      const err = new Error("can't change the owner's role");
      err.status = 400;
      throw err;
    }
    await db.query(
      `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (trip_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [tripId, user.id, role]);
    await logActivity(db, tripId, req.user.id, 'member.set', { user: user.name, role });
  });
  emitTrip(tripId, 'members:changed', {});
  res.status(201).json({ ok: true });
});

r.get('/:tripId/activity', requireRole('viewer'), async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.action, a.detail, a.created_at, u.name AS user_name
     FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.trip_id = $1 ORDER BY a.id DESC LIMIT 200`, [req.params.tripId]);
  res.json({ activity: rows });
});

// ---------------------------------------------------------------- stops & timeline

/** Ask the AI service for times for one day, write them back, report what didn't fit. */
async function rescheduleDay(db, tripId, dayIndex, userId) {
  const stops = (await loadStops(db, tripId, userId)).filter((s) => s.day_index === dayIndex && s.status === 'planned');
  if (!stops.length) return { dropped: [] };
  const out = await callAi('/schedule', { stops: stops.map(toAiStop) });
  for (const s of out.stops) await db.query('UPDATE stops SET start_time = $1 WHERE id = $2', [s.start_time, s.id]);
  for (const s of out.dropped) await db.query('UPDATE stops SET start_time = NULL WHERE id = $1', [s.id]);
  return { dropped: out.dropped.map((s) => ({ id: s.id, name: s.name })), warnings: out.stops.filter((s) => s.warnings.length) };
}

r.post('/:tripId/stops', requireRole('editor'), async (req, res) => {
  const s = StopInput.parse(req.body);
  const { tripId } = req.params;
  const stop = await tx(async (db) => {
    const { rows: [row] } = await db.query(
      `INSERT INTO stops (trip_id, day_index, position, name, category, lat, lng, indoor, duration_min, opens_at, closes_at, status)
       VALUES ($1, $2, (SELECT COALESCE(MAX(position) + 1, 0) FROM stops WHERE trip_id = $1 AND day_index = $2),
               $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [tripId, s.day_index, s.name, s.category, s.lat, s.lng, s.indoor, s.duration_min, s.opens_at ?? null, s.closes_at ?? null, s.status]);
    await logActivity(db, tripId, req.user.id, s.status === 'proposed' ? 'stop.proposed' : 'stop.added', { name: s.name, day: s.day_index });
    return row;
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.status(201).json({ stop });
});

/** Add several stops at once (e.g. a destination's suggested places), one log entry. */
r.post('/:tripId/stops/bulk', requireRole('editor'), async (req, res) => {
  const { stops } = z.object({ stops: z.array(StopInput).min(1).max(30) }).parse(req.body);
  const { tripId } = req.params;
  const added = await tx(async (db) => {
    const rows = [];
    for (const s of stops) {
      const { rows: [row] } = await db.query(
        `INSERT INTO stops (trip_id, day_index, position, name, category, lat, lng, indoor, duration_min, opens_at, closes_at, status)
         VALUES ($1, $2, (SELECT COALESCE(MAX(position) + 1, 0) FROM stops WHERE trip_id = $1 AND day_index = $2),
                 $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [tripId, s.day_index, s.name, s.category, s.lat, s.lng, s.indoor, s.duration_min, s.opens_at ?? null, s.closes_at ?? null, s.status]);
      rows.push(row);
    }
    await logActivity(db, tripId, req.user.id, 'stops.imported', { count: rows.length });
    return rows;
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.status(201).json({ stops: added });
});

r.patch('/:tripId/stops/:stopId', requireRole('editor'), async (req, res) => {
  const { tripId, stopId } = req.params;
  const { notes } = z.object({ notes: z.string().trim().max(300) }).strict().parse(req.body);
  const stop = await tx(async (db) => {
    const { rows: [s] } = await db.query(
      'UPDATE stops SET notes = $3 WHERE id = $1 AND trip_id = $2 RETURNING id, name, notes', [stopId, tripId, notes || null]);
    if (s) await logActivity(db, tripId, req.user.id, 'stop.noted', { name: s.name });
    return s;
  });
  if (!stop) return res.status(404).json({ error: 'stop not found' });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.json({ stop });
});

r.delete('/:tripId/stops/:stopId', requireRole('editor'), async (req, res) => {
  const { tripId, stopId } = req.params;
  await tx(async (db) => {
    const { rows: [s] } = await db.query('DELETE FROM stops WHERE id = $1 AND trip_id = $2 RETURNING name', [stopId, tripId]);
    if (s) await logActivity(db, tripId, req.user.id, 'stop.removed', { name: s.name });
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.json({ ok: true });
});

/** Drag-and-drop: the client sends the full new order for one day; we validate times. */
r.put('/:tripId/days/:day/order', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const dayIndex = z.coerce.number().int().min(0).parse(req.params.day);
  const { ids } = z.object({ ids: z.array(z.string().uuid()).max(50) }).parse(req.body);
  const result = await tx(async (db) => {
    for (const [i, id] of ids.entries()) {
      await db.query(
        "UPDATE stops SET day_index = $1, position = $2, status = 'planned' WHERE id = $3 AND trip_id = $4",
        [dayIndex, i, id, tripId]);
    }
    await logActivity(db, tripId, req.user.id, 'day.reordered', { day: dayIndex });
    return rescheduleDay(db, tripId, dayIndex, req.user.id);
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.json(result);
});

/** Smart route clustering: redistribute all planned stops across days by geography. */
r.post('/:tripId/optimize', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const result = await tx(async (db) => {
    const { rows: [trip] } = await db.query('SELECT * FROM trips WHERE id = $1', [tripId]);
    const planned = (await loadStops(db, tripId, req.user.id)).filter((s) => s.status === 'planned');
    const out = await callAi('/cluster', { stops: planned.map(toAiStop), days: tripDays(trip) });
    for (const [d, stops] of out.days.entries()) {
      for (const [i, s] of stops.entries()) {
        await db.query('UPDATE stops SET day_index = $1, position = $2 WHERE id = $3', [d, i, s.id]);
      }
    }
    const dropped = [];
    for (let d = 0; d < out.days.length; d++) dropped.push(...(await rescheduleDay(db, tripId, d, req.user.id)).dropped);
    await logActivity(db, tripId, req.user.id, 'trip.optimized', { total_km: out.total_km });
    return { total_km: out.total_km, dropped };
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.json(result);
});

// ---------------------------------------------------------------- swipe-to-vote

r.post('/:tripId/stops/:stopId/vote', requireRole('viewer'), async (req, res) => {
  const { tripId, stopId } = req.params;
  const { vote } = z.object({ vote: z.union([z.literal(1), z.literal(-1), z.literal(0)]) }).parse(req.body);
  const { rows: [s] } = await query('SELECT id FROM stops WHERE id = $1 AND trip_id = $2', [stopId, tripId]);
  if (!s) return res.status(404).json({ error: 'stop not found' });
  if (vote === 0) await query('DELETE FROM stop_votes WHERE stop_id = $1 AND user_id = $2', [stopId, req.user.id]);
  else {
    await query(
      `INSERT INTO stop_votes (stop_id, user_id, vote) VALUES ($1, $2, $3)
       ON CONFLICT (stop_id, user_id) DO UPDATE SET vote = EXCLUDED.vote`, [stopId, req.user.id, vote]);
  }
  const { rows: [tally] } = await query(
    'SELECT COALESCE(SUM(vote),0)::int AS score, COUNT(*)::int AS votes FROM stop_votes WHERE stop_id = $1', [stopId]);
  emitTrip(tripId, 'vote', { stopId, ...tally });
  res.json(tally);
});

/**
 * Lock the day's consensus: proposed stops for that day with a positive score become planned
 * (appended in score order), the rest are skipped, then the day is rescheduled.
 */
r.post('/:tripId/days/:day/lock', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const dayIndex = z.coerce.number().int().min(0).parse(req.params.day);
  const result = await tx(async (db) => {
    const stops = (await loadStops(db, tripId, req.user.id)).filter((s) => s.day_index === dayIndex);
    let pos = stops.filter((s) => s.status === 'planned').length;
    const proposed = stops.filter((s) => s.status === 'proposed').sort((a, b) => b.score - a.score);
    const accepted = [];
    const rejected = [];
    for (const s of proposed) {
      if (s.score > 0) {
        await db.query("UPDATE stops SET status = 'planned', position = $1 WHERE id = $2", [pos++, s.id]);
        accepted.push(s.name);
      } else {
        await db.query("UPDATE stops SET status = 'skipped' WHERE id = $1", [s.id]);
        rejected.push(s.name);
      }
    }
    const sched = await rescheduleDay(db, tripId, dayIndex, req.user.id);
    await logActivity(db, tripId, req.user.id, 'day.locked', { day: dayIndex, accepted, rejected });
    return { accepted, rejected, dropped: sched.dropped };
  });
  emitTrip(tripId, 'stops:changed', { by: req.user.name });
  res.json(result);
});

// ---------------------------------------------------------------- disruption mode

r.post('/:tripId/replan', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    kind: z.enum(['delay', 'rain', 'tired']),
    day_index: z.number().int().min(0),
    now: time,
    delay_min: z.number().int().min(0).max(24 * 60).default(0),
  }).parse(req.body);

  const result = await tx(async (db) => {
    const { rows: [trip] } = await db.query('SELECT * FROM trips WHERE id = $1', [tripId]);
    const out = await replanDay(db, {
      trip, kind: body.kind, dayIndex: body.day_index, delayMin: body.delay_min, now: body.now,
      actor: { id: req.user.id, name: req.user.name }, loadStops,
    });
    if (body.kind === 'rain') {
      await db.query(
        `UPDATE trip_alerts SET status = 'handled', handled_by = $1, updated_at = now()
         WHERE trip_id = $2 AND day_index = $3 AND kind = 'rain' AND status = 'open'`, [req.user.name, tripId, body.day_index]);
    }
    return out;
  });
  forgetTrip(tripId);
  emitTrip(tripId, 'stops:changed', { by: req.user.name, replan: body.kind });
  emitTrip(tripId, 'alerts:changed', {});
  res.json(result);
});

// ---------------------------------------------------------------- weather alerts & automatic re-planning

r.get('/:tripId/alerts', requireRole('viewer'), async (req, res) => {
  const out = await checkTrip(req.params.tripId, { loadStops, force: req.query.refresh === '1' });
  res.json(out);
});

r.post('/:tripId/alerts/:alertId/dismiss', requireRole('editor'), async (req, res) => {
  const { rowCount } = await query(
    "UPDATE trip_alerts SET status = 'dismissed', handled_by = $1, updated_at = now() WHERE id = $2 AND trip_id = $3",
    [req.user.name, req.params.alertId, req.params.tripId]);
  if (!rowCount) return res.status(404).json({ error: 'alert not found' });
  forgetTrip(req.params.tripId);
  emitTrip(req.params.tripId, 'alerts:changed', {});
  res.json({ ok: true });
});

r.patch('/:tripId/settings', requireRole('owner'), async (req, res) => {
  const body = z.object({ auto_replan: z.boolean() }).parse(req.body);
  const { tripId } = req.params;
  await tx(async (db) => {
    await db.query('UPDATE trips SET auto_replan = $1 WHERE id = $2', [body.auto_replan, tripId]);
    await logActivity(db, tripId, req.user.id, 'trip.settings', { auto_replan: body.auto_replan });
  });
  forgetTrip(tripId);
  // Turning it on acts right away on any rainy day already in the forecast.
  const alerts = await checkTrip(tripId, { loadStops, force: true });
  emitTrip(tripId, 'alerts:changed', {});
  res.json(alerts);
});

r.patch('/:tripId/budget', requireRole('editor'), async (req, res) => {
  const { budget } = z.object({ budget: z.number().positive().max(1e10).nullable() }).parse(req.body);
  const { tripId } = req.params;
  await tx(async (db) => {
    await db.query('UPDATE trips SET budget = $1 WHERE id = $2', [budget, tripId]);
    await logActivity(db, tripId, req.user.id, 'trip.budget', { budget });
  });
  emitTrip(tripId, 'expenses:changed', {});
  res.json({ ok: true });
});

// ---------------------------------------------------------------- expenses, budget & settling up

export const CATEGORIES = ['stay', 'transport', 'food', 'activities', 'shopping', 'other'];
const r2 = (x) => Math.round(x * 100) / 100;

r.get('/:tripId/expenses', requireRole('viewer'), async (req, res) => {
  const { tripId } = req.params;
  const [{ rows: [trip] }, { rows: expenses }, { rows: settlements }, { rows: members }] = await Promise.all([
    query('SELECT start_date, end_date, budget, currency FROM trips WHERE id = $1', [tripId]),
    query(
      `SELECT e.*, u.name AS paid_by_name,
              json_agg(json_build_object('user_id', s.user_id, 'share', s.share)) AS shares
       FROM expenses e JOIN users u ON u.id = e.paid_by
       JOIN expense_shares s ON s.expense_id = e.id
       WHERE e.trip_id = $1 GROUP BY e.id, u.name ORDER BY COALESCE(e.spent_on, e.created_at::date) DESC, e.created_at DESC`, [tripId]),
    query(
      `SELECT s.*, f.name AS from_name, t.name AS to_name FROM settlements s
       JOIN users f ON f.id = s.from_user JOIN users t ON t.id = s.to_user
       WHERE s.trip_id = $1 ORDER BY s.created_at DESC`, [tripId]),
    query('SELECT user_id FROM trip_members WHERE trip_id = $1', [tripId]),
  ]);

  // Spending (what the trip cost) counts expenses only; balances also count repayments.
  const inTrip = (e) => Number(e.amount) * Number(e.fx_rate);
  const total = expenses.reduce((a, e) => a + inTrip(e), 0);
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
  const byDay = {};
  const people = Object.fromEntries(members.map((m) => [m.user_id, { paid: 0, share: 0, received: 0, sent: 0 }]));
  for (const e of expenses) {
    byCategory[CATEGORIES.includes(e.category) ? e.category : 'other'] += inTrip(e);
    const d = e.spent_on ?? e.created_at.toISOString?.().slice(0, 10) ?? String(e.created_at).slice(0, 10);
    byDay[d] = (byDay[d] ?? 0) + inTrip(e);
    if (people[e.paid_by]) people[e.paid_by].paid += inTrip(e);
    for (const s of e.shares) if (people[s.user_id]) people[s.user_id].share += Number(s.share) * Number(e.fx_rate);
  }
  for (const s of settlements) {
    if (people[s.from_user]) people[s.from_user].sent += Number(s.amount);
    if (people[s.to_user]) people[s.to_user].received += Number(s.amount);
  }
  const balances = computeBalances([...expenses, ...settlements.map(settlementAsExpense)]);
  const tripDaysN = Math.round((Date.parse(trip.end_date) - Date.parse(trip.start_date)) / 86400000) + 1;
  const today = isoDay();
  const elapsed = today < trip.start_date ? 0 : Math.min(tripDaysN, Math.round((Date.parse(today) - Date.parse(trip.start_date)) / 86400000) + 1);
  const budget = trip.budget == null ? null : Number(trip.budget);

  res.json({
    currency: trip.currency,
    categories: CATEGORIES,
    expenses,
    settlements,
    total: r2(total),
    by_category: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, r2(v)])),
    by_day: Object.fromEntries(Object.entries(byDay).sort().map(([k, v]) => [k, r2(v)])),
    people: Object.fromEntries(Object.entries(people).map(([u, p]) => [u, {
      paid: r2(p.paid), share: r2(p.share), sent: r2(p.sent), received: r2(p.received), net: (balances.get(u) ?? 0) / 100,
    }])),
    budget: budget == null ? null : {
      total: budget,
      per_person: r2(budget / Math.max(1, members.length)),
      remaining: r2(budget - total),
      per_day: r2(budget / tripDaysN),
      days: tripDaysN,
      days_elapsed: elapsed,
      // Projected spend if the rest of the trip goes like the days so far.
      projected: elapsed > 0 ? r2((total / elapsed) * tripDaysN) : null,
    },
    balances: Object.fromEntries([...balances].map(([u, v]) => [u, v / 100])),
    transfers: simplifyDebts(balances).map((t) => ({ ...t, amount: t.amount / 100 })),
  });
});

const ExpenseInput = z.object({
  description: z.string().trim().min(1).max(200),
  amount: z.number().positive().max(1e9),
  currency: z.string().length(3),
  fx_rate: z.number().positive().default(1),
  paid_by: z.string().uuid(),
  category: z.enum(CATEGORIES).default('other'),
  spent_on: day.optional(),
  split_mode: z.enum(['equal', 'exact', 'shares']).default('equal'),
  split_between: z.array(z.string().uuid()).optional(),                                   // equal
  splits: z.array(z.object({ user_id: z.string().uuid(), amount: z.number().min(0) })).optional(),  // exact
  weights: z.array(z.object({ user_id: z.string().uuid(), weight: z.number().min(0).max(100) })).optional(), // shares
});

r.post('/:tripId/expenses', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const body = ExpenseInput.parse(req.body);
  let shares;
  if (body.split_mode === 'equal') {
    const ids = [...new Set(body.split_between ?? [])];
    if (!ids.length) return res.status(400).json({ error: 'Pick at least one person to split with.' });
    shares = equalShares(body.amount, ids);
  } else if (body.split_mode === 'exact') {
    shares = exactShares(body.amount, body.splits ?? []);
  } else {
    shares = weightedShares(body.amount, body.weights ?? []);
  }
  if (!shares.length) return res.status(400).json({ error: 'Pick at least one person to split with.' });

  const { rows: members } = await query('SELECT user_id FROM trip_members WHERE trip_id = $1', [tripId]);
  const ids = new Set(members.map((m) => m.user_id));
  if (![body.paid_by, ...shares.map((s) => s.user_id)].every((u) => ids.has(u))) {
    return res.status(400).json({ error: 'everyone in the split must be a trip member' });
  }
  const expense = await tx(async (db) => {
    const { rows: [e] } = await db.query(
      `INSERT INTO expenses (trip_id, paid_by, description, amount, currency, fx_rate, category, split_mode, spent_on, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [tripId, body.paid_by, body.description, body.amount, body.currency.toUpperCase(), body.fx_rate,
        body.category, body.split_mode, body.spent_on ?? isoDay(), req.user.id]);
    for (const s of shares) {
      await db.query('INSERT INTO expense_shares (expense_id, user_id, share) VALUES ($1,$2,$3)', [e.id, s.user_id, s.share]);
    }
    await logActivity(db, tripId, req.user.id, 'expense.added', { description: e.description, amount: body.amount, currency: e.currency, category: e.category });
    return e;
  });
  emitTrip(tripId, 'expenses:changed', {});
  res.status(201).json({ expense });
});

r.delete('/:tripId/expenses/:expenseId', requireRole('editor'), async (req, res) => {
  const { tripId, expenseId } = req.params;
  const gone = await tx(async (db) => {
    const { rows: [e] } = await db.query('SELECT * FROM expenses WHERE id = $1 AND trip_id = $2', [expenseId, tripId]);
    if (!e) return null;
    if (req.role !== 'owner' && e.created_by !== req.user.id && e.paid_by !== req.user.id) {
      throw Object.assign(new Error('Only the person who added it, the payer or the owner can delete this.'), { status: 403 });
    }
    await db.query('DELETE FROM expenses WHERE id = $1', [expenseId]);
    await logActivity(db, tripId, req.user.id, 'expense.deleted', { description: e.description, amount: Number(e.amount), currency: e.currency });
    return e;
  });
  if (!gone) return res.status(404).json({ error: 'expense not found' });
  emitTrip(tripId, 'expenses:changed', {});
  res.json({ ok: true });
});

// Record a repayment. Anyone in the trip can record a payment they made or received.
r.post('/:tripId/settlements', requireRole('viewer'), async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    from_user: z.string().uuid(),
    to_user: z.string().uuid(),
    amount: z.number().positive().max(1e9),
    method: z.enum(['upi', 'cash', 'bank', 'other']).default('other'),
  }).parse(req.body);
  if (body.from_user === body.to_user) return res.status(400).json({ error: 'Pick two different people.' });
  if (req.role === 'viewer' && ![body.from_user, body.to_user].includes(req.user.id)) {
    return res.status(403).json({ error: 'You can only record payments you made or received.' });
  }
  const { rows: members } = await query('SELECT user_id FROM trip_members WHERE trip_id = $1', [tripId]);
  const ids = new Set(members.map((m) => m.user_id));
  if (!ids.has(body.from_user) || !ids.has(body.to_user)) return res.status(400).json({ error: 'both people must be trip members' });
  const settlement = await tx(async (db) => {
    const { rows: [s] } = await db.query(
      `INSERT INTO settlements (trip_id, from_user, to_user, amount, method, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [tripId, body.from_user, body.to_user, body.amount, body.method, req.user.id]);
    await logActivity(db, tripId, req.user.id, 'settlement.added', { amount: body.amount, method: body.method });
    return s;
  });
  emitTrip(tripId, 'expenses:changed', {});
  res.status(201).json({ settlement });
});

r.delete('/:tripId/settlements/:id', requireRole('viewer'), async (req, res) => {
  const { tripId, id } = req.params;
  const { rows: [s] } = await query('SELECT * FROM settlements WHERE id = $1 AND trip_id = $2', [id, tripId]);
  if (!s) return res.status(404).json({ error: 'payment not found' });
  if (req.role !== 'owner' && s.created_by !== req.user.id) return res.status(403).json({ error: 'Only the person who recorded it or the owner can undo this.' });
  await tx(async (db) => {
    await db.query('DELETE FROM settlements WHERE id = $1', [id]);
    await logActivity(db, tripId, req.user.id, 'settlement.deleted', { amount: Number(s.amount) });
  });
  emitTrip(tripId, 'expenses:changed', {});
  res.json({ ok: true });
});

// ---------------------------------------------------------------- packing
// One list per trip, seen by the whole group. Shared items (power bank, first-aid kit) are
// brought by one person and have one tick. Personal items (toothbrush) are packed by everyone,
// so each person ticks them separately and sees how many others have packed them.

const PACK_CATEGORIES = ['documents', 'clothing', 'toiletries', 'health', 'electronics', 'gear', 'food', 'general'];

async function packingList(tripId, userId) {
  const { rows: items } = await query(
    `SELECT p.id, p.label, p.category, p.shared, p.source, p.assigned_to, u.name AS assigned_name, p.created_at,
            CASE WHEN p.shared THEN p.done
                 ELSE EXISTS (SELECT 1 FROM packing_checks c WHERE c.item_id = p.id AND c.user_id = $2) END AS done,
            (SELECT count(*)::int FROM packing_checks c WHERE c.item_id = p.id) AS packed_by
     FROM packing_items p LEFT JOIN users u ON u.id = p.assigned_to
     WHERE p.trip_id = $1 ORDER BY p.category, p.shared, p.created_at, p.label`, [tripId, userId]);
  const { rows: [{ n }] } = await query('SELECT count(*)::int AS n FROM trip_members WHERE trip_id = $1', [tripId]);
  return { items, members: n, categories: PACK_CATEGORIES };
}

r.get('/:tripId/packing', requireRole('viewer'), async (req, res) => {
  res.json(await packingList(req.params.tripId, req.user.id));
});

// Adds suggestions the list doesn't have yet. Never removes or changes what's there, so
// edits and ticks survive. (/generate is the old name, kept for older clients.)
const suggestPacking = async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    min_temp_c: z.number().min(-60).max(60), max_temp_c: z.number().min(-60).max(60), rain_expected: z.boolean().default(false),
  }).parse(req.body);
  const { rows: [trip] } = await query('SELECT * FROM trips WHERE id = $1', [tripId]);
  const { rows: members } = await query('SELECT user_id FROM trip_members WHERE trip_id = $1 ORDER BY joined_at', [tripId]);
  const out = await callAi('/packing', {
    ...body, days: tripDays(trip), activities: trip.constraints?.interests ?? [], members: members.map((m) => m.user_id),
  });
  const added = await tx(async (db) => {
    const { rows } = await db.query('SELECT lower(label) AS l FROM packing_items WHERE trip_id = $1', [tripId]);
    const have = new Set(rows.map((x) => x.l));
    let n = 0;
    for (const i of out.items) {
      if (have.has(i.label.toLowerCase())) continue;
      have.add(i.label.toLowerCase());
      await db.query(
        `INSERT INTO packing_items (trip_id, label, category, shared, assigned_to, source, created_by)
         VALUES ($1,$2,$3,$4,$5,'suggested',$6)`,
        [tripId, i.label, PACK_CATEGORIES.includes(i.category) ? i.category : 'general', !!i.shared, i.shared ? i.assigned_to : null, req.user.id]);
      n++;
    }
    if (n) await logActivity(db, tripId, req.user.id, 'packing.suggested', { count: n });
    return n;
  });
  if (added) emitTrip(tripId, 'packing:changed', {});
  res.status(201).json({ added, ...(await packingList(tripId, req.user.id)) });
};
r.post('/:tripId/packing/suggest', requireRole('editor'), suggestPacking);
r.post('/:tripId/packing/generate', requireRole('editor'), suggestPacking);

const PackItem = z.object({
  label: z.string().trim().min(1).max(120),
  category: z.enum(PACK_CATEGORIES).default('general'),
  shared: z.boolean().default(false),
  assigned_to: z.string().uuid().nullable().optional(),
});

async function checkAssignee(tripId, userId) {
  if (!userId) return true;
  const { rows } = await query('SELECT 1 FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, userId]);
  return rows.length > 0;
}

r.post('/:tripId/packing', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const b = PackItem.parse(req.body);
  const assigned = b.shared ? (b.assigned_to ?? null) : null;
  if (!(await checkAssignee(tripId, assigned))) return res.status(400).json({ error: 'That person is not on this trip.' });
  const { rows: [dup] } = await query('SELECT 1 FROM packing_items WHERE trip_id = $1 AND lower(label) = lower($2)', [tripId, b.label]);
  if (dup) return res.status(409).json({ error: `"${b.label}" is already on the list.` });
  await tx(async (db) => {
    await db.query(
      'INSERT INTO packing_items (trip_id, label, category, shared, assigned_to, source, created_by) VALUES ($1,$2,$3,$4,$5,\'custom\',$6)',
      [tripId, b.label, b.category, b.shared, assigned, req.user.id]);
    await logActivity(db, tripId, req.user.id, 'packing.added', { label: b.label });
  });
  emitTrip(tripId, 'packing:changed', {});
  res.status(201).json(await packingList(tripId, req.user.id));
});

// Ticking: everyone ticks their own personal items. A shared item can be ticked by the person
// bringing it, or by an owner/editor. Editing the item itself needs owner/editor.
r.patch('/:tripId/packing/:itemId', requireRole('viewer'), async (req, res) => {
  const { tripId, itemId } = req.params;
  const b = z.object({
    label: z.string().trim().min(1).max(120).optional(),
    category: z.enum(PACK_CATEGORIES).optional(),
    shared: z.boolean().optional(),
    assigned_to: z.string().uuid().nullable().optional(),
    done: z.boolean().optional(),
  }).strict().parse(req.body);
  const { rows: [item] } = await query('SELECT * FROM packing_items WHERE id = $1 AND trip_id = $2', [itemId, tripId]);
  if (!item) return res.status(404).json({ error: 'item not found' });
  const editing = ['label', 'category', 'shared', 'assigned_to'].some((k) => b[k] !== undefined);
  if (editing && req.role === 'viewer') return res.status(403).json({ error: 'Viewers can tick items but not change the list.' });

  if (editing) {
    const shared = b.shared ?? item.shared;
    const assigned = shared ? (b.assigned_to !== undefined ? b.assigned_to : item.assigned_to) : null;
    if (!(await checkAssignee(tripId, assigned))) return res.status(400).json({ error: 'That person is not on this trip.' });
    const label = b.label ?? item.label;
    if (b.label && b.label.toLowerCase() !== item.label.toLowerCase()) {
      const { rows: [dup] } = await query('SELECT 1 FROM packing_items WHERE trip_id = $1 AND lower(label) = lower($2) AND id <> $3', [tripId, label, itemId]);
      if (dup) return res.status(409).json({ error: `"${label}" is already on the list.` });
    }
    await tx(async (db) => {
      await db.query('UPDATE packing_items SET label = $1, category = $2, shared = $3, assigned_to = $4 WHERE id = $5',
        [label, b.category ?? item.category, shared, assigned, itemId]);
      // Switching kind: start the ticks fresh rather than guess who has packed what.
      if (shared !== item.shared) {
        await db.query('DELETE FROM packing_checks WHERE item_id = $1', [itemId]);
        await db.query('UPDATE packing_items SET done = false WHERE id = $1', [itemId]);
      }
      await logActivity(db, tripId, req.user.id, 'packing.edited', { label, was: item.label !== label ? item.label : undefined });
    });
  }

  if (b.done !== undefined) {
    const shared = b.shared ?? item.shared;
    if (shared) {
      const assigned = b.assigned_to !== undefined ? b.assigned_to : item.assigned_to;
      if (req.role === 'viewer' && assigned !== req.user.id) {
        return res.status(403).json({ error: 'Only the person bringing it can tick a shared item.' });
      }
      await query('UPDATE packing_items SET done = $1 WHERE id = $2', [b.done, itemId]);
    } else if (b.done) {
      await query('INSERT INTO packing_checks (item_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [itemId, req.user.id]);
    } else {
      await query('DELETE FROM packing_checks WHERE item_id = $1 AND user_id = $2', [itemId, req.user.id]);
    }
  }
  emitTrip(tripId, 'packing:changed', {});
  res.json(await packingList(tripId, req.user.id));
});

r.delete('/:tripId/packing/:itemId', requireRole('editor'), async (req, res) => {
  const { tripId, itemId } = req.params;
  const deleted = await tx(async (db) => {
    const { rows: [item] } = await db.query('DELETE FROM packing_items WHERE id = $1 AND trip_id = $2 RETURNING label', [itemId, tripId]);
    if (item) await logActivity(db, tripId, req.user.id, 'packing.removed', { label: item.label });
    return item;
  });
  if (!deleted) return res.status(404).json({ error: 'item not found' });
  emitTrip(tripId, 'packing:changed', {});
  res.json(await packingList(tripId, req.user.id));
});

// ---------------------------------------------------------------- export

r.get('/:tripId/calendar.ics', requireRole('viewer'), async (req, res) => {
  const { rows: [trip] } = await query('SELECT * FROM trips WHERE id = $1', [req.params.tripId]);
  const stops = await loadStops({ query }, trip.id, req.user.id);
  res.type('text/calendar').attachment(`${trip.title.replace(/[^\w-]+/g, '_')}.ics`).send(buildIcs(trip, stops));
});

r.get('/:tripId/maps', requireRole('viewer'), async (req, res) => {
  const stops = (await loadStops({ query }, req.params.tripId, req.user.id)).filter((s) => s.status === 'planned');
  const byDay = new Map();
  for (const s of stops) byDay.set(s.day_index, [...(byDay.get(s.day_index) ?? []), s]);
  res.json({
    days: [...byDay].map(([day_index, list]) => ({
      day_index,
      route: mapsDayRouteUrl(list),
      stops: list.map((s) => ({ id: s.id, name: s.name, url: mapsPlaceUrl(s) })),
    })),
  });
});

export default r;
