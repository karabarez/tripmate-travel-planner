import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import SearchBox from './SearchBox.jsx';
import { api } from '../lib/api.js';
import { DESTINATIONS, img } from '../data/destinations.js';

const iso = (d) => d.toISOString().slice(0, 10);
export const plusDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return iso(d); };
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Airport picker with search-as-you-type against /api/travel/airports. */
function AirportField({ id, label, icon, value, onChange }) {
  const [q, setQ] = useState(value ? `${value.city} (${value.code})` : '');
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);

  useEffect(() => { setQ(value ? `${value.city} (${value.code})` : ''); }, [value?.code]);
  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => {
      const term = /\(([A-Z]{3})\)$/.test(q) ? '' : q;
      api(`/travel/airports?q=${encodeURIComponent(term)}`).then((d) => setList(d.airports)).catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [q, open]);

  return (
    <div className="field" ref={wrap} onBlur={(e) => !wrap.current.contains(e.relatedTarget) && setOpen(false)}>
      <label htmlFor={id}><Icon name={icon} size={16} /> {label}</label>
      <input id={id} autoComplete="off" value={q} placeholder="City or airport"
        onChange={(e) => { setQ(e.target.value); setOpen(true); onChange(null); }} onFocus={(e) => { setOpen(true); e.target.select(); }} />
      {open && list.length > 0 && (
        <ul className="suggest">
          {list.map((a) => (
            <li key={a.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(a); setOpen(false); }}>
                <span className="code-badge">{a.code}</span>
                <span><strong>{a.city}</strong><small>{a.name}</small></span>
                <em>{a.country}</em>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FlightForm({ initial = {}, onSearch }) {
  const nav = useNavigate();
  const today = iso(new Date());
  const [from, setFrom] = useState(initial.from ?? null);
  const [to, setTo] = useState(initial.to ?? null);
  const [date, setDate] = useState(initial.date ?? plusDays(14));
  const [ret, setRet] = useState(initial.ret ?? '');
  const [roundTrip, setRoundTrip] = useState(Boolean(initial.ret));
  const [adults, setAdults] = useState(initial.adults ?? 1);
  const [error, setError] = useState('');

  useEffect(() => { if (initial.from) setFrom(initial.from); }, [initial.from?.code]);
  useEffect(() => { if (initial.to) setTo(initial.to); }, [initial.to?.code]);

  const submit = (e) => {
    e.preventDefault();
    if (!from || !to) return setError('Pick both airports from the list');
    if (from.code === to.code) return setError('From and To are the same');
    if (roundTrip && (!ret || ret < date)) return setError('Pick a return date after departure');
    setError('');
    const params = new URLSearchParams({ from: from.code, to: to.code, date, adults: String(adults) });
    if (roundTrip) params.set('ret', ret);
    if (onSearch) onSearch(params); else nav(`/flights?${params}`);
  };

  return (
    <form className="search-box flight-form" onSubmit={submit}>
      <div className="trip-type">
        <button type="button" className={!roundTrip ? 'on' : ''} onClick={() => setRoundTrip(false)}>One way</button>
        <button type="button" className={roundTrip ? 'on' : ''} onClick={() => { setRoundTrip(true); if (!ret) setRet(addDays(date, 4)); }}>Round trip</button>
      </div>
      <AirportField id="ff-from" label="From" icon="pin" value={from} onChange={setFrom} />
      <button type="button" className="swap" aria-label="Swap" onClick={() => { setFrom(to); setTo(from); }}>⇄</button>
      <AirportField id="ff-to" label="To" icon="pin" value={to} onChange={setTo} />
      <div className="field">
        <label htmlFor="ff-date"><Icon name="calendar" size={16} /> Depart</label>
        <input id="ff-date" type="date" min={today} value={date} onChange={(e) => { setDate(e.target.value); if (ret && ret < e.target.value) setRet(e.target.value); }} />
      </div>
      <div className="field">
        <label htmlFor="ff-ret"><Icon name="calendar" size={16} /> Return</label>
        {roundTrip
          ? <input id="ff-ret" type="date" min={date} value={ret} onChange={(e) => setRet(e.target.value)} />
          : <button type="button" className="add-return" onClick={() => { setRoundTrip(true); setRet(addDays(date, 4)); }}>+ Add return</button>}
      </div>
      <div className="field travellers">
        <label><Icon name="users" size={16} /> Adults</label>
        <div className="stepper">
          <button type="button" onClick={() => setAdults(Math.max(1, adults - 1))} aria-label="fewer">−</button>
          <span>{adults}</span>
          <button type="button" onClick={() => setAdults(Math.min(9, adults + 1))} aria-label="more">+</button>
        </div>
      </div>
      <button className="btn btn-accent search-go" type="submit"><Icon name="search" size={18} /> Search flights</button>
      {error && <p className="search-error">{error}</p>}
    </form>
  );
}

export function HotelForm({ initial = {}, onSearch }) {
  const nav = useNavigate();
  const today = iso(new Date());
  const [dest, setDest] = useState(initial.destination ?? '');
  const [open, setOpen] = useState(false);
  const [checkin, setCheckin] = useState(initial.checkin ?? plusDays(14));
  const [checkout, setCheckout] = useState(initial.checkout ?? plusDays(16));
  const [adults, setAdults] = useState(initial.adults ?? 2);
  const [error, setError] = useState('');
  const matches = DESTINATIONS.filter((d) => !dest || d.name.toLowerCase().includes(dest.toLowerCase())).slice(0, 5);

  const submit = (e) => {
    e.preventDefault();
    if (dest.trim().length < 2) return setError('Where are you staying?');
    if (checkout <= checkin) return setError('Check-out must be after check-in');
    setError('');
    const params = new URLSearchParams({ destination: dest.trim(), checkin, checkout, adults: String(adults) });
    if (onSearch) onSearch(params); else nav(`/hotels?${params}`);
  };

  return (
    <form className="search-box hotel-form" onSubmit={submit}>
      <div className="field dest" onBlur={() => setTimeout(() => setOpen(false), 150)}>
        <label htmlFor="hf-dest"><Icon name="pin" size={16} /> City or area</label>
        <input id="hf-dest" autoComplete="off" value={dest} placeholder="Any city: Jaipur, Lisbon, Tokyo…"
          onChange={(e) => { setDest(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} />
        {open && matches.length > 0 && (
          <ul className="suggest">
            {matches.map((d) => (
              <li key={d.slug}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDest(d.name === 'Kerala' ? 'Kochi' : d.name === 'Andaman Islands' ? 'Port Blair' : d.name); setOpen(false); }}>
                  <img src={img(d.slug, 'sm')} alt="" />
                  <span><strong>{d.name}</strong><small>{d.region}, {d.country}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="field">
        <label htmlFor="hf-in"><Icon name="calendar" size={16} /> Check-in</label>
        <input id="hf-in" type="date" min={today} value={checkin} onChange={(e) => { setCheckin(e.target.value); if (checkout <= e.target.value) setCheckout(addDays(e.target.value, 1)); }} />
      </div>
      <div className="field">
        <label htmlFor="hf-out"><Icon name="calendar" size={16} /> Check-out</label>
        <input id="hf-out" type="date" min={addDays(checkin, 1)} value={checkout} onChange={(e) => setCheckout(e.target.value)} />
      </div>
      <div className="field travellers">
        <label><Icon name="users" size={16} /> Guests</label>
        <div className="stepper">
          <button type="button" onClick={() => setAdults(Math.max(1, adults - 1))} aria-label="fewer">−</button>
          <span>{adults}</span>
          <button type="button" onClick={() => setAdults(Math.min(9, adults + 1))} aria-label="more">+</button>
        </div>
      </div>
      <button className="btn btn-accent search-go" type="submit"><Icon name="search" size={18} /> Search hotels</button>
      {error && <p className="search-error">{error}</p>}
    </form>
  );
}

/** Hero search with Goibibo-style tabs. */
export function HeroSearch() {
  const [tab, setTab] = useState('plan');
  return (
    <div className="hero-search">
      <div className="hero-tabs">
        <button className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}><Icon name="route" size={17} /> Plan a trip</button>
        <button className={tab === 'flights' ? 'on' : ''} onClick={() => setTab('flights')}><Icon name="plane" size={17} /> Flights</button>
        <button className={tab === 'hotels' ? 'on' : ''} onClick={() => setTab('hotels')}><Icon name="bed" size={17} /> Hotels</button>
      </div>
      {tab === 'plan' && <SearchBox />}
      {tab === 'flights' && <FlightForm />}
      {tab === 'hotels' && <HotelForm />}
    </div>
  );
}

