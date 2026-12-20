// Runs last: deleting the trip removes everything in it.
export default async function ({ call, ok, T, A, B, trip }) {
  let r = await call(T, { token: B.token, method: 'DELETE', body: { confirm: trip.title } });
  ok(r.status === 403, "an editor can't delete the trip", r.status);
  r = await call(T, { token: A.token, method: 'DELETE', body: { confirm: 'wrong name' } });
  ok(r.status === 400, 'the name must be typed exactly', r.status);
  r = await call(T, { token: A.token, method: 'DELETE', body: { confirm: trip.title } });
  ok(r.status === 200, 'owner deletes the trip', r.data);
  ok((await call(T, { token: A.token })).status === 404, 'it is gone for the owner');
  ok((await call(`${T}/photos`, { token: B.token })).status === 404, 'and its photos and documents with it');
}
