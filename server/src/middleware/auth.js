import jwt from 'jsonwebtoken';
import { query } from '../lib/db.js';

export const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-only-secret-change-me';
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const signToken = (user) => jwt.sign({ sub: user.id, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
export const verifyToken = (token) => jwt.verify(token, JWT_SECRET);

export function requireAuth(req, res, next) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'not signed in' });
  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, name: payload.name };
    next();
  } catch {
    res.status(401).json({ error: 'session expired' });
  }
}

export const RANK = { viewer: 1, editor: 2, owner: 3 };

export async function getRole(tripId, userId) {
  const { rows } = await query('SELECT role FROM trip_members WHERE trip_id = $1 AND user_id = $2', [tripId, userId]);
  return rows[0]?.role ?? null;
}

/**
 * RBAC gate for /trips/:tripId routes. Non-members get 404 (not 403) so trip ids can't be probed.
 */
export const requireRole = (min) => async (req, res, next) => {
  try {
    const role = await getRole(req.params.tripId, req.user.id);
    if (!role) return res.status(404).json({ error: 'trip not found' });
    if (RANK[role] < RANK[min]) return res.status(403).json({ error: `requires ${min} access` });
    req.role = role;
    next();
  } catch (err) {
    next(err);
  }
};
