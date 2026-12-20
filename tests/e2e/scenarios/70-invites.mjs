export default async function ({ call, ok, T, A, B, iso }) {
  const stamp = Date.now();
  const su = async (n) => (await call('/auth/signup', { method: 'POST', body: { email: `${n}${stamp}@example.test`, name: n, password: 'testpass123' } })).data;
  const D = await su('Dev'), E = await su('Esha'), F = await su('Farid');

  let r = await call(`${T}/invites`, { token: B.token, method: 'POST', body: { role: 'editor' } });
  ok(r.status === 403, 'only the owner makes invite links', r.status);
  r = await call(`${T}/invites`, { token: A.token, method: 'POST', body: { role: 'viewer', days: 7, max_uses: 2 } });
  ok(r.status === 201 && /^[A-Za-z0-9_-]{32}$/.test(r.data.token), 'owner makes a link (token shown once)', r.data);
  const token = r.data.token, inviteId = r.data.invite.id;
  r = await call(`${T}/invites`, { token: A.token });
  ok(r.data.invites.length === 1 && !JSON.stringify(r.data).includes(token), "the list never shows the token again (only its hash is stored)");

  r = await call(`/invites/${token}`);
  ok(r.status === 200 && r.data.trip.title && r.data.role === 'viewer' && r.data.invited_by === 'Asha', 'anyone with the link sees which trip it is, without signing in', r.data);
  r = await call(`/invites/${token}/accept`, { method: 'POST' });
  ok(r.status === 401, 'joining needs an account', r.status);
  r = await call(`/invites/${'x'.repeat(32)}`);
  ok(r.status === 404, 'a made-up token finds nothing', r.status);

  r = await call(`/invites/${token}/accept`, { token: D.token, method: 'POST' });
  ok(r.status === 200 && r.data.role === 'viewer' && !r.data.already, 'Dev joins as a viewer', r.data);
  ok((await call(T, { token: D.token })).status === 200, 'Dev can now open the trip');
  r = await call(`/invites/${token}/accept`, { token: D.token, method: 'POST' });
  ok(r.data.already === true, "opening it again doesn't use up the link", r.data);
  r = await call(`/invites/${token}/accept`, { token: A.token, method: 'POST' });
  ok(r.data.already === true && r.data.role === 'owner', "the owner opening it isn't downgraded", r.data);
  r = await call(`/invites/${token}/accept`, { token: E.token, method: 'POST' });
  ok(r.status === 200, 'Esha uses the second and last place');
  r = await call(`/invites/${token}/accept`, { token: F.token, method: 'POST' });
  ok(r.status === 404 && /maximum/.test(r.data.error), 'a third person is turned away: the link is used up', r.data);

  r = await call(`${T}/invites`, { token: A.token, method: 'POST', body: { role: 'editor', days: 1, max_uses: 5 } });
  const t2 = r.data.token;
  r = await call(`${T}/invites/${r.data.invite.id}`, { token: A.token, method: 'DELETE' });
  ok(r.status === 200, 'owner turns a link off');
  r = await call(`/invites/${t2}/accept`, { token: F.token, method: 'POST' });
  ok(r.status === 404 && /turned off/.test(r.data.error), 'a turned-off link no longer works', r.data);
  ok((await call(T, { token: F.token })).status === 404, 'Farid never got in');
  const log = (await call(`${T}/activity`, { token: A.token })).data.activity;
  ok(log.some((a) => a.action === 'member.joined' && a.detail.via === 'link'), 'activity log shows who joined by link');
  void inviteId; void iso;
}
