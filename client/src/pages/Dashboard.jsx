import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useUser } from '../App.jsx';
import Icon from '../components/Icon.jsx';
import DestinationCard from '../components/DestinationCard.jsx';
import { DESTINATIONS, img, matchDestination } from '../data/destinations.js';

const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const today = new Date().toISOString().slice(0, 10);
const daysUntil = (d) => Math.round((Date.parse(d) - Date.parse(today)) / 86400000);

function TripCard({ t }) {
  const dest = matchDestination(t.destination);
  const until = daysUntil(t.start_date);
  const live = t.start_date <= today && t.end_date >= today;
  const badge = live ? 'Happening now' : until > 0 ? `In ${until} day${until > 1 ? 's' : ''}` : 'Completed';
  return (
    <Link to={`/trips/${t.id}`} className="trip-card">
      <div className="trip-photo" style={{ backgroundImage: `url(${img(dest?.slug, 'sm')})` }}>
        <span className={`trip-badge ${live ? 'live' : until > 0 ? '' : 'past'}`}>{badge}</span>
      </div>
      <div className="trip-body">
        <h3>{t.title}</h3>
        <p className="muted"><Icon name="pin" size={14} /> {t.destination}</p>
        <div className="trip-meta">
          <span><Icon name="calendar" size={14} /> {fmt(t.start_date)} to {fmt(t.end_date)}</span>
          <span className="role">{t.role}</span>
        </div>
      </div>
    </Link>
  );
}

export default function Dashboard() {
  const { user } = useUser();
  const [trips, setTrips] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/trips').then((d) => setTrips(d.trips)).catch((e) => setError(e.message));
  }, []);

  const upcoming = (trips ?? []).filter((t) => t.end_date >= today && t.status === 'active').sort((a, b) => a.start_date.localeCompare(b.start_date));
  const past = (trips ?? []).filter((t) => t.end_date < today || t.status !== 'active');

  return (
    <div className="container section page-top">
      <div className="dash-head">
        <div>
          <h1>Hi {user.name.split(' ')[0]} 👋</h1>
          <p className="muted">{upcoming.length ? `You have ${upcoming.length} upcoming trip${upcoming.length > 1 ? 's' : ''}.` : 'Where to next?'}</p>
        </div>
        <Link className="btn btn-accent" to="/new"><Icon name="plus" size={18} /> Plan a new trip</Link>
      </div>

      {error && <p className="form-error">{error}</p>}
      {!trips && !error && <div className="card-grid">{[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}</div>}

      {trips && trips.length === 0 && (
        <div className="empty-state">
          <Icon name="route" size={40} />
          <h2>No trips yet</h2>
          <p className="muted">Pick a destination below and get a day-by-day plan in seconds.</p>
        </div>
      )}

      {upcoming.length > 0 && (
        <section className="dash-section">
          <h2>Upcoming</h2>
          <div className="card-grid">{upcoming.map((t) => <TripCard key={t.id} t={t} />)}</div>
        </section>
      )}
      {past.length > 0 && (
        <section className="dash-section">
          <h2>Past & archived</h2>
          <div className="card-grid">{past.map((t) => <TripCard key={t.id} t={t} />)}</div>
        </section>
      )}

      <section className="dash-section">
        <div className="section-head">
          <h2>Need ideas?</h2>
          <Link to="/destinations" className="link-arrow">All destinations <Icon name="arrow" size={16} /></Link>
        </div>
        <div className="card-grid">{DESTINATIONS.slice(0, 4).map((d) => <DestinationCard key={d.slug} d={d} />)}</div>
      </section>
    </div>
  );
}
