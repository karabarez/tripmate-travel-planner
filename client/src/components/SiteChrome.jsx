import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { DESTINATIONS } from '../data/destinations.js';

export function SiteHeader({ user, onSignOut, transparent }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const close = () => setOpen(false);
  return (
    <header className={`site-header ${transparent ? 'transparent' : ''}`}>
      <div className="container header-inner">
        <Link to="/" className="logo" onClick={close}>
          <span className="logo-mark"><Icon name="pin" size={18} strokeWidth={2.2} /></span>
          <span className="logo-word">Trip<b>Mate</b></span>
        </Link>
        <nav className={`main-nav ${open ? 'open' : ''}`}>
          <NavLink to="/planner" onClick={close}>Trip planner</NavLink>
          <NavLink to="/flights" onClick={close}>Flights</NavLink>
          <NavLink to="/hotels" onClick={close}>Hotels</NavLink>
          <NavLink to="/destinations" onClick={close}>Destinations</NavLink>
          <a href="/#how" onClick={close}>How it works</a>
          {user && <NavLink to="/trips" onClick={close}>My trips</NavLink>}
          <div className="nav-actions">
            {user ? (
              <>
                <Link className="btn btn-primary btn-sm" to="/new" onClick={close}><Icon name="plus" size={16} /> Plan a trip</Link>
                <span className="avatar" title={user.name}>{user.name.slice(0, 1).toUpperCase()}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => { close(); onSignOut(); }} title="Sign out"><Icon name="logout" size={18} /></button>
              </>
            ) : (
              <>
                <Link className="btn btn-ghost btn-sm" to={`/login?next=${encodeURIComponent(pathname)}`} onClick={close}>Log in</Link>
                <Link className="btn btn-primary btn-sm" to="/login?mode=signup" onClick={close}>Sign up free</Link>
              </>
            )}
          </div>
        </nav>
        <button className="menu-btn" onClick={() => setOpen(!open)} aria-label="Menu"><Icon name={open ? 'close' : 'menu'} /></button>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <div className="logo light"><span className="logo-mark"><Icon name="pin" size={18} strokeWidth={2.2} /></span><span className="logo-word">Trip<b>Mate</b></span></div>
          <p>Plan trips together. When the day changes, your plan changes with it.</p>
        </div>
        <div>
          <h4>Popular in India</h4>
          {DESTINATIONS.filter((d) => d.country === 'India').slice(0, 5).map((d) => <Link key={d.slug} to={`/destinations/${d.slug}`}>{d.name}</Link>)}
        </div>
        <div>
          <h4>Abroad</h4>
          {DESTINATIONS.filter((d) => d.country !== 'India').map((d) => <Link key={d.slug} to={`/destinations/${d.slug}`}>{d.name}</Link>)}
        </div>
        <div>
          <h4>TripMate</h4>
          <a href="/#how">How it works</a>
          <a href="/#features">Features</a>
          <Link to="/credits">Photo credits</Link>
          <Link to="/privacy">Privacy & your data</Link>
        </div>
      </div>
      <div className="container footer-bottom">© {new Date().getFullYear()} TripMate · A student portfolio project</div>
    </footer>
  );
}
