import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { HeroSearch } from '../components/TravelForms.jsx';
import DestinationCard from '../components/DestinationCard.jsx';
import { DESTINATIONS } from '../data/destinations.js';
import { useUser } from '../App.jsx';

const THEMES = ['All', 'Beach', 'Mountains', 'Heritage', 'Spiritual', 'Adventure'];

const FEATURES = [
  { icon: 'rain', title: 'Plans that fix themselves', text: 'Flight delayed? Raining? Too tired? Tap once and the rest of your day is rebuilt around opening hours and travel time.' },
  { icon: 'vote', title: 'Decide together, live', text: 'Everyone votes 👍 or 👎 on places from their own phone. The places the group wants go straight into the plan.' },
  { icon: 'route', title: 'No zig-zagging', text: 'Stops are grouped by neighbourhood into days, so you spend your time seeing things, not sitting in cabs.' },
  { icon: 'wallet', title: 'Split costs, settle fast', text: 'Log who paid in any currency. TripMate works out the fewest payments needed to settle everyone up.' },
  { icon: 'bag', title: 'Smart packing list', text: 'Built from the weather and your plans, with shared items assigned, so you never end up with three power banks.' },
  { icon: 'offline', title: 'Works offline', text: 'Your day plan, places and map links still open with no signal, in the hills or on a flight.' },
];

const STEPS = [
  { n: 1, title: 'Pick a place', text: 'Choose from handpicked destinations or type any city in the world.' },
  { n: 2, title: 'Get a day-by-day plan', text: 'Top places are added and arranged into days by area, with timings.' },
  { n: 3, title: 'Invite your group', text: 'Friends vote, edit and track expenses together in real time.' },
];

export default function Home() {
  const { user } = useUser();
  const [theme, setTheme] = useState('All');
  const india = DESTINATIONS.filter((d) => d.country === 'India' && (theme === 'All' || d.tags.includes(theme))).slice(0, 8);
  const abroad = DESTINATIONS.filter((d) => d.country !== 'India');

  return (
    <>
      <section className="hero" style={{ backgroundImage: 'url(/img/hero.jpg)' }}>
        <div className="hero-shade" />
        <div className="container hero-inner">
          <span className="eyebrow"><Icon name="sparkle" size={14} /> Group trip planner</span>
          <h1>Plan the trip.<br />Not the arguments.</h1>
          <p className="hero-sub">Day-by-day plans you build together, which re-plan themselves when the weather or a delay changes your day.</p>
          <HeroSearch />
          <div className="hero-quick">
            <span>Popular:</span>
            {['goa', 'jaipur', 'manali', 'dubai'].map((s) => {
              const d = DESTINATIONS.find((x) => x.slug === s);
              return <Link key={s} to={`/destinations/${s}`}>{d.name}</Link>;
            })}
          </div>
        </div>
      </section>

      <section className="container section">
        <div className="section-head">
          <div>
            <h2>Trending in India</h2>
            <p className="muted">Handpicked places with ready-made day plans</p>
          </div>
          <div className="pills">
            {THEMES.map((t) => <button key={t} className={`pill ${theme === t ? 'on' : ''}`} onClick={() => setTheme(t)}>{t}</button>)}
          </div>
        </div>
        <div className="card-grid">
          {india.map((d) => <DestinationCard key={d.slug} d={d} />)}
          {india.length === 0 && <p className="muted">No destinations for that theme yet.</p>}
        </div>
      </section>

      <section className="band">
        <div className="container band-inner">
          <div className="band-copy">
            <span className="eyebrow dark"><Icon name="rain" size={14} /> Disruption Mode</span>
            <h2>It's raining. Your plan already knows.</h2>
            <p>Tap <strong>It's raining</strong> and every outdoor stop is swapped for the nearest indoor place your group liked. Running two hours late? Lower-priority stops drop out so the day still fits.</p>
            <Link className="btn btn-primary" to={user ? '/new' : '/login?mode=signup'}>Try it on your next trip <Icon name="arrow" size={18} /></Link>
          </div>
          <div className="band-demo" aria-hidden="true">
            <div className="demo-row out"><span>11:00</span><div><strong>Hawa Mahal</strong><small>outdoor</small></div></div>
            <div className="demo-arrow"><Icon name="rain" size={18} /> re-planning…</div>
            <div className="demo-row in"><span>11:00</span><div><strong>Albert Hall Museum</strong><small>indoor · 1.5 km away</small></div><Icon name="check" size={18} /></div>
            <div className="demo-row in"><span>13:00</span><div><strong>City Palace</strong><small>indoor · kept</small></div><Icon name="check" size={18} /></div>
          </div>
        </div>
      </section>

      <section className="container section">
        <div className="section-head">
          <div>
            <h2>International getaways</h2>
            <p className="muted">Short-haul favourites from India</p>
          </div>
          <Link to="/destinations" className="link-arrow">See all <Icon name="arrow" size={16} /></Link>
        </div>
        <div className="card-grid three">
          {abroad.map((d) => <DestinationCard key={d.slug} d={d} large />)}
        </div>
      </section>

      <section id="how" className="container section">
        <div className="section-head center">
          <div><h2>How it works</h2><p className="muted">From idea to itinerary in under a minute</p></div>
        </div>
        <div className="steps-row">
          {STEPS.map((s) => (
            <div key={s.n} className="step-card">
              <span className="step-n">{s.n}</span>
              <h3>{s.title}</h3>
              <p className="muted">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="features-wrap">
        <div className="container section">
          <div className="section-head center">
            <div><h2>Everything a group trip needs</h2><p className="muted">One app instead of five WhatsApp groups and a spreadsheet</p></div>
          </div>
          <div className="feature-grid">
            {FEATURES.map((f) => (
              <div key={f.title} className="feature">
                <span className="feature-icon"><Icon name={f.icon} size={22} /></span>
                <h3>{f.title}</h3>
                <p className="muted">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="container section">
        <div className="cta" style={{ backgroundImage: 'url(/img/kerala.jpg)' }}>
          <div className="cta-shade" />
          <div className="cta-inner">
            <h2>Your next trip starts here</h2>
            <p>Free to use. Plan as many trips as you like with as many friends as you like.</p>
            <Link className="btn btn-accent btn-lg" to={user ? '/new' : '/login?mode=signup'}>{user ? 'Plan a new trip' : 'Create a free account'}</Link>
          </div>
        </div>
      </section>
    </>
  );
}
