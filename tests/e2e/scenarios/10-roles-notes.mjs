export default async function ({ call, ok, T, A, B, C, stops }) {
  const fort = stops.find((s) => s.name === 'Amber Fort');
  let r = await call(`/trips/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`, { token: A.token });
  ok(r.status === 404, "a trip you're not on looks like it doesn't exist (404, not 403)", r.status);
  r = await call(`${T}/stops/${fort.id}`, { token: B.token, method: 'PATCH', body: { notes: 'Book the elephant-free jeep up.' } });
  ok(r.status === 200 && r.data.stop.notes === 'Book the elephant-free jeep up.', 'editor changes a stop note', r.data);
  r = await call(`${T}/stops/${fort.id}`, { token: C.token, method: 'PATCH', body: { notes: 'x' } });
  ok(r.status === 403, "viewer can't change notes", r.status);
  r = await call(`${T}/stops/${fort.id}`, { token: B.token, method: 'PATCH', body: { notes: 'y', name: 'Hacked' } });
  ok(r.status === 400, 'unknown fields are refused', r.status);
  r = await call(`${T}/members`, { token: B.token, method: 'POST', body: { email: 'x@example.test', role: 'editor' } });
  ok(r.status === 403, 'only the owner adds people', r.status);
}
