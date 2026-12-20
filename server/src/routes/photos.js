// Trip photo album. Mounted at /api/trips/:tripId/photos.
// Every member can add photos; people can edit and delete their own, editors and the owner any.
// The browser shrinks each photo and makes a thumbnail before upload; the server checks the real
// file type from the first bytes (never trusting the name or the browser's type).
import { Router } from 'express';
import { z } from 'zod';
import { query, tx, logActivity } from '../lib/db.js';
import { requireRole, RANK } from '../middleware/auth.js';
import { emitTrip } from '../realtime.js';

const r = Router({ mergeParams: true });
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_THUMB = 300 * 1024;
const MAX_PER_TRIP = 150;

/** Image type from magic bytes, or null. Only JPEG, PNG and WebP are accepted (no SVG: it can carry scripts). */
export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const LIST_SQL = `
  SELECT p.id, p.day_index, p.caption, p.width, p.height, p.size_bytes, p.taken_at, p.created_at,
         p.uploaded_by, u.name AS uploaded_by_name
  FROM trip_photos p LEFT JOIN users u ON u.id = p.uploaded_by
  WHERE p.trip_id = $1
  ORDER BY p.day_index NULLS LAST, COALESCE(p.taken_at, p.created_at), p.created_at`;

async function tripDays(tripId) {
  const { rows: [t] } = await query('SELECT start_date, end_date FROM trips WHERE id = $1', [tripId]);
  return Math.round((Date.parse(t.end_date) - Date.parse(t.start_date)) / 86400000) + 1;
}

const dayField = z.number().int().min(0).max(60).nullable();

r.get('/', requireRole('viewer'), async (req, res) => {
  const { rows } = await query(LIST_SQL, [req.params.tripId]);
  res.json({ photos: rows });
});

r.post('/', requireRole('viewer'), async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    data_b64: z.string().min(8),
    thumb_b64: z.string().min(8),
    caption: z.string().trim().max(300).default(''),
    day_index: dayField.default(null),
    taken_at: z.string().datetime({ offset: true }).nullish(),
    width: z.number().int().min(1).max(20000).nullish(),
    height: z.number().int().min(1).max(20000).nullish(),
  }).parse(req.body);
  const data = Buffer.from(body.data_b64, 'base64');
  const thumb = Buffer.from(body.thumb_b64, 'base64');
  if (data.length > MAX_BYTES) return res.status(413).json({ error: 'That photo is over 3 MB even after shrinking. Try another.' });
  if (thumb.length > MAX_THUMB) return res.status(413).json({ error: 'thumbnail too large' });
  const mime = sniffImage(data);
  if (!mime || !sniffImage(thumb)) return res.status(415).json({ error: 'Only JPG, PNG and WebP photos can be added.' });
  if (body.day_index != null && body.day_index >= await tripDays(tripId)) return res.status(400).json({ error: 'That day is outside the trip.' });

  const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM trip_photos WHERE trip_id = $1', [tripId]);
  if (n >= MAX_PER_TRIP) return res.status(400).json({ error: `A trip can hold ${MAX_PER_TRIP} photos. Delete some first.` });

  const photo = await tx(async (db) => {
    const { rows: [p] } = await db.query(
      `INSERT INTO trip_photos (trip_id, uploaded_by, day_index, caption, mime, width, height, size_bytes, taken_at, data, thumb)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, day_index, caption, width, height, size_bytes, taken_at, created_at, uploaded_by`,
      [tripId, req.user.id, body.day_index, body.caption, mime, body.width ?? null, body.height ?? null,
       data.length, body.taken_at ?? null, data, thumb]);
    await logActivity(db, tripId, req.user.id, 'photo.added', { day: body.day_index });
    return p;
  });
  emitTrip(tripId, 'photos:changed', { by: req.user.name });
  res.status(201).json({ photo: { ...photo, uploaded_by_name: req.user.name } });
});

r.get('/:photoId/:size', requireRole('viewer'), async (req, res) => {
  if (!['thumb', 'full'].includes(req.params.size)) return res.status(404).json({ error: 'not found' });
  const col = req.params.size === 'thumb' ? 'thumb' : 'data';
  const { rows: [p] } = await query(`SELECT mime, ${col} AS bytes FROM trip_photos WHERE id = $1 AND trip_id = $2`,
    [req.params.photoId, req.params.tripId]);
  if (!p) return res.status(404).json({ error: 'photo not found' });
  const bytes = Buffer.from(p.bytes);
  res.set('content-type', sniffImage(bytes) ?? 'application/octet-stream');
  res.set('cache-control', 'private, max-age=86400');
  res.set('x-content-type-options', 'nosniff');
  res.send(bytes);
});

/** The uploader can change or delete their own photo; editors and the owner can change any. */
async function loadOwned(req, res) {
  const { rows: [p] } = await query('SELECT id, uploaded_by FROM trip_photos WHERE id = $1 AND trip_id = $2',
    [req.params.photoId, req.params.tripId]);
  if (!p) { res.status(404).json({ error: 'photo not found' }); return null; }
  if (p.uploaded_by !== req.user.id && RANK[req.role] < RANK.editor) {
    res.status(403).json({ error: 'You can only change your own photos.' });
    return null;
  }
  return p;
}

r.patch('/:photoId', requireRole('viewer'), async (req, res) => {
  const body = z.object({ caption: z.string().trim().max(300).optional(), day_index: dayField.optional() }).strict().parse(req.body);
  if (!(await loadOwned(req, res))) return;
  if (body.day_index != null && body.day_index >= await tripDays(req.params.tripId)) return res.status(400).json({ error: 'That day is outside the trip.' });
  const sets = [], vals = [req.params.photoId];
  for (const k of ['caption', 'day_index']) if (body[k] !== undefined) { vals.push(body[k]); sets.push(`${k} = $${vals.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'nothing to change' });
  const { rows: [p] } = await query(`UPDATE trip_photos SET ${sets.join(', ')} WHERE id = $1 RETURNING id, caption, day_index`, vals);
  emitTrip(req.params.tripId, 'photos:changed', { by: req.user.name });
  res.json({ photo: p });
});

r.delete('/:photoId', requireRole('viewer'), async (req, res) => {
  if (!(await loadOwned(req, res))) return;
  await tx(async (db) => {
    await db.query('DELETE FROM trip_photos WHERE id = $1', [req.params.photoId]);
    await logActivity(db, req.params.tripId, req.user.id, 'photo.removed', {});
  });
  emitTrip(req.params.tripId, 'photos:changed', { by: req.user.name });
  res.json({ ok: true });
});

export default r;
