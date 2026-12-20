import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../lib/api.js';
import { useUser } from '../App.jsx';

// Where an invite link lands. Shows which trip it is first, then joins after sign-in.
const fmt = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function Join() {
  const { token } = useParams();
  const { user } = useUser();
  const nav = useNavigate();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/invites/${encodeURIComponent(token)}`).then(setInfo)
      .catch((e) => setError(e.status === 400 ? "This invite link isn't complete. Check you copied all of it." : e.message));
  }, [token]);

  const join = async () => {
    setBusy(true);
    try {
      const out = await api(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' });
      nav(`/trips/${out.trip_id}`, { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="container section page-top join-page">
      <div className="card join-card">
        {error ? (
          <>
            <h1>Can't open this invite</h1>
            <p className="form-error">{error}</p>
            <Link to={user ? '/trips' : '/'} className="btn btn-ghost">{user ? 'Go to my trips' : 'Go to the home page'}</Link>
          </>
        ) : !info ? <span className="spinner" /> : (
          <>
            <p className="eyebrow dark"><Icon name="users" size={15} /> {info.invited_by ?? 'Someone'} invited you</p>
            <h1>{info.trip.title}</h1>
            <div className="chips dark">
              <span><Icon name="pin" size={15} /> {info.trip.destination}</span>
              <span><Icon name="calendar" size={15} /> {fmt(info.trip.start_date)} to {fmt(info.trip.end_date)}</span>
              <span><Icon name="users" size={15} /> {info.trip.members} {info.trip.members === 1 ? 'person' : 'people'} so far</span>
            </div>
            <p>You'll join as {info.role === 'editor' ? 'an editor: you can add places, log expenses and upload documents.' : 'a viewer: you can see the plan, vote, tick your packing and add photos.'}</p>
            {user ? (
              <button className="btn btn-accent btn-lg" onClick={join} disabled={busy}><Icon name="check" size={18} /> {busy ? 'Joining…' : `Join as ${user.name}`}</button>
            ) : (
              <div className="row wrap">
                <Link className="btn btn-accent btn-lg" to={`/login?mode=signup&next=${encodeURIComponent(`/join/${token}`)}`}>Sign up to join</Link>
                <Link className="btn btn-ghost btn-lg" to={`/login?next=${encodeURIComponent(`/join/${token}`)}`}>I have an account</Link>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
