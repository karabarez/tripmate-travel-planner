import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { img, matchDestination } from '../data/destinations.js';
import { api, getSocket } from '../lib/api.js';
import Timeline from '../components/Timeline.jsx';
import VoteRoom from '../components/VoteRoom.jsx';
import Expenses from '../components/Expenses.jsx';
import Packing from '../components/Packing.jsx';
import Group from '../components/Group.jsx';
import Documents from '../components/Documents.jsx';
import Photos from '../components/Photos.jsx';

const TABS = [['Timeline', 'route'], ['Vote', 'vote'], ['Documents', 'ticket'], ['Expenses', 'wallet'], ['Packing', 'bag'], ['Photos', 'image'], ['Group', 'users']];

export default function TripPage() {
  const { tripId } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('Timeline');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [tick, setTick] = useState(0); // bumps child reloads on socket events

  const load = useCallback(() => api(`/trips/${tripId}`).then(setData).catch((e) => setError(e.message)), [tripId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const s = getSocket();
    const join = () => s.emit('join', tripId);
    join();
    s.on('connect', join); // re-join after reconnects
    const refresh = (p) => {
      load();
      setTick((n) => n + 1);
      if (p?.replan) flash(`${p.by} re-planned the trip (${p.replan})`);
    };
    const onVote = ({ stopId, score, votes }) => setData((d) => d && {
      ...d, stops: d.stops.map((st) => (st.id === stopId ? { ...st, score, votes } : st)),
    });
    s.on('stops:changed', refresh);
    s.on('members:changed', refresh);
    s.on('expenses:changed', () => setTick((n) => n + 1));
    s.on('packing:changed', () => setTick((n) => n + 1));
    s.on('documents:changed', () => setTick((n) => n + 1));
    s.on('alerts:changed', () => setTick((n) => n + 1));
    s.on('photos:changed', () => setTick((n) => n + 1));
    const onDeleted = () => nav('/trips', { replace: true });
    s.on('trip:deleted', onDeleted);
    s.on('vote', onVote);
    return () => {
      s.emit('leave', tripId);
      s.off('connect', join);
      s.off('stops:changed', refresh);
      s.off('members:changed', refresh);
      s.off('expenses:changed');
      s.off('packing:changed');
      s.off('documents:changed');
      s.off('alerts:changed');
      s.off('photos:changed');
      s.off('trip:deleted', onDeleted);
      s.off('vote', onVote);
    };
  }, [tripId, load]);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  if (error) return <div className="container section page-top"><p className="form-error">{error}</p><Link to="/trips">← Back to my trips</Link></div>;
  if (!data) return <div className="page-loader"><span className="spinner" /></div>;

  const canEdit = data.role !== 'viewer';
  const ctx = { ...data, tripId, canEdit, reload: load, flash, tick };
  const dest = matchDestination(data.trip.destination);
  const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const planned = data.stops.filter((s) => s.status === 'planned').length;

  return (
    <>
      <section className="trip-hero" style={{ backgroundImage: `url(${img(dest?.slug)})` }}>
        <div className="hero-shade" />
        <div className="container trip-hero-inner">
          <Link to="/trips" className="back-link">← My trips</Link>
          <h1>{data.trip.title}</h1>
          <div className="chips">
            <span><Icon name="pin" size={15} /> {data.trip.destination}</span>
            <span><Icon name="calendar" size={15} /> {fmt(data.trip.start_date)} to {fmt(data.trip.end_date)}</span>
            <span><Icon name="clock" size={15} /> {data.days} days · {data.trip.pace}</span>
            <span><Icon name="route" size={15} /> {planned} stops planned</span>
          </div>
          <div className="trip-hero-foot">
            <div className="avatars">
              {data.members.slice(0, 6).map((m) => <span key={m.id} className="avatar" title={`${m.name} (${m.role})`}>{m.name.slice(0, 1).toUpperCase()}</span>)}
              <small>{data.members.length} {data.members.length > 1 ? 'people' : 'person'} · you're the {data.role}</small>
            </div>
            {data._offline && <span className="pill on warn">Offline copy</span>}
          </div>
        </div>
      </section>
      <div className="tabs-bar">
        <nav className="container tabs">
          {TABS.map(([name, icon]) => (
            <button key={name} className={tab === name ? 'on' : ''} onClick={() => setTab(name)}><Icon name={icon} size={17} /> {name}</button>
          ))}
        </nav>
      </div>
      <div className="container trip-content">
        {tab === 'Timeline' && <Timeline {...ctx} />}
        {tab === 'Vote' && <VoteRoom {...ctx} />}
        {tab === 'Documents' && <Documents {...ctx} />}
        {tab === 'Expenses' && <Expenses {...ctx} />}
        {tab === 'Packing' && <Packing {...ctx} />}
        {tab === 'Photos' && <Photos {...ctx} />}
        {tab === 'Group' && <Group {...ctx} />}
      </div>
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
