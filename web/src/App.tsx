import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { useStore, StoreProvider } from './store';
import type { AccountView, User } from './types';
import { cx, formatNumber, initials } from './format';
import { Button, Icon, Modal, Pill, TextInput } from './components/ui';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Automation } from './pages/Automation';
import { Gambling } from './pages/Gambling';
import { Accounts } from './pages/Accounts';
import { Logs } from './pages/Logs';
import { Settings } from './pages/Settings';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'automation', label: 'Automation', icon: 'sliders' },
  { id: 'gambling', label: 'Gambling', icon: 'dice' },
  { id: 'accounts', label: 'Accounts', icon: 'users' },
  { id: 'logs', label: 'Logs', icon: 'terminal' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

function readHash(): string {
  const value = window.location.hash.replace('#', '');
  return NAV.some((item) => item.id === value) ? value : 'dashboard';
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState(readHash());

  useEffect(() => {
    void api
      .me()
      .then((result) => setUser(result.user))
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    const handler = () => setPage(readHash());
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  const navigate = (next: string) => {
    setPage(next);
    window.location.hash = next;
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <span className="boot-logo">M</span>
        <span className="spinner large" />
        <p>Starting Midzett Tools…</p>
      </div>
    );
  }

  if (!user) {
    return <Login onAuth={setUser} />;
  }

  return (
    <StoreProvider initialUser={user}>
      <Shell page={page} navigate={navigate} />
    </StoreProvider>
  );
}

function Shell({ page, navigate }: { page: string; navigate: (page: string) => void }) {
  const { user, accounts, selected, select, connection, logout, toasts, dismissToast } = useStore();
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const pendingCaptchas = accounts.filter((account) => account.captcha).length;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="side-brand">
          <span className="logo-mark small">
            <svg viewBox="0 0 32 32" width="20" height="20" aria-hidden="true">
              <path
                d="M7 24V8l9 8 9-8v16"
                fill="none"
                stroke="url(#sideGrad)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <defs>
                <linearGradient id="sideGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#a78bfa" />
                  <stop offset="1" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
            </svg>
          </span>
          <span className="side-brand-text">
            <strong>Midzett</strong>
            <small>Tools</small>
          </span>
        </div>

        <nav className="side-nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              className={cx('side-link', page === item.id && 'active')}
              onClick={() => navigate(item.id)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === 'accounts' && pendingCaptchas ? (
                <span className="side-badge">{pendingCaptchas}</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="side-foot">
          <div className="conn">
            <span className={cx('status-dot', connection === 'online' ? 'live' : connection === 'connecting' ? 'wait' : 'dead')} />
            <span>{connection === 'online' ? 'Live feed' : connection === 'connecting' ? 'Connecting' : 'Offline'}</span>
          </div>
          <div className="side-user">
            <span className="avatar tiny">{initials(user?.username ?? '?')}</span>
            <span className="side-user-name">{user?.username}</span>
            <button className="icon-btn" aria-label="Sign out" onClick={() => void logout()}>
              <Icon name="logout" size={16} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            {accounts.length ? (
              <div className="account-switcher">
                <span className="switcher-avatar avatar tiny">
                  {selected ? initials(selected.name) : '—'}
                </span>
                <select
                  value={selected?.id ?? ''}
                  onChange={(event) => select(event.target.value)}
                  aria-label="Active account"
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevronDown" size={15} />
              </div>
            ) : (
              <span className="muted">No accounts</span>
            )}
            {selected ? (
              <div className="topbar-meta">
                <Pill tone={selected.running ? 'success' : 'neutral'} dot>
                  {selected.status}
                </Pill>
                <span className="muted small">
                  {formatNumber(selected.stats.cash)} cowoncy
                </span>
              </div>
            ) : null}
          </div>

          <div className="topbar-right">
            {pendingCaptchas ? (
              <button
                className="captcha-chip"
                onClick={() => {
                  const target = accounts.find((account) => account.captcha);
                  if (target) window.dispatchEvent(new CustomEvent('midzett:captcha', { detail: target.id }));
                }}
              >
                <Icon name="shield" size={14} />
                {pendingCaptchas} captcha{pendingCaptchas > 1 ? 's' : ''}
              </button>
            ) : null}
            <span className="clock mono">
              {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          </div>
        </header>

        <main className="content">
          {page === 'dashboard' ? <Dashboard onNavigate={navigate} /> : null}
          {page === 'automation' ? <Automation /> : null}
          {page === 'gambling' ? <Gambling /> : null}
          {page === 'accounts' ? (
            <Accounts
              onOpenAccount={(id) => {
                select(id);
                navigate('dashboard');
              }}
            />
          ) : null}
          {page === 'logs' ? <Logs /> : null}
          {page === 'settings' ? <Settings /> : null}
        </main>
      </div>

      <CaptchaCenter />
      <Toasts
        toasts={toasts}
        onDismiss={dismissToast}
      />
    </div>
  );
}

function CaptchaCenter() {
  const { accounts, toast } = useStore();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);

  const pending = useMemo(() => accounts.filter((account) => account.captcha), [accounts]);

  useEffect(() => {
    if (!pending.length) {
      if (activeId) setActiveId(null);
      return;
    }
    if (!activeId || !pending.some((account) => account.id === activeId)) {
      setActiveId(pending[0].id);
    }
  }, [pending, activeId]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail) setActiveId(detail);
    };
    window.addEventListener('midzett:captcha', handler);
    return () => window.removeEventListener('midzett:captcha', handler);
  }, []);

  useEffect(() => {
    setAnswer('');
  }, [activeId]);

  const account: AccountView | undefined = pending.find((item) => item.id === activeId) ?? pending[0];
  const captcha = account?.captcha ?? null;

  const solve = async (withAnswer: boolean) => {
    if (!account) return;
    setBusy(true);
    try {
      await api.solveCaptcha(account.id, withAnswer ? answer.trim() || undefined : undefined);
      toast(withAnswer && answer.trim() ? 'Captcha answer sent' : 'Captcha marked as solved', 'success');
      setAnswer('');
      setActiveId(null);
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(captcha && account)}
      onClose={() => setActiveId(null)}
      title="Captcha requires you"
      subtitle={account ? `${account.name} is paused until this is solved` : undefined}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={() => setActiveId(null)}>
            Later
          </Button>
          <Button variant="ghost" icon="check" loading={busy} onClick={() => void solve(false)}>
            Mark solved
          </Button>
          <Button
            variant="primary"
            icon="play"
            loading={busy}
            disabled={!answer.trim()}
            onClick={() => void solve(true)}
          >
            Send answer
          </Button>
        </>
      }
    >
      {captcha ? (
        <div className="captcha-body">
          <div className="captcha-prompt">{captcha.prompt}</div>
          {captcha.imageUrl ? (
            <a href={captcha.imageUrl} target="_blank" rel="noreferrer" className="captcha-image">
              <img src={captcha.imageUrl} alt="Captcha challenge" />
            </a>
          ) : null}
          <div className="captcha-links">
            {captcha.url ? (
              <a href={captcha.url} target="_blank" rel="noreferrer" className="link-btn">
                <Icon name="external" size={14} /> Open verification page
              </a>
            ) : null}
            <a
              href={`https://discord.com/channels/@me/${captcha.channelId}`}
              target="_blank"
              rel="noreferrer"
              className="link-btn"
            >
              <Icon name="external" size={14} /> Open channel message
            </a>
          </div>
          <p className="hint-line">
            Solve the challenge in Discord, then either paste the answer below so Midzett types it for you, or press
            “Mark solved” to resume the queue.
          </p>
          <TextInput value={answer} onChange={setAnswer} placeholder="Captcha answer" mono />
        </div>
      ) : null}
    </Modal>
  );
}

function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Array<{ id: number; message: string; tone: 'info' | 'success' | 'error' }>;
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div key={toast.id} className={cx('toast', `toast-${toast.tone}`)} onClick={() => onDismiss(toast.id)}>
          <span className="toast-dot" />
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
