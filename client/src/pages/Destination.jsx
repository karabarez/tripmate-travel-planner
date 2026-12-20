import { Link, Navigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import SearchBox from '../components/SearchBox.jsx';
import DestinationCard from '../components/DestinationCard.jsx';
import { DESTINATIONS, bySlug, img, inr } from '../data/destinations.js';

export default function Destination() {
  const { slug } = useParams();
  const d = bySlug[slug];
  if (!d) return <Navigate to="/destinations" replace />;
  const similar = DESTINATIONS.filter((x) => x.slug !== d.slug && x.tags.some((t) => d.tags.includes(t))).slice(0, 3);
  const indoor = d.places.filter((p) => p.indoor).length;

  return (
    <>
      <section className="dest-hero" style={{ backgroundImage: `url(${img(d.slug)})` }}>
        <div className="hero-shade" />
        <div className="container dest-hero-inner">
          <nav className="crumbs"><Link to="/">Home</Link> / <Link to="/destinations">Destinations</Link> / {d.name}</nav>
          <h1>{d.name}</h1>
          <p className="hero-sub">{d.tagline}</p>
          <div className="chips">
            <span><Icon name="pin" size={15} /> {d.region}, {d.country}</span>
            <span><Icon name="clock" size={15} /> Ideal: {d.days} days</span>
            <span><Icon name="sun" size={15} /> Best: {d.bestTime}</span>
          </div>
        </div>
      </section>

      <div className="container dest-layout">
        <div className="dest-main">
          <section className="panel">
            <h2>About {d.name}</h2>
            <p className="lead">{d.about}</p>
            <div className="facts">
              <div><small>Ideal length</small><strong>{d.days} days</strong></div>
              <div><small>Best time</small><strong>{d.bestTime}</strong></div>
              <div><small>Daily budget (approx.)</small><strong>{inr(d.budget[0])} to {inr(d.budget[1])}</strong></div>
              <div><small>Rain-proof stops</small><strong>{indoor} of {d.places.length}</strong></div>
            </div>
          </section>

          <section className="panel">
            <div className="row-between">
              <h2>Top places</h2>
              <span className="muted small">Added to your plan automatically</span>
            </div>
            <ol className="place-list">
              {d.places.map((p, i) => (
                <li key={p.name}>
                  <span className="place-n">{i + 1}</span>
                  <div className="grow">
                    <strong>{p.name}</strong>
                    <div className="muted small">
                      about {p.duration_min >= 60 ? `${Math.round(p.duration_min / 6) / 10} hr` : `${p.duration_min} min`}
                      {p.indoor && <span className="tag-indoor"><Icon name="indoor" size={12} /> indoor</span>}
                    </div>
                  </div>
                  <a className="map-link" href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noreferrer"><Icon name="map" size={16} /> Map</a>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="dest-aside">
          <div className="panel sticky">
            <h3>Plan your {d.name} trip</h3>
            <p className="muted small">We'll arrange these places into a {d.days}-day plan by area, with timings. Edit anything after.</p>
            <SearchBox initialSlug={d.slug} />
          </div>
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="container section">
          <div className="section-head"><h2>You might also like</h2></div>
          <div className="card-grid three">{similar.map((x) => <DestinationCard key={x.slug} d={x} />)}</div>
        </section>
      )}
    </>
  );
}
