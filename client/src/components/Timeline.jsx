import { itineraryText } from '../lib/itinerary.js';
import { useEffect, useRef, useState } from 'react';
import { api, downloadCalendar } from '../lib/api.js';
import AddStop from './AddStop.jsx';
import Icon from './Icon.jsx';

const hm = (t) => (t ? t.slice(0, 5) : '--:--');
const nowHM = () => new Date().toTimeString().slice(0, 5);

function todayIndex(trip, days) {
  const i = Math.floor((Date.now() - Date.parse(`${trip.start_date}T00:00:00`)) / 86400000);
  return i >= 0 && i < days ? i : 0;
}

const fmtDay = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const DELAYS = [[30, '30 min'], [60, '1 hr'], [120, '2 hrs'], [180, '3 hrs'], [300, '5 hrs']];

/** Forecast strip + weather alerts with one-tap fixes, and the automatic re-planning switch. */
function WeatherWatch({ tripId, role, canEdit, tick, busy, onFix, flash }) {
  const [w, setW] = useState(null);
  const [saving, setSaving] = useState(false);
  const load = (refresh) => api(`/trips/${tripId}/alerts${refresh ? '?refresh=1' : ''}`).then(setW).catch(() => setW({ weather_kind: 'error', alerts: [], days: [] }));
  useEffect(() => { load(); }, [tripId, tick]);
  if (!w) return null;

  const toggleAuto = async (on) => {
    setSaving(true);
    try {
      setW(await api(`/trips/${tripId}/settings`, { method: 'PATCH', body: { auto_replan: on } }));
      flash(on ? 'TripMate will now re-plan rainy days by itself and tell the group' : 'Automatic re-planning is off');
    } catch (e) { flash(e.message); } finally { setSaving(false); }
  };
  const dismiss = (a) => api(`/trips/${tripId}/alerts/${a.id}/dismiss`, { method: 'POST' }).then(() => load()).catch((e) => flash(e.message));
  const open = w.alerts.filter((a) => a.status === 'open');
  const handled = w.alerts.filter((a) => a.status === 'handled');

  return (
    <div className="card weather-card">
      <div className="row spread wrap">
        <h3><Icon name="sun" size={18} /> Weather watch</h3>
        {role === 'owner' ? (
          <label className="switch">
            <input type="checkbox" checked={w.auto_replan} disabled={saving} onChange={(e) => toggleAuto(e.target.checked)} />
            <span>Re-plan rainy days automatically</span>
          </label>
        ) : w.auto_replan && <span className="pill on small-pill">Automatic re-planning on</span>}
      </div>

      {w.weather_kind === 'forecast' && (
        <div className="wx-strip">
          {w.days.map((d) => (
            <div key={d.date} className={`wx-day ${d.rain_mm >= 5 ? 'wet' : ''} ${d.tmax >= 38 ? 'hot' : ''}`} title={`${Math.round(d.rain_mm)} mm rain`}>
              <small>Day {d.day_index + 1}</small>
              <Icon name={d.rain_mm >= 5 ? 'rain' : 'sun'} size={18} />
              <strong>{Math.round(d.tmax)}°</strong>
              <small>{d.rain_mm >= 1 ? `${Math.round(d.rain_mm)} mm` : 'dry'}</small>
            </div>
          ))}
        </div>
      )}
      {w.weather_kind === 'too_far' && <p className="muted small">The forecast covers the next 15 days. Weather alerts for this trip start on {fmtDay(w.forecast_from)}{w.auto_replan ? ', and rainy days will then be re-planned automatically' : ''}.</p>}
      {w.weather_kind === 'past' && <p className="muted small">This trip is over.</p>}
      {w.weather_kind === 'no_location' && <p className="muted small">Add a place to the trip to get weather alerts.</p>}
      {w.weather_kind === 'error' && <p className="muted small">Weather is unavailable right now.</p>}

      {open.map((a) => (
        <div key={a.id} className={`alert ${a.kind}`}>
          <Icon name={a.kind === 'rain' ? 'rain' : 'alert'} size={20} />
          <div className="grow">
            <strong>{a.kind === 'rain'
              ? `Rain expected on day ${a.day_index + 1} (${fmtDay(a.day_date)}): ${Math.round(a.detail.rain_mm)} mm`
              : `Very hot on day ${a.day_index + 1} (${fmtDay(a.day_date)}): ${Math.round(a.detail.tmax)}°C`}</strong>
            <div className="small">Outdoor plans: {a.detail.outdoor.join(', ')}</div>
          </div>
          {canEdit && (
            <div className="row wrap">
              <button disabled={busy} onClick={() => onFix(a.kind === 'rain' ? 'rain' : 'tired', a.day_index)}>
                {a.kind === 'rain' ? `Switch day ${a.day_index + 1} to indoor plans` : `Lighten day ${a.day_index + 1}`}
              </button>
              <button className="ghost" onClick={() => dismiss(a)}>Keep as is</button>
            </div>
          )}
        </div>
      ))}
      {handled.map((a) => (
        <p key={a.id} className="small handled"><Icon name="check" size={14} /> Day {a.day_index + 1} was re-planned for rain {a.handled_by === 'auto' ? 'automatically' : `by ${a.handled_by}`}.</p>
      ))}
      {w.weather_kind === 'forecast' && !open.length && !handled.length && <p className="muted small">No rain or extreme heat expected on days with outdoor plans.</p>}
    </div>
  );
}

