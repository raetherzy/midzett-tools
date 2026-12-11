import { useEffect, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import { formatDate, formatDuration } from '../format';
import { Button, Card, Field, Icon, Pill, TextInput } from '../components/ui';

export function Settings() {
  const { user, logout, toast, accounts } = useStore();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<{ version: string; uptime: number; users: number; registrationOpen: boolean } | null>(null);

  useEffect(() => {
    void api.health().then(setHealth).catch(() => undefined);
  }, []);

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword !== confirm) {
      toast('New passwords do not match', 'error');
      return;
    }
    if (newPassword.length < 8) {
      toast('New password must be at least 8 characters', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
      toast('Password updated', 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="page-sub">Instance, operator account and session</p>
        </div>
      </header>

      <div className="dash-grid">
        <Card title="Operator" subtitle="Your dashboard identity" icon="users">
          <div className="profile-block">
            <span className="avatar large">{(user?.username ?? '?').slice(0, 2).toUpperCase()}</span>
            <div>
              <strong>{user?.username ?? 'unknown'}</strong>
              <span className="muted small">
                member since {user ? formatDate(user.createdAt) : '—'} · {accounts.length} account
                {accounts.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
          <div className="kv-grid">
            <div>
              <span>Instance</span>
              <strong>Midzett Tools {health?.version ?? ''}</strong>
            </div>
            <div>
              <span>Uptime</span>
              <strong className="mono">{health ? formatDuration(health.uptime * 1000) : '—'}</strong>
            </div>
            <div>
              <span>Operators</span>
              <strong className="mono">{health?.users ?? '—'}</strong>
            </div>
            <div>
              <span>Registration</span>
              <strong>{health?.registrationOpen ? 'Open' : 'Closed'}</strong>
            </div>
          </div>
          <Button variant="ghost" icon="logout" onClick={() => void logout()}>
            Sign out
          </Button>
        </Card>

        <Card title="Change password" subtitle="Applied immediately, session is re-issued" icon="key">
          <form className="stack-sm" onSubmit={changePassword}>
            <Field label="Current password">
              <TextInput
                value={currentPassword}
                onChange={setCurrentPassword}
                type="password"
                autoComplete="current-password"
              />
            </Field>
            <div className="grid-2">
              <Field label="New password" hint="Minimum 8 characters">
                <TextInput
                  value={newPassword}
                  onChange={setNewPassword}
                  type="password"
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirm new password">
                <TextInput
                  value={confirm}
                  onChange={setConfirm}
                  type="password"
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <Button type="submit" variant="primary" icon="check" loading={busy}>
              Update password
            </Button>
          </form>
        </Card>

        <Card title="Runtime" subtitle="Everything runs in this Node process" icon="activity">
          <ul className="feature-list">
            <li>
              <Icon name="bolt" size={16} />
              <div>
                <strong>Server-side runner</strong>
                <span>Each account owns its own Discord session, scheduler and queue — no browser needs to stay open.</span>
              </div>
            </li>
            <li>
              <Icon name="shield" size={16} />
              <div>
                <strong>Token vault</strong>
                <span>AES-256-GCM with a master key generated into <code>data/master.key</code> on first boot.</span>
              </div>
            </li>
            <li>
              <Icon name="chart" size={16} />
              <div>
                <strong>Snapshots &amp; logs</strong>
                <span>Cash and gambling history every minute, log retention configurable per instance.</span>
              </div>
            </li>
          </ul>
        </Card>

        <Card title="Instance flags" subtitle="Set through environment variables" icon="settings">
          <div className="flag-table">
            <div>
              <code>PORT</code>
              <span>HTTP port (default 8787)</span>
            </div>
            <div>
              <code>HOST</code>
              <span>Bind address (default 0.0.0.0)</span>
            </div>
            <div>
              <code>ALLOW_REGISTER</code>
              <span>false disables new sign-ups</span>
            </div>
            <div>
              <code>MASTER_KEY</code>
              <span>Override the auto-generated token key</span>
            </div>
            <div>
              <code>JWT_SECRET</code>
              <span>Override the session signing key</span>
            </div>
            <div>
              <code>SESSION_DAYS</code>
              <span>Session cookie lifetime</span>
            </div>
            <div>
              <code>LOG_RETENTION_DAYS</code>
              <span>Log pruning horizon</span>
            </div>
            <div>
              <code>SNAPSHOT_RETENTION_DAYS</code>
              <span>Chart history horizon</span>
            </div>
          </div>
          <p className="hint-line">
            Put them in <code>.env</code> at the repository root, then restart the server.
          </p>
        </Card>
      </div>

      <Card title="About" subtitle="Midzett Tools · self-hosted OwO automation" icon="sparkle">
        <p className="about-text">
          A single dashboard for running OwO bots on multiple accounts: hunt, battle and quest loops, daily and prayer
          upkeep, auto-open, gem usage, plus a gambling engine with flat, martingale, d'Alembert, Fibonacci and
          percentage staking. Blackjack follows a hit/stand basic-strategy table and answers through reactions.
        </p>
        <div className="pill-row">
          <Pill tone="accent">Node 24</Pill>
          <Pill tone="accent">React 18</Pill>
          <Pill tone="accent">discord.js-selfbot-v13</Pill>
          <Pill tone="accent">SQLite WAL</Pill>
          <Pill tone="accent">WebSocket live feed</Pill>
        </div>
      </Card>
    </div>
  );
}
