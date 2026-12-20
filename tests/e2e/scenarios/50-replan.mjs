export default async function ({ call, ok, T, A, C }) {
  let r = await call(`${T}/replan`, { token: A.token, method: 'POST', body: { kind: 'delay', day_index: 0, now: '15:00', delay_min: 90 } });
  ok(r.status === 200 && r.data.stops[0]?.start_time.startsWith('10:30'), 'delayed 90 min on a future day: starts 10:30 instead of 09:00', r.data.stops?.map((s) => `${s.start_time} ${s.name}`));
  r = await call(`${T}/replan`, { token: A.token, method: 'POST', body: { kind: 'rain', day_index: 9, now: '10:00' } });
  ok(r.status === 400, 'a day outside the trip is refused', r.data.error);
  r = await call(`${T}/replan`, { token: C.token, method: 'POST', body: { kind: 'tired', day_index: 0, now: '10:00' } });
  ok(r.status === 403, "viewer can't re-plan", r.status);
}
