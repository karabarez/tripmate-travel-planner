import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, searchPlaces } from '../lib/api.js';
import Icon from '../components/Icon.jsx';
import { bySlug, img, inr, matchDestination } from '../data/destinations.js';

const INTERESTS = ['beach', 'hiking', 'temple', 'museums', 'food', 'nightlife', 'shopping', 'snow', 'business'];
const DIETARY = ['vegetarian', 'vegan', 'jain', 'halal', 'gluten-free'];
const ACCESS = ['wheelchair', 'limited walking', 'travelling with kids'];
const PACES = [
  { v: 'relaxed', label: 'Relaxed', hint: '2 places a day' },
  { v: 'balanced', label: 'Balanced', hint: '3 places a day' },
  { v: 'packed', label: 'Packed', hint: 'See it all' },
];
const PER_DAY = { relaxed: 2, balanced: 3, packed: 99 };
const STEPS = ['Where & when', 'Trip style', 'Final touches'];

const iso = (d) => d.toISOString().slice(0, 10);
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

export default function NewTrip() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const preset = bySlug[params.get('dest')] ?? matchDestination(params.get('q') ?? '');
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [results, setResults] = useState([]);
  const [useSuggested, setUseSuggested] = useState(true);
  const [t, setT] = useState({
    title: preset ? `${preset.name} trip` : '',
    destination: preset?.name ?? params.get('q') ?? '',
    dest_lat: preset?.lat ?? null,
    dest_lng: preset?.lng ?? null,
    start_date: params.get('start') ?? plusDays(14),
    end_date: params.get('end') ?? plusDays(14 + (preset?.days ?? 3) - 1),
    travellers: Number(params.get('travellers') ?? 2),
    pace: 'balanced', budget: '', currency: 'INR',
    constraints: { dietary: [], accessibility: [], interests: preset?.interests ?? [] },
  });

  const dest = useMemo(() => matchDestination(t.destination), [t.destination]);
  const days = t.start_date && t.end_date && t.end_date >= t.start_date ? daysBetween(t.start_date, t.end_date) : 0;
  const suggestedBudget = dest && days ? Math.round(((dest.budget[0] + dest.budget[1]) / 2) * days * t.travellers / 1000) * 1000 : null;
  const plannedPlaces = dest ? dest.places.slice(0, Math.min(dest.places.length, days * PER_DAY[t.pace])) : [];

  const set = (k) => (e) => setT({ ...t, [k]: e.target.value });
  const toggle = (group, v) => {
    const list = t.constraints[group];
    setT({ ...t, constraints: { ...t.constraints, [group]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] } });
  };

  const valid = [t.destination.trim() && days > 0 && days <= 60, true, true];

  const lookup = async () => {
    setResults(t.destination.trim().length > 2 ? await searchPlaces(t.destination) : []);
  };

  const submit = async () => {
    setError('');
    setBusy('Creating your trip…');
    try {
      const body = {
        title: t.title.trim() || `${t.destination} trip`,
        destination: t.destination.trim(),
        start_date: t.start_date, end_date: t.end_date, pace: t.pace, currency: t.currency,
        budget: t.budget ? Number(t.budget) : undefined,
        constraints: { ...t.constraints, travellers: t.travellers },
      };
      const lat = t.dest_lat ?? dest?.lat;
      const lng = t.dest_lng ?? dest?.lng;
      if (lat != null) Object.assign(body, { dest_lat: lat, dest_lng: lng });
      const { trip } = await api('/trips', { method: 'POST', body });

      if (dest && useSuggested && plannedPlaces.length) {
        setBusy(`Adding ${plannedPlaces.length} top places…`);
        await api(`/trips/${trip.id}/stops/bulk`, { method: 'POST', body: { stops: plannedPlaces.map((p) => ({ ...p, day_index: 0, status: 'planned' })) } });
        setBusy('Arranging them into days by area…');
        try { await api(`/trips/${trip.id}/optimize`, { method: 'POST' }); } catch { /* plan still usable unarranged */ }
      }
      nav(`/trips/${trip.id}`);
    } catch (e) {
      setError(e.issues?.join(', ') || e.message);
      setBusy('');
    }
  };

  return (
    <div className="container section page-top wizard-layout">
      <div className="panel wizard">
        <ol className="wizard-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? 'active' : i < step ? 'done' : ''}>
              <span>{i < step ? <Icon name="check" size={14} /> : i + 1}</span>{s}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="form-stack">
            <label className="input-label">Destination
              <div className="input-row">
                <input value={t.destination} onChange={(e) => setT({ ...t, destination: e.target.value, dest_lat: null, dest_lng: null })} placeholder="City or region, e.g. Goa" />
                {!dest && <button type="button" className="btn btn-ghost" onClick={lookup}><Icon name="search" size={16} /> Find</button>}
              </div>
            </label>
            {!dest && results.map((r) => (
              <button key={r.label} type="button" className={`option ${t.dest_lat === r.lat ? 'selected' : ''}`}
                onClick={() => { setT({ ...t, destination: r.name, dest_lat: r.lat, dest_lng: r.lng, title: t.title || `${r.name} trip` }); setResults([]); }}>
                <Icon name="pin" size={16} /> {r.label}
              </button>
            ))}
            <div className="grid-2">
              <label className="input-label">From<input type="date" value={t.start_date} onChange={set('start_date')} /></label>
              <label className="input-label">To<input type="date" value={t.end_date} min={t.start_date} onChange={set('end_date')} /></label>
            </div>
            <div className="grid-2">
              <label className="input-label">Trip name<input value={t.title} onChange={set('title')} placeholder="Goa with college friends" /></label>
              <label className="input-label">Travellers
                <div className="stepper boxed">
                  <button type="button" onClick={() => setT({ ...t, travellers: Math.max(1, t.travellers - 1) })}>−</button>
                  <span>{t.travellers}</span>
                  <button type="button" onClick={() => setT({ ...t, travellers: Math.min(20, t.travellers + 1) })}>+</button>
                </div>
              </label>
            </div>
            {days > 60 && <p className="form-error">Trips can be up to 60 days.</p>}
          </div>
        )}

        {step === 1 && (
          <div className="form-stack">
            <span className="input-label">Pace</span>
            <div className="choice-grid">
              {PACES.map((p) => (
                <button key={p.v} type="button" className={`choice ${t.pace === p.v ? 'on' : ''}`} onClick={() => setT({ ...t, pace: p.v })}>
                  <strong>{p.label}</strong><small>{p.hint}</small>
                </button>
              ))}
            </div>
            <div className="grid-2">
              <label className="input-label">Total budget (optional)
                <input type="number" min="0" value={t.budget} onChange={set('budget')} placeholder={suggestedBudget ? `about ${suggestedBudget}` : 'e.g. 40000'} />
              </label>
              <label className="input-label">Currency<input value={t.currency} maxLength={3} onChange={(e) => setT({ ...t, currency: e.target.value.toUpperCase() })} /></label>
            </div>
            {suggestedBudget && !t.budget && (
              <button type="button" className="hint-btn" onClick={() => setT({ ...t, budget: String(suggestedBudget) })}>
                <Icon name="sparkle" size={14} /> Typical for {t.travellers} people × {days} days: {inr(suggestedBudget)}. Use this
              </button>
            )}
            <span className="input-label">What do you enjoy?</span>
            <div className="pills wrap">
              {INTERESTS.map((v) => <button key={v} type="button" className={`pill ${t.constraints.interests.includes(v) ? 'on' : ''}`} onClick={() => toggle('interests', v)}>{v}</button>)}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="form-stack">
            <span className="input-label">Food preferences</span>
            <div className="pills wrap">
              {DIETARY.map((v) => <button key={v} type="button" className={`pill ${t.constraints.dietary.includes(v) ? 'on' : ''}`} onClick={() => toggle('dietary', v)}>{v}</button>)}
            </div>
            <span className="input-label">Accessibility</span>
            <div className="pills wrap">
              {ACCESS.map((v) => <button key={v} type="button" className={`pill ${t.constraints.accessibility.includes(v) ? 'on' : ''}`} onClick={() => toggle('accessibility', v)}>{v}</button>)}
            </div>
            {dest && (
              <label className="toggle-card">
                <input type="checkbox" checked={useSuggested} onChange={(e) => setUseSuggested(e.target.checked)} />
                <div>
                  <strong>Start with {plannedPlaces.length} top places in {dest.name}</strong>
                  <small>We'll arrange them into {days} day{days > 1 ? 's' : ''} by area, with timings. You can change everything later.</small>
                </div>
              </label>
            )}
          </div>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="wizard-nav">
          <button className="btn btn-ghost" disabled={step === 0 || Boolean(busy)} onClick={() => setStep(step - 1)}>Back</button>
          {step < STEPS.length - 1
            ? <button className="btn btn-primary" disabled={!valid[step]} onClick={() => setStep(step + 1)}>Continue <Icon name="arrow" size={16} /></button>
            : <button className="btn btn-accent" disabled={Boolean(busy)} onClick={submit}>{busy || 'Create trip'}</button>}
        </div>
      </div>

      <aside className="wizard-summary">
        <div className="summary-photo" style={{ backgroundImage: `url(${img(dest?.slug, 'sm')})` }}>
          <div className="hero-shade" />
          <div className="summary-photo-text">
            <small>Your trip</small>
            <strong>{t.destination || 'Somewhere great'}</strong>
          </div>
        </div>
        <ul className="summary-list">
          <li><Icon name="calendar" size={16} /> {days ? `${days} day${days > 1 ? 's' : ''}` : 'Pick dates'}</li>
          <li><Icon name="users" size={16} /> {t.travellers} traveller{t.travellers > 1 ? 's' : ''}</li>
          <li><Icon name="clock" size={16} /> {PACES.find((p) => p.v === t.pace).label} pace</li>
          {t.budget && <li><Icon name="wallet" size={16} /> {t.currency} {Number(t.budget).toLocaleString('en-IN')}</li>}
          {dest && <li><Icon name="sun" size={16} /> Best time: {dest.bestTime}</li>}
        </ul>
      </aside>
    </div>
  );
}
