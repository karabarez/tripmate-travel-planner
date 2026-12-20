// Trip documents (tickets, bookings, IDs, visas, insurance, photos) and "ask a question" over them (retrieval-augmented Q&A).
// Mounted at /api/trips/:tripId/documents. Files are parsed, chunked and embedded by the AI
// service; chunks live in document_chunks (pgvector on real Postgres, real[] in embedded mode).
import { Router } from 'express';
import { z } from 'zod';
import { query, tx, dbMode, logActivity } from '../lib/db.js';
import { callAi } from '../lib/ai.js';
import { requireRole } from '../middleware/auth.js';
import { emitTrip } from '../realtime.js';

const r = Router({ mergeParams: true });

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DOCS_PER_TRIP = 40;
const ALLOWED = /^(application\/pdf|text\/plain|text\/html|message\/rfc822|application\/octet-stream|image\/(jpeg|png|webp|heic|heif))$/;
const SAFE_INLINE = /^(application\/pdf|image\/(jpeg|png|webp))$/;
const pgvector = dbMode === 'postgres';
const toVector = (v) => (v ? (pgvector ? `[${v.join(',')}]` : v) : null);

const LIST_SQL = `
  SELECT d.id, d.filename, d.kind, d.mime, d.size_bytes, d.page_count, d.fields, d.created_at,
         u.name AS uploaded_by_name, d.uploaded_by,
         (SELECT COUNT(*)::int FROM document_chunks c WHERE c.document_id = d.id) AS chunks
  FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by
  WHERE d.trip_id = $1 ORDER BY d.created_at DESC`;

r.get('/', requireRole('viewer'), async (req, res) => {
  const { rows } = await query(LIST_SQL, [req.params.tripId]);
  res.json({ documents: rows });
});

r.post('/', requireRole('editor'), async (req, res) => {
  const { tripId } = req.params;
  const body = z.object({
    filename: z.string().trim().min(1).max(200),
    mime: z.string().max(100).default('application/octet-stream'),
    data_b64: z.string().min(4),
  }).parse(req.body);
  const size = Math.floor((body.data_b64.length * 3) / 4);
  if (size > MAX_BYTES) return res.status(413).json({ error: 'That file is over 8 MB. Try a smaller scan or photo.' });
  if (!ALLOWED.test(body.mime)) {
    return res.status(415).json({ error: 'Upload a PDF, a photo (JPG, PNG or WebP) or a text file.' });
  }
  const { rows: [{ n }] } = await query('SELECT COUNT(*)::int AS n FROM documents WHERE trip_id = $1', [tripId]);
  if (n >= MAX_DOCS_PER_TRIP) return res.status(400).json({ error: `A trip can hold ${MAX_DOCS_PER_TRIP} documents. Delete an old one first.` });

  // First upload after a restart loads the models (~30 s); reading a photo takes a few seconds.
  const out = await callAi('/docs/ingest', body, { timeoutMs: 120000 });
  const doc = await tx(async (db) => {
    const { rows: [d] } = await db.query(
      `INSERT INTO documents (trip_id, uploaded_by, filename, kind, mime, size_bytes, page_count, fields, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, filename, kind, fields, page_count, created_at`,
      [tripId, req.user.id, body.filename, out.kind, body.mime, size, out.page_count, out.fields, Buffer.from(body.data_b64, 'base64')]);
    for (const c of out.chunks) {
      await db.query(
        `INSERT INTO document_chunks (document_id, trip_id, content, embedding, page, chunk_index)
         VALUES ($1,$2,$3,$4,$5,$6)`, [d.id, tripId, c.content, toVector(c.embedding), c.page, c.index]);
    }
    await logActivity(db, tripId, req.user.id, 'document.uploaded', { filename: d.filename, kind: d.kind });
    return d;
  });
  emitTrip(tripId, 'documents:changed', { by: req.user.name });
  res.status(201).json({ document: { ...doc, chunks: out.chunks.length, searchable_by_meaning: Boolean(out.embedder) } });
});

