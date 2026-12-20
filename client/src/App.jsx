import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, logout, resetSocket } from './lib/api.js';
import { SiteHeader, SiteFooter } from './components/SiteChrome.jsx';
import Icon from './components/Icon.jsx';
import Home from './pages/Home.jsx';
import Destinations from './pages/Destinations.jsx';
import Destination from './pages/Destination.jsx';
import Credits from './pages/Credits.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NewTrip from './pages/NewTrip.jsx';
import TripPage from './pages/TripPage.jsx';
import Flights from './pages/Flights.jsx';
import Hotels from './pages/Hotels.jsx';
import Planner from './pages/Planner.jsx';
import Join from './pages/Join.jsx';
import Privacy from './pages/Privacy.jsx';

const UserCtx = createContext(null);
export const useUser = () => useContext(UserCtx);

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getToken()));
  const online = useOnline();
  const nav = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!getToken()) return;
    api('/auth/me').then((d) => setUser(d.user)).catch((e) => {
      if (e.status === 401) logout();
    }).finally(() => setLoading(false));
  }, []);

  const signOut = async () => {
    await logout();
    resetSocket();
    setUser(null);
    nav('/');
  };

  if (loading) return <div className="page-loader"><span className="spinner" /></div>;

  const authed = (el) => (user ? el : <Navigate to={`/login?next=${encodeURIComponent(pathname + window.location.search)}`} replace />);
  const overHero = pathname === '/' || pathname.startsWith('/destinations/');
  const bare = pathname === '/login';

  return (
    <UserCtx.Provider value={{ user, setUser }}>
      <ScrollToTop />
      {!online && <div className="offline-bar"><Icon name="offline" size={16} /> You're offline: showing your last synced trip. Changes are paused.</div>}
      {!bare && <SiteHeader user={user} onSignOut={signOut} transparent={overHero} />}
      <main className={bare ? '' : 'site-main'}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/destinations" element={<Destinations />} />
          <Route path="/destinations/:slug" element={<Destination />} />
          <Route path="/credits" element={<Credits />} />
          <Route path="/flights" element={<Flights />} />
          <Route path="/hotels" element={<Hotels />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/join/:token" element={<Join />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/trips" element={authed(<Dashboard />)} />
          <Route path="/new" element={authed(<NewTrip />)} />
          <Route path="/trips/:tripId" element={authed(<TripPage />)} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
      {!bare && !pathname.startsWith('/trips/') && <SiteFooter />}
    </UserCtx.Provider>
  );
}
