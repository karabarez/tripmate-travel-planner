import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { DESTINATIONS, img } from '../data/destinations.js';

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** Homepage search: destination (with suggestions), dates, travellers -> trip wizard prefilled. */
export default function SearchBox({ initialSlug }) {
  const nav = useNavigate();
  const today = iso(new Date());
  const initial = DESTINATIONS.find((d) => d.slug === initialSlug);
  const [q, setQ] = useState(initial?.name ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? null);
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(addDays(today, 14));
  const [end, setEnd] = useState(addDays(today, 14 + (initial?.days ?? 3) - 1));
  const [travellers, setTravellers] = useState(2);
  const [error, setError] = useState('');
  const box = useRef(null);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? DESTINATIONS.filter((d) => `${d.name} ${d.region} ${d.country} ${d.tags.join(' ')}`.toLowerCase().includes(t)) : DESTINATIONS;
    return list.slice(0, 6);
  }, [q]);

  const choose = (d) => {
    setQ(d.name);
    setSlug(d.slug);
    setOpen(false);
    setEnd(addDays(start, d.days - 1));
  };

  const submit = (e) => {
    e.preventDefault();
    if (!q.trim()) return setError('Where do you want to go?');
    if (end < start) return setError('Return date is before start date');
    const params = new URLSearchParams({ start, end, travellers: String(travellers) });
    if (slug) {
      params.set('dest', slug);
      nav(`/new?${params}`);
    } else {
      // Not a curated destination: research it from travel guides and open data.
      params.set('destination', q.trim());
      nav(`/planner?${params}`);
    }
  };

  return (
    <form className="search-box" onSubmit={submit} ref={box}>
      <div className="field dest" onBlur={(e) => !box.current.contains(e.relatedTarget) && setOpen(false)}>
        <label htmlFor="sb-dest"><Icon name="pin" size={16} /> Where to?</label>
        <input id="sb-dest" autoComplete="off" value={q} placeholder="Anywhere: Goa, Hampi, Tokyo…"
          onChange={(e) => { setQ(e.target.value); setSlug(null); setOpen(true); setError(''); }}
          onFocus={() => setOpen(true)} />
        {open && matches.length > 0 && (
          <ul className="suggest">
            {matches.map((d) => (
              <li key={d.slug}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(d)}>
                  <img src={img(d.slug, 'sm')} alt="" />
                  <span><strong>{d.name}</strong><small>{d.region}, {d.country}</small></span>
                  <em>{d.days} days</em>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="field">
        <label htmlFor="sb-start"><Icon name="calendar" size={16} /> From</label>
        <input id="sb-start" type="date" min={today} value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }} />
      </div>
      <div className="field">
        <label htmlFor="sb-end"><Icon name="calendar" size={16} /> To</label>
        <input id="sb-end" type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <div className="field travellers">
        <label><Icon name="users" size={16} /> Travellers</label>
        <div className="stepper">
          <button type="button" onClick={() => setTravellers(Math.max(1, travellers - 1))} aria-label="fewer">−</button>
          <span>{travellers}</span>
          <button type="button" onClick={() => setTravellers(Math.min(20, travellers + 1))} aria-label="more">+</button>
        </div>
      </div>
      <button className="btn btn-accent search-go" type="submit"><Icon name="search" size={18} /> Plan my trip</button>
      {error && <p className="search-error">{error}</p>}
    </form>
  );
}
