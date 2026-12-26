import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { signToken } from '../src/middleware/auth.js';
import { query } from '../src/lib/db.js';

// The test environment uses in-memory PGlite; no external Postgres service is needed.
async function withServer(fn, trustProxy) {
  const previousTrustProxy = process.env.TRUST_PROXY;
  if (trustProxy !== undefined) process.env.TRUST_PROXY = trustProxy;
  let app;
  try {
    app = createApp({ corsOrigin: '*' });
  } finally {
    if (previousTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previousTrustProxy;
  }
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

const uniqueIp = () => randomUUID().replaceAll('-', '').match(/.{4}/g).join(':');

async function postJson(base, path, body, ip) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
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

test('login allows 10 attempts per IP and rejects the 11th', async () => {
  await withServer(async (base) => {
    const ip = uniqueIp();
    const body = { email: 'missing@example.test', password: 'wrong-password' };
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await postJson(base, '/api/auth/login', body, ip)).status, 401);
    }
    const limited = await postJson(base, '/api/auth/login', body, ip);
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { error: 'Too many attempts. Try again in a minute.' });
  });
});

test('production proxy chain keeps limits keyed to the client IP', async () => {
  await withServer(async (base) => {
    const clientA = '203.0.113.10';
    const clientB = '203.0.113.11';
    const caddy = '172.20.0.2';
    const body = { email: 'missing@example.test', password: 'wrong-password' };
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await postJson(base, '/api/auth/login', body, `${clientA}, ${caddy}`)).status, 401);
    }
    assert.equal((await postJson(base, '/api/auth/login', body, `${clientB}, ${caddy}`)).status, 401);
    assert.equal((await postJson(base, '/api/auth/login', body, `${clientA}, ${caddy}`)).status, 429);
  }, '2');
});

test('signup allows 10 attempts per IP and rejects the 11th', async () => {
  await withServer(async (base) => {
    const ip = uniqueIp();
    const body = { email: `${randomUUID()}@example.test`, name: 'Test User', password: 'password123' };
    try {
      for (let i = 0; i < 10; i += 1) {
        const response = await postJson(base, '/api/auth/signup', body, ip);
        assert.equal(response.status, i === 0 ? 201 : 409);
      }
      const limited = await postJson(base, '/api/auth/signup', body, ip);
      assert.equal(limited.status, 429);
      assert.deepEqual(await limited.json(), { error: 'Too many attempts. Try again in a minute.' });
    } finally {
      await query('DELETE FROM users WHERE email = $1', [body.email]);
    }
  });
});

test('successful login does not reset its IP attempt count', async () => {
  await withServer(async (base) => {
    const email = `${randomUUID()}@example.test`;
    const password = 'password123';
    try {
      const signup = await postJson(base, '/api/auth/signup', { email, name: 'Test User', password }, uniqueIp());
      assert.equal(signup.status, 201);

      const ip = uniqueIp();
      for (let i = 0; i < 9; i += 1) {
        assert.equal((await postJson(base, '/api/auth/login', { email, password: 'wrong-password' }, ip)).status, 401);
      }
      assert.equal((await postJson(base, '/api/auth/login', { email, password }, ip)).status, 200);

      const limited = await postJson(base, '/api/auth/login', { email, password: 'wrong-password' }, ip);
      assert.equal(limited.status, 429);
      assert.deepEqual(await limited.json(), { error: 'Too many attempts. Try again in a minute.' });
    } finally {
      await query('DELETE FROM users WHERE email = $1', [email]);
    }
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
