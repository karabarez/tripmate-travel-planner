/** Fixed-window limiter per IP. Protects free upstream sources and guessable endpoints from abuse. */
export function rateLimit(perMinute, message = 'Too many requests. Please wait a minute and try again.') {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip;
    const now = Date.now();
    const w = hits.get(key);
    if (!w || now - w.start > 60_000) hits.set(key, { start: now, n: 1 });
    else if (++w.n > perMinute) return res.status(429).json({ error: message });
    if (hits.size > 10_000) hits.clear();
    next();
  };
}
