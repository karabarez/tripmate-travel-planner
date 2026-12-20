import { useState } from 'react';
import DestinationCard from '../components/DestinationCard.jsx';
import Icon from '../components/Icon.jsx';
import { DESTINATIONS } from '../data/destinations.js';

const FILTERS = ['All', 'India', 'International', 'Beach', 'Mountains', 'Heritage', 'Spiritual', 'Adventure', 'Food'];

export default function Destinations() {
  const [f, setF] = useState('All');
  const [q, setQ] = useState('');
  const list = DESTINATIONS.filter((d) => {
    const byFilter = f === 'All' || (f === 'India' ? d.country === 'India' : d.tags.includes(f));
    const byText = !q || `${d.name} ${d.region} ${d.country}`.toLowerCase().includes(q.toLowerCase());
    return byFilter && byText;
  });
  return (
    <div className="container section page-top">
      <div className="section-head">
        <div>
          <h1>Explore destinations</h1>
          <p className="muted">{DESTINATIONS.length} places with ready-made day plans. Or plan any city from the search.</p>
        </div>
        <label className="search-inline">
          <Icon name="search" size={18} />
          <input placeholder="Search destinations" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="pills wrap">
        {FILTERS.map((x) => <button key={x} className={`pill ${f === x ? 'on' : ''}`} onClick={() => setF(x)}>{x}</button>)}
      </div>
      <div className="card-grid">
        {list.map((d) => <DestinationCard key={d.slug} d={d} />)}
      </div>
      {list.length === 0 && <p className="muted empty">Nothing matches that. Try another filter.</p>}
    </div>
  );
}
