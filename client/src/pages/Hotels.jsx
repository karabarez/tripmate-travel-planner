import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { HotelForm } from '../components/TravelForms.jsx';
import { api } from '../lib/api.js';

const money = (n, c = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n);

export default function Hotels() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState('distance');
  const key = params.toString();
  const initial = {
    destination: params.get('destination') ?? '', checkin: params.get('checkin') ?? undefined,
    checkout: params.get('checkout') ?? undefined, adults: Number(params.get('adults') ?? 2),
  };

  useEffect(() => {
    if (!params.get('destination')) { setData(null); return; }
    setLoading(true); setError(''); setSuggestions([]);
    api(`/travel/hotels?${params}`).then(setData)
      .catch((e) => { setError(e.message); setSuggestions(e.body?.suggestions ?? []); setData(null); })
      .finally(() => setLoading(false));
  }, [key]);

  const search = (dest) => {
    const p = new URLSearchParams(params);
    p.set('destination', dest);
    nav(`/hotels?${p}`);
  };

  const guide = [...(data?.guide_hotels ?? [])].sort((a, b) => (sort === 'price'
    ? (a.price_from?.amount ?? 1e12) - (b.price_from?.amount ?? 1e12)
    : (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9)));
  const live = [...(data?.live ?? [])].sort((a, b) => (sort === 'price' ? a.price_total - b.price_total
    : sort === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) : a.distance_km - b.distance_km));

  return (
    <>
      <section className="search-hero hotels">
        <div className="container">
          <h1>Hotels</h1>
          <p className="hero-sub">Stays from travel guides, near the places you'll visit.</p>
          <HotelForm key={key} initial={initial} onSearch={(p) => nav(`/hotels?${p}`)} />
        </div>
      </section>

      <div className="container section results-wrap">
        {loading && <div className="loading-card"><span className="spinner" /> Finding stays in {params.get('destination')}… (a new city can take up to a minute)</div>}
        {error && (
          <div className="form-error">
            {error}
            {suggestions.length > 0 && <div className="suggest-chips">Try: {suggestions.map((s) => <button key={s} className="pill" onClick={() => search(s)}>{s}</button>)}</div>}
          </div>
        )}
        {!data && !loading && !error && (
          <div className="empty-state"><Icon name="bed" size={40} /><h2>Where are you staying?</h2><p className="muted">Type any city above.</p></div>
        )}

        {data && (
          <>
            <div className="results-bar">
              <div>
                <h2 className="results-title">Stays in {data.destination.name}</h2>
                <p className="muted small">{[data.destination.region, data.destination.country].filter(Boolean).join(', ')} · {data.nights} night{data.nights > 1 ? 's' : ''}</p>
              </div>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="distance">Closest to centre</option>
                <option value="price">Lowest price</option>
                {live.length > 0 && <option value="rating">Top rated</option>}
              </select>
            </div>

            <div className="provider-grid compact">
              {data.links.map((l) => (
                <a key={l.site} href={l.url} target="_blank" rel="noreferrer" className="provider-card">
                  <strong>{l.site}</strong>
                  <small>{l.prefilled ? 'All hotels, with your dates and guests' : 'Hotels on the map'}</small>
                  <span className="provider-go">Open <Icon name="external" size={15} /></span>
                </a>
              ))}
            </div>

            {live.length > 0 && (
              <>
                {data.provider === 'liteapi-sandbox' && <p className="note">Prices below come from LiteAPI's sandbox: realistic test rates, not bookable.</p>}
                <div className="hotel-grid">
                  {live.map((h) => (
                    <div key={h.id} className="hotel-card">
                      <div className="hotel-photo" style={{ backgroundImage: h.photo ? `url(${h.photo})` : undefined }}>{!h.photo && <Icon name="bed" size={32} />}</div>
                      <div className="hotel-body">
                        <h3>{h.name}</h3>
                        <div className="hotel-meta">
                          {h.stars && <span className="stars">{'★'.repeat(Math.round(h.stars))}</span>}
                          {h.rating && <span className="rating">{h.rating.toFixed(1)}</span>}
                          {h.reviews && <small className="muted">{h.reviews.toLocaleString('en-IN')} reviews</small>}
                        </div>
                        <small className="muted">{h.distance_km} km from centre</small>
                        <div className="hotel-price"><strong>{money(h.price_total, h.currency)}</strong><small>for {data.nights} night{data.nights > 1 ? 's' : ''}</small></div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {guide.length > 0 && (
              <>
                <h2 className="results-title">{live.length ? 'More from the travel guide' : `${guide.length} stays recommended by travellers`}</h2>
                <div className="guide-list">
                  {guide.map((h) => (
                    <div key={h.name} className="guide-hotel">
                      <div className="guide-icon"><Icon name="bed" size={22} /></div>
                      <div className="grow">
                        <h3>{h.name}</h3>
                        {h.description && <p>{h.description}</p>}
                        <div className="guide-meta">
                          {h.distance_km != null && <span><Icon name="pin" size={14} /> {h.distance_km} km from centre</span>}
                          {h.lat != null && <a href={`https://www.google.com/maps/search/?api=1&query=${h.lat},${h.lng}`} target="_blank" rel="noreferrer"><Icon name="map" size={14} /> Map</a>}
                          {h.url && <a href={h.url} target="_blank" rel="noreferrer nofollow"><Icon name="external" size={14} /> Website</a>}
                        </div>
                      </div>
                      <div className="guide-price">
                        {h.price_from
                          ? <><small>from</small><strong>{money(h.price_from.amount, h.price_from.currency)}</strong><small title={h.price_text}>guide price</small></>
                          : <small className="muted">Price on request</small>}
                      </div>
                    </div>
                  ))}
                </div>
                {data.guide_source && <p className="source-note">Hotel list and guide prices: <a href={data.guide_source} target="_blank" rel="noreferrer">Wikivoyage</a> (CC BY-SA). Check current rates on the sites above.</p>}
              </>
            )}
            {!guide.length && !live.length && <p className="muted">The travel guide doesn't list hotels for this place. Use the links above.</p>}
            {!data.provider && import.meta.env.DEV && <p className="note"><Icon name="sparkle" size={14} /> Want live room rates here? Add a free LiteAPI sandbox key to <code>server/.env</code> (see <code>server/.env.example</code>).</p>}
          </>
        )}
      </div>
    </>
  );
}

