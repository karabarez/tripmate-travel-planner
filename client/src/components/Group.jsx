import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';

const describe = (a) => {
  const d = a.detail ?? {};
  switch (a.action) {
    case 'trip.created': return `created the trip "${d.title}"`;
    case 'member.set': return `made ${d.user} ${d.role === 'editor' ? 'an editor' : 'a viewer'}`;
    case 'stop.added': return `added ${d.name} to day ${d.day + 1}`;
    case 'stop.proposed': return `proposed ${d.name} for day ${d.day + 1}`;
    case 'stops.imported': return `added ${d.count} suggested places`;
    case 'stop.removed': return `removed ${d.name}`;
    case 'day.reordered': return `reordered day ${d.day + 1}`;
    case 'day.locked': return `locked day ${d.day + 1} (${d.accepted?.length ?? 0} accepted)`;
    case 'trip.optimized': return `regrouped stops by area (${d.total_km} km)`;
    case 'trip.replanned': return `re-planned ${d.day ? `day ${d.day} ` : ''}for "${d.kind}" (${d.changes?.length ?? 0} changes)`;
    case 'expense.added': return `logged ${d.description}: ${d.amount} ${d.currency}`;
    case 'trip.auto_replanned': return `automatically re-planned day ${d.day} for ${d.kind} (${d.changes?.length ?? 0} changes)`;
    case 'trip.settings': return d.auto_replan ? 'turned on automatic re-planning for bad weather' : 'turned off automatic re-planning';
    case 'trip.budget': return d.budget ? `set the budget to ${d.budget}` : 'removed the budget';
    case 'expense.deleted': return `deleted ${d.description}: ${d.amount} ${d.currency}`;
    case 'settlement.added': return `recorded a ${d.method === 'upi' ? 'UPI ' : ''}payment of ${d.amount}`;
    case 'settlement.deleted': return `undid a payment of ${d.amount}`;
    case 'document.uploaded': return `uploaded ${d.filename}`;
    case 'document.deleted': return `deleted ${d.filename}`;
    case 'packing.generated': return `generated a ${d.count}-item packing list`;
    case 'packing.suggested': return `added ${d.count} suggested item${d.count === 1 ? '' : 's'} to the packing list`;
    case 'packing.added': return `added "${d.label}" to the packing list`;
    case 'packing.edited': return d.was ? `renamed "${d.was}" to "${d.label}" on the packing list` : `changed "${d.label}" on the packing list`;
    case 'packing.removed': return `removed "${d.label}" from the packing list`;
    case 'invite.created': return `made an invite link for ${d.role}s (valid ${d.days} day${d.days === 1 ? '' : 's'})`;
    case 'invite.revoked': return 'turned off an invite link';
    case 'member.joined': return `joined the trip as ${d.role === 'editor' ? 'an editor' : 'a viewer'}${d.via === 'link' ? ' using an invite link' : ''}`;
    case 'photo.added': return `added a photo${d.day != null ? ` to day ${d.day + 1}` : ''}`;
    case 'photo.removed': return 'deleted a photo';
    case 'stop.noted': return `changed the note on ${d.name}`;
    default: return a.action;
  }
};

