import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import type { AccountConfig, BetStrategy, Snapshot } from '../types';
import { compact, cx, formatNumber } from '../format';
import { Button, Card, Empty, Field, Icon, Pill, Select, Spinner, Toggle } from '../components/ui';
import { LineChart } from '../components/charts';

const STRATEGIES: Array<{ value: BetStrategy; label: string; description: string; risk: number }> = [
  {
    value: 'flat',
    label: 'Flat bet',
    description: 'Same stake every round. Lowest variance, slowest growth.',
    risk: 1,
  },
  {
    value: 'martingale',
    label: 'Martingale',
    description: 'Doubles (or ×multiplier) after every loss, resets on a win.',
    risk: 4,
  },
  {
    value: 'dalembert',
    label: "D'Alembert",
    description: 'Adds one base unit after a loss, subtracts one after a win.',
    risk: 3,
  },
  {
    value: 'fibonacci',
    label: 'Fibonacci',
    description: 'Walks the 1-1-2-3-5-8 ladder; steps back two after a win.',
    risk: 3,
  },
  {
    value: 'percentage',
    label: 'Percentage',
    description: 'Stakes a fixed % of the current balance each round.',
    risk: 2,
  },
];

const GAMES: Array<{ key: 'coinflip' | 'slots' | 'blackjack'; label: string; command: string; icon: string }> = [
  { key: 'coinflip', label: 'Coinflip', command: 'owo cf {amount} {side}', icon: 'coins' },
  { key: 'slots', label: 'Slots', command: 'owo slots {amount}', icon: 'dice' },
  { key: 'blackjack', label: 'Blackjack', command: 'owo bj {amount}', icon: 'sword' },
];

const FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];

function betLadder(
  strategy: BetStrategy,
  baseBet: number,
  multiplier: number,
  maxBet: number,
  percentage: number,
  cash: number,
  count = 7,
): number[] {
  const bets: number[] = [];
  let bet = Math.max(1, Math.floor(baseBet));
  let fibIndex = 0;
  for (let i = 0; i < count; i += 1) {
    let value = bet;
    if (strategy === 'flat') value = baseBet;
    if (strategy === 'percentage') value = Math.max(1, Math.round((cash * percentage) / 100));
    if (strategy === 'fibonacci') value = Math.max(1, Math.floor(baseBet * FIB[Math.min(fibIndex, FIB.length - 1)]));
    value = Math.min(Math.floor(maxBet), Math.max(1, Math.floor(value)));
    bets.push(value);
    bet = value;
    fibIndex += 1;
    if (strategy === 'martingale') bet = bet * multiplier;
    else if (strategy === 'dalembert') bet = bet + baseBet;
  }
  return bets;
}

