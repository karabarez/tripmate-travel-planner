// Group expense settlement.
//
// computeBalances: net position per user in minor units (paise/cents), integer maths only,
//   so rounding never makes the books not add up.
// simplifyDebts: turns balances into a short list of transfers. Greedy largest-creditor /
//   largest-debtor matching needs at most n-1 transfers. (The true minimum is NP-hard:
//   it is a subset-sum partition problem; greedy is the standard practical answer.)

const toMinor = (x) => Math.round(Number(x) * 100);

/**
 * @param {Array<{paid_by:string, amount:number|string, fx_rate:number|string,
 *                shares:Array<{user_id:string, share:number|string}>}>} expenses
 * @returns {Map<string, number>} user -> net balance in trip-currency minor units (+ = is owed)
 */
export function computeBalances(expenses) {
  const bal = new Map();
  const add = (u, v) => bal.set(u, (bal.get(u) ?? 0) + v);
  for (const e of expenses) {
    const rate = Number(e.fx_rate ?? 1);
    const total = toMinor(Number(e.amount) * rate);
    add(e.paid_by, total);
    // Convert shares, then give any rounding remainder to one sharer so sums stay exact. Sort
    // first: SQL returns shares in no fixed order, and the remainder must not move between reads.
    const shares = [...e.shares].sort((x, y) => String(x.user_id).localeCompare(String(y.user_id)));
    const parts = shares.map((s) => toMinor(Number(s.share) * rate));
    const drift = total - parts.reduce((a, b) => a + b, 0);
    if (parts.length) parts[0] += drift;
    shares.forEach((s, i) => add(s.user_id, -parts[i]));
  }
  return bal;
}

/**
 * @param {Map<string, number>} balances
 * @returns {Array<{from:string, to:string, amount:number}>} amount in minor units
 */
export function simplifyDebts(balances) {
  const creditors = [];
  const debtors = [];
  for (const [user, v] of balances) {
    if (v > 0) creditors.push({ user, v });
    else if (v < 0) debtors.push({ user, v: -v });
  }
  const transfers = [];
  const byAmount = (a, b) => b.v - a.v || a.user.localeCompare(b.user);
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.v, d.v);
    transfers.push({ from: d.user, to: c.user, amount });
    c.v -= amount;
    d.v -= amount;
    if (c.v === 0) creditors.shift();
    if (d.v === 0) debtors.shift();
  }
  return transfers;
}

/** Equal split helper: distributes remainder paise so shares sum exactly to amount. */
export function equalShares(amount, userIds) {
  const total = toMinor(amount);
  const base = Math.floor(total / userIds.length);
  let rem = total - base * userIds.length;
  return userIds.map((user_id) => {
    const extra = rem > 0 ? 1 : 0;
    rem -= extra;
    return { user_id, share: (base + extra) / 100 };
  });
}

/**
 * Split by weights (e.g. 2 people in one room vs 1 in another: weights 2 and 1).
 * Largest-remainder rounding: shares are whole paise and always sum exactly to the amount.
 */
export function weightedShares(amount, weights) {
  const total = toMinor(amount);
  const sumW = weights.reduce((a, w) => a + w.weight, 0);
  if (!(sumW > 0)) throw Object.assign(new Error('weights must add up to more than zero'), { status: 400 });
  const raw = weights.map((w) => ({ user_id: w.user_id, exact: (total * w.weight) / sumW }));
  const parts = raw.map((r) => ({ user_id: r.user_id, minor: Math.floor(r.exact), frac: r.exact - Math.floor(r.exact) }));
  let rem = total - parts.reduce((a, p) => a + p.minor, 0);
  [...parts].sort((a, b) => b.frac - a.frac || a.user_id.localeCompare(b.user_id)).forEach((p) => {
    if (rem > 0) { p.minor += 1; rem -= 1; }
  });
  return parts.filter((p) => p.minor > 0).map((p) => ({ user_id: p.user_id, share: p.minor / 100 }));
}

/** Exact amounts per person; they must add up to the expense to the paisa. */
export function exactShares(amount, splits) {
  const total = toMinor(amount);
  const sum = splits.reduce((a, s) => a + toMinor(s.amount), 0);
  if (sum !== total) {
    throw Object.assign(new Error(`The amounts add up to ${(sum / 100).toFixed(2)}, not ${(total / 100).toFixed(2)}.`), { status: 400 });
  }
  return splits.filter((s) => toMinor(s.amount) > 0).map((s) => ({ user_id: s.user_id, share: toMinor(s.amount) / 100 }));
}

/** A recorded payment between members, as a balance movement: the payer is owed it back by the receiver. */
export const settlementAsExpense = (s) => ({
  paid_by: s.from_user, amount: s.amount, fx_rate: 1, shares: [{ user_id: s.to_user, share: s.amount }],
});
