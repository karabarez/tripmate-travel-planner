import { useState } from 'react';
import { api, searchPlaces } from '../lib/api.js';

/** Search a place (OSM), pick a day, add it as planned or as a proposal for the group to vote on. */
export default function AddStop({ tripId, trip, days, defaultStatus = 'planned', onAdded }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [pick, setPick] = useState(null);
  const [opts, setOpts] = useState({ day_index: 0, duration_min: 60, indoor: false, opens_at: '', closes_at: '', status: defaultStatus });
  const [error, setError] = useState('');

  const search = async (e) => {
    e.preventDefault();
    setResults(await searchPlaces(q, { lat: trip.dest_lat, lng: trip.dest_lng }));
  };

  const add = async () => {
    setError('');
    try {
      await api(`/trips/${tripId}/stops`, {
        method: 'POST',
        body: {
          ...pick, ...opts,
          day_index: Number(opts.day_index), duration_min: Number(opts.duration_min),
          opens_at: opts.opens_at || null, closes_at: opts.closes_at || null,
          category: pick.category?.slice(0, 40) ?? 'sight',
        },
      });
      setPick(null); setQ(''); setResults([]);
      onAdded?.();
    } catch (e) {
      setError(e.issues?.join(', ') || e.message);
    }
  };

  return (
    <div className="card">
      <form onSubmit={search} className="row">
        <input className="grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search places in ${trip.destination}`} />
        <button>Search</button>
      </form>
      {!pick && results.map((r) => (
        <button key={r.label} className="option" onClick={() => setPick({ name: r.name, lat: r.lat, lng: r.lng, category: r.category })}>{r.label}</button>
      ))}
      {pick && (
        <div className="stack">
          <strong>{pick.name}</strong>
          <div className="row wrap">
            <label>Day
              <select value={opts.day_index} onChange={(e) => setOpts({ ...opts, day_index: e.target.value })}>
                {Array.from({ length: days }, (_, i) => <option key={i} value={i}>Day {i + 1}</option>)}
              </select>
            </label>
            <label>Minutes<input type="number" min="5" max="600" value={opts.duration_min} onChange={(e) => setOpts({ ...opts, duration_min: e.target.value })} /></label>
            <label>Opens<input type="time" value={opts.opens_at} onChange={(e) => setOpts({ ...opts, opens_at: e.target.value })} /></label>
            <label>Closes<input type="time" value={opts.closes_at} onChange={(e) => setOpts({ ...opts, closes_at: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={opts.indoor} onChange={(e) => setOpts({ ...opts, indoor: e.target.checked })} /> Indoor</label>
            <label>Add as
              <select value={opts.status} onChange={(e) => setOpts({ ...opts, status: e.target.value })}>
                <option value="planned">Planned</option>
                <option value="proposed">Proposal (group votes)</option>
              </select>
            </label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button onClick={add}>Add</button>
            <button className="ghost" onClick={() => setPick(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