export function Gambling() {
  const { selected, toast, loadingAccounts, applyAccount } = useStore();
  const [draft, setDraft] = useState<AccountConfig | null>(null);
  const [original, setOriginal] = useState('');
  const [series, setSeries] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const accountId = selected?.id ?? null;

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    try {
      const [config, stats] = await Promise.all([
        api.getConfig(accountId),
        api.getStats(accountId, '7d'),
      ]);
      setDraft(config.config);
      setOriginal(JSON.stringify(config.config));
      setSeries(stats.series);
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setLoading(false);
    }
  }, [accountId, toast]);

  useEffect(() => {
    setDraft(null);
    setSeries([]);
    void load();
  }, [load]);

  const dirty = useMemo(() => Boolean(draft) && JSON.stringify(draft) !== original, [draft, original]);

  const mutate = (fn: (config: AccountConfig) => void) => {
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current) as AccountConfig;
      fn(next);
      return next;
    });
  };

  const save = async () => {
    if (!accountId || !draft) return;
    setSaving(true);
    try {
      const result = await api.saveConfig(accountId, draft);
      setDraft(result.config);
      setOriginal(JSON.stringify(result.config));
      toast('Gambling configuration applied', 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!accountId) return;
    setResetting(true);
    try {
      const result = await api.control(accountId, 'reset-gambling');
      applyAccount(result.account);
      toast('Gambling ladder and halt flag reset', 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setResetting(false);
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
          <Empty icon="dice" title="No account selected" hint="Select an account to configure its gambling engine." />
        </Card>
      </div>
    );
  }

  if (loading || !draft) {
    return (
      <div className="page">
        <Spinner label="Loading gambling configuration…" />
      </div>
    );
  }

  const cfg = draft.gambling;
  const g = selected.stats.gambling;
  const strategy = STRATEGIES.find((entry) => entry.value === cfg.strategy)!;
  const ladder = betLadder(cfg.strategy, cfg.baseBet, cfg.multiplier, cfg.maxBet, cfg.percentage, selected.stats.cash || cfg.baseBet * 20);
  const ladderTotal = ladder.reduce((sum, value) => sum + value, 0);
  const enabledGames = GAMES.filter((game) => cfg.games[game.key]);
  const netPoints = series.map((point) => ({ x: point.ts, y: point.net }));
  const winRate = g.rounds ? (g.wins / g.rounds) * 100 : 0;

  return (
    <div className="page config-page">
      <header className="page-head">
        <div>
          <div className="page-title-row">
            <h1>Gambling</h1>
            {cfg.enabled ? <Pill tone="success" dot>Engine armed</Pill> : <Pill tone="neutral">Disabled</Pill>}
            {selected.gamblingHalted ? <Pill tone="warn">Halted: {g.stopReason ?? 'limit hit'}</Pill> : null}
          </div>
          <p className="page-sub">
            {selected.name} · {enabledGames.length ? enabledGames.map((game) => game.label).join(' · ') : 'no games selected'}
          </p>
        </div>
        <div className="head-actions">
          <Button icon="refresh" onClick={() => void reset()} loading={resetting}>
            Reset state
          </Button>
          <Button variant="primary" icon="check" onClick={() => void save()} loading={saving} disabled={!dirty}>
            {dirty ? 'Save changes' : 'Saved'}
          </Button>
        </div>
      </header>

      <div className="stat-grid four">
        <GambleStat label="Net profit" value={`${g.net >= 0 ? '+' : ''}${compact(g.net)}`} tone={g.net >= 0 ? 'up' : 'down'} hint={`${formatNumber(g.rounds)} rounds`} />
        <GambleStat label="Wagered" value={compact(g.wagered)} hint={`${g.wins}W / ${g.losses}L / ${g.ties}T`} />
        <GambleStat label="Win rate" value={`${Math.round(winRate)}%`} hint={`best streak ${g.bestStreak}`} />
        <GambleStat label="Biggest win" value={compact(g.biggestWin)} hint={`current streak ${g.streak}`} />
      </div>

      <div className="dash-grid">
        <Card title="Net curve" subtitle="7 day gambling history" icon="chart" className="span-2">
          <LineChart
            points={netPoints}
            height={210}
            color={g.net >= 0 ? '#34d399' : '#fb7185'}
            format={(value) => compact(value)}
            emptyLabel="No gambling rounds recorded yet."
          />
        </Card>

        <Card title="Strategy" subtitle={strategy.description} icon="bolt">
          <Field label="Staking strategy">
            <Select
              value={cfg.strategy}
              onChange={(value) => mutate((c) => (c.gambling.strategy = value as BetStrategy))}
              options={STRATEGIES.map((entry) => ({ value: entry.value, label: entry.label }))}
            />
          </Field>
          <div className="risk-meter">
            <span>Risk</span>
            <div className="risk-bars">
              {[1, 2, 3, 4].map((level) => (
                <span key={level} className={cx(level <= strategy.risk && 'on')} />
              ))}
            </div>
          </div>
          <div className="ladder">
            <span className="ladder-label">Next bets after losses</span>
            <div className="ladder-values">
              {ladder.map((value, index) => (
                <span key={index} className="mono">
                  {compact(value)}
                </span>
              ))}
            </div>
            <span className="hint-line">Bankroll for 7 losses: {compact(ladderTotal)} cowoncy</span>
          </div>
        </Card>
      </div>

      <Card
        title="Engine"
        subtitle="Master switch for the gambling scheduler"
        icon="power"
        actions={
          <Toggle
            compact
            checked={cfg.enabled}
            onChange={(value) => mutate((c) => (c.gambling.enabled = value))}
          />
        }
      >
        <div className={cx('grid-3', !cfg.enabled && 'dim')}>
          {GAMES.map((game) => (
            <div className="game-card" key={game.key}>
              <div className="game-head">
                <span className="game-icon">
                  <Icon name={game.icon} size={18} />
                </span>
                <div>
                  <strong>{game.label}</strong>
                  <code>{game.command}</code>
                </div>
                <Toggle
                  compact
                  checked={cfg.games[game.key]}
                  onChange={(value) => mutate((c) => (c.gambling.games[game.key] = value))}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="hint-line">
          Blackjack is played by reacting 👊 to hit and 🛑 to stand, using a basic-strategy table read from the
          dealer/player totals in the embed. The selfbot needs the Add Reactions permission in the channel.
        </p>
      </Card>

      <div className="dash-grid">
        <Card title="Stake sizing" subtitle="Bounds and progression" icon="coins">
          <div className="grid-2">
            <NumberField
              label="Base bet"
              suffix="cowoncy"
              value={cfg.baseBet}
              min={1}
              max={100_000_000}
              onChange={(value) => mutate((c) => (c.gambling.baseBet = value))}
            />
            <NumberField
              label="Maximum bet"
              suffix="cowoncy"
              value={cfg.maxBet}
              min={1}
              max={100_000_000}
              onChange={(value) => mutate((c) => (c.gambling.maxBet = value))}
            />
            <NumberField
              label="Minimum balance to gamble"
              suffix="cowoncy"
              value={cfg.minBalance}
              min={0}
              max={1_000_000_000}
              onChange={(value) => mutate((c) => (c.gambling.minBalance = value))}
            />
            <NumberField
              label="Maximum balance to gamble"
              suffix="cowoncy · 0 disables"
              value={cfg.maxBalance}
              min={0}
              max={1_000_000_000}
              onChange={(value) => mutate((c) => (c.gambling.maxBalance = value))}
            />
            <NumberField
              label="Multiplier"
              suffix="× on loss"
              value={cfg.multiplier}
              min={1.1}
              max={10}
              step={0.1}
              onChange={(value) => mutate((c) => (c.gambling.multiplier = value))}
            />
            <NumberField
              label="Percentage"
              suffix="% of balance"
              value={cfg.percentage}
              min={0.1}
              max={100}
              step={0.1}
              onChange={(value) => mutate((c) => (c.gambling.percentage = value))}
            />
          </div>
          <Field label="Coinflip side">
            <Select
              value={cfg.side}
              onChange={(value) => mutate((c) => (c.gambling.side = value as 'heads' | 'tails'))}
              options={[
                { value: 'heads', label: 'Heads' },
                { value: 'tails', label: 'Tails' },
              ]}
            />
          </Field>
        </Card>

        <Card title="Pacing" subtitle="Time between rounds" icon="clock">
          <div className="grid-2">
            <NumberField
              label="Minimum delay"
              suffix="seconds"
              value={cfg.minDelay}
              min={5}
              max={3600}
              onChange={(value) => mutate((c) => (c.gambling.minDelay = value))}
            />
            <NumberField
              label="Maximum delay"
              suffix="seconds"
              value={cfg.maxDelay}
              min={5}
              max={3600}
              onChange={(value) => mutate((c) => (c.gambling.maxDelay = value))}
            />
          </div>
          <p className="hint-line">
            One round is sent per interval, alternating between the games you enabled. Slots and blackjack take a few
            seconds to resolve before the next command.
          </p>
        </Card>

        <Card title="Stop conditions" subtitle="Any limit halts the engine until you reset state" icon="shield">
          <div className="grid-2">
            <NumberField
              label="Stop-loss"
              suffix="balance ≤"
              value={cfg.stopLoss}
              min={0}
              max={1_000_000_000}
              onChange={(value) => mutate((c) => (c.gambling.stopLoss = value))}
              hint="0 disables the limit"
            />
            <NumberField
              label="Take-profit"
              suffix="profit ≥"
              value={cfg.takeProfit}
              min={0}
              max={1_000_000_000}
              onChange={(value) => mutate((c) => (c.gambling.takeProfit = value))}
              hint="0 disables the limit"
            />
            <NumberField
              label="Max rounds"
              suffix="rounds"
              value={cfg.maxRounds}
              min={0}
              max={1_000_000}
              onChange={(value) => mutate((c) => (c.gambling.maxRounds = value))}
              hint="0 runs until stopped manually"
            />
            <div className="field">
              <span className="field-label">Current balance</span>
              <div className="readonly-value mono">{formatNumber(selected.stats.cash)} cowoncy</div>
            </div>
          </div>
        </Card>
      </div>

      <div className={cx('save-bar', dirty && 'visible')}>
        <span>{dirty ? 'Unsaved gambling changes' : 'All changes saved'}</span>
        <div>
          <Button variant="ghost" onClick={() => setDraft(JSON.parse(original) as AccountConfig)} disabled={!dirty}>
            Discard
          </Button>
          <Button variant="primary" icon="check" onClick={() => void save()} loading={saving} disabled={!dirty}>
            Save & apply
          </Button>
        </div>
      </div>
    </div>
  );
}

function GambleStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'up' | 'down';
}) {
  return (
    <div className={cx('stat-card slim', tone === 'up' && 'accent-emerald', tone === 'down' && 'accent-rose')}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value mono">{value}</div>
      {hint ? <div className="stat-hint">{hint}</div> : null}
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  min,
  max,
  step = 1,
  hint,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
}) {
  return (
    <Field label={label} suffix={suffix} hint={hint}>
      <input
        className="input"
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          if (!Number.isFinite(parsed)) return;
          onChange(Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min ?? 0, parsed)));
        }}
      />
    </Field>
  );
}
