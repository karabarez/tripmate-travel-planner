import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { plusDays } from '../components/TravelForms.jsx';
import { api } from '../lib/api.js';
import { useUser } from '../App.jsx';

const INTERESTS = [
  ['history', 'History & forts'], ['temple', 'Temples'], ['museums', 'Museums'], ['nature', 'Nature'],
  ['beach', 'Beaches'], ['hiking', 'Hiking'], ['shopping', 'Markets'], ['nightlife', 'Shows & nightlife'],
];
const STEPS = ['Finding the place', 'Reading travel guides', 'Checking how famous each place is', 'Choosing the best places for you', 'Looking up the weather', 'Grouping places by area', 'Timing each day'];
const PENDING_KEY = 'tripmate.pendingItinerary';
const money = (n, c = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n);
const fmtDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
const mapsPin = (s) => `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`;
const mapsRoute = (stops) => (stops.length < 2 ? mapsPin(stops[0])
  : `https://www.google.com/maps/dir/?api=1&origin=${stops[0].lat},${stops[0].lng}&destination=${stops.at(-1).lat},${stops.at(-1).lng}`
    + (stops.length > 2 ? `&waypoints=${stops.slice(1, -1).map((s) => `${s.lat},${s.lng}`).join('|')}` : '') + '&travelmode=driving');

