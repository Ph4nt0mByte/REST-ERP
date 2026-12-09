import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Alert, Field } from '../components/ui';

export default function Login() {
  const { login, signup } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // login fields
  const [identifier, setIdentifier] = useState('owner@demo.test');
  const [password, setPassword] = useState('password123');

  // signup fields
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    restaurant_name: '',
  });

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(identifier, password);
      } else {
        await signup({
          full_name: form.full_name,
          email: form.email,
          password: form.password,
          restaurant: { name: form.restaurant_name },
        });
      }
      navigate('/');
    } catch (err) {
      setError(err.friendlyMessage || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={onSubmit}>
        <h2>{mode === 'login' ? 'Welcome back' : 'Create your restaurant'}</h2>
        <div className="sub">
          {mode === 'login'
            ? 'Sign in to manage your restaurant'
            : 'Set up an owner account and your first restaurant'}
        </div>

        <Alert>{error}</Alert>

        {mode === 'login' ? (
          <>
            <Field label="Email or phone">
              <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
            </Field>
            <Field label="Password">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
          </>
        ) : (
          <>
            <Field label="Your name">
              <input
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                required
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                minLength={6}
              />
            </Field>
            <Field label="Restaurant name">
              <input
                value={form.restaurant_name}
                onChange={(e) => setForm({ ...form, restaurant_name: e.target.value })}
                required
              />
            </Field>
          </>
        )}

        <button className="btn primary" style={{ width: '100%' }} disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>

        <div className="switch">
          {mode === 'login' ? (
            <>
              New here?{' '}
              <a onClick={() => { setMode('signup'); setError(null); }}>Create a restaurant</a>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <a onClick={() => { setMode('login'); setError(null); }}>Sign in</a>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
