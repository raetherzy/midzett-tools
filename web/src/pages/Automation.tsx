import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import type { AccountConfig, ExtraCommand } from '../types';
import { cx } from '../format';
import {
  Button,
  Card,
  Empty,
  Field,
  Icon,
  Select,
  Spinner,
  Tabs,
  TextInput,
  Toggle,
} from '../components/ui';

type Section = 'grinding' | 'utility' | 'stealth' | 'security' | 'advanced';

const SECTIONS: Array<{ value: Section; label: string; icon: string }> = [
  { value: 'grinding', label: 'Grinding', icon: 'sword' },
  { value: 'utility', label: 'Utility', icon: 'gift' },
  { value: 'stealth', label: 'Stealth', icon: 'clock' },
  { value: 'security', label: 'Security', icon: 'shield' },
  { value: 'advanced', label: 'Advanced', icon: 'terminal' },
];

export function Automation() {
  const { selected, toast, loadingAccounts } = useStore();
  const [draft, setDraft] = useState<AccountConfig | null>(null);
  const [original, setOriginal] = useState<string>('');
  const [section, setSection] = useState<Section>('grinding');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const accountId = selected?.id ?? null;

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    try {
      const result = await api.getConfig(accountId);
      setDraft(result.config);
      setOriginal(JSON.stringify(result.config));
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setLoading(false);
    }
  }, [accountId, toast]);

  useEffect(() => {
    setDraft(null);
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
      toast('Configuration saved and applied to the runner', 'success');
    } catch (error: any) {
      toast(String(error?.message ?? error), 'error');
    } finally {
      setSaving(false);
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
          <Empty icon="users" title="No account selected" hint="Add or select an account to edit its automation." />
        </Card>
      </div>
    );
  }

  if (loading || !draft) {
    return (
      <div className="page">
        <Spinner label="Loading configuration…" />
      </div>
    );
  }

  const grindModules: Array<{
    key: 'hunt' | 'battle' | 'owo';
    title: string;
    description: string;
    icon: string;
  }> = [
    { key: 'hunt', title: 'Auto hunt', description: 'Sends the hunt command on a random cadence.', icon: 'search' },
    { key: 'battle', title: 'Auto battle', description: 'Fights other pets for XP and streaks.', icon: 'sword' },
    { key: 'owo', title: 'OwO ping', description: 'Keeps the OwO prefix alive (extra cowoncy).', icon: 'bolt' },
  ];

  return (
    <div className="page config-page">
      <header className="page-head">
        <div>
          <h1>Automation</h1>
          <p className="page-sub">
            Configuring <strong>{selected.name}</strong> · changes apply live without restarting the session
          </p>
        </div>
        <div className="head-actions">
          <Button icon="refresh" onClick={() => void load()} disabled={saving}>
            Reload
          </Button>
          <Button
            variant="primary"
            icon="check"
            onClick={() => void save()}
            loading={saving}
            disabled={!dirty}
          >
            {dirty ? 'Save changes' : 'Saved'}
          </Button>
        </div>
      </header>

      <Card title="Account" subtitle="Identity and command prefix" icon="key">
        <div className="grid-2">
          <Field label="Command prefix" hint="Applied once; existing owo prefixes in templates are replaced.">
            <TextInput value={draft.general.prefix} onChange={(value) => mutate((c) => (c.general.prefix = value))} mono />
          </Field>
          <Field label="OwO bot ID" hint="The bot that receives commands">
            <TextInput
              value={draft.general.owoBotId}
              onChange={(value) => mutate((c) => (c.general.owoBotId = value))}
              mono
            />
          </Field>
        </div>
        <div className="toggle-stack">
          <Toggle
            checked={draft.general.useShortforms}
            onChange={(value) => mutate((c) => (c.general.useShortforms = value))}
            label="Use command shortforms"
            description="h instead of hunt, b instead of battle, cf instead of coinflip"
          />
          <Toggle
            checked={draft.general.autoStart}
            onChange={(value) => mutate((c) => (c.general.autoStart = value))}
            label="Start automatically"
            description="Boot this runner when the server starts"
          />
        </div>
      </Card>

      <Tabs tabs={SECTIONS} value={section} onChange={(value) => setSection(value as Section)} />

      {section === 'grinding' ? (
        <div className="stack">
          {grindModules.map((module) => {
            const entry = draft.grinding[module.key];
            return (
              <Card
                key={module.key}
                title={module.title}
                subtitle={module.description}
                icon={module.icon}
                actions={
                  <Toggle
                    compact
                    checked={entry.enabled}
                    onChange={(value) => mutate((c) => (c.grinding[module.key].enabled = value))}
                  />
                }
              >
                <div className={cx('module-body', !entry.enabled && 'dim')}>
                  <div className="grid-2">
                    <NumberField
                      label="Minimum delay"
                      suffix="seconds"
                      value={entry.minDelay}
                      min={3}
                      max={600}
                      onChange={(value) => mutate((c) => (c.grinding[module.key].minDelay = value))}
                      hint="Lower bound of the random interval"
                    />
                    <NumberField
                      label="Maximum delay"
                      suffix="seconds"
                      value={entry.maxDelay}
                      min={3}
                      max={600}
                      onChange={(value) => mutate((c) => (c.grinding[module.key].maxDelay = value))}
                      hint="Upper bound of the random interval"
                    />
                  </div>
                  <p className="hint-line">
                    A command fires roughly every {entry.minDelay}–{entry.maxDelay}s with human jitter.
                    OwO enforces ~15s between hunts.
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      ) : null}

      {section === 'utility' ? (
        <div className="stack">
          <ModuleCard
            title="Daily reward"
            description="Claims owo daily once per day and reschedules from the bot's cooldown reply."
            icon="gift"
            enabled={draft.utility.daily.enabled}
            onToggle={(value) => mutate((c) => (c.utility.daily.enabled = value))}
          >
            <p className="hint-line">Runs when due and retains the last successful daily timestamp across runner restarts.</p>
          </ModuleCard>

          <ModuleCard
            title="Pray & curse"
            description="Keeps the prayer buff active on a long random interval."
            icon="sparkle"
            enabled={draft.utility.pray.enabled}
            onToggle={(value) => mutate((c) => (c.utility.pray.enabled = value))}
          >
            <div className="grid-2">
              <NumberField
                label="Minimum delay"
                suffix="seconds"
                value={draft.utility.pray.minDelay}
                min={60}
                max={7200}
                onChange={(value) => mutate((c) => (c.utility.pray.minDelay = value))}
              />
              <NumberField
                label="Maximum delay"
                suffix="seconds"
                value={draft.utility.pray.maxDelay}
                min={120}
                max={7200}
                onChange={(value) => mutate((c) => (c.utility.pray.maxDelay = value))}
              />
            </div>
          </ModuleCard>

          <ModuleCard
            title="Quest checker"
            description="Checks the quest board and auto-completes checklist items it can fulfil."
            icon="chart"
            enabled={draft.utility.quest.enabled}
            onToggle={(value) => mutate((c) => (c.utility.quest.enabled = value))}
          >
            <div className="grid-2">
              <NumberField
                label="Check every"
                suffix="minutes"
                value={draft.utility.quest.intervalMinutes}
                min={5}
                max={1440}
                onChange={(value) => mutate((c) => (c.utility.quest.intervalMinutes = value))}
              />
              <div className="field">
                <span className="field-label">Auto checklist</span>
                <Toggle
                  checked={draft.utility.quest.autoChecklist}
                  onChange={(value) => mutate((c) => (c.utility.quest.autoChecklist = value))}
                  label="Answer quest prompts automatically"
                  description='Says "owo", gambles or fights as requested'
                />
              </div>
            </div>
          </ModuleCard>

          <ModuleCard
            title="Run, pup & piku"
            description="Runs one enabled utility command each interval, then rests that command for 24 hours when OwO reports it is exhausted."
            icon="clock"
            enabled={draft.utility.rpp.enabled}
            onToggle={(value) => mutate((c) => (c.utility.rpp.enabled = value))}
          >
            <NumberField
              label="Interval"
              suffix="seconds"
              value={draft.utility.rpp.intervalSeconds}
              min={30}
              max={86400}
              onChange={(value) => mutate((c) => (c.utility.rpp.intervalSeconds = value))}
            />
            <div className="toggle-stack">
              {(['run', 'pup', 'piku'] as const).map((command) => (
                <Toggle
                  key={command}
                  checked={draft.utility.rpp.commands.includes(command)}
                  onChange={(checked) => mutate((c) => {
                    c.utility.rpp.commands = checked
                      ? [...new Set([...c.utility.rpp.commands, command])]
                      : c.utility.rpp.commands.filter((item) => item !== command);
                  })}
                  label={`owo ${command}`}
                />
              ))}
            </div>
          </ModuleCard>

          <ModuleCard
            title="Auto open"
            description="Opens weapon crates and lootboxes as soon as OwO grants them."
            icon="gift"
            enabled={draft.utility.autoOpen.enabled}
            onToggle={(value) => mutate((c) => (c.utility.autoOpen.enabled = value))}
          >
            <div className="toggle-stack">
              <Toggle
                checked={draft.utility.autoOpen.crates}
                onChange={(value) => mutate((c) => (c.utility.autoOpen.crates = value))}
                label="Weapon crates"
                description="owo crate"
              />
              <Toggle
                checked={draft.utility.autoOpen.lootboxes}
                onChange={(value) => mutate((c) => (c.utility.autoOpen.lootboxes = value))}
                label="Lootboxes"
                description="owo lootbox"
              />
            </div>
          </ModuleCard>

          <ModuleCard
            title="Auto sell"
            description="Periodically sells animals by rarity to free inventory space."
            icon="coins"
            enabled={draft.utility.autoSell.enabled}
            onToggle={(value) => mutate((c) => (c.utility.autoSell.enabled = value))}
          >
            <div className="grid-2">
              <NumberField
                label="Sell every"
                suffix="minutes"
                value={draft.utility.autoSell.intervalMinutes}
                min={5}
                max={1440}
                onChange={(value) => mutate((c) => (c.utility.autoSell.intervalMinutes = value))}
              />
              <Field label="Rarity filter">
                <Select
                  value={draft.utility.autoSell.rarity}
                  onChange={(value) => mutate((c) => (c.utility.autoSell.rarity = value as AccountConfig['utility']['autoSell']['rarity']))}
                  options={[
                    { value: 'all', label: 'All animals' },
                    { value: 'common', label: 'Common' },
                    { value: 'uncommon', label: 'Uncommon' },
                    { value: 'rare', label: 'Rare' },
                    { value: 'epic', label: 'Epic' },
                    { value: 'mythical', label: 'Mythical' },
                    { value: 'legendary', label: 'Legendary' },
                    { value: 'fabled', label: 'Fabled' },
                  ]}
                />
              </Field>
            </div>
          </ModuleCard>

          <ModuleCard
            title="Gem use"
            description="Consumes gems from a rotating list to keep the buff active."
            icon="sparkle"
            enabled={draft.utility.gems.enabled}
            onToggle={(value) => mutate((c) => (c.utility.gems.enabled = value))}
          >
            <div className="grid-2">
              <NumberField
                label="Use every"
                suffix="minutes"
                value={draft.utility.gems.intervalMinutes}
                min={5}
                max={1440}
                onChange={(value) => mutate((c) => (c.utility.gems.intervalMinutes = value))}
              />
              <Field label="Gem IDs / names" hint="Comma or space separated, picked at random">
                <TextInput
                  value={draft.utility.gems.gemIds}
                  onChange={(value) => mutate((c) => (c.utility.gems.gemIds = value))}
                  placeholder="1, 2, 3"
                  mono
                />
              </Field>
            </div>
          </ModuleCard>

          <ModuleCard
            title="Huntbot"
            description="Feeds and upgrades the huntbot so it keeps hunting while you are offline."
            icon="bolt"
            enabled={draft.utility.huntbot.enabled}
            onToggle={(value) => mutate((c) => (c.utility.huntbot.enabled = value))}
          >
            <div className="grid-3">
              <NumberField
                label="Check every"
                suffix="minutes"
                value={draft.utility.huntbot.intervalMinutes}
                min={10}
                max={1440}
                onChange={(value) => mutate((c) => (c.utility.huntbot.intervalMinutes = value))}
              />
              <NumberField
                label="Budget"
                suffix="cowoncy"
                value={draft.utility.huntbot.budget}
                min={0}
                max={10_000_000}
                onChange={(value) => mutate((c) => (c.utility.huntbot.budget = value))}
              />
              <div className="field">
                <span className="field-label">Behaviour</span>
                <Toggle
                  checked={draft.utility.huntbot.autoUpgrade}
                  onChange={(value) => mutate((c) => (c.utility.huntbot.autoUpgrade = value))}
                  label="Auto upgrade"
                  description="owo autohunt (spends within budget)"
                />
              </div>
            </div>
          </ModuleCard>

          <ModuleCard
            title="Cookie sharing"
            description="Sends a daily cookie to a friend or alt account."
            icon="gift"
            enabled={draft.utility.cookie.enabled}
            onToggle={(value) => mutate((c) => (c.utility.cookie.enabled = value))}
          >
            <div className="grid-2">
              <Field label="Target user ID" hint="Numeric Discord user id">
                <TextInput
                  value={draft.utility.cookie.targetId}
                  onChange={(value) => mutate((c) => (c.utility.cookie.targetId = value))}
                  placeholder="123456789012345678"
                  mono
                />
              </Field>
              <NumberField
                label="Send every"
                suffix="minutes"
                value={draft.utility.cookie.intervalMinutes}
                min={30}
                max={1440}
                onChange={(value) => mutate((c) => (c.utility.cookie.intervalMinutes = value))}
              />
            </div>
          </ModuleCard>
        </div>
      ) : null}

      {section === 'stealth' ? (
        <div className="stack">
          <Card title="Human-like typing" subtitle="Pacing used for every outgoing message" icon="clock">
            <div className="toggle-stack">
              <Toggle
                checked={draft.stealth.typingSimulation}
                onChange={(value) => mutate((c) => (c.stealth.typingSimulation = value))}
                label="Simulate typing"
                description="Shows the typing indicator and types character by character"
              />
            </div>
            <div className="grid-2">
              <Field label="Speed preset" hint="Baseline delays; custom delays below override it">
                <Select
                  value={draft.stealth.speedPreset}
                  onChange={(value) => mutate((c) => (c.stealth.speedPreset = value as AccountConfig['stealth']['speedPreset']))}
                  options={[
                    { value: 'fast', label: 'Fast' },
                    { value: 'medium', label: 'Medium (recommended)' },
                    { value: 'slow', label: 'Slow' },
                  ]}
                />
              </Field>
              <NumberField
                label="Minimum gap between commands"
                suffix="seconds"
                value={draft.stealth.minCommandGap}
                min={0}
                max={600}
                step={0.1}
                onChange={(value) => mutate((c) => (c.stealth.minCommandGap = value))}
              />
            </div>
            <div className="grid-2">
              <NumberField
                label="Reaction delay"
                suffix="s (min)"
                value={draft.stealth.reactionMin}
                min={0}
                max={30}
                step={0.1}
                onChange={(value) => mutate((c) => (c.stealth.reactionMin = value))}
              />
              <NumberField
                label="Reaction delay"
                suffix="s (max)"
                value={draft.stealth.reactionMax}
                min={0}
                max={30}
                step={0.1}
                onChange={(value) => mutate((c) => (c.stealth.reactionMax = value))}
              />
            </div>
            <div className="grid-2">
              <NumberField
                label="Key press delay"
                suffix="s (min)"
                value={draft.stealth.keyDelayMin}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => mutate((c) => (c.stealth.keyDelayMin = value))}
              />
              <NumberField
                label="Key press delay"
                suffix="s (max)"
                value={draft.stealth.keyDelayMax}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => mutate((c) => (c.stealth.keyDelayMax = value))}
              />
            </div>
            <div className="grid-2">
              <NumberField
                label="Enter delay"
                suffix="s (min)"
                value={draft.stealth.enterDelayMin}
                min={0}
                max={10}
                step={0.1}
                onChange={(value) => mutate((c) => (c.stealth.enterDelayMin = value))}
              />
              <NumberField
                label="Enter delay"
                suffix="s (max)"
                value={draft.stealth.enterDelayMax}
                min={0}
                max={10}
                step={0.1}
                onChange={(value) => mutate((c) => (c.stealth.enterDelayMax = value))}
              />
            </div>
          </Card>

          <Card
            title="Scheduled breaks"
            subtitle="Stops all activity for a few minutes to look human"
            icon="pause"
            actions={
              <Toggle
                compact
                checked={draft.stealth.breaks.enabled}
                onChange={(value) => mutate((c) => (c.stealth.breaks.enabled = value))}
              />
            }
          >
            <div className={cx('grid-2', !draft.stealth.breaks.enabled && 'dim')}>
              <NumberField
                label="Break every"
                suffix="minutes"
                value={draft.stealth.breaks.intervalMinutes}
                min={5}
                max={1440}
                onChange={(value) => mutate((c) => (c.stealth.breaks.intervalMinutes = value))}
              />
              <NumberField
                label="Break length"
                suffix="minutes"
                value={draft.stealth.breaks.durationMinutes}
                min={1}
                max={720}
                onChange={(value) => mutate((c) => (c.stealth.breaks.durationMinutes = value))}
              />
            </div>
          </Card>
        </div>
      ) : null}

      {section === 'security' ? (
        <div className="stack">
          <Card title="Automatic guard" subtitle="What the runner does when OwO pushes back" icon="shield">
            <div className="toggle-stack">
              <Toggle
                checked={draft.security.pauseOnCaptcha}
                onChange={(value) => mutate((c) => (c.security.pauseOnCaptcha = value))}
                label="Pause on captcha"
                description="Freezes every queue until you solve it from the dashboard"
              />
              <Toggle
                checked={draft.security.pauseOnSlowdown}
                onChange={(value) => mutate((c) => (c.security.pauseOnSlowdown = value))}
                label="Pause on long cooldown"
                description="Pauses when OwO asks to slow down for more than 90 seconds"
              />
            </div>
            <div className="grid-2">
              <NumberField
                label="Error circuit breaker"
                suffix="errors"
                value={draft.security.maxErrorsBeforePause}
                min={1}
                max={100}
                onChange={(value) => mutate((c) => (c.security.maxErrorsBeforePause = value))}
                hint="Pause after this many consecutive failures"
              />
            </div>
          </Card>

          <Card title="Webhook alerts" subtitle="Post captcha and ban warnings to a Discord webhook" icon="link">
            <Field label="Webhook URL" hint="Leave empty to disable">
              <TextInput
                value={draft.security.webhookUrl}
                onChange={(value) => mutate((c) => (c.security.webhookUrl = value))}
                placeholder="https://discord.com/api/webhooks/…"
                mono
              />
            </Field>
          </Card>
        </div>
      ) : null}

      {section === 'advanced' ? (
        <div className="stack">
          <Card title="Command templates" subtitle="Use {amount} and {side} placeholders for gambling" icon="terminal">
            <div className="grid-2">
              <TemplateField
                label="Hunt"
                value={draft.advanced.templates.hunt}
                onChange={(value) => mutate((c) => (c.advanced.templates.hunt = value))}
              />
              <TemplateField
                label="Battle"
                value={draft.advanced.templates.battle}
                onChange={(value) => mutate((c) => (c.advanced.templates.battle = value))}
              />
              <TemplateField
                label="OwO ping"
                value={draft.advanced.templates.owo}
                onChange={(value) => mutate((c) => (c.advanced.templates.owo = value))}
              />
              <TemplateField
                label="Coinflip"
                value={draft.advanced.templates.coinflip}
                onChange={(value) => mutate((c) => (c.advanced.templates.coinflip = value))}
              />
              <TemplateField
                label="Slots"
                value={draft.advanced.templates.slots}
                onChange={(value) => mutate((c) => (c.advanced.templates.slots = value))}
              />
              <TemplateField
                label="Blackjack"
                value={draft.advanced.templates.blackjack}
                onChange={(value) => mutate((c) => (c.advanced.templates.blackjack = value))}
              />
            </div>
            <p className="hint-line">
              The runner adds the prefix automatically. Shortforms are applied when enabled in Account settings, so
              <code> owo battle</code> becomes <code>owo b</code>.
            </p>
          </Card>

          <Card
            title="Extra commands"
            subtitle="Anything else on a timer — sacrifice, inventory, giveaways"
            icon="plus"
            actions={
              <Button
                size="sm"
                icon="plus"
                onClick={() =>
                  mutate((c) => {
                    const entry: ExtraCommand = {
                      id: `extra-${Date.now().toString(36)}`,
                      label: 'Custom command',
                      content: 'owo sacrifice',
                      intervalMinutes: 60,
                      enabled: true,
                    };
                    c.advanced.extraCommands.push(entry);
                  })
                }
              >
                Add
              </Button>
            }
          >
            {draft.advanced.extraCommands.length ? (
              <div className="extra-list">
                {draft.advanced.extraCommands.map((entry, index) => (
                  <div className="extra-row" key={entry.id}>
                    <Toggle
                      compact
                      checked={entry.enabled}
                      onChange={(value) => mutate((c) => (c.advanced.extraCommands[index].enabled = value))}
                    />
                    <TextInput
                      value={entry.label}
                      onChange={(value) => mutate((c) => (c.advanced.extraCommands[index].label = value))}
                      placeholder="Label"
                    />
                    <TextInput
                      value={entry.content}
                      onChange={(value) => mutate((c) => (c.advanced.extraCommands[index].content = value))}
                      placeholder="owo command"
                      mono
                    />
                    <TextInput
                      value={entry.intervalMinutes}
                      onChange={(value) =>
                        mutate((c) => (c.advanced.extraCommands[index].intervalMinutes = Number(value) || 60))
                      }
                      type="number"
                      min={1}
                      max={1440}
                    />
                    <button
                      className="icon-btn danger"
                      aria-label="Remove command"
                      onClick={() => mutate((c) => c.advanced.extraCommands.splice(index, 1))}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small">No extra commands configured.</p>
            )}
          </Card>
        </div>
      ) : null}

      <div className={cx('save-bar', dirty && 'visible')}>
        <span>{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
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
      <TextInput
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(raw) => {
          const parsed = Number(raw);
          if (!Number.isFinite(parsed)) {
            onChange(min ?? 0);
            return;
          }
          const clamped = Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min ?? 0, parsed));
          onChange(clamped);
        }}
      />
    </Field>
  );
}

function TemplateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <TextInput value={value} onChange={onChange} mono />
    </Field>
  );
}

function ModuleCard({
  title,
  description,
  icon,
  enabled,
  onToggle,
  children,
}: {
  title: string;
  description: string;
  icon: string;
  enabled: boolean;
  onToggle: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <Card
      title={title}
      subtitle={description}
      icon={icon}
      actions={<Toggle compact checked={enabled} onChange={onToggle} />}
    >
      <div className={cx(!enabled && 'dim')}>{children}</div>
    </Card>
  );
}
