// Runs the API and restarts it when a file in src/ really changes.
//
// Why not `node --watch`: on Windows the file watcher also fires when a file is only READ
// (its last-access time changes), so the API restarted at random. With the embedded database
// that could lose the last second of writes. Here a restart needs a changed size or mtime,
// and the API is asked to save and exit cleanly (over IPC) before it is replaced.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(serverDir, 'src');
const envFile = path.join(serverDir, '.env');

const stamp = (f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return 'gone'; } };
const seen = new Map();
const scan = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) scan(f); else seen.set(f, stamp(f));
  }
};
scan(srcDir);

let child = null;
let stopping = false;

function start() {
  const execArgv = fs.existsSync(envFile) ? [`--env-file=${envFile}`] : [];
  child = fork(path.join(srcDir, 'index.js'), [], { cwd: serverDir, execArgv, stdio: 'inherit' });
  const me = child;
  me.on('exit', (code) => {
    if (me !== child || stopping) return;
    console.log(`API exited (code ${code}). Waiting for a file change to restart.`);
    child = null;
  });
}

// Ask the API to save and exit. Saving can take several seconds on a busy machine, so only
// force it after 30 s.
function stop() {
  const c = child;
  if (!c || c.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const force = setTimeout(() => { c.kill(); resolve(); }, 30000);
    c.once('exit', () => { clearTimeout(force); resolve(); });
    try { c.send({ cmd: 'shutdown' }); } catch { c.kill(); }
  });
}

let timer = null;
fs.watch(srcDir, { recursive: true }, (_event, name) => {
  if (!name) return;
  const f = path.join(srcDir, name);
  const now = stamp(f);
  if (seen.get(f) === now) return; // only read, not changed
  seen.set(f, now);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    console.log(`Restarting API (${name} changed)`);
    child?.removeAllListeners('exit');
    await stop();
    start();
  }, 200);
});

async function shutdown() {
  if (stopping) return;
  stopping = true;
  await stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('message', (m) => { if (m?.cmd === 'shutdown') shutdown(); });

start();
