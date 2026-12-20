// End-to-end checks: starts a throwaway copy of the API and AI service with an IN-MEMORY
// database (your real data is never touched), signs up three test people, and drives every
// feature through the HTTP API the website uses. Run with:  npm run e2e
//
// Optional: E2E_ONLY=photos,invites  runs only scenarios whose file name contains one of those words.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { root, venvPython } from '../../scripts/common.mjs';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const python = process.env.E2E_PYTHON ?? (fs.existsSync(venvPython) ? venvPython : 'python');

const [aiPort, apiPort] = [await freePort(), await freePort()];
const KEY = crypto.randomBytes(16).toString('hex');
const logs = [];
const children = [];
function start(name, cmd, args, cwd, env) {
  const c = spawn(cmd, args, { cwd: path.join(root, cwd), env: { ...process.env, ...env } });
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => logs.push(`[${name}] ${d}`));
  c.on('exit', (code) => code && logs.push(`[${name}] exited with ${code}\n`));
  children.push(c);
}
const stopAll = () => children.forEach((c) => c.kill());
process.on('exit', stopAll);

start('ai', python, ['-m', 'uvicorn', 'app.main:app', '--port', String(aiPort)], 'ai',
  { AI_INTERNAL_KEY: KEY, TRIPMATE_LLM: 'off' });
start('api', process.execPath, ['src/index.js'], 'server', {
  PORT: String(apiPort), AI_URL: `http://127.0.0.1:${aiPort}`, AI_INTERNAL_KEY: KEY,
  JWT_SECRET: crypto.randomBytes(24).toString('hex'), PGLITE_PERSIST: 'off', WEATHER_WATCH: 'off',
  DATABASE_URL: '', NODE_ENV: 'test',
});

const BASE = `http://127.0.0.1:${apiPort}/api`;
async function waitFor(url, what) {
  for (let i = 0; i < 240; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await sleep(1000);
  }
  console.error(`${what} didn't start in 4 minutes. Logs:\n${logs.join('')}`);
  process.exit(1);
}
await Promise.all([waitFor(`${BASE}/health`, 'The API'), waitFor(`http://127.0.0.1:${aiPort}/health`, 'The AI service')]);

// ---------------------------------------------------------------- helpers shared by scenarios
let fails = 0, passes = 0;
const ok = (cond, msg, extra) => {
  if (cond) passes++; else fails++;
  console.log(`${cond ? '  ok  ' : '  FAIL'}  ${msg}${!cond && extra !== undefined ? `\n        got: ${JSON.stringify(extra).slice(0, 400)}` : ''}`);
};
async function call(p, { token, method = 'GET', body, raw } = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return r;
  return { status: r.status, data: await r.json().catch(() => ({})), headers: r.headers };
}
const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const fixture = (name) => fs.readFileSync(path.join(root, 'tests/e2e/fixtures', name));
const ctx = { call, ok, iso, fixture, BASE };

// Three people and one trip, shared by every scenario.
const stamp = Date.now();
const signup = async (name) => (await call('/auth/signup', { method: 'POST', body: { email: `${name.toLowerCase()}${stamp}@example.test`, name, password: 'testpass123' } })).data;
ctx.A = await signup('Asha'); ctx.B = await signup('Ben'); ctx.C = await signup('Cara');
ctx.email = (name) => `${name.toLowerCase()}${stamp}@example.test`;

const dir = path.join(root, 'tests/e2e/scenarios');
const only = process.env.E2E_ONLY?.split(',').filter(Boolean);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort()
  .filter((f) => !only || f.startsWith('00') || only.some((w) => f.includes(w)));
const t0 = Date.now();
for (const f of files) {
  console.log(`\n${f.replace(/^\d+-|\.mjs$/g, '')}`);
  try {
    await (await import(`./scenarios/${f}`)).default(ctx);
  } catch (e) {
    ok(false, `scenario crashed: ${e.message}`);
    console.error(e.stack);
  }
}
console.log(`\n${passes} passed, ${fails} failed (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
if (fails && process.env.E2E_LOGS) console.log(logs.join(''));
stopAll();
process.exit(fails ? 1 : 0);
