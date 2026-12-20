// Invite links: the owner makes a link, sends it on WhatsApp or email, and whoever opens it
// joins the trip with the link's role. Only a SHA-256 hash of each token is stored, so a
// database leak doesn't leak working links. Links expire, have a use limit, and can be turned off.
import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, tx, logActivity } from '../lib/db.js';
import { requireAuth, requireRole, RANK } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { emitTrip } from '../realtime.js';

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const tokenShape = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/);

// ---------------------------------------------------------------- owner: /api/trips/:tripId/invites
export const tripInvites = Router({ mergeParams: true });

const LIST_SQL = `
  SELECT i.id, i.role, i.max_uses, i.uses, i.expires_at, i.created_at, u.name AS created_by_name
  FROM trip_invites i LEFT JOIN users u ON u.id = i.created_by
  WHERE i.trip_id = $1 AND i.revoked_at IS NULL AND i.expires_at > now() AND i.uses < i.max_uses
  ORDER BY i.created_at DESC`;

tripInvites.get('/', requireRole('owner'), async (req, res) => {
  const { rows } = await query(LIST_SQL, [req.params.tripId]);
  res.json({ invites: rows });
});

tripInvites.post('/', requireRole('owner'), async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    role: z.enum(['editor', 'viewer']).default('editor'),
    days: z.number().int().min(1).max(30).default(7),
    max_uses: z.number().int().min(1).max(50).default(10),
  }).parse(req.body ?? {});
  const { rows: [{ n }] } = await query(
    'SELECT COUNT(*)::int AS n FROM trip_invites WHERE trip_id = $1 AND revoked_at IS NULL AND expires_at > now()', [tripId]);
  if (n >= 10) return res.status(400).json({ error: 'This trip already has 10 active links. Turn one off first.' });
  const token = crypto.randomBytes(24).toString('base64url');           // 192 bits: can't be guessed
  const invite = await tx(async (db) => {
    const { rows: [i] } = await db.query(
      `INSERT INTO trip_invites (trip_id, token_hash, role, created_by, max_uses, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))
       RETURNING id, role, max_uses, uses, expires_at, created_at`,
      [tripId, hash(token), body.role, req.user.id, body.max_uses, body.days]);
    await logActivity(db, tripId, req.user.id, 'invite.created', { role: body.role, days: body.days });
    return i;
  });
  // The token is shown once, now. Only its hash is kept.
  res.status(201).json({ invite, token });
});

tripInvites.delete('/:inviteId', requireRole('owner'), async (req, res) => {
  const { tripId, inviteId } = req.params;
  const done = await tx(async (db) => {
    const { rows: [i] } = await db.query(
      'UPDATE trip_invites SET revoked_at = now() WHERE id = $1 AND trip_id = $2 AND revoked_at IS NULL RETURNING role',
      [inviteId, tripId]);
    if (i) await logActivity(db, tripId, req.user.id, 'invite.revoked', { role: i.role });
    return i;
  });
  if (!done) return res.status(404).json({ error: 'invite not found' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- anyone with the link: /api/invites
export const publicInvites = Router();
publicInvites.use(rateLimit(30));

async function findInvite(db, token) {
  const { rows: [i] } = await db.query(
    `SELECT i.*, t.title, t.destination, t.start_date, t.end_date, u.name AS invited_by,
            (SELECT COUNT(*)::int FROM trip_members m WHERE m.trip_id = i.trip_id) AS members
     FROM trip_invites i JOIN trips t ON t.id = i.trip_id LEFT JOIN users u ON u.id = i.created_by
     WHERE i.token_hash = $1`, [hash(token)]);
  if (!i) return { error: "This invite link isn't valid. Check you copied all of it, or ask for a new one." };
  if (i.revoked_at) return { error: 'This invite link was turned off by the trip owner. Ask them for a new one.' };
  if (new Date(i.expires_at) <= new Date()) return { error: 'This invite link has expired. Ask the trip owner for a new one.' };
  if (i.uses >= i.max_uses) return { error: 'This invite link has been used the maximum number of times. Ask for a new one.' };
  return { invite: i };
}

publicInvites.get('/:token', async (req, res) => {
  const token = tokenShape.parse(req.params.token);
  const { invite: i, error } = await findInvite({ query }, token);
  if (error) return res.status(404).json({ error });
  res.json({ trip: { title: i.title, destination: i.destination, start_date: i.start_date, end_date: i.end_date, members: i.members },
             role: i.role, invited_by: i.invited_by, expires_at: i.expires_at });
});

publicInvites.post('/:token/accept', requireAuth, async (req, res) => {
  const token = tokenShape.parse(req.params.token);
  const out = await tx(async (db) => {
    const { invite: i, error } = await findInvite(db, token);
    if (error) return { status: 404, error };
    const { rows: [m] } = await db.query('SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2', [i.trip_id, req.user.id]);
    if (m && RANK[m.role] >= RANK[i.role]) return { trip_id: i.trip_id, role: m.role, already: true };   // nothing to do; don't use up the link
    // Count the use only if it's still under the limit (guards against two people racing for the last use).
    const { rowCount } = await db.query(
      'UPDATE trip_invites SET uses = uses + 1 WHERE id = $1 AND uses < max_uses AND revoked_at IS NULL', [i.id]);
    if (!rowCount) return { status: 404, error: 'This invite link has been used the maximum number of times. Ask for a new one.' };
    await db.query(
      `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (trip_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [i.trip_id, req.user.id, i.role]);
    await logActivity(db, i.trip_id, req.user.id, 'member.joined', { user: req.user.name, role: i.role, via: 'link' });
    return { trip_id: i.trip_id, role: i.role, already: false };
  });
  if (out.error) return res.status(out.status).json({ error: out.error });
  if (!out.already) emitTrip(out.trip_id, 'members:changed', {});
  res.json(out);
});
