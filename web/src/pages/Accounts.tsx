import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import type { AccountView } from '../types';
import { compact, cx, formatDuration, formatNumber, initials, timeAgo } from '../format';
import { Button, Card, Empty, Field, Icon, Modal, Pill, Spinner, TextInput, Toggle } from '../components/ui';

const STATUS_TONE: Record<string, 'success' | 'warn' | 'danger' | 'neutral' | 'accent' | 'info'> = {
  online: 'success',
  connecting: 'info',
  paused: 'warn',
  captcha: 'danger',
  error: 'danger',
  stopped: 'neutral',
};

const STATUS_LABEL: Record<string, string> = {
  online: 'Online',
  connecting: 'Connecting',
  paused: 'Paused',
  captcha: 'Captcha',
  error: 'Error',
  stopped: 'Stopped',
};

interface FormState {
  id?: string;
  name: string;
  token: string;
  channelId: string;
  guildId: string;
  skipVerify: boolean;
  start: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  token: '',
  channelId: '',
  guildId: '',
  skipVerify: false,
  start: true,
};

export function Accounts({ onOpenAccount }: { onOpenAccount: (id: string) => void }) {
  const { accounts, selected, select, refreshAccounts, applyAccount, removeAccount, toast, loadingAccounts } = useStore();
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AccountView | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setVerifyResult(null);
  };

  const openEdit = (account: AccountView) => {
    setForm({
      id: account.id,
      name: account.name,
      token: '',
      channelId: account.channelId,
      guildId: account.guildId ?? '',
      skipVerify: true,
      start: false,
    });
    setVerifyResult(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setVerifyResult(null);
    try {
      if (form.id) {
        const payload: Record<string, string> = {
          name: form.name.trim(),
          channelId: form.channelId.trim(),
          guildId: form.guildId.trim(),
        };
        if (form.token.trim()) payload.token = form.token.trim();
        const result = await api.updateAccount(form.id, payload);
        applyAccount(result.account);
        toast('Account updated', 'success');
      } else {
        const result = await api.createAccount({
          name: form.name.trim(),
          token: form.token.trim(),
          channelId: form.channelId.trim(),
          guildId: form.guildId.trim() || undefined,
          skipVerify: form.skipVerify,
          start: form.start,
        });
        await refreshAccounts();
        select(result.account.id);
        toast(
          result.account.running || form.start
            ? 'Account created — runner connecting'
            : 'Account created',
          'success',
        );
      }
      setForm(null);
    } catch (error: any) {
      setVerifyResult(String(error?.message ?? error));
      toast(String(error?.message ?? error), 'error');
    } finally {
      setBusy(false);
    }
  };

  const runControl = async (account: AccountView, action: 'start' | 'stop' | 'restart') => {
    setActionBusy(`${account.id}:${action}`);
    try {
      const result = await api.control(account.id, action);
      applyAccount(result.account);
      toast(`${account.name}: ${action} sent`, 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setActionBusy(null);
    }
  };

  const verify = async (id: string, token?: string) => {
    setBusy(true);
    try {
      const result = await api.verifyAccount(id, token);
      setVerifyResult(`Token valid — @${result.user.username} (${result.user.id})`);
      toast(`Token valid for @${result.user.username}`, 'success');
    } catch (error: any) {
      setVerifyResult(String(error?.message ?? error));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await api.deleteAccount(pendingDelete.id);
      removeAccount(pendingDelete.id);
      await refreshAccounts();
      setPendingDelete(null);
      toast('Account deleted', 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Accounts</h1>
          <p className="page-sub">
            {accounts.length} connected · tokens are encrypted with AES-256-GCM at rest
          </p>
        </div>
        <div className="head-actions">
          <Button variant="primary" icon="plus" onClick={openCreate}>
            Add account
          </Button>
        </div>
      </header>

      {loadingAccounts ? (
        <Spinner label="Loading accounts…" />
      ) : accounts.length ? (
        <div className="account-grid">
          {accounts.map((account) => (
            <article
              key={account.id}
              className={cx('account-card', selected?.id === account.id && 'selected')}
            >
              <header className="account-head">
                <span className="avatar">{initials(account.name)}</span>
                <div className="account-title">
                  <button
                    className="account-name"
                    onClick={() => {
                      select(account.id);
                      onOpenAccount(account.id);
                    }}
                  >
                    {account.name}
                  </button>
                  <span className="account-channel mono">{account.channelId}</span>
                </div>
                <Pill tone={STATUS_TONE[account.status] ?? 'neutral'} dot>
                  {STATUS_LABEL[account.status] ?? account.status}
                </Pill>
              </header>

              <div className="account-body">
                <div className="account-metrics">
                  <div>
                    <span>Cash</span>
                    <strong className="mono">{compact(account.stats.cash)}</strong>
                  </div>
                  <div>
                    <span>Hunts</span>
                    <strong className="mono">{formatNumber(account.stats.hunts)}</strong>
                  </div>
                  <div>
                    <span>Battles</span>
                    <strong className="mono">{formatNumber(account.stats.battles)}</strong>
                  </div>
                  <div>
                    <span>Net</span>
                    <strong className={cx('mono', account.stats.gambling.net >= 0 ? 'text-up' : 'text-down')}>
                      {compact(account.stats.gambling.net)}
                    </strong>
                  </div>
                </div>

                <div className="account-meta">
                  <span className="muted small">
                    {account.running ? `up ${formatDuration(account.uptimeMs)}` : `added ${timeAgo(account.createdAt)}`}
                  </span>
                  <div className="account-flags">
                    {account.config.hunt ? <Pill tone="neutral">hunt</Pill> : null}
                    {account.config.battle ? <Pill tone="neutral">battle</Pill> : null}
                    {account.config.gambling ? <Pill tone="neutral">gamble</Pill> : null}
                    {account.config.autoStart ? <Pill tone="accent">auto</Pill> : null}
                  </div>
                </div>

                {account.captcha ? (
                  <div className="account-captcha">
                    <Icon name="shield" size={15} />
                    <span>Captcha pending</span>
                    <button
                      className="link-btn"
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent('midzett:captcha', { detail: account.id }))
                      }
                    >
                      Solve now
                    </button>
                  </div>
                ) : null}
              </div>

              <footer className="account-foot">
                {account.running ? (
                  <Button
                    size="sm"
                    icon="stop"
                    variant="ghost"
                    loading={actionBusy === `${account.id}:stop`}
                    onClick={() => void runControl(account, 'stop')}
                  >
                    Stop
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    icon="play"
                    variant="soft"
                    loading={actionBusy === `${account.id}:start`}
                    onClick={() => void runControl(account, 'start')}
                  >
                    Start
                  </Button>
                )}
                <Button
                  size="sm"
                  icon="refresh"
                  variant="ghost"
                  loading={actionBusy === `${account.id}:restart`}
                  onClick={() => void runControl(account, 'restart')}
                >
                  Restart
                </Button>
                <span className="spacer" />
                <button className="icon-btn" aria-label="Edit account" onClick={() => openEdit(account)}>
                  <Icon name="sliders" size={16} />
                </button>
                <button
                  className="icon-btn danger"
                  aria-label="Delete account"
                  onClick={() => setPendingDelete(account)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <Card>
          <Empty
            icon="users"
            title="No accounts yet"
            hint="Paste a Discord user token, the target channel ID, and Midzett will keep the account running server-side."
            action={
              <Button variant="primary" icon="plus" onClick={openCreate}>
                Add your first account
              </Button>
            }
          />
        </Card>
      )}

      <Card title="How to get the token and channel ID" icon="key" className="help-card">
        <ol className="help-steps">
          <li>
            In Discord, enable <strong>Developer Mode</strong> (Settings → Advanced) so you can copy IDs.
          </li>
          <li>
            Right-click the channel where OwO should receive commands → <strong>Copy Channel ID</strong>.
          </li>
          <li>
            Get the account token from the browser DevTools (<code>localStorage</code> → <code>token</code>) or your
            client's token storage. Treat it like a password.
          </li>
          <li>
            The account must be a member of the server and able to send messages in that channel. For blackjack it also
            needs <strong>Add Reactions</strong>.
          </li>
          <li>
            Enable <strong>Message Content</strong> notifications for the channel — the runner reads OwO replies to update
            stats and detect captchas.
          </li>
        </ol>
      </Card>

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? 'Edit account' : 'Add account'}
        subtitle={
          form?.id
            ? 'Leave the token empty to keep the current one.'
            : 'The token is verified with Discord and encrypted before it is stored.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon="check"
              loading={busy}
              onClick={() =>
                document.getElementById('account-form')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
              }
            >
              {form?.id ? 'Save account' : 'Add account'}
            </Button>
          </>
        }
      >
        {form ? (
          <form id="account-form" className="stack-sm" onSubmit={submit}>
            <Field label="Account name" hint="Only used inside Midzett Tools">
              <TextInput
                value={form.name}
                onChange={(value) => setForm({ ...form, name: value })}
                placeholder="Main account"
              />
            </Field>

            <Field
              label={form.id ? 'Replace token (optional)' : 'Discord token'}
              hint="Never shared, encrypted at rest"
            >
              <TextInput
                value={form.token}
                onChange={(value) => setForm({ ...form, token: value })}
                placeholder={form.id ? '••••••••••••' : 'MTA… or your user token'}
                type="password"
                autoComplete="off"
              />
            </Field>

            <div className="grid-2">
              <Field label="Channel ID" hint="Where commands are sent">
                <TextInput
                  value={form.channelId}
                  onChange={(value) => setForm({ ...form, channelId: value })}
                  placeholder="123456789012345678"
                  mono
                />
              </Field>
              <Field label="Server ID (optional)">
                <TextInput
                  value={form.guildId}
                  onChange={(value) => setForm({ ...form, guildId: value })}
                  placeholder="123456789012345678"
                  mono
                />
              </Field>
            </div>

            {!form.id ? (
              <div className="toggle-stack">
                <Toggle
                  checked={form.skipVerify}
                  onChange={(value) => setForm({ ...form, skipVerify: value })}
                  label="Skip token verification"
                  description="For when Discord's API is unreachable; the login will still be attempted"
                />
                <Toggle
                  checked={form.start}
                  onChange={(value) => setForm({ ...form, start: value })}
                  label="Start runner immediately"
                  description="Connects to Discord as soon as the account is created"
                />
              </div>
            ) : null}

            {form.id ? (
              <Button
                type="button"
                variant="ghost"
                icon="shield"
                loading={busy}
                onClick={() => form.id && void verify(form.id, form.token.trim() || undefined)}
              >
                {form.token.trim() ? 'Test replacement token' : 'Test stored token'}
              </Button>
            ) : null}

            {verifyResult ? (
              <p className={cx('form-note', verifyResult.startsWith('Token valid') && 'success')}>{verifyResult}</p>
            ) : null}
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title="Delete account"
        subtitle="The runner stops, stats and logs for this account are removed."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" icon="trash" loading={busy} onClick={() => void confirmDelete()}>
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="confirm-text">
          Delete <strong>{pendingDelete?.name}</strong>? This cannot be undone — the Discord account itself is not
          affected.
        </p>
      </Modal>
    </div>
  );
}
