export default async function ({ call, ok, T, A, B, C, fixture, BASE }) {
  const b64 = (buf) => buf.toString('base64');
  const text = (s) => Buffer.from(s).toString('base64');
  const t0 = Date.now();
  let r = await call(`${T}/documents`, { token: A.token, method: 'POST', body: { filename: 'boarding-pass.jpg', mime: 'image/jpeg', data_b64: b64(fixture('boarding-pass.jpg')) } });
  ok(r.status === 201 && r.data.document.kind === 'flight' && r.data.document.fields.pnr?.[0] === 'Q7XK2P', `photo of a boarding pass read (${((Date.now() - t0) / 1000).toFixed(0)} s, first upload loads the models)`, r.data);
  ok(r.data.document?.fields?.seat?.[0] === '14C', 'seat read from the photo', r.data.document?.fields);
  const passId = r.data.document?.id;
  r = await call(`${T}/documents`, { token: A.token, method: 'POST', body: { filename: 'hotel-front.png', mime: 'image/png', data_b64: b64(fixture('no-text.png')) } });
  ok(r.status === 201 && r.data.document.chunks === 0, 'photo without text is kept', r.data);
  r = await call(`${T}/documents`, { token: A.token, method: 'POST', body: { filename: 'x.svg', mime: 'image/svg+xml', data_b64: text('<svg onload="alert(1)"/>') } });
  ok(r.status === 415, 'SVG refused', r.status);
  r = await call(`${T}/documents`, { token: C.token, method: 'POST', body: { filename: 'a.txt', mime: 'text/plain', data_b64: text('hello there') } });
  ok(r.status === 403, "viewer can't upload documents", r.status);
  r = await call(`${T}/documents`, { token: A.token, method: 'POST', body: { filename: 'Passport.txt', mime: 'text/plain', data_b64: text('REPUBLIC OF INDIA\nPassport No: K1234567\nNationality: INDIAN\nDate of Expiry: 14/03/2031') } });
  ok(r.data.document?.kind === 'id' && r.data.document.fields.valid_until?.[0] === '14/03/2031', 'passport recognised, with its expiry date', r.data.document);
  r = await call(`${T}/documents`, { token: B.token, method: 'POST', body: { filename: 'Insurance.txt', mime: 'text/plain', data_b64: text('Travel Insurance Certificate\nPolicy No: TRV/2026/889123\n24x7 Assistance: +91 22 6234 5678') } });
  ok(r.data.document?.kind === 'insurance', 'insurance recognised', r.data.document);
  const f = await fetch(`${BASE}${T}/documents/${passId}/file`, { headers: { authorization: `Bearer ${C.token}` } });
  ok(f.status === 200 && f.headers.get('content-type') === 'image/jpeg', 'viewer can open the original photo', f.headers.get('content-type'));
  for (const [q, want] of [["What's our PNR?", 'Q7XK2P'], ['Which seat do I have?', '14C'], ['When does the passport expire?', '14/03/2031'], ["What's the insurance helpline?", '6234 5678']]) {
    r = await call(`${T}/documents/ask`, { token: C.token, method: 'POST', body: { question: q } });
    ok(String(r.data.answer).includes(want), `"${q}" answered: ${String(r.data.answer).slice(0, 60)}`, r.data);
  }
}
