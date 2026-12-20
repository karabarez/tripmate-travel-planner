import http from 'node:http';
import { createApp } from './app.js';
import { attachRealtime } from './realtime.js';

const PORT = Number(process.env.PORT ?? 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:5173';

const server = http.createServer(createApp({ corsOrigin: CORS_ORIGIN }));
attachRealtime(server, CORS_ORIGIN);
const { dbMode, flush } = await import('./lib/db.js');
const { startWeatherWatch } = await import('./lib/watch.js');
const { loadStops } = await import('./routes/trips.js');
startWeatherWatch({ loadStops });
server.listen(PORT, () => console.log(`TripMate API on :${PORT} (database: ${dbMode})`));

// Save the embedded database before exiting (Ctrl+C, or the dev runner restarting us), so the
// last changes are never lost.
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  const slow = setTimeout(() => console.log('Saving your data before stopping…'), 1500);
  try { await flush(); } catch (err) { console.error('Could not save before exit:', err.message); }
  clearTimeout(slow);
  process.exit(0);
}
process.on('SIGINT', close);
process.on('SIGTERM', close);
process.on('message', (m) => { if (m?.cmd === 'shutdown') close(); });
