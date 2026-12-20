// Starts planner, API and web together with labelled output. Ctrl+C stops all three.
// Ports can be changed with PLANNER_PORT / API_PORT / WEB_PORT.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { root, npm, venvPython, isWin } from './common.mjs';

const PLANNER_PORT = Number(process.env.PLANNER_PORT ?? 8001);
const API_PORT = Number(process.env.API_PORT ?? 4000);
const WEB_PORT = Number(process.env.WEB_PORT ?? 5173);

if (!fs.existsSync(venvPython) || !fs.existsSync(path.join(root, 'server/node_modules')) || !fs.existsSync(path.join(root, 'client/node_modules'))) {
  console.error('Dependencies are missing. Run "npm run setup" first.');
  process.exit(1);
}

const portFree = (port) => new Promise((resolve) => {
  const srv = net.createServer().once('error', () => resolve(false)).once('listening', () => srv.close(() => resolve(true)));
  srv.listen(port, '127.0.0.1');
});

const busy = [];
for (const [name, port, env] of [['planner', PLANNER_PORT, 'PLANNER_PORT'], ['API', API_PORT, 'API_PORT'], ['web', WEB_PORT, 'WEB_PORT']]) {
  if (!(await portFree(port))) busy.push(`  port ${port} (${name}) is in use by another program. Close it, or pick another port, e.g.  $env:${env}=${port + 10}; npm run dev`);
}
if (busy.length) {
  console.error(`Can't start TripMate:\n${busy.join('\n')}`);
  process.exit(1);
}

const env = {
  ...process.env,
  PORT: String(API_PORT),
  AI_URL: `http://127.0.0.1:${PLANNER_PORT}`,
  API_PORT: String(API_PORT),
  WEB_PORT: String(WEB_PORT),
};

const services = [
  { name: 'planner', color: 35, cmd: venvPython, args: ['-m', 'uvicorn', 'app.main:app', '--port', String(PLANNER_PORT)], cwd: 'ai' },
  // Run directly (not via npm) with an IPC channel, so we can ask it to save its database before stopping.
  { name: 'api    ', color: 36, cmd: process.execPath, args: ['scripts/dev-runner.mjs'], cwd: 'server', ipc: true },
  { name: 'web    ', color: 32, cmd: npm, args: ['run', 'dev'], cwd: 'client' },
];

const children = services.map((s) => {
  const child = spawn(s.cmd, s.args, {
    cwd: path.join(root, s.cwd), shell: isWin && !s.ipc, env,
    stdio: s.ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : undefined,
  });
  child.ipc = s.ipc;
  const tag = `\x1b[${s.color}m[${s.name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) out.write(tag + l + '\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (stopping) return;
    console.log(`${tag}stopped unexpectedly (exit ${code}). Shutting the others down.`);
    shutdown(code || 1);
  });
  return child;
});

console.log(`\nTripMate starting. Open http://localhost:${WEB_PORT} in a minute.\n`);

let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  // Let the API save its data first (up to 30 s), then stop everything else.
  await Promise.all(children.filter((c) => c.ipc && c.exitCode === null).map((c) => new Promise((resolve) => {
    const t = setTimeout(resolve, 30000);
    c.once('exit', () => { clearTimeout(t); resolve(); });
    try { c.send({ cmd: 'shutdown' }); } catch { clearTimeout(t); resolve(); }
  })));
  for (const c of children) {
    if (c.exitCode !== null) continue;
    // Synchronous so the whole process tree is gone before we exit (npm -> node -> vite).
    if (isWin) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
