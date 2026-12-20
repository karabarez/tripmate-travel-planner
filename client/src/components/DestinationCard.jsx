import { Link } from 'react-router-dom';
import Icon from './Icon.jsx';
import { img, inr } from '../data/destinations.js';

export default function DestinationCard({ d, large }) {
  return (
    <Link to={`/destinations/${d.slug}`} className={`dest-card ${large ? 'large' : ''}`}>
      <div className="dest-photo">
        <img src={img(d.slug, large ? 'lg' : 'sm')} alt={d.name} loading="lazy" />
        <span className="dest-tag">{d.tags[0]}</span>
      </div>
      <div className="dest-body">
        <div className="dest-title">
          <h3>{d.name}</h3>
          <span className="muted">{d.country === 'India' ? d.region : d.country}</span>
        </div>
        <p>{d.tagline}</p>
        <div className="dest-meta">
          <span><Icon name="clock" size={14} /> {d.days} days</span>
          <span><Icon name="sun" size={14} /> {d.bestTime}</span>
        </div>
        <div className="dest-price">from <strong>{inr(d.budget[0])}</strong><small>/person/day approx.</small></div>
      </div>
    </Link>
  );
}