r.get('/:docId/file', requireRole('viewer'), async (req, res) => {
  const { rows: [d] } = await query('SELECT filename, mime, data FROM documents WHERE id = $1 AND trip_id = $2', [req.params.docId, req.params.tripId]);
  if (!d?.data) return res.status(404).json({ error: 'document not found' });
  // Only PDFs and plain photos are shown as themselves; anything else (HTML, ...) as plain text.
  res.set('content-type', SAFE_INLINE.test(d.mime) ? d.mime : 'text/plain; charset=utf-8');
  res.set('cache-control', 'private, max-age=3600');
  res.set('content-disposition', `inline; filename="${encodeURIComponent(d.filename)}"`);
  res.set('x-content-type-options', 'nosniff');
  res.send(Buffer.from(d.data));
});

r.delete('/:docId', requireRole('editor'), async (req, res) => {
  const { tripId, docId } = req.params;
  const done = await tx(async (db) => {
    const { rows: [d] } = await db.query('DELETE FROM documents WHERE id = $1 AND trip_id = $2 RETURNING filename', [docId, tripId]);
    if (d) await logActivity(db, tripId, req.user.id, 'document.deleted', { filename: d.filename });
    return d;
  });
  if (!done) return res.status(404).json({ error: 'document not found' });
  emitTrip(tripId, 'documents:changed', { by: req.user.name });
  res.json({ ok: true });
});

r.post('/ask', requireRole('viewer'), async (req, res) => {
  const { tripId } = req.params;
  const { question } = z.object({ question: z.string().trim().min(2).max(500) }).parse(req.body);
  const { rows: docs } = await query('SELECT id, filename, kind, fields FROM documents WHERE trip_id = $1', [tripId]);
  const names = Object.fromEntries(docs.map((d) => [d.id, d.filename]));

  let chunks;
  let questionEmbedding = null;
  const { rows: [{ n, embedded }] } = await query(
    'SELECT COUNT(*)::int AS n, COUNT(embedding)::int AS embedded FROM document_chunks WHERE trip_id = $1', [tripId]);
  if (pgvector && embedded > 60) {
    // Large trip on real Postgres: let pgvector's HNSW index pick candidates, re-rank in Python.
    ({ embedding: questionEmbedding } = await callAi('/docs/embed-query', { text: question }, { timeoutMs: 60000 }));
    ({ rows: chunks } = await query(
      `(SELECT document_id, page, content, embedding::text AS embedding FROM document_chunks
        WHERE trip_id = $1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT 40)
       UNION ALL
       (SELECT document_id, page, content, NULL FROM document_chunks WHERE trip_id = $1 AND embedding IS NULL)`,
      [tripId, `[${questionEmbedding.join(',')}]`]));
    chunks = chunks.map((c) => ({ ...c, embedding: c.embedding ? JSON.parse(c.embedding) : null }));
  } else {
    ({ rows: chunks } = await query(
      `SELECT document_id, page, content, ${pgvector ? 'embedding::text' : 'embedding'} AS embedding
       FROM document_chunks WHERE trip_id = $1 ORDER BY document_id, chunk_index LIMIT 2000`, [tripId]));
    if (pgvector) chunks = chunks.map((c) => ({ ...c, embedding: c.embedding ? JSON.parse(c.embedding) : null }));
  }
  const out = await callAi('/docs/answer', {
    question,
    question_embedding: questionEmbedding,
    docs: docs.map((d) => ({ id: d.id, filename: d.filename, kind: d.kind, fields: d.fields ?? {} })),
    chunks: chunks.map((c) => ({ document_id: c.document_id, filename: names[c.document_id] ?? 'document', page: c.page, content: c.content, embedding: c.embedding })),
  }, { timeoutMs: 330000 });   // local AI models can take minutes
  res.json(out);
});

export default r;
