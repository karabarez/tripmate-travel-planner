import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { useUser } from '../App.jsx';
import Icon from './Icon.jsx';

// One list for the whole trip. "Group items" are brought by one person for everyone (one tick);
// "Everyone packs" items are ticked by each person for themselves.
const CAT_LABEL = {
  documents: 'Documents', clothing: 'Clothing', toiletries: 'Toiletries', health: 'Health',
  electronics: 'Electronics', gear: 'Gear', food: 'Food', general: 'Other',
};

export default function Packing({ tripId, members, canEdit, role, flash, tick }) {
  const { user } = useUser();
  const [data, setData] = useState(null);
  const [weather, setWeather] = useState({ min_temp_c: 18, max_temp_c: 30, rain_expected: false });
  const [wxNote, setWxNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ label: '', category: 'general', shared: false, assigned_to: user.id });
  const [editing, setEditing] = useState(null); // { id, label, category }
  const [hidePacked, setHidePacked] = useState(false);

  const load = () => api(`/trips/${tripId}/packing`).then(setData).catch((e) => flash(e.message));
  useEffect(() => { load(); }, [tripId, tick]);

  // Fill the suggestion form from the real forecast when the trip is close enough to have one.
  useEffect(() => {
    api(`/trips/${tripId}/alerts`).then((w) => {
      if (!w.days?.length) return;
      const min = Math.round(Math.min(...w.days.map((d) => d.tmin)));
      const max = Math.round(Math.max(...w.days.map((d) => d.tmax)));
      setWeather({ min_temp_c: min, max_temp_c: max, rain_expected: w.days.some((d) => d.rain_mm >= 1) });
      setWxNote('From the forecast for your trip dates.');
    }).catch(() => {});
  }, [tripId]);

  const call = async (path, opts) => {
    try { setData(await api(`/trips/${tripId}/packing${path}`, opts)); return true; }
    catch (e) { flash(e.message); load(); return false; }
  };

  const suggest = async () => {
    setBusy(true);
    try {
      const out = await api(`/trips/${tripId}/packing/suggest`, {
        method: 'POST',
        body: { min_temp_c: Number(weather.min_temp_c), max_temp_c: Number(weather.max_temp_c), rain_expected: weather.rain_expected },
      });
      setData(out);
      flash(out.added ? `Added ${out.added} item${out.added === 1 ? '' : 's'}` : 'Nothing new to add: your list already has everything we would suggest');
    } catch (e) { flash(e.message); }
    setBusy(false);
  };

  const add = async (e) => {
    e.preventDefault();
    if (!draft.label.trim()) return;
    const ok = await call('', { method: 'POST', body: { ...draft, assigned_to: draft.shared ? draft.assigned_to : null } });
    if (ok) setDraft({ ...draft, label: '' });
  };

  const toggle = (item) => {
    setData({ ...data, items: data.items.map((i) => (i.id === item.id
      ? { ...i, done: !i.done, packed_by: i.shared ? i.packed_by : i.packed_by + (i.done ? -1 : 1) } : i)) });
    call(`/${item.id}`, { method: 'PATCH', body: { done: !item.done } });
  };
  const patch = (item, body) => call(`/${item.id}`, { method: 'PATCH', body });
  const remove = (item) => call(`/${item.id}`, { method: 'DELETE' });
  const saveEdit = async (e) => {
    e.preventDefault();
    const item = data.items.find((i) => i.id === editing.id);
    if (await patch(item, { label: editing.label, category: editing.category })) setEditing(null);
  };

  const items = data?.items ?? [];
  const shared = items.filter((i) => i.shared);
  const personal = items.filter((i) => !i.shared);
  const myPacked = personal.filter((i) => i.done).length;
  const groupPacked = shared.filter((i) => i.done).length;
  const byCat = useMemo(() => Object.entries(personal
    .filter((i) => !hidePacked || !i.done)
    .reduce((acc, i) => ((acc[i.category] ??= []).push(i), acc), {})), [data, hidePacked]);

  const canTick = (i) => !i.shared || canEdit || i.assigned_to === user.id;
  const others = (data?.members ?? 1) - 1;

  const row = (i) => {
    if (editing?.id === i.id) {
      return (
        <form key={i.id} className="pack-row editing" onSubmit={saveEdit}>
          <input autoFocus value={editing.label} maxLength={120} onChange={(e) => setEditing({ ...editing, label: e.target.value })} aria-label="Item name" />
          <select value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} aria-label="Category">
            {(data.categories ?? []).map((c) => <option key={c} value={c}>{CAT_LABEL[c] ?? c}</option>)}
          </select>
          <button className="small">Save</button>
          <button type="button" className="ghost small" onClick={() => setEditing(null)}>Cancel</button>
        </form>
      );
    }
    return (
      <div key={i.id} className={`pack-row ${i.done ? 'done' : ''} ${i.shared ? 'shared-row' : ''}`}>
        <label className="check grow">
          <input type="checkbox" checked={i.done} disabled={!canTick(i)} onChange={() => toggle(i)} />
          <span>{i.label}</span>
        </label>
        {i.shared ? (
          canEdit ? (
            <select className="assign" value={i.assigned_to ?? ''} onChange={(e) => patch(i, { assigned_to: e.target.value || null })} aria-label={`Who brings ${i.label}`}>
              <option value="">Nobody yet</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.id === user.id ? 'You bring it' : `${m.name} brings it`}</option>)}
            </select>
          ) : (
            <span className={`badge ${i.assigned_to ? '' : 'warn'}`}>{i.assigned_to === user.id ? 'You bring it' : i.assigned_name ? `${i.assigned_name} brings it` : 'Nobody yet'}</span>
          )
        ) : (
          others > 0 && <span className="muted small" title="How many people on the trip have packed this">{i.packed_by}/{data.members}<span className="hide-sm"> packed</span></span>
        )}
        {canEdit && (
          <span className="row-actions">
            <button className="icon-btn" title="Edit" aria-label={`Edit ${i.label}`} onClick={() => setEditing({ id: i.id, label: i.label, category: i.category })}><Icon name="pencil" size={15} /></button>
            {!i.shared
              ? <button className="icon-btn" title="Make it a group item (one person brings it)" aria-label={`Make ${i.label} a group item`} onClick={() => patch(i, { shared: true, assigned_to: user.id })}><Icon name="users" size={15} /></button>
              : <button className="icon-btn" title="Everyone packs their own" aria-label={`Everyone packs their own ${i.label}`} onClick={() => patch(i, { shared: false })}><Icon name="bag" size={15} /></button>}
            <button className="icon-btn" title="Remove" aria-label={`Remove ${i.label}`} onClick={() => remove(i)}><Icon name="trash" size={15} /></button>
          </span>
        )}
      </div>
    );
  };

  if (!data) return <div className="card"><span className="spinner" /></div>;

  return (
    <div className="stack">
      <div className="card pack-head">
        <div>
          <h3>Packing list</h3>
          <p className="muted small">One list for everyone on this trip. Group items are brought by one person; for everything else each person ticks off their own bag.{role === 'viewer' ? ' As a viewer you can tick items but not change the list.' : ''}</p>
        </div>
        {items.length > 0 && (
          <div className="pack-progress">
            <div><strong>{myPacked}/{personal.length}</strong><span className="muted small">in your bag</span></div>
            {shared.length > 0 && <div><strong>{groupPacked}/{shared.length}</strong><span className="muted small">group items packed</span></div>}
          </div>
        )}
      </div>

      {canEdit && (
        <div className="card">
          <div className="row wrap pack-suggest">
            <strong className="grow"><Icon name="sparkle" size={16} /> {items.length ? 'Suggest more items' : 'Start with suggestions'}</strong>
            <label>Low °C<input type="number" value={weather.min_temp_c} onChange={(e) => setWeather({ ...weather, min_temp_c: e.target.value })} /></label>
            <label>High °C<input type="number" value={weather.max_temp_c} onChange={(e) => setWeather({ ...weather, max_temp_c: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={weather.rain_expected} onChange={(e) => setWeather({ ...weather, rain_expected: e.target.checked })} /> Rain</label>
            <button onClick={suggest} disabled={busy}>{busy ? 'Thinking…' : items.length ? 'Add suggestions' : 'Suggest a list'}</button>
          </div>
          <p className="muted small">{wxNote || 'Enter the weather you expect.'} Based on the weather, trip length and your interests. Only adds what's missing: your edits and ticks stay.</p>

          <form className="pack-add" onSubmit={add}>
            <input placeholder="Add an item, e.g. Trekking poles" value={draft.label} maxLength={120} onChange={(e) => setDraft({ ...draft, label: e.target.value })} aria-label="New item" />
            <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} aria-label="Category">
              {(data.categories ?? []).map((c) => <option key={c} value={c}>{CAT_LABEL[c] ?? c}</option>)}
            </select>
            <select value={draft.shared ? draft.assigned_to ?? '' : 'each'} aria-label="Who packs it"
              onChange={(e) => setDraft(e.target.value === 'each' ? { ...draft, shared: false } : { ...draft, shared: true, assigned_to: e.target.value || null })}>
              <option value="each">Everyone packs their own</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.id === user.id ? 'Group item: you bring it' : `Group item: ${m.name} brings it`}</option>)}
              <option value="">Group item: decide later</option>
            </select>
            <button disabled={!draft.label.trim()}><Icon name="plus" size={16} /> Add</button>
          </form>
        </div>
      )}

      {items.length === 0 && <p className="muted">{canEdit ? 'No items yet. Start with suggestions, or add your own.' : 'No packing list yet.'}</p>}

      {shared.length > 0 && (
        <div className="card">
          <h3>Group items <span className="muted small">one person brings each for everyone</span></h3>
          {shared.map(row)}
        </div>
      )}

      {personal.length > 0 && (
        <div className="card">
          <div className="row">
            <h3 className="grow">Everyone packs <span className="muted small">your ticks are just for you</span></h3>
            <label className="check small"><input type="checkbox" checked={hidePacked} onChange={(e) => setHidePacked(e.target.checked)} /> Hide packed</label>
          </div>
          {byCat.map(([cat, list]) => (
            <div key={cat} className="pack-cat">
              <h4 className="muted small">{CAT_LABEL[cat] ?? cat}</h4>
              {list.map(row)}
            </div>
          ))}
          {hidePacked && byCat.length === 0 && <p className="muted small">Everything's packed.</p>}
        </div>
      )}
    </div>
  );
}
