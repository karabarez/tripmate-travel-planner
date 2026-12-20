import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { FlightForm } from '../components/TravelForms.jsx';
import { api } from '../lib/api.js';

const hm = (mins) => `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
const clock = (iso) => iso?.slice(11, 16);
const money = (n, c) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n);
const fmtDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

export default function Flights() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [initial, setInitial] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState('price');
  const [maxStops, setMaxStops] = useState(9);

  const key = params.toString();
  useEffect(() => {
    const from = params.get('from');
    const to = params.get('to');
    // Restore the form's airports from codes in the URL.
    Promise.all([from, to].map((c) => (c ? api(`/travel/airports?q=${c}`).then((d) => d.airports.find((a) => a.code === c)) : null)))
      .then(([f, t]) => setInitial({ from: f, to: t, date: params.get('date') ?? undefined, ret: params.get('ret') ?? undefined, adults: Number(params.get('adults') ?? 1) }))
      .catch(() => {});
    if (!from || !to || !params.get('date')) { setData(null); return; }
    setLoading(true);
    setError('');
    api(`/travel/flights?${params}`).then(setData).catch((e) => { setError(e.message); setData(null); }).finally(() => setLoading(false));
  }, [key]);

  const offers = (data?.offers ?? [])
    .filter((o) => o.slices.every((s) => s.stops <= maxStops))
    .sort((a, b) => (sort === 'price' ? a.price - b.price : sort === 'duration'
      ? a.slices[0].duration_min - b.slices[0].duration_min : (a.slices[0].depart ?? '').localeCompare(b.slices[0].depart ?? '')));

  return (
    <>
      <section className="search-hero flights">
        <div className="container">
          <h1>Flights</h1>
          <p className="hero-sub">Search once, compare across the big booking sites.</p>
          <FlightForm initial={initial} onSearch={(p) => nav(`/flights?${p}`)} />
        </div>
      </section>

      <div className="container section results-wrap">
        {loading && <div className="loading-card"><span className="spinner" /> Searching flights…</div>}
        {error && <p className="form-error">{error}</p>}

        {!data && !loading && !error && (
          <div className="empty-state">
            <Icon name="plane" size={40} />
            <h2>Where are you flying?</h2>
            <p className="muted">Pick airports and a date above.</p>
          </div>
        )}

        {data && (
          <>
            <div className="route-card">
              <div className="route-end"><strong>{data.route.from.code}</strong><span>{data.route.from.city}</span></div>
              <div className="route-line">
                <span>{data.route.est_duration_min ? `about ${hm(data.route.est_duration_min)}` : ''}</span>
                <div><Icon name="plane" size={18} /></div>
                <span>{data.route.distance_km ? `${data.route.distance_km.toLocaleString('en-IN')} km` : ''}</span>
              </div>
              <div className="route-end right"><strong>{data.route.to.code}</strong><span>{data.route.to.city}</span></div>
              <div className="route-meta">
                <span><Icon name="calendar" size={15} /> {fmtDate(params.get('date'))}{params.get('ret') && ` – ${fmtDate(params.get('ret'))}`}</span>
                <span><Icon name="users" size={15} /> {params.get('adults') ?? 1} adult{Number(params.get('adults')) > 1 ? 's' : ''}</span>
              </div>
            </div>

            <h2 className="results-title">Compare prices on</h2>
            <div className="provider-grid">
              {data.links.map((l) => (
                <a key={l.site} href={l.url} target="_blank" rel="noreferrer" className="provider-card">
                  <strong>{l.site}</strong>
                  <small>{l.prefilled ? 'Opens with your dates filled in' : 'Opens the route page: pick your date there'}</small>
                  <span className="provider-go">Check prices <Icon name="external" size={15} /></span>
                </a>
              ))}
            </div>

            {data.offers && (
              <>
                <div className="results-bar">
                  <h2 className="results-title">{offers.length} flights{data.provider === 'duffel-test' && <span className="pill on warn small-pill">test data</span>}</h2>
                  <div className="row-gap">
                    <select value={maxStops} onChange={(e) => setMaxStops(Number(e.target.value))}>
                      <option value={9}>Any stops</option><option value={0}>Non-stop</option><option value={1}>Up to 1 stop</option>
                    </select>
                    <select value={sort} onChange={(e) => setSort(e.target.value)}>
                      <option value="price">Cheapest first</option><option value="duration">Fastest first</option><option value="depart">Earliest departure</option>
                    </select>
                  </div>
                </div>
                {data.provider === 'duffel-test' && <p className="note">These results come from Duffel's test mode: a test airline with made-up prices, useful for building the app. Use the sites above for real fares.</p>}
                <div className="offer-list">
                  {offers.map((o) => (
                    <div key={o.id} className="offer">
                      <div className="offer-airline">
                        {o.logo ? <img src={o.logo} alt="" /> : <span className="logo-fallback"><Icon name="plane" size={18} /></span>}
                        <div><strong>{o.airline}</strong><small>{o.slices[0].flights.join(', ')}</small></div>
                      </div>
                      <div className="offer-slices">
                        {o.slices.map((s, i) => (
                          <div key={i} className="offer-slice">
                            <div><strong>{clock(s.depart)}</strong><small>{s.from}</small></div>
                            <div className="offer-mid"><small>{hm(s.duration_min)}</small><span /><small className={s.stops ? 'stops' : 'nonstop'}>{s.stops ? `${s.stops} stop${s.stops > 1 ? 's' : ''}` : 'Non-stop'}</small></div>
                            <div><strong>{clock(s.arrive)}</strong><small>{s.to}</small></div>
                          </div>
                        ))}
                        {o.slices[0].operated_by.length > 0 && <small className="muted">Operated by {o.slices[0].operated_by.join(', ')}</small>}
                      </div>
                      <div className="offer-price">
                        <strong>{money(o.price, o.currency)}</strong>
                        <small>total, {params.get('adults') ?? 1} adult{Number(params.get('adults')) > 1 ? 's' : ''}</small>
                      </div>
                    </div>
                  ))}
                  {offers.length === 0 && <p className="muted">No flights match those filters.</p>}
                </div>
              </>
            )}
            {data.provider_error && <p className="note">Live results are unavailable right now ({data.provider_error}). The comparison links above still work.</p>}
            {!data.provider && import.meta.env.DEV && (
              <p className="note"><Icon name="sparkle" size={14} /> Want flight results right here? Add a free Duffel test token to <code>server/.env</code> (see <code>server/.env.example</code>).</p>
            )}
          </>
        )}
      </div>
    </>
  );
}
