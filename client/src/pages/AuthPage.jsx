import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, setToken } from '../lib/api.js';
import { useUser } from '../App.jsx';
import Icon from '../components/Icon.jsx';

export default function AuthPage() {
  const { user, setUser } = useUser();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const next = params.get('next') && params.get('next').startsWith('/') && params.get('next') !== '/login' ? params.get('next') : '/trips';
  const [mode, setMode] = useState(params.get('mode') === 'signup' ? 'signup' : 'login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = mode === 'signup' ? form : { email: form.email, password: form.password };
      const d = await api(`/auth/${mode}`, { method: 'POST', body });
      setToken(d.token);
      setUser(d.user);
      nav(next, { replace: true });
    } catch (err) {
      setError(err.status === 400 && mode === 'signup' ? 'Please use a valid email and a password of at least 8 characters.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="auth">
      <div className="auth-photo" style={{ backgroundImage: 'url(/img/udaipur.jpg)' }}>
        <div className="hero-shade" />
        <div className="auth-photo-copy">
          <Link to="/" className="logo light"><span className="logo-mark"><Icon name="pin" size={18} strokeWidth={2.2} /></span><span className="logo-word">Trip<b>Mate</b></span></Link>
          <blockquote>"We stopped arguing about the plan the day we started voting on it."</blockquote>
          <ul>
            <li><Icon name="check" size={16} /> Day-by-day plans in seconds</li>
            <li><Icon name="check" size={16} /> Re-plans itself for rain and delays</li>
            <li><Icon name="check" size={16} /> Split costs with your group</li>
          </ul>
        </div>
      </div>
      <div className="auth-form-wrap">
        <form onSubmit={submit} className="auth-form">
          <Link to="/" className="logo auth-mobile-logo"><span className="logo-mark"><Icon name="pin" size={18} strokeWidth={2.2} /></span><span className="logo-word">Trip<b>Mate</b></span></Link>
          <h1>{mode === 'login' ? 'Welcome back' : 'Create your free account'}</h1>
          <p className="muted">{mode === 'login' ? 'Log in to see your trips.' : 'Start planning in under a minute.'}</p>
          <div className="seg">
            <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Log in</button>
            <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>Sign up</button>
          </div>
          {mode === 'signup' && <label className="input-label">Your name<input value={form.name} onChange={set('name')} placeholder="Asha Rao" required autoComplete="name" /></label>}
          <label className="input-label">Email<input type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" required autoComplete="email" /></label>
          <label className="input-label">Password<input type="password" value={form.password} onChange={set('password')} placeholder={mode === 'signup' ? 'At least 8 characters' : ''} minLength={mode === 'signup' ? 8 : undefined} required autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
          <p className="muted small center">By continuing you agree to plan responsibly and pack light.</p>
        </form>
      </div>
    </div>
  );
}
