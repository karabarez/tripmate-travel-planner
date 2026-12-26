import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../lib/db.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';

const r = Router();
const loginRateLimit = rateLimit(10, 'Too many attempts. Try again in a minute.');
const signupRateLimit = rateLimit(10, 'Too many attempts. Try again in a minute.');

const Signup = z.object({
  email: z.string().email().transform((s) => s.toLowerCase()),
  name: z.string().min(1).max(80),
  password: z.string().min(8).max(200),
});
const Login = z.object({ email: z.string().email().transform((s) => s.toLowerCase()), password: z.string() });

const publicUser = ({ id, email, name, upi_id }) => ({ id, email, name, upi_id: upi_id ?? null });

r.post('/signup', signupRateLimit, async (req, res) => {
  const body = Signup.parse(req.body);
  const hash = await bcrypt.hash(body.password, 12);
  const { rows } = await query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [body.email, body.name, hash],
  );
  if (!rows[0]) return res.status(409).json({ error: 'an account with that email already exists' });
  res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
});

r.post('/login', loginRateLimit, async (req, res) => {
  const body = Login.parse(req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [body.email]);
  const ok = rows[0] && (await bcrypt.compare(body.password, rows[0].password_hash));
  if (!ok) return res.status(401).json({ error: 'wrong email or password' });
  res.json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
});

r.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0]) return res.status(401).json({ error: 'account no longer exists' });
  res.json({ user: publicUser(rows[0]) });
});

// Profile: display name and UPI ID (so friends can pay you back in one tap).
r.patch('/me', requireAuth, async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1).max(80).optional(),
    upi_id: z.string().trim().max(100).regex(/^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/, 'that does not look like a UPI ID (name@bank)').nullable().or(z.literal('')).optional(),
  }).parse(req.body);
  const { rows } = await query(
    `UPDATE users SET name = COALESCE($1, name), upi_id = CASE WHEN $2::boolean THEN $3 ELSE upi_id END
     WHERE id = $4 RETURNING *`,
    [body.name ?? null, body.upi_id !== undefined, body.upi_id || null, req.user.id]);
  res.json({ user: publicUser(rows[0]) });
});

export default r;
