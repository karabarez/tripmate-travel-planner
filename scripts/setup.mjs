// One-time setup: installs Node deps for server + client and a Python venv for the planner.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root, npm, systemPython, venvPython } from './common.mjs';

function run(label, cmd, args, cwd) {
  console.log(`\n=== ${label} ===`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    console.error(`\n✖ ${label} failed. Fix the error above and run "npm run setup" again.`);
    process.exit(1);
  }
}

run('API dependencies', npm, ['install'], path.join(root, 'server'));
run('Web dependencies', npm, ['install'], path.join(root, 'client'));
if (!fs.existsSync(venvPython)) run('Python virtual env', systemPython, ['-m', 'venv', '.venv'], path.join(root, 'ai'));
run('Planner dependencies', venvPython, ['-m', 'pip', 'install', '-q', '-r', 'requirements.txt'], path.join(root, 'ai'));

console.log('\n✔ Setup done. Start TripMate with:  npm run dev');
