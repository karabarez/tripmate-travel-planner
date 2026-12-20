import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { signToken } from '../src/middleware/auth.js';

// These checks don't touch Postgres: they cover wiring, auth and validation paths.
async function withServer(fn) {
  const server = createApp({ corsOrigin: '*' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('health, 404, auth gate and validation', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    assert.equal((await fetch(`${base}/api/nope`)).status, 404);
    assert.equal((await fetch(`${base}/api/trips`)).status, 401);
    const bad = await fetch(`${base}/api/trips`, { headers: { authorization: 'Bearer garbage' } });
    assert.equal(bad.status, 401);
    const token = signToken({ id: '00000000-0000-0000-0000-000000000000', name: 't' });
    const res = await fetch(`${base}/api/trips`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'x', destination: 'y', start_date: '2027-01-05', end_date: '2027-01-01' }),
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).issues.join(), /end date is before start date/);
  });
});

test('photo type is read from the bytes, not the name', async () => {
  const { sniffImage } = await import('../src/routes/photos.js');
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.equal(sniffImage(Buffer.from('89504e470d0a1a0a0000', 'hex')), 'image/png');
  assert.equal(sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), 'image/webp');
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')), null);
  assert.equal(sniffImage(Buffer.from('GIF89a')), null);
});

test('photos and invites need sign-in; malformed invite tokens are rejected before any lookup', async () => {
  await withServer(async (base) => {
    const id = '00000000-0000-0000-0000-000000000000';
    assert.equal((await fetch(`${base}/api/trips/${id}/photos`)).status, 401);
    assert.equal((await fetch(`${base}/api/trips/${id}/invites`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${base}/api/invites/abc`)).status, 400);
    assert.equal((await fetch(`${base}/api/invites/${'a'.repeat(32)}/accept`, { method: 'POST' })).status, 401);
  });
});
