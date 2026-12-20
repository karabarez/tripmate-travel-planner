// Client for the internal Python AI service.
const AI_URL = process.env.AI_URL ?? 'http://127.0.0.1:8001';
const AI_KEY = process.env.AI_INTERNAL_KEY ?? 'dev-internal-key';

export async function callAi(path, body, { timeoutMs = 15000 } = {}) {
  let res;
  const send = () => fetch(`${AI_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-key': AI_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  try {
    try {
      res = await send();
    } catch (first) {
      // A pooled keep-alive connection can be closed by uvicorn just as we reuse it. Every AI
      // endpoint is a pure computation, so one immediate retry on a connection error is safe.
      if (first.name === 'TimeoutError') throw first;
      res = await send();
    }
  } catch (cause) {
    const err = new Error(cause.name === 'TimeoutError' ? 'The planning service took too long. Please try again.' : 'The planning service is not running.');
    err.status = cause.name === 'TimeoutError' ? 504 : 502;
    err.expose = true;
    throw err;
  }
  if (res.status === 422) {
    // A user-facing "couldn't research that" answer, e.g. unknown place: pass it through.
    const { detail } = await res.json().catch(() => ({}));
    const err = new Error(detail?.message ?? 'Could not plan that destination.');
    err.status = 422;
    err.suggestions = detail?.suggestions ?? [];
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`AI service ${path} failed: ${res.status} ${await res.text()}`);
    err.status = 502;
    throw err;
  }
  return res.json();
}

/** DB stop row -> AI Stop model. Priority comes from the group's vote score (clamped 0..5). */
export const toAiStop = (s) => ({
  id: s.id,
  name: s.name,
  lat: s.lat,
  lng: s.lng,
  category: s.category,
  indoor: s.indoor,
  duration_min: s.duration_min,
  opens_at: s.opens_at,
  closes_at: s.closes_at,
  priority: Math.max(0, Math.min(5, 1 + Number(s.score ?? 0))),
});