function PlannerForm({ initial, onSubmit, busy }) {
  const [f, setF] = useState(initial);
  useEffect(() => setF(initial), [JSON.stringify(initial)]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const toggle = (k) => setF({ ...f, interests: f.interests.includes(k) ? f.interests.filter((x) => x !== k) : [...f.interests, k] });
  const submit = (e) => { e.preventDefault(); if (f.destination.trim().length >= 2) onSubmit(f); };
  return (
    <form className="planner-form" onSubmit={submit}>
      <div className="pf-row">
        <label className="grow"><span>Destination</span>
          <input value={f.destination} onChange={set('destination')} placeholder="City or town: Hampi, Lisbon, Kyoto…" required minLength={2} />
        </label>
        <label><span>From</span><input type="date" value={f.start} min={plusDays(0)} onChange={set('start')} required /></label>
        <label><span>To</span><input type="date" value={f.end} min={f.start} onChange={set('end')} required /></label>
        <label className="narrow"><span>Travellers</span><input type="number" min={1} max={20} value={f.travellers} onChange={set('travellers')} /></label>
      </div>
      <div className="pf-row">
        <div className="pf-group"><span>Pace</span>
          <div className="seg">{['relaxed', 'balanced', 'packed'].map((p) => (
            <button type="button" key={p} className={f.pace === p ? 'on' : ''} onClick={() => setF({ ...f, pace: p })}>{p[0].toUpperCase() + p.slice(1)}</button>
          ))}</div>
        </div>
        <div className="pf-group grow"><span>I'm into</span>
          <div className="pill-row">{INTERESTS.map(([k, label]) => (
            <button type="button" key={k} className={`pill ${f.interests.includes(k) ? 'on' : ''}`} onClick={() => toggle(k)}>{label}</button>
          ))}</div>
        </div>
        <button className="btn btn-accent btn-lg" disabled={busy}><Icon name="sparkle" size={18} /> {busy ? 'Planning…' : 'Plan my trip'}</button>
      </div>
      <label className="pf-notes"><span>Anything we should know? <small className="muted">(optional)</small></span>
        <textarea value={f.notes} maxLength={300} onChange={set('notes')}
          placeholder="e.g. travelling with grandparents, not too much walking, vegetarian, love sunsets" />
      </label>
    </form>
  );
}

export default function Planner() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const { user } = useUser();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const timer = useRef(null);

  const form = {
    destination: params.get('destination') ?? '',
    start: params.get('start') ?? plusDays(21),
    end: params.get('end') ?? plusDays(23),
    travellers: Number(params.get('travellers') ?? 2),
    pace: params.get('pace') ?? 'balanced',
    interests: params.get('interests')?.split(',').filter(Boolean) ?? [],
    notes: params.get('notes') ?? '',
  };

  const run = async (f) => {
    setBusy(true); setError(null); setPlan(null); setStep(0);
    clearInterval(timer.current);
    timer.current = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2500);
    try {
      const data = await api('/travel/itinerary', { method: 'POST', body: {
        destination: f.destination.trim(), start_date: f.start, end_date: f.end, pace: f.pace, interests: f.interests,
        notes: f.notes?.trim() ?? '',
      } });
      setPlan({ ...data, travellers: Number(f.travellers) || 2, interests: f.interests });
    } catch (e) {
      setError({ message: e.message, suggestions: e.body?.suggestions ?? [] });
    } finally {
      clearInterval(timer.current);
      setBusy(false);
    }
  };

  // Run when the URL carries a search (from the home page or a suggestion chip).
  const key = params.toString();
  useEffect(() => {
    const pending = sessionStorage.getItem(PENDING_KEY);
    if (pending && params.get('resume')) {
      const p = JSON.parse(pending);
      setPlan(p);
      if (user) save(p);
      return;
    }
    if (form.destination) run(form);
  }, [key]);
  useEffect(() => () => clearInterval(timer.current), []);

  const submit = (f) => {
    const p = new URLSearchParams({ destination: f.destination.trim(), start: f.start, end: f.end, travellers: String(f.travellers), pace: f.pace });
    if (f.interests.length) p.set('interests', f.interests.join(','));
    if (f.notes?.trim()) p.set('notes', f.notes.trim().slice(0, 300));
    if (p.toString() === key) run(f); else setParams(p);
  };

  async function save(p = plan) {
    if (!user) {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
      nav(`/login?mode=signup&next=${encodeURIComponent('/planner?resume=1')}`);
      return;
    }
    setSaving(true); setSaveError('');
    try {
      const { trip } = await api('/trips/from-itinerary', { method: 'POST', body: {
        destination: { name: p.destination.name, lat: p.destination.lat, lng: p.destination.lng },
        start_date: p.start_date, end_date: p.end_date, pace: p.pace, interests: p.interests ?? [], travellers: p.travellers ?? 2,
        days: p.days.map((d) => ({ stops: d.stops.map(({ name, lat, lng, category, indoor, duration_min, start_time, tip }) => ({ name, lat, lng, category, indoor, duration_min, start_time, notes: tip || null })) })),
      } });
      sessionStorage.removeItem(PENDING_KEY);
      nav(`/trips/${trip.id}`);
    } catch (e) {
      setSaveError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <section className="search-hero planner">
        <div className="container">
          <h1>Trip planner</h1>
          <p className="hero-sub">Tell us where and when. We read the travel guides, check the weather, and build your days.</p>
          <PlannerForm initial={form} onSubmit={submit} busy={busy} />
        </div>
      </section>

      <div className="container section results-wrap">
        {busy && (
          <div className="progress-card">
            <span className="spinner" aria-hidden="true" />
            <div>
              <div role="status">
                <strong>Planning {form.destination}…</strong>
                <p className="muted small">This can take a few minutes with a local AI model. Keep this page open.</p>
              </div>
              <ol className="progress-steps">{STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''}>{s}</li>)}</ol>
            </div>
          </div>
        )}
        {error && (
          <div className="form-error">
            {error.message}
            {error.suggestions.length > 0 && (
              <div className="suggest-chips">Try: {error.suggestions.slice(0, 10).map((s) => (
                <button key={s} className="pill" onClick={() => submit({ ...form, destination: s })}>{s}</button>
              ))}</div>
            )}
          </div>
        )}
        {!plan && !busy && !error && (
          <div className="empty-state">
            <Icon name="route" size={40} />
            <h2>Any city in the world</h2>
            <p className="muted">Try <button className="linklike" onClick={() => submit({ ...form, destination: 'Hampi' })}>Hampi</button>,{' '}
              <button className="linklike" onClick={() => submit({ ...form, destination: 'Lisbon' })}>Lisbon</button> or{' '}
              <button className="linklike" onClick={() => submit({ ...form, destination: 'Kyoto' })}>Kyoto</button>.</p>
          </div>
        )}
        {plan && <Itinerary plan={plan} onSave={() => save()} saving={saving} saveError={saveError} loggedIn={Boolean(user)} />}
      </div>
    </>
  );
}

