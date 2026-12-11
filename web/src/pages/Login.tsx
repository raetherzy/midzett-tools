import { useEffect, useState } from 'react';
import { api } from '../api';
import type { User } from '../types';
import { Button, Field, Icon, TextInput } from '../components/ui';

export function Login({ onAuth }: { onAuth: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registrationOpen, setRegistrationOpen] = useState(true);
  const [freshInstall, setFreshInstall] = useState(false);

  useEffect(() => {
    let alive = true;
    void api
      .health()
      .then((health) => {
        if (!alive) return;
        setRegistrationOpen(health.registrationOpen);
        if (health.users === 0) {
          setFreshInstall(true);
          setMode('register');
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (password !== confirm) {
        setError('Passwords do not match');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters');
        return;
      }
    }

    setBusy(true);
    try {
      const result =
        mode === 'login'
          ? await api.login(username.trim(), password)
          : await api.register(username.trim(), password);
      onAuth(result.user);
    } catch (err: any) {
      setError(String(err?.message ?? err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-visual">
        <div className="auth-grid" />
        <div className="auth-glow one" />
        <div className="auth-glow two" />

        <div className="auth-brand">
          <span className="logo-mark">
            <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
              <path
                d="M7 24V8l9 8 9-8v16"
                fill="none"
                stroke="url(#brandGrad)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <defs>
                <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#a78bfa" />
                  <stop offset="1" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
            </svg>
          </span>
          <span>
            <strong>Midzett</strong>
            <small>Tools</small>
          </span>
        </div>

        <div className="auth-copy">
          <p className="eyebrow">OwO automation control room</p>
          <h1>
            One panel for every
            <br />
            <em>hunt, battle and bet.</em>
          </h1>
          <p className="lede">
            Run multiple Discord accounts from a single server, tune every cooldown, and watch cash,
            win rates and gambling ladders move in real time.
          </p>

          <ul className="auth-points">
            <li>
              <Icon name="bolt" size={16} />
              <span>Hunt, battle and quest loops with human-like pacing</span>
            </li>
            <li>
              <Icon name="dice" size={16} />
              <span>Coinflip, slots and blackjack with five staking strategies</span>
            </li>
            <li>
              <Icon name="shield" size={16} />
              <span>Captcha guard, cooldown throttling and error circuit breaker</span>
            </li>
          </ul>
        </div>

        <div className="auth-status-strip">
          <span className="status-dot live" /> Server-side runner · 24/7 uptime · AES-256 token vault
        </div>
      </div>

      <div className="auth-panel">
        <form className="auth-card" onSubmit={submit}>
          <header>
            <h2>{mode === 'login' ? 'Sign in' : 'Create operator account'}</h2>
            <p>
              {freshInstall
                ? 'No account exists yet — the first user becomes the operator of this instance.'
                : mode === 'login'
                  ? 'Use the credentials you registered on this instance.'
                  : 'Registration is open on this instance.'}
            </p>
          </header>

          <div className="auth-tabs">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              disabled={!registrationOpen && !freshInstall}
            >
              Register
            </button>
          </div>

          <Field label="Username">
            <TextInput
              value={username}
              onChange={setUsername}
              placeholder="operator"
              autoComplete="username"
            />
          </Field>

          <Field label="Password" hint={mode === 'register' ? 'Minimum 8 characters' : undefined}>
            <TextInput
              value={password}
              onChange={setPassword}
              type="password"
              placeholder="••••••••"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </Field>

          {mode === 'register' ? (
            <Field label="Confirm password">
              <TextInput
                value={confirm}
                onChange={setConfirm}
                type="password"
                placeholder="••••••••"
                autoComplete="new-password"
              />
            </Field>
          ) : null}

          {error ? (
            <div className="auth-error">
              <Icon name="alert" size={15} />
              <span>{error}</span>
            </div>
          ) : null}

          <Button type="submit" variant="primary" size="lg" loading={busy} className="auth-submit">
            {mode === 'login' ? 'Enter dashboard' : 'Create account'}
          </Button>

          {!registrationOpen && !freshInstall && mode === 'login' ? (
            <p className="auth-footnote">
              Registration is disabled on this instance. Set <code>ALLOW_REGISTER=true</code> to enable it.
            </p>
          ) : null}
        </form>

        <p className="auth-legal">
          Self-hosted instance · Discord tokens encrypted at rest · No telemetry
        </p>
      </div>
    </div>
  );
}
