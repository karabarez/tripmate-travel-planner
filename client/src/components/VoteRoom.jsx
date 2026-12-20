import { useState } from 'react';
import { api } from '../lib/api.js';
import AddStop from './AddStop.jsx';

/** Live swipe-to-vote. Tallies update for everyone via the 'vote' socket event. */
export default function VoteRoom({ tripId, trip, stops, days, members, canEdit, reload, flash }) {
  const [mine, setMine] = useState({});
  const proposed = stops.filter((s) => s.status === 'proposed');
  const byDay = Array.from({ length: days }, (_, d) => proposed.filter((s) => s.day_index === d));

  const vote = async (s, v) => {
    const current = mine[s.id] ?? s.my_vote ?? 0;
    const next = current === v ? 0 : v;
    setMine({ ...mine, [s.id]: next });
    try { await api(`/trips/${tripId}/stops/${s.id}/vote`, { method: 'POST', body: { vote: next } }); }
    catch (e) { flash(e.message); }
  };

  const lock = async (d) => {
    try {
      const r = await api(`/trips/${tripId}/days/${d}/lock`, { method: 'POST' });
      flash(`Day ${d + 1} locked: ${r.accepted.length} in, ${r.rejected.length} out`);
      reload();
    } catch (e) { flash(e.message); }
  };

  return (
    <div className="stack">
      <p className="muted">Propose places, everyone votes, then an editor locks the day. Places with more yes than no votes go into the plan.</p>
      {byDay.map((list, d) => list.length > 0 && (
        <div key={d} className="day">
          <div className="row spread">
            <h3>Day {d + 1}</h3>
            {canEdit && <button onClick={() => lock(d)}>Lock day</button>}
          </div>
          {list.map((s) => {
            const my = mine[s.id] ?? s.my_vote ?? 0;
            return (
              <div key={s.id} className="stop vote">
                <div className="grow">
                  <strong>{s.name}</strong>
                  <div className="muted small">{s.votes} of {members.length} voted · score {s.score > 0 ? '+' : ''}{s.score}</div>
                  <div className="meter"><span style={{ width: `${Math.min(100, (Math.max(0, s.score) / members.length) * 100)}%` }} /></div>
                </div>
                <button className={`chip ${my === -1 ? 'no' : ''}`} onClick={() => vote(s, -1)} aria-label="vote no">👎</button>
                <button className={`chip ${my === 1 ? 'yes' : ''}`} onClick={() => vote(s, 1)} aria-label="vote yes">👍</button>
              </div>
            );
          })}
        </div>
      ))}
      {proposed.length === 0 && <p className="muted">No open proposals.</p>}
      {canEdit && <AddStop tripId={tripId} trip={trip} days={days} defaultStatus="proposed" onAdded={reload} />}
    </div>
  );
}
