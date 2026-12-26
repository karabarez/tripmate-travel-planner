import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useUser } from '../App.jsx';

const CAT = {
  stay: ['bed', 'Stay'], transport: ['route', 'Transport'], food: ['sparkle', 'Food'],
  activities: ['star', 'Activities'], shopping: ['bag', 'Shopping'], other: ['wallet', 'Other'],
};
const COMMON = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB', 'IDR', 'JPY', 'MYR', 'LKR', 'NPR'];
const today = () => new Date().toISOString().slice(0, 10);

function upiLink(to, amount, note) {
  const p = new URLSearchParams({ pa: to.upi_id, pn: to.name, am: amount.toFixed(2), cu: 'INR', tn: note.slice(0, 40) });
  return `upi://pay?${p}`;
}

export default function Expenses({ tripId, trip, members, canEdit, role, flash, tick, reload }) {
  const { user, setUser } = useUser();
  const [data, setData] = useState(null);
  const blank = () => ({
    description: '', amount: '', currency: trip.currency, fx_rate: 1, fx_note: '', paid_by: user.id, category: 'food', spent_on: today(),
    split_mode: 'equal', split_between: members.map((m) => m.id),
    exact: Object.fromEntries(members.map((m) => [m.id, ''])), weights: Object.fromEntries(members.map((m) => [m.id, 1])),
  });
  const [form, setForm] = useState(blank);
  const [budgetEdit, setBudgetEdit] = useState(null);
  const [upi, setUpi] = useState(user.upi_id ?? '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [paying, setPaying] = useState(null); // transfer index awaiting "mark as paid" after UPI

  const load = () => api(`/trips/${tripId}/expenses`).then(setData).catch((e) => flash(e.message));
  useEffect(() => { load(); }, [tripId, tick]);

  const name = (id) => (id === user.id ? 'You' : members.find((m) => m.id === id)?.name ?? 'someone');
  const money = (v, c = trip.currency) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c, minimumFractionDigits: Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  // Fetch today's rate whenever the expense currency differs from the trip's.
  useEffect(() => {
    if (form.currency.length !== 3 || form.currency === trip.currency) return;
    let live = true;
    api(`/travel/fx?from=${form.currency}&to=${trip.currency}`)
      .then((r) => live && setForm((f) => ({ ...f, fx_rate: Number(r.rate.toFixed(4)), fx_note: 'today\'s rate' })))
      .catch(() => live && setForm((f) => ({ ...f, fx_note: 'enter the rate' })));
    return () => { live = false; };
  }, [form.currency, trip.currency]);

  const amount = Number(form.amount) || 0;
  const exactSum = Object.values(form.exact).reduce((a, v) => a + (Number(v) || 0), 0);
  const weightSum = Object.values(form.weights).reduce((a, v) => a + (Number(v) || 0), 0);
  const splitOk = form.split_mode === 'equal' ? form.split_between.length > 0
    : form.split_mode === 'exact' ? Math.abs(exactSum - amount) < 0.005 && amount > 0 : weightSum > 0;

  const submit = async (e) => {
    e.preventDefault();
    const body = {
      description: form.description, amount, currency: form.currency, paid_by: form.paid_by, category: form.category,
      spent_on: form.spent_on, split_mode: form.split_mode,
      fx_rate: form.currency === trip.currency ? 1 : Number(form.fx_rate),
    };
    if (form.split_mode === 'equal') body.split_between = form.split_between;
    if (form.split_mode === 'exact') body.splits = members.map((m) => ({ user_id: m.id, amount: Number(form.exact[m.id]) || 0 }));
    if (form.split_mode === 'shares') body.weights = members.map((m) => ({ user_id: m.id, weight: Number(form.weights[m.id]) || 0 }));
    try {
      await api(`/trips/${tripId}/expenses`, { method: 'POST', body });
      setForm({ ...blank(), category: form.category, paid_by: form.paid_by, currency: form.currency, fx_rate: form.fx_rate, spent_on: form.spent_on });
      load();
    } catch (err) { flash(err.issues?.join(', ') || err.message); }
  };

  const saveBudget = async (e) => {
    e.preventDefault();
    try {
      await api(`/trips/${tripId}/budget`, { method: 'PATCH', body: { budget: budgetEdit ? Number(budgetEdit) : null } });
      setBudgetEdit(null);
      reload();
      load();
    } catch (err) { flash(err.message); }
  };

  const saveUpi = async (e) => {
    e.preventDefault();
    try {
      const { user: u } = await api('/auth/me', { method: 'PATCH', body: { upi_id: upi.trim() || null } });
      setUser(u);
      reload();
      flash(u.upi_id ? 'Saved. Friends can now pay you back in one tap.' : 'UPI ID removed');
    } catch (err) { flash(err.issues?.join(', ') || err.message); }
  };

  const settle = async (t, method) => {
    try {
      await api(`/trips/${tripId}/settlements`, { method: 'POST', body: { from_user: t.from, to_user: t.to, amount: t.amount, method } });
      setPaying(null);
      flash(`Recorded: ${name(t.from)} paid ${name(t.to)} ${money(t.amount)}`);
      load();
    } catch (err) { flash(err.message); }
  };

  const del = async (path, what) => {
    if (!window.confirm(`Delete ${what}?`)) return;
    try { await api(`/trips/${tripId}/${path}`, { method: 'DELETE' }); load(); } catch (err) { flash(err.message); }
  };

  const exportCsv = () => {
    const rows = [['Date', 'Description', 'Category', 'Amount', 'Currency', `In ${trip.currency}`, 'Paid by', ...members.map((m) => `${m.name}'s share`)]];
    for (const e of data.expenses) {
      const share = Object.fromEntries(e.shares.map((s) => [s.user_id, Number(s.share) * Number(e.fx_rate)]));
      rows.push([e.spent_on ?? '', e.description, e.category, e.amount, e.currency, (Number(e.amount) * Number(e.fx_rate)).toFixed(2), e.paid_by_name,
        ...members.map((m) => (share[m.id] ?? 0).toFixed(2))]);
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `${trip.title} expenses.csv` });
    a.click();
  };

  if (!data) return <p className="muted">Loading…</p>;
  const b = data.budget;
  const pct = b ? Math.round((data.total / b.total) * 100) : null;
  const me = data.people[user.id] ?? { paid: 0, share: 0, net: 0 };
  const maxCat = Math.max(1, ...Object.values(data.by_category));
  const query = search.trim().toLowerCase();
  const shown = data.expenses.filter((e) => {
    if (filter !== 'all' && e.category !== filter) return false;
    return !query || [e.description, e.paid_by_name, name(e.paid_by), e.category, CAT[e.category]?.[1]]
      .some((value) => value?.toLowerCase().includes(query));
  });
  const owedToMe = data.transfers.some((t) => t.to === user.id);

  return (
    <div className="stack">
      {/* ---------- budget overview */}
      <div className="card budget-card">
        <div className="row spread wrap">
          <div>
            <span className="muted small">Group spend</span>
            <div className="big-number">{money(data.total)}</div>
            {b && <span className={`small ${pct > 100 ? 'error' : 'muted'}`}>{pct}% of the {money(b.total)} budget · {b.remaining >= 0 ? `${money(b.remaining)} left` : `${money(-b.remaining)} over`}</span>}
          </div>
          <div className="budget-me">
            <span className="muted small">Your share so far</span>
            <strong>{money(me.share)}</strong>
            {b && <span className={`small ${me.share > b.per_person ? 'error' : 'muted'}`}>of {money(b.per_person)} per person</span>}
          </div>
        </div>
        {b && <div className={`meter ${pct > 100 ? 'over' : pct > 85 ? 'warn' : ''}`}><span style={{ width: `${Math.min(pct, 100)}%` }} /></div>}
        {b && b.projected != null && (
          <p className={`small ${b.projected > b.total ? 'error' : 'muted'}`}>
            {b.days_elapsed} of {b.days} days gone, about {money(data.total / b.days_elapsed)} a day (budget {money(b.per_day)} a day).
            {b.projected > b.total ? ` At this rate you'll spend ${money(b.projected)}, ${money(b.projected - b.total)} over.` : ` On track: about ${money(b.projected)} by the end.`}
          </p>
        )}
        {canEdit && (budgetEdit === null ? (
          <button className="ghost small" onClick={() => setBudgetEdit(b ? String(b.total) : '')}>{b ? 'Change budget' : 'Set a trip budget'}</button>
        ) : (
          <form className="row wrap" onSubmit={saveBudget}>
            <input type="number" min="1" step="any" placeholder={`Total budget in ${trip.currency}`} value={budgetEdit} onChange={(e) => setBudgetEdit(e.target.value)} autoFocus />
            <button>Save</button>
            <button type="button" className="ghost" onClick={() => setBudgetEdit(null)}>Cancel</button>
          </form>
        ))}
        {data.total > 0 && (
          <div className="cat-bars">
            {Object.entries(data.by_category).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).map(([c, v]) => (
              <div key={c} className="cat-bar">
                <span><Icon name={CAT[c][0]} size={14} /> {CAT[c][1]}</span>
                <div><span style={{ width: `${(v / maxCat) * 100}%` }} className={`c-${c}`} /></div>
                <strong>{money(v)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ---------- balances and settling up */}
      <div className="card">
        <h3>Balances</h3>
        <div className="people">
          {members.map((m) => {
            const p = data.people[m.id] ?? { paid: 0, share: 0, net: 0 };
            return (
              <div key={m.id} className="person">
                <span className="avatar">{m.name.slice(0, 1).toUpperCase()}</span>
                <div className="grow">
                  <strong>{m.id === user.id ? `${m.name} (you)` : m.name}</strong>
                  <small className="muted">paid {money(p.paid)} · share {money(p.share)}</small>
                </div>
                <span className={`net ${p.net > 0.004 ? 'pos' : p.net < -0.004 ? 'neg' : ''}`}>
                  {p.net > 0.004 ? `gets back ${money(p.net)}` : p.net < -0.004 ? `owes ${money(-p.net)}` : 'settled'}
                </span>
              </div>
            );
          })}
        </div>

        <h3 className="mt">Settle up</h3>
        {data.transfers.length === 0 && <p className="muted">Everyone is square.</p>}
        {data.transfers.map((t, i) => {
          const to = members.find((m) => m.id === t.to);
          const mine = t.from === user.id;
          const canRecord = canEdit || mine || t.to === user.id;
          return (
            <div key={`${t.from}-${t.to}`} className="transfer">
              <div className="grow"><strong>{name(t.from)}</strong> {mine ? 'pay' : 'pays'} <strong>{name(t.to)}</strong> <span className="amt">{money(t.amount)}</span></div>
              {mine && to?.upi_id && trip.currency === 'INR' && (
                <a className="btn btn-accent btn-sm" href={upiLink(to, t.amount, `${trip.title} settle-up`)} onClick={() => setPaying(i)}>Pay with UPI</a>
              )}
              {canRecord && (
                <button className={paying === i ? '' : 'ghost'} onClick={() => settle(t, paying === i ? 'upi' : 'other')}>
                  {t.to === user.id ? 'Mark as received' : 'Mark as paid'}
                </button>
              )}
            </div>
          );
        })}
        {data.transfers.length > 0 && <p className="muted small">{data.transfers.length} payment{data.transfers.length > 1 ? 's' : ''} clear every balance (the fewest needed).{trip.currency === 'INR' && ' UPI buttons open your UPI app on a phone.'}</p>}

        {trip.currency === 'INR' && (
          <form className="row wrap upi-row" onSubmit={saveUpi}>
            <label className="grow">Your UPI ID {owedToMe && !user.upi_id && <span className="hint">add it so friends can pay you in one tap</span>}
              <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="yourname@okbank" maxLength={100} />
            </label>
            <button className="ghost" disabled={(upi.trim() || null) === (user.upi_id ?? null)}>Save</button>
          </form>
        )}
      </div>

      {/* ---------- add an expense */}
      {canEdit && (
        <form className="card stack" onSubmit={submit}>
          <h3>Add expense</h3>
          <div className="row wrap">
            <input className="grow" placeholder="What was it? e.g. Cab to airport" value={form.description} onChange={set('description')} required maxLength={200} />
            <input type="number" step="0.01" min="0.01" placeholder="Amount" value={form.amount} onChange={set('amount')} required className="amount-in" />
            <select value={form.currency} onChange={set('currency')} aria-label="Currency">
              {[...new Set([trip.currency, ...COMMON])].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          {form.currency !== trip.currency && (
            <label className="row small fx">1 {form.currency} =
              <input type="number" step="any" min="0" value={form.fx_rate} onChange={set('fx_rate')} className="fx-in" /> {trip.currency}
              <span className="muted">({form.fx_note}{amount ? `; ${money(amount * Number(form.fx_rate || 0))}` : ''})</span>
            </label>
          )}
          <div className="row wrap">
            <label>Category
              <select value={form.category} onChange={set('category')}>{Object.entries(CAT).map(([k, [, l]]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label>Paid by
              <select value={form.paid_by} onChange={set('paid_by')}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            </label>
            <label>Date<input type="date" value={form.spent_on} onChange={set('spent_on')} /></label>
          </div>

          <div className="split-tabs" role="tablist">
            {[['equal', 'Split equally'], ['exact', 'Exact amounts'], ['shares', 'By shares']].map(([k, l]) => (
              <button type="button" key={k} className={`chip ${form.split_mode === k ? 'on' : ''}`} onClick={() => setForm({ ...form, split_mode: k })}>{l}</button>
            ))}
          </div>
          {form.split_mode === 'equal' && (
            <div className="row wrap">
              {members.map((m) => (
                <button type="button" key={m.id} className={`chip ${form.split_between.includes(m.id) ? 'on' : ''}`}
                  onClick={() => setForm({ ...form, split_between: form.split_between.includes(m.id) ? form.split_between.filter((x) => x !== m.id) : [...form.split_between, m.id] })}>
                  {m.name}
                </button>
              ))}
              {amount > 0 && form.split_between.length > 0 && <span className="muted small">{money(amount / form.split_between.length, form.currency)} each</span>}
            </div>
          )}
          {form.split_mode !== 'equal' && (
            <div className="split-grid">
              {members.map((m) => (
                <label key={m.id} className="split-row">
                  <span>{m.name}</span>
                  {form.split_mode === 'exact'
                    ? <input type="number" step="0.01" min="0" value={form.exact[m.id]} onChange={(e) => setForm({ ...form, exact: { ...form.exact, [m.id]: e.target.value } })} placeholder="0" />
                    : <input type="number" step="0.5" min="0" max="100" value={form.weights[m.id]} onChange={(e) => setForm({ ...form, weights: { ...form.weights, [m.id]: e.target.value } })} />}
                  {form.split_mode === 'shares' && amount > 0 && weightSum > 0 && <small className="muted">{money((amount * (Number(form.weights[m.id]) || 0)) / weightSum, form.currency)}</small>}
                </label>
              ))}
              {form.split_mode === 'exact' && amount > 0 && (
                <p className={`small ${Math.abs(exactSum - amount) < 0.005 ? 'muted' : 'error'}`}>
                  {Math.abs(exactSum - amount) < 0.005 ? 'Adds up.' : `${money(Math.abs(amount - exactSum), form.currency)} ${exactSum < amount ? 'left to assign' : 'too much'}`}
                </p>
              )}
              {form.split_mode === 'shares' && <p className="muted small">e.g. 2 for someone who had two people in their room, 0 to leave someone out.</p>}
            </div>
          )}
          <button disabled={!splitOk || !form.description.trim() || !amount}>Add expense</button>
        </form>
      )}

      {/* ---------- history */}
      {data.expenses.length > 0 && (
        <div className="card">
          <div className="row spread wrap">
            <h3>{data.expenses.length} expense{data.expenses.length > 1 ? 's' : ''}</h3>
            <div className="row wrap">
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by category">
                <option value="all">All categories</option>
                {Object.entries(CAT).map(([k, [, l]]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button className="ghost small" onClick={exportCsv}>Download CSV</button>
            </div>
          </div>
          <input type="search" aria-label="Search expenses" placeholder="Search description, payer or category"
            value={search} onChange={(e) => setSearch(e.target.value)} />
          {!shown.length && <p role="status" className="muted">No expenses match</p>}
          {shown.map((e) => {
            const mine = e.shares.find((s) => s.user_id === user.id);
            const deletable = role === 'owner' || e.created_by === user.id || e.paid_by === user.id;
            return (
              <div key={e.id} className="expense">
                <span className={`cat-icon c-${e.category}`}><Icon name={(CAT[e.category] ?? CAT.other)[0]} size={16} /></span>
                <div className="grow">
                  <strong>{e.description}</strong>
                  <div className="muted small">
                    {e.spent_on && `${new Date(`${e.spent_on}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} · `}
                    {name(e.paid_by)} paid · {e.split_mode === 'equal' ? `split ${e.shares.length} ways` : e.split_mode === 'exact' ? 'exact amounts' : 'split by shares'}
                    {mine && ` · your share ${money(Number(mine.share), e.currency)}`}
                  </div>
                </div>
                <div className="exp-amt">
                  <strong>{money(Number(e.amount), e.currency)}</strong>
                  {e.currency !== trip.currency && <small className="muted">{money(Number(e.amount) * Number(e.fx_rate))}</small>}
                </div>
                {canEdit && deletable && <button className="ghost small" onClick={() => del(`expenses/${e.id}`, `"${e.description}"`)} aria-label="Delete expense"><Icon name="trash" size={14} /></button>}
              </div>
            );
          })}
        </div>
      )}

      {data.settlements.length > 0 && (
        <details className="card">
          <summary><strong>Payments recorded ({data.settlements.length})</strong></summary>
          {data.settlements.map((s) => (
            <div key={s.id} className="expense">
              <span className="cat-icon"><Icon name="check" size={16} /></span>
              <div className="grow">
                {s.from_name} paid {s.to_name} <strong>{money(Number(s.amount))}</strong>
                <div className="muted small">{new Date(s.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{s.method !== 'other' && ` · ${s.method.toUpperCase()}`}</div>
              </div>
              {(role === 'owner' || s.created_by === user.id) && <button className="ghost small" onClick={() => del(`settlements/${s.id}`, 'this payment')}>Undo</button>}
            </div>
          ))}
        </details>
      )}
      {data.expenses.length === 0 && <p className="muted">No expenses yet. Log the first one above: hotels, cabs, meals, tickets.</p>}
    </div>
  );
}