export default function Timeline({ tripId, trip, stops, days, canEdit, role, reload, flash, tick }) {
  const [drag, setDrag] = useState(null);
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState(null);
  const [maps, setMaps] = useState({});
  const [note, setNote] = useState(null); // { id, text } while editing a stop's note
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef();
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const copyItinerary = async () => {
    try {
      await navigator.clipboard.writeText(itineraryText(trip.start_date, stops));
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      flash('Could not copy the itinerary. Check clipboard permissions and try again.');
    }
  };

  const [day, setDay] = useState(() => todayIndex(trip, days));

  useEffect(() => {
    api(`/trips/${tripId}/maps`).then((d) => setMaps(Object.fromEntries(d.days.map((x) => [x.day_index, x.route])))).catch(() => {});
  }, [tripId, stops, tick]);

  const planned = (d) => stops.filter((s) => s.day_index === d && s.status === 'planned');
  const skipped = stops.filter((s) => s.status === 'skipped');

  const run = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (e) { flash(e.message); } finally { setBusy(false); reload(); }
  };

  const reportDropped = (dropped) => dropped?.length && flash(`Didn't fit: ${dropped.map((d) => d.name).join(', ')}`);

  const onDrop = (targetDay, beforeId) => run(async () => {
    if (!drag) return;
    const ids = planned(targetDay).map((s) => s.id).filter((id) => id !== drag.id);
    const at = beforeId ? ids.indexOf(beforeId) : ids.length;
    ids.splice(at < 0 ? ids.length : at, 0, drag.id);
    const r = await api(`/trips/${tripId}/days/${targetDay}/order`, { method: 'PUT', body: { ids } });
    if (drag.day !== targetDay) {
      const rest = planned(drag.day).map((s) => s.id).filter((id) => id !== drag.id);
      await api(`/trips/${tripId}/days/${drag.day}/order`, { method: 'PUT', body: { ids: rest } });
    }
    reportDropped(r.dropped);
    setDrag(null);
  });

  const optimize = () => run(async () => {
    const r = await api(`/trips/${tripId}/optimize`, { method: 'POST' });
    flash(`Regrouped by neighbourhood: ${r.total_km} km of travel in total`);
    reportDropped(r.dropped);
  });

  const [delay, setDelay] = useState(120);
  const disrupt = (kind, delay_min = 0, dayIndex = day) => run(async () => {
    const r = await api(`/trips/${tripId}/replan`, { method: 'POST', body: { kind, day_index: dayIndex, now: nowHM(), delay_min } });
    setDay(dayIndex);
    setChanges(r.changes);
    if (r.added?.length) flash(`Added from the travel guide: ${r.added.join(', ')}`);
  });

  return (
    <div className="stack">
      <WeatherWatch tripId={tripId} role={role} canEdit={canEdit} tick={tick} busy={busy} flash={flash} onFix={(kind, d) => disrupt(kind, 0, d)} />
      {canEdit && (
        <div className="card disruption">
          <div className="row spread wrap">
            <strong>Something changed?</strong>
            <label className="row">Day
              <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
                {Array.from({ length: days }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}
              </select>
            </label>
          </div>
          <div className="row wrap">
            <span className="delay-pick">
              <button disabled={busy} onClick={() => disrupt('delay', delay)}>Running late by</button>
              <select value={delay} onChange={(e) => setDelay(Number(e.target.value))} aria-label="How late">
                {DELAYS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
              </select>
            </span>
            <button disabled={busy} onClick={() => disrupt('rain')}>It's raining</button>
            <button disabled={busy} onClick={() => disrupt('tired')}>Too tired</button>
          </div>
          {changes && (
            <ul className="changes">
              {changes.length === 0 && <li>Nothing needed to change.</li>}
              {changes.map((c, i) => <li key={i} className={c.type}>{c.detail}</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="row wrap">
        {canEdit && <button className="ghost" disabled={busy} onClick={optimize}>Regroup stops by area</button>}
        <button className="ghost" onClick={copyItinerary} disabled={!stops.some((s) => s.status === 'planned')} aria-live="polite">
          {copied ? 'Copied!' : 'Copy itinerary'}
        </button>
        <button className="ghost" onClick={() => downloadCalendar(tripId, trip.title).catch((e) => flash(e.message))}>Export to calendar (.ics)</button>
      </div>

      {Array.from({ length: days }, (_, d) => (
        <div key={d} className="day" onDragOver={(e) => canEdit && e.preventDefault()} onDrop={() => onDrop(d, null)}>
          <div className="row spread">
            <h3>Day {d + 1}</h3>
            {maps[d] && <a href={maps[d]} target="_blank" rel="noreferrer">Open route in Maps</a>}
          </div>
          {planned(d).length === 0 && <p className="muted">Nothing planned. {canEdit && 'Drag a stop here or add one below.'}</p>}
          {planned(d).map((s) => (
            <div
              key={s.id}
              className={`stop ${s.start_time ? '' : 'unfit'}`}
              draggable={canEdit}
              onDragStart={() => setDrag({ id: s.id, day: d })}
              onDragOver={(e) => canEdit && e.preventDefault()}
              onDrop={(e) => { e.stopPropagation(); onDrop(d, s.id); }}
            >
              <span className="time">{hm(s.start_time)}</span>
              <div className="grow">
                <strong>{s.name}</strong>
                <div className="muted small">
                  {s.duration_min} min · {s.indoor ? 'indoor' : 'outdoor'}
                  {s.opens_at && ` · open ${hm(s.opens_at)} to ${hm(s.closes_at)}`}
                  {!s.start_time && ' · doesn\'t fit the day'}
                  {canEdit && note?.id !== s.id && (
                    <button className="note-btn" onClick={() => setNote({ id: s.id, text: s.notes ?? '' })}>{s.notes ? 'Edit note' : '+ Note'}</button>
                  )}
                </div>
                {note?.id === s.id ? (
                  <form className="note-edit" onSubmit={(e) => {
                    e.preventDefault();
                    run(() => api(`/trips/${tripId}/stops/${s.id}`, { method: 'PATCH', body: { notes: note.text } })).then(() => setNote(null));
                  }}>
                    <input autoFocus maxLength={300} value={note.text} placeholder="e.g. book tickets online, closed Mondays" onChange={(e) => setNote({ ...note, text: e.target.value })} />
                    <button className="small">Save</button>
                    <button type="button" className="ghost small" onClick={() => setNote(null)}>Cancel</button>
                  </form>
                ) : s.notes && <div className="stop-note">{s.notes}</div>}
              </div>
              <a className="small" href={`https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`} target="_blank" rel="noreferrer">Map</a>
              {canEdit && <button className="ghost small" onClick={() => run(() => api(`/trips/${tripId}/stops/${s.id}`, { method: 'DELETE' }))}>✕</button>}
            </div>
          ))}
        </div>
      ))}

      {skipped.length > 0 && (
        <details>
          <summary className="muted">{skipped.length} skipped stops</summary>
          {skipped.map((s) => <div key={s.id} className="stop skipped"><span className="grow">{s.name}</span></div>)}
        </details>
      )}

      {canEdit && <AddStop tripId={tripId} trip={trip} days={days} onAdded={reload} />}
    </div>
  );
}
