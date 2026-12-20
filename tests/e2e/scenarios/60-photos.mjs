export default async function ({ call, ok, T, A, B, C, fixture, BASE }) {
  const jpg = fixture('boarding-pass.jpg').toString('base64');
  const png = fixture('no-text.png').toString('base64');
  let r = await call(`${T}/photos`, { token: C.token, method: 'POST', body: { data_b64: jpg, thumb_b64: jpg, caption: 'Sunrise at the fort', day_index: 0, width: 800, height: 600 } });
  ok(r.status === 201 && r.data.photo.day_index === 0, 'viewer adds a photo to day 1 (everyone can add photos)', r.data);
  const caras = r.data.photo.id;
  r = await call(`${T}/photos`, { token: A.token, method: 'POST', body: { data_b64: png, thumb_b64: png, day_index: null } });
  ok(r.status === 201 && r.data.photo.day_index === null, 'owner adds a photo not tied to a day', r.data);
  const ashas = r.data.photo.id;
  r = await call(`${T}/photos`, { token: A.token, method: 'POST', body: { data_b64: Buffer.from('<svg onload="alert(1)"/>').toString('base64'), thumb_b64: jpg } });
  ok(r.status === 415, 'SVG disguised as a photo refused (type read from the bytes)', r.status);
  r = await call(`${T}/photos`, { token: A.token, method: 'POST', body: { data_b64: jpg, thumb_b64: jpg, day_index: 9 } });
  ok(r.status === 400, 'a day outside the trip is refused', r.status);

  r = await call(`${T}/photos`, { token: B.token });
  ok(r.data.photos.length === 2 && r.data.photos[0].id === caras && !('data' in r.data.photos[0]), 'list is ordered by day and has no image bytes', r.data.photos);
  const full = await call(`${T}/photos/${caras}/full`, { token: B.token, raw: true });
  ok(full.status === 200 && full.headers.get('content-type') === 'image/jpeg' && full.headers.get('x-content-type-options') === 'nosniff', 'full photo served as a JPEG', full.headers.get('content-type'));
  const thumb = await call(`${T}/photos/${ashas}/thumb`, { token: C.token, raw: true });
  ok(thumb.status === 200 && thumb.headers.get('content-type') === 'image/png', 'thumbnail served');
  ok((await fetch(`${BASE}${T}/photos/${caras}/thumb`)).status === 401, 'photos need sign-in');

  r = await call(`${T}/photos/${ashas}`, { token: C.token, method: 'PATCH', body: { caption: 'mine now' } });
  ok(r.status === 403, "viewer can't change someone else's photo", r.status);
  r = await call(`${T}/photos/${caras}`, { token: C.token, method: 'PATCH', body: { caption: 'Sunrise at Amber Fort', day_index: 1 } });
  ok(r.status === 200 && r.data.photo.day_index === 1, 'viewer edits her own photo', r.data);
  r = await call(`${T}/photos/${caras}`, { token: B.token, method: 'PATCH', body: { caption: 'Edited by Ben' } });
  ok(r.status === 200, "editor can change anyone's photo");
  r = await call(`${T}/photos/${ashas}`, { token: C.token, method: 'DELETE' });
  ok(r.status === 403, "viewer can't delete someone else's photo", r.status);
  r = await call(`${T}/photos/${caras}`, { token: C.token, method: 'DELETE' });
  ok(r.status === 200, 'viewer deletes her own photo');
  const log = (await call(`${T}/activity`, { token: A.token })).data.activity.map((a) => a.action);
  ok(log.includes('photo.added') && log.includes('photo.removed'), 'activity log records photos');
}
