import credits from '../data/photo-credits.json';
import { bySlug } from '../data/destinations.js';

export default function Credits() {
  return (
    <div className="container section page-top narrow-page">
      <h1>Photo credits</h1>
      <p className="muted">Photos come from Wikimedia Commons under Creative Commons licences. Thank you to the photographers.</p>
      <ul className="credit-list">
        {Object.entries(credits).map(([slug, c]) => (
          <li key={slug}>
            <img src={`/img/${slug}-sm.jpg`} alt="" />
            <div>
              <strong>{bySlug[slug]?.name ?? 'Homepage banner'}</strong>
              <div className="small">
                <a href={c.page} target="_blank" rel="noreferrer">{c.title}</a> by {c.artist}, {c.license}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
