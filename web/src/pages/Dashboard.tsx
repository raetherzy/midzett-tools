import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import type { Snapshot } from '../types';
import { compact, cx, formatClock, formatDuration, formatNumber, percent, timeAgo } from '../format';
import { Button, Card, Empty, Icon, Pill, Spinner, TextInput } from '../components/ui';
import { Donut, LineChart, MiniBars } from '../components/charts';

const RANGES = [
  { value: '1h', label: '1h' },
  { value: '6h', label: '6h' },
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
];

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

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'mythical', 'legendary', 'fabled'];

const QUICK_COMMANDS = ['owo cash', 'owo quest', 'owo inv', 'owo daily', 'owo pray'];

export function Dashboard({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { selected, accounts, logs, toast, applyAccount, loadingAccounts } = useStore();
  const [range, setRange] = useState('24h');
  const [series, setSeries] = useState<Snapshot[]>([]);
  const [loadingSeries, setLoadingSeries] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [command, setCommand] = useState('');
  const accountId = selected?.id ?? null;
  const lastFetch = useRef(0);

  const loadSeries = useCallback(
    async (silent = false) => {
      if (!accountId) return;
      if (!silent) setLoadingSeries(true);
      try {
        const result = await api.getStats(accountId, range);
        setSeries(result.series);
        lastFetch.current = Date.now();
      } catch (error: any) {
        if (!silent) toast(String(error?.message ?? error), 'error');
      } finally {
        if (!silent) setLoadingSeries(false);
      }
    },
    [accountId, range, toast],
  );

  useEffect(() => {
    setSeries([]);
    void loadSeries();
  }, [loadSeries]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() - lastFetch.current > 55_000) void loadSeries(true);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadSeries]);

  const rarityData = useMemo(() => {
    if (!selected) return [];
    const animals = selected.stats.animals ?? {};
    return RARITY_ORDER.map((rarity) => ({ label: rarity, value: animals[rarity] ?? 0 })).filter(
      (entry) => entry.value > 0,
    );
  }, [selected]);

  const cashPoints = useMemo(
    () => series.map((point) => ({ x: point.ts, y: point.cash })),
    [series],
  );
  const netPoints = useMemo(
    () => series.map((point) => ({ x: point.ts, y: point.net })),
    [series],
  );

  const control = async (action: 'start' | 'stop' | 'restart' | 'pause' | 'resume') => {
    if (!accountId) return;
    setBusy(action);
    try {
      const result = await api.control(accountId, action);
      applyAccount(result.account);
      toast(
        action === 'start'
          ? 'Runner starting…'
          : action === 'stop'
            ? 'Runner stopped'
            : action === 'restart'
              ? 'Restarting runner'
              : action === 'pause'
                ? 'Runner paused'
                : 'Runner resumed',
        'success',
      );
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const sendCommand = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!accountId) return;
    const content = command.trim();
    if (!content) return;
    try {
      await api.command(accountId, content);
      setCommand('');
      toast(`Queued: ${content}`, 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    }
  };

  if (loadingAccounts) {
    return (
      <div className="page">
        <Spinner label="Loading accounts…" />
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="page">
        <Card>
          <Empty
            icon="users"
            title={accounts.length ? 'Select an account' : 'No accounts connected yet'}
            hint={
              accounts.length
                ? 'Pick an account from the switcher in the top bar to see its dashboard.'
                : 'Add a Discord account with its token and channel to start automating OwO.'
            }
            action={
              <Button variant="primary" icon="plus" onClick={() => onNavigate('accounts')}>
                Add account
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  const stats = selected.stats;
  const gambling = stats.gambling;
  const winRate = percent(stats.battleWins, stats.battles);
  const recent = [...stats.recent].reverse().slice(0, 9);
  const logTail = (logs[selected.id] ?? []).slice(-7);
  const running = selected.running;
  const paused = selected.status === 'paused';

  return (
    <div className="page dashboard-page">
      <header className="page-head">
        <div>
          <div className="page-title-row">
            <h1>{selected.name}</h1>
            <Pill tone={STATUS_TONE[selected.status] ?? 'neutral'} dot>
              {STATUS_LABEL[selected.status] ?? selected.status}
            </Pill>
            {selected.gamblingHalted ? <Pill tone="warn">Gambling halted</Pill> : null}
          </div>
          <p className="page-sub">
            {selected.statusDetail || 'Idle'} · channel <code>{selected.channelId}</code> · up{' '}
            {formatDuration(selected.uptimeMs)}
          </p>
        </div>

        <div className="hero-orbital" aria-hidden="true">
          <span className="orbital-ring ring-a" />
          <span className="orbital-ring ring-b" />
          <span className="orbital-core"><Icon name="bolt" size={27} /></span>
          <span className="orbital-satellite satellite-a" />
          <span className="orbital-satellite satellite-b" />
        </div>

        <div className="head-actions">
          {running ? (
            <>
              <Button
                icon={paused ? 'play' : 'pause'}
                onClick={() => control(paused ? 'resume' : 'pause')}
                loading={busy === 'pause' || busy === 'resume'}
              >
                {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button icon="refresh" onClick={() => control('restart')} loading={busy === 'restart'}>
                Restart
              </Button>
              <Button variant="danger" icon="stop" onClick={() => control('stop')} loading={busy === 'stop'}>
                Stop
              </Button>
            </>
          ) : (
            <Button variant="primary" icon="play" onClick={() => control('start')} loading={busy === 'start'}>
              Start runner
            </Button>
          )}
        </div>
      </header>

      {selected.captcha ? (
        <div className="alert alert-danger">
          <Icon name="shield" size={18} />
          <div>
            <strong>Captcha waiting</strong>
            <span>{selected.captcha.prompt.slice(0, 160)}</span>
          </div>
          <Button size="sm" variant="primary" icon="external" onClick={() => onNavigate('accounts')}>
            Solve
          </Button>
        </div>
      ) : null}

      <div className="stat-grid">
        <StatCard
          label="Cash"
          value={formatNumber(stats.cash)}
          hint={`peak ${compact(stats.peakCash)}`}
          icon="coins"
          accent="amber"
          foot={
            stats.startCash > 0 ? (
              <span className={cx('delta', stats.cash - stats.startCash >= 0 ? 'up' : 'down')}>
                {stats.cash - stats.startCash >= 0 ? '+' : ''}
                {formatNumber(stats.cash - stats.startCash)} since start
              </span>
            ) : (
              <span className="muted">balance not synced yet</span>
            )
          }
        />
        <StatCard
          label="Hunts"
          value={formatNumber(stats.hunts)}
          hint={`${stats.owoCount} owo · ${stats.commands} commands`}
          icon="search"
          accent="violet"
          foot={<span className="muted">{formatDuration(stats.grindSeconds * 1000)} grinding</span>}
        />
        <StatCard
          label="Battles"
          value={formatNumber(stats.battles)}
          hint={`${formatNumber(stats.battleWins)}W / ${formatNumber(stats.battleLosses)}L`}
          icon="sword"
          accent="rose"
          foot={
            <div className="stat-progress">
              <div className="stat-progress-track">
                <div className="stat-progress-fill" style={{ width: `${winRate}%` }} />
              </div>
              <span className="mono">{Math.round(winRate)}%</span>
            </div>
          }
        />
        <StatCard
          label="Gambling net"
          value={`${gambling.net >= 0 ? '+' : ''}${compact(gambling.net)}`}
          hint={`${formatNumber(gambling.rounds)} rounds · wagered ${compact(gambling.wagered)}`}
          icon="dice"
          accent={gambling.net >= 0 ? 'emerald' : 'rose'}
          foot={
            <span className="muted">
              {gambling.lastOutcome ? `last: ${gambling.lastOutcome}` : 'no rounds resolved'}
            </span>
          }
        />
        <StatCard
          label="Uptime"
          value={formatDuration(selected.uptimeMs)}
          hint={`started ${stats.startedAt ? timeAgo(stats.startedAt) : '—'}`}
          icon="clock"
          accent="cyan"
          foot={<span className="muted">{selected.queueSize} queued · {stats.errors} errors</span>}
        />
      </div>

      <Card
        title="Command queue"
        subtitle={`${selected.queueSize} waiting · next scheduled commands shown below`}
        icon="activity"
        className="queue-card"
      >
        {selected.currentCommand || selected.commandQueue.length || selected.upcomingCommands.length ? (
          <div className="command-queue">
            {selected.currentCommand ? (
              <div className="queue-row queue-current">
                <Pill tone={selected.currentCommand.phase === 'sending' ? 'info' : 'warn'} dot>
                  {selected.currentCommand.phase === 'sending' ? 'Sending' : 'Preparing'}
                </Pill>
                <code>{selected.currentCommand.content}</code>
                <span className="queue-source">{selected.currentCommand.source}</span>
              </div>
            ) : null}
            {selected.commandQueue.map((item, index) => (
              <div className="queue-row" key={item.id}>
                <span className="queue-position">{index + 1}</span>
                <code>{item.content}</code>
                <span className="queue-source">{item.source}</span>
              </div>
            ))}
            {selected.upcomingCommands.length ? (
              <div className="queue-upcoming">
                <div className="queue-section-label">Scheduled next</div>
                {selected.upcomingCommands.map((item) => (
                  <div className="queue-row" key={`${item.source}:${item.nextAt}`}>
                    <span className="queue-position">{formatClock(item.nextAt)}</span>
                    <code>{item.content}</code>
                    <span className="queue-source">{item.source}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="queue-empty">
            {selected.running ? 'No commands waiting; scheduled tasks will appear here.' : 'Start the runner to see its command queue.'}
          </div>
        )}
      </Card>

      <div className="dash-grid">
        <Card
          title="Cash over time"
          subtitle={`Snapshot history · ${series.length} samples`}
          icon="chart"
          className="span-2"
          actions={
            <div className="range-switch">
              {RANGES.map((option) => (
                <button
                  key={option.value}
                  className={cx('range-btn', range === option.value && 'active')}
                  onClick={() => setRange(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          }
        >
          {loadingSeries && !series.length ? (
            <div className="chart-empty" style={{ height: 230 }}>
              Loading history…
            </div>
          ) : (
            <LineChart
              points={cashPoints}
              color="#fbbf24"
              emptyLabel="No snapshots yet — they are recorded every minute while the runner is online."
            />
          )}
        </Card>

        <Card title="Win rate" subtitle="Battle outcomes" icon="sword">
          <div className="donut-block">
            <Donut value={stats.battleWins} total={Math.max(stats.battles, 1)} label={`${Math.round(winRate)}%`} color="#fb7185" />
            <div className="donut-legend">
              <div>
                <span className="legend-dot" style={{ background: '#fb7185' }} />
                <span>Won</span>
                <strong className="mono">{formatNumber(stats.battleWins)}</strong>
              </div>
              <div>
                <span className="legend-dot" style={{ background: 'rgba(255,255,255,0.12)' }} />
                <span>Lost</span>
                <strong className="mono">{formatNumber(stats.battleLosses)}</strong>
              </div>
              <div>
                <span className="legend-dot" style={{ background: '#22d3ee' }} />
                <span>Quests</span>
                <strong className="mono">{formatNumber(stats.quests)}</strong>
              </div>
            </div>
          </div>
        </Card>

        <Card
          title="Manual command"
          subtitle="Queued ahead of scheduled tasks"
          icon="terminal"
        >
          <form className="command-form" onSubmit={sendCommand}>
            <TextInput
              value={command}
              onChange={setCommand}
              placeholder="owo cash"
              mono
              disabled={!running}
            />
            <Button type="submit" variant="primary" icon="play" disabled={!running || !command.trim()}>
              Send
            </Button>
          </form>
          <div className="chip-row">
            {QUICK_COMMANDS.map((item) => (
              <button
                key={item}
                className="chip"
                disabled={!running}
                onClick={() => setCommand(item)}
              >
                {item}
              </button>
            ))}
          </div>
          {!running ? <p className="hint-line">Start the runner to send commands.</p> : null}
        </Card>

        <Card
          title="Live log"
          subtitle="Streaming from the runner"
          icon="activity"
          actions={
            <Button size="sm" variant="ghost" onClick={() => onNavigate('logs')}>
              Open console
            </Button>
          }
          className="span-2"
        >
          {logTail.length ? (
            <ul className="log-mini">
              {logTail.map((entry, index) => (
                <li key={`${entry.ts}-${index}`} className={`log-line level-${entry.level}`}>
                  <span className="log-time mono">{formatClock(entry.ts)}</span>
                  <span className="log-module">{entry.module}</span>
                  <span className="log-message">{entry.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No log lines yet.</p>
          )}
        </Card>

        <Card title="Net profit" subtitle="Gambling ladder" icon="dice">
          <LineChart
            points={netPoints}
            height={150}
            color={gambling.net >= 0 ? '#34d399' : '#fb7185'}
            emptyLabel="No gambling history"
            format={(value) => compact(value)}
          />
          <div className="kv-grid">
            <div>
              <span>Streak</span>
              <strong className="mono">{gambling.streak}</strong>
            </div>
            <div>
              <span>Best</span>
              <strong className="mono">{gambling.bestStreak}</strong>
            </div>
            <div>
              <span>Worst</span>
              <strong className="mono">{gambling.worstStreak}</strong>
            </div>
            <div>
              <span>Biggest win</span>
              <strong className="mono">{compact(gambling.biggestWin)}</strong>
            </div>
          </div>
        </Card>

        <Card title="Hunt rarities" subtitle="Animals caught by rarity" icon="sparkle">
          {rarityData.length ? (
            <MiniBars data={rarityData} />
          ) : (
            <p className="muted small">No hunts recorded yet.</p>
          )}
        </Card>

        <Card title="Recent events" subtitle="Latest results per module" icon="activity">
          {recent.length ? (
            <ul className="event-list">
              {recent.map((event, index) => (
                <li key={`${event.ts}-${index}`}>
                  <span className={`event-kind kind-${event.kind}`}>{event.kind}</span>
                  <span className="event-text">{event.text}</span>
                  <span className="event-time mono">{timeAgo(event.ts)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Nothing has happened yet.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
  accent,
  foot,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: string;
  accent: 'amber' | 'violet' | 'rose' | 'emerald' | 'cyan';
  foot?: React.ReactNode;
}) {
  return (
    <div className={cx('stat-card', `accent-${accent}`)}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <span className="stat-icon">
          <Icon name={icon} size={16} />
        </span>
      </div>
      <div className="stat-value mono">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
      {foot ? <div className="stat-foot">{foot}</div> : null}
    </div>
  );
}