function InviteLinks({ tripId, trip, flash }) {
  const [links, setLinks] = useState([]);
  const [form, setForm] = useState({ role: 'editor', days: 7, max_uses: 10 });
  const [fresh, setFresh] = useState(null); // the link just made: its token is only shown once
  const load = () => api(`/trips/${tripId}/invites`).then((d) => setLinks(d.invites)).catch(() => {});
  useEffect(() => { load(); }, [tripId]);

  const create = async (e) => {
    e.preventDefault();
    try {
      const { token, invite } = await api(`/trips/${tripId}/invites`, { method: 'POST', body: form });
      setFresh({ url: `${window.location.origin}/join/${token}`, role: invite.role });
      load();
    } catch (err) { flash(err.message); }
  };
  const revoke = async (id) => {
    try { await api(`/trips/${tripId}/invites/${id}`, { method: 'DELETE' }); load(); flash('Link turned off'); } catch (err) { flash(err.message); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(fresh.url); flash('Link copied'); } catch { flash('Select the link and copy it'); }
  };
  const message = fresh && `Join my TripMate trip "${trip.title}" to plan ${trip.destination} together: ${fresh.url}`;

  return (
    <div className="card">
      <h3><Icon name="link" size={18} /> Invite with a link</h3>
      <p className="muted small">Anyone who opens the link and signs in joins the trip. Links stop working when they expire, reach their limit, or you turn them off.</p>
      <form className="row wrap invite-form" onSubmit={create}>
        <label className="small">Joins as
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="editor">Editor (can plan)</option>
            <option value="viewer">Viewer (can look, vote and tick)</option>
          </select>
        </label>
        <label className="small">Works for
          <select value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })}>
            {[1, 3, 7, 14, 30].map((n) => <option key={n} value={n}>{n} day{n > 1 ? 's' : ''}</option>)}
          </select>
        </label>
        <label className="small">Up to
          <select value={form.max_uses} onChange={(e) => setForm({ ...form, max_uses: Number(e.target.value) })}>
            {[1, 5, 10, 20, 50].map((n) => <option key={n} value={n}>{n} {n > 1 ? 'people' : 'person'}</option>)}
          </select>
        </label>
        <button>Create link</button>
      </form>
      {fresh && (
        <div className="invite-fresh">
          <input readOnly value={fresh.url} onFocus={(e) => e.target.select()} aria-label="Invite link" />
          <div className="row wrap">
            <button type="button" className="small" onClick={copy}><Icon name="copy" size={15} /> Copy</button>
            <a className="btn btn-ghost small" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="btn btn-ghost small" href={`mailto:?subject=${encodeURIComponent(`Join our trip: ${trip.title}`)}&body=${encodeURIComponent(message)}`}>Email</a>
          </div>
          <p className="muted small">Copy it now: for safety, TripMate can't show this link again.</p>
        </div>
      )}
      {links.length > 0 && (
        <div className="invite-list">
          {links.map((l) => (
            <div key={l.id} className="row spread small">
              <span><span className="badge">{l.role}</span> used {l.uses} of {l.max_uses} · expires {new Date(l.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
              <button className="ghost small" onClick={() => revoke(l.id)}>Turn off</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DeleteTrip({ tripId, trip, flash }) {
  const nav = useNavigate();
  const [typed, setTyped] = useState('');
  const del = async (e) => {
    e.preventDefault();
    try {
      await api(`/trips/${tripId}`, { method: 'DELETE', body: { confirm: typed } });
      nav('/trips', { replace: true });
    } catch (err) { flash(err.message); }
  };
  return (
    <details className="card danger-zone">
      <summary><strong>Delete this trip</strong></summary>
      <p className="small">This removes the trip for everyone, with all its documents, photos, expenses and packing lists. It can't be undone.</p>
      <form className="row wrap" onSubmit={del}>
        <input className="grow" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`Type "${trip.title}" to confirm`} aria-label="Trip name" />
        <button className="danger" disabled={typed.trim() !== trip.title.trim()}>Delete trip</button>
      </form>
    </details>
  );
}

export default function Group({ tripId, trip, members, role, reload, flash, tick }) {
  const [log, setLog] = useState([]);
  const [invite, setInvite] = useState({ email: '', role: 'editor' });

  useEffect(() => {
    api(`/trips/${tripId}/activity`).then((d) => setLog(d.activity)).catch(() => {});
  }, [tripId, members, tick]);

  const send = async (e) => {
    e.preventDefault();
    try {
      await api(`/trips/${tripId}/members`, { method: 'POST', body: invite });
      setInvite({ ...invite, email: '' });
      flash('Added to the trip');
      reload();
    } catch (err) { flash(err.message); }
  };

  return (
    <div className="stack">
      <div className="card">
        <h3>People</h3>
        {members.map((m) => (
          <div key={m.id} className="row spread"><span>{m.name} <span className="muted small">{m.email}</span></span><span className="badge">{m.role}</span></div>
        ))}
        {role === 'owner' && (
          <form className="row wrap" onSubmit={send}>
            <span className="muted small full">Already on TripMate? Add them by email:</span>
            <input className="grow" type="email" placeholder="friend@example.com" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} required />
            <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button>Add</button>
          </form>
        )}
      </div>
      {role === 'owner' && <InviteLinks tripId={tripId} trip={trip} flash={flash} />}
      {role === 'owner' && <DeleteTrip tripId={tripId} trip={trip} flash={flash} />}
      <div className="card">
        <h3>Activity</h3>
        {log.map((a) => (
          <p key={a.id} className="small">
            <span className="muted">{new Date(a.created_at).toLocaleString()}</span> · <strong>{a.user_name ?? a.detail?.by ?? 'someone'}</strong> {describe(a)}
          </p>
        ))}
      </div>
    </div>
  );
}