function Itinerary({ plan, onSave, saving, saveError, loggedIn }) {
  const d = plan.destination;
  const [airport, setAirport] = useState(null);
  useEffect(() => {
    api(`/travel/airports?near=${d.lat},${d.lng}`).then((r) => setAirport(r.airports[0])).catch(() => {});
  }, [d.lat, d.lng]);
  const nights = plan.days.length - 1 || 1;
  const hotelsUrl = `/hotels?${new URLSearchParams({ destination: d.name, checkin: plan.start_date, checkout: plan.end_date > plan.start_date ? plan.end_date : plusDays(1, new Date(plan.start_date)), adults: String(plan.travellers ?? 2) })}`;
  const flightsUrl = airport && airport.distance_km < 250
    ? `/flights?${new URLSearchParams({ to: airport.code, date: plan.start_date, ret: plan.end_date, adults: String(plan.travellers ?? 2) })}` : null;

  return (
    <div className="itinerary">
      <div className="it-head">
        {d.image && <img src={d.image} alt="" className="it-photo" />}
        <div className="grow">
          <p className="eyebrow dark">{plan.days.length}-day plan · {plan.pace}{plan.planned_by === 'ai' && ` · chosen with ${plan.planned_with || 'AI'}`}</p>
          <h2>{d.name}</h2>
          <p className="muted">{[d.region, d.country].filter(Boolean).join(', ')}</p>
          {plan.overview && <p className="it-overview"><Icon name="sparkle" size={16} /> <span>{plan.overview}</span></p>}
          {d.summary && <p className="it-summary">{d.summary.length > 420 ? `${d.summary.slice(0, 420).replace(/\s\S*$/, '')}…` : d.summary}</p>}
          <div className="it-actions">
            <button className="btn btn-accent" onClick={onSave} disabled={saving}><Icon name="check" size={17} /> {saving ? 'Saving…' : loggedIn ? 'Save to my trips' : 'Sign up to save'}</button>
            <Link className="btn btn-ghost" to={hotelsUrl}><Icon name="bed" size={17} /> Hotels for {nights} night{nights > 1 ? 's' : ''}</Link>
            {flightsUrl && <Link className="btn btn-ghost" to={flightsUrl}><Icon name="plane" size={17} /> Flights to {airport.code}</Link>}
          </div>
          {saveError && <p className="form-error">{saveError}</p>}
          <p className="muted small">Picked {plan.stats.places_used} of {plan.stats.places_found} places found in the guides. Saving lets your group vote, re-plan for rain, and split costs.</p>
        </div>
      </div>

      {plan.weather_kind === 'typical' && <p className="note"><Icon name="sun" size={14} /> Your dates are more than two weeks away, so the weather shown is what it was on the same dates last year.</p>}

      <div className="it-days">
        {plan.days.map((day) => (
          <section key={day.index} className="it-day">
            <header>
              <div>
                <h3>Day {day.index + 1}</h3>
                <span className="muted">{fmtDay(day.date)}</span>
              </div>
              {day.weather && (
                <span className={`wx ${day.weather.rain_mm >= 5 ? 'wet' : ''}`} title={plan.weather_kind === 'typical' ? 'Same dates last year' : 'Forecast'}>
                  <Icon name={day.weather.rain_mm >= 5 ? 'rain' : 'sun'} size={16} />
                  {Math.round(day.weather.tmax)}° / {Math.round(day.weather.tmin)}°{day.weather.rain_mm >= 1 && ` · ${Math.round(day.weather.rain_mm)} mm rain`}
                </span>
              )}
              {day.stops.length > 0 && <a className="btn btn-ghost btn-sm" href={mapsRoute(day.stops)} target="_blank" rel="noreferrer"><Icon name="map" size={15} /> Route</a>}
            </header>
            {day.stops.length === 0 && <p className="muted">A free day: rest, or explore on your own.</p>}
            <ol className="it-stops">
              {day.stops.map((s, i) => (
                <li key={s.name}>
                  {i > 0 && s.travel_min_from_prev > 0 && <div className="it-travel"><Icon name="route" size={13} /> about {s.travel_min_from_prev} min travel</div>}
                  <div className="it-stop">
                    <time>{s.start_time}<small>{s.end_time}</small></time>
                    <div className="grow">
                      <h4>{s.name}</h4>
                      <div className="it-tags">
                        <span className="tag cat">{s.category}</span>
                        {s.indoor && <span className="tag indoor"><Icon name="indoor" size={12} /> indoor</span>}
                        {s.price_text && <span className="tag">{s.price_text.length > 40 ? `${s.price_text.slice(0, 40)}…` : s.price_text}</span>}
                      </div>
                      {s.tip && <p className="it-tip"><strong>Tip:</strong> {s.tip}</p>}
                      {s.description && <p>{s.description.length > 260 ? `${s.description.slice(0, 260).replace(/\s\S*$/, '')}…` : s.description}</p>}
                      {s.hours && <small className="muted"><Icon name="clock" size={12} /> {s.hours}</small>}
                      <div className="it-links">
                        <a href={mapsPin(s)} target="_blank" rel="noreferrer">Map</a>
                        {s.url && <a href={s.url} target="_blank" rel="noreferrer nofollow">Website</a>}
                        {s.wikipedia && <a href={s.wikipedia} target="_blank" rel="noreferrer">Wikidata</a>}
                        {s.source && <a href={s.source} target="_blank" rel="noreferrer">Guide</a>}
                      </div>
                    </div>
                  </div>
                  {day.lunch && day.lunch.near === s.name && (
                    <div className="it-lunch">
                      <Icon name="sparkle" size={14} /> <strong>Lunch nearby:</strong> {day.lunch.name}
                      {day.lunch.price_text && <span className="muted"> · {day.lunch.price_text}</span>}
                      {' '}<a href={mapsPin(day.lunch)} target="_blank" rel="noreferrer">Map</a>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {day.dropped.length > 0 && <p className="muted small">Didn't fit today: {day.dropped.join(', ')}</p>}
          </section>
        ))}
      </div>

      {plan.hotels.length > 0 && (
        <>
          <div className="results-bar"><h2 className="results-title">Where to stay</h2><Link to={hotelsUrl} className="btn btn-ghost btn-sm">All hotels</Link></div>
          <div className="mini-hotels">
            {plan.hotels.map((h) => (
              <div key={h.name} className="mini-hotel">
                <h4>{h.name}</h4>
                {h.price_from && <strong>from {money(h.price_from.amount, h.price_from.currency)}</strong>}
                {h.distance_km != null && <small className="muted">{h.distance_km} km from your places</small>}
                <div className="it-links">
                  {h.lat != null && <a href={mapsPin(h)} target="_blank" rel="noreferrer">Map</a>}
                  {h.url && <a href={h.url} target="_blank" rel="noreferrer nofollow">Website</a>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="sources">
        <h3>Where this plan comes from</h3>
        <ul>{plan.sources.map((s) => <li key={s.url + s.name}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></li>)}</ul>
        <p className="muted small">Guide text from Wikivoyage is CC BY-SA. Opening hours and prices change: check before you go.</p>
      </div>
    </div>
  );
}
