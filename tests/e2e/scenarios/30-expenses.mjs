export default async function ({ call, ok, T, A, B, C, id }) {
  const FX = 83.5;   // fixed rate, so this check doesn't depend on the internet
  const tokenOf = { [id.Asha]: A.token, [id.Ben]: B.token, [id.Cara]: C.token };
  await call(`${T}/budget`, { token: B.token, method: 'PATCH', body: { budget: 45000 } });
  const add = (token, body) => call(`${T}/expenses`, { token, method: 'POST', body: { currency: 'INR', ...body } });
  let r = await add(A.token, { description: 'Hotel, 3 nights', amount: 9000, paid_by: id.Asha, category: 'stay', split_mode: 'shares',
    weights: [{ user_id: id.Asha, weight: 2 }, { user_id: id.Ben, weight: 1 }, { user_id: id.Cara, weight: 0 }] });
  ok(r.status === 201, 'split by shares (2:1:0)', r.data);
  r = await add(B.token, { description: 'Cab to Amber Fort', amount: 1200, paid_by: id.Ben, category: 'transport', split_mode: 'equal', split_between: [id.Asha, id.Ben, id.Cara] });
  ok(r.status === 201, 'equal split');
  r = await add(B.token, { description: 'Dinner', amount: 2400, paid_by: id.Ben, category: 'food', split_mode: 'exact',
    splits: [{ user_id: id.Asha, amount: 700 }, { user_id: id.Ben, amount: 900 }, { user_id: id.Cara, amount: 799 }] });
  ok(r.status === 400 && /2399.00, not 2400.00/.test(r.data.error), "exact amounts that don't add up are refused", r.data.error);
  r = await add(B.token, { description: 'Dinner', amount: 2400, paid_by: id.Ben, category: 'food', split_mode: 'exact',
    splits: [{ user_id: id.Asha, amount: 700 }, { user_id: id.Ben, amount: 900 }, { user_id: id.Cara, amount: 800 }] });
  ok(r.status === 201, 'exact split');
  r = await add(A.token, { description: 'Museum passes', amount: 30, currency: 'USD', fx_rate: FX, paid_by: id.Cara, category: 'activities', split_mode: 'equal', split_between: [id.Asha, id.Ben, id.Cara] });
  ok(r.status === 201, 'expense in US dollars');
  const cab = (await call(`${T}/expenses`, { token: A.token })).data.expenses.find((e) => e.description.startsWith('Cab'));
  r = await call(`${T}/expenses/${cab.id}`, { token: C.token, method: 'DELETE' });
  ok(r.status === 403, "viewer can't delete an expense", r.status);

  let ex = (await call(`${T}/expenses`, { token: C.token })).data;
  const total = 9000 + 1200 + 2400 + 30 * FX;
  ok(Math.abs(ex.total - total) < 0.02, 'total in rupees', ex.total);
  ok(ex.by_category.stay === 9000 && ex.by_category.food === 2400, 'spending by category', ex.by_category);
  ok(Object.values(ex.people).reduce((a, p) => a + Math.round(p.net * 100), 0) === 0, 'balances add up to exactly zero', ex.people);
  ok(ex.budget.per_person === 15000, 'budget per person', ex.budget);

  r = await call('/auth/me', { token: A.token, method: 'PATCH', body: { upi_id: 'not a upi' } });
  ok(r.status === 400, 'invalid UPI ID refused');
  r = await call('/auth/me', { token: A.token, method: 'PATCH', body: { upi_id: 'asha.test@okhdfc' } });
  ok(r.data.user?.upi_id === 'asha.test@okhdfc', 'UPI ID saved');
  r = await call(`${T}/settlements`, { token: C.token, method: 'POST', body: { from_user: id.Asha, to_user: id.Ben, amount: 10 } });
  ok(r.status === 403, "viewer can't record other people's payments", r.status);
  for (const tr of ex.transfers) {
    r = await call(`${T}/settlements`, { token: tokenOf[tr.from], method: 'POST', body: { from_user: tr.from, to_user: tr.to, amount: tr.amount, method: 'upi' } });
    ok(r.status === 201, `payment of ${tr.amount} recorded by the payer`);
  }
  ex = (await call(`${T}/expenses`, { token: C.token })).data;
  ok(ex.transfers.length === 0 && Object.values(ex.people).every((p) => Math.abs(p.net) < 0.005), 'everyone square after paying', ex.people);
  ok(Math.abs(ex.total - total) < 0.02, "payments don't count as spending", ex.total);
}
