import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { ZodError } from 'zod';
import authRoutes from './routes/auth.js';
import tripRoutes from './routes/trips.js';
import travelRoutes from './routes/travel.js';
import documentRoutes from './routes/documents.js';
import photoRoutes from './routes/photos.js';
import { tripInvites, publicInvites } from './routes/invites.js';
import { requireAuth } from './middleware/auth.js';

export function createApp({ corsOrigin }) {
  const app = express();
  const trustProxy = process.env.TRUST_PROXY ?? 'loopback';
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy); // numeric env values are hop counts
  app.use(helmet());
  app.use(cors({ origin: corsOrigin }));
  // Ticket uploads arrive as base64 JSON (8 MB file -> ~11 MB body); everything else stays small.
  app.use('/api/trips/:tripId/documents', requireAuth, express.json({ limit: '12mb' }), documentRoutes);
  // Photos are shrunk in the browser first (max 3 MB + thumbnail, base64).
  app.use('/api/trips/:tripId/photos', requireAuth, express.json({ limit: '5mb' }), photoRoutes);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes);
  app.use('/api/trips/:tripId/invites', requireAuth, tripInvites);
  app.use('/api/trips', requireAuth, tripRoutes);
  app.use('/api/invites', publicInvites);
  app.use('/api/travel', travelRoutes);

  app.use((_req, res) => res.status(404).json({ error: 'not found' }));
  // Express 5 forwards rejected promises from async handlers here.
  app.use((err, _req, res, _next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({ error: 'invalid input', issues: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`) });
    }
    if ((err.status && err.status < 500) || err.expose) {
      return res.status(err.status).json({ error: err.message, ...(err.suggestions ? { suggestions: err.suggestions } : {}) });
    }
    console.error(err);
    res.status(err.status ?? 500).json({ error: err.status === 502 ? 'planning service unavailable' : 'something went wrong' });
  });
  return app;
}
