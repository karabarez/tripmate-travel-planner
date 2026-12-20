import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBalances, simplifyDebts, equalShares } from '../src/lib/settle.js';

const sum = (m) => [...m.values()].reduce((a, b) => a + b, 0);

test('balances always net to zero, even with awkward splits', () => {
  const bal = computeBalances([
    { paid_by: 'a', amount: '100', fx_rate: 1, shares: equalShares(100, ['a', 'b', 'c']) },
    { paid_by: 'b', amount: '10.01', fx_rate: '83.123456', shares: equalShares(10.01, ['a', 'b', 'c']) },
  ]);
  assert.equal(sum(bal), 0);
});

test('equal shares sum exactly to amount', () => {
  const s = equalShares(100, ['a', 'b', 'c']);
  assert.deepEqual(s.map((x) => x.share), [33.34, 33.33, 33.33]);
});

test('chain of debts collapses to a single transfer', () => {
  // a owes b 50, b owes c 50  =>  a pays c 50 directly
  const bal = new Map([['a', -5000], ['b', 0], ['c', 5000]]);
  assert.deepEqual(simplifyDebts(bal), [{ from: 'a', to: 'c', amount: 5000 }]);
});

test('n people need at most n-1 transfers and every balance clears', () => {
  const bal = new Map([['a', 7000], ['b', -2000], ['c', -3000], ['d', 1000], ['e', -3000]]);
  const t = simplifyDebts(bal);
  assert.ok(t.length <= 4);
  const after = new Map(bal);
  for (const { from, to, amount } of t) {
    after.set(from, after.get(from) + amount);
    after.set(to, after.get(to) - amount);
  }
  assert.ok([...after.values()].every((v) => v === 0));
});

test('trip scenario: hotel + cab + dinner across 3 people', () => {
  const bal = computeBalances([
    { paid_by: 'asha', amount: 9000, shares: equalShares(9000, ['asha', 'ben', 'chen']) },
    { paid_by: 'ben', amount: 600, shares: equalShares(600, ['asha', 'ben', 'chen']) },
    { paid_by: 'chen', amount: 1500, shares: [{ user_id: 'ben', share: 750 }, { user_id: 'chen', share: 750 }] },
  ]);
  const t = simplifyDebts(bal);
  assert.deepEqual(t, [
    { from: 'ben', to: 'asha', amount: 335000 },
    { from: 'chen', to: 'asha', amount: 245000 },
  ]);
});

test('weighted shares: whole paise, exact total, proportional', async () => {
  const { weightedShares } = await import('../src/lib/settle.js');
  const s = weightedShares(1000, [{ user_id: 'a', weight: 2 }, { user_id: 'b', weight: 1 }]);
  assert.deepEqual(s, [{ user_id: 'a', share: 666.67 }, { user_id: 'b', share: 333.33 }]);
  const odd = weightedShares(100, [{ user_id: 'a', weight: 1 }, { user_id: 'b', weight: 1 }, { user_id: 'c', weight: 1 }]);
  assert.equal(odd.reduce((x, y) => x + Math.round(y.share * 100), 0), 10000);
  assert.throws(() => weightedShares(10, [{ user_id: 'a', weight: 0 }]), /more than zero/);
});

test('exact shares must add up to the paisa', async () => {
  const { exactShares } = await import('../src/lib/settle.js');
  assert.deepEqual(exactShares(500, [{ user_id: 'a', amount: 300 }, { user_id: 'b', amount: 200 }]).map((x) => x.share), [300, 200]);
  assert.throws(() => exactShares(500, [{ user_id: 'a', amount: 300 }, { user_id: 'b', amount: 199.99 }]), /add up to 499.99, not 500.00/);
});

test('recording a payment clears the debt it pays', async () => {
  const { settlementAsExpense } = await import('../src/lib/settle.js');
  // a paid 300 for a and b; b owes a 150. b pays a 150 -> everyone square.
  const bal = computeBalances([
    { paid_by: 'a', amount: 300, fx_rate: 1, shares: equalShares(300, ['a', 'b']) },
    settlementAsExpense({ from_user: 'b', to_user: 'a', amount: 150 }),
  ]);
  assert.deepEqual(simplifyDebts(bal), []);
});

test('balances do not depend on the order shares come back from the database', () => {
  const shares = equalShares(10.01, ['a', 'b', 'c']);
  const one = computeBalances([{ paid_by: 'a', amount: '10.01', fx_rate: '83.123456', shares }]);
  const two = computeBalances([{ paid_by: 'a', amount: '10.01', fx_rate: '83.123456', shares: [...shares].reverse() }]);
  assert.deepEqual([...one].sort(), [...two].sort());
});
