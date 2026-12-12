import { Client } from 'discord.js-selfbot-v13';
import type { AccountConfig, AccountStats } from '../types.js';
import { jitterDelay, humanSend, randomBetween, randomInt, sleep } from './humanizer.js';
import {
  flattenMessage,
  parseOwO,
  type GameKey,
  type OwOInsight,
  type SimpleMessage,
} from './parser.js';
import { BetManager, blackjackMove, formatTemplate, type GameOutcome } from './strategies.js';
import { getDiscordFingerprint } from './discordFingerprint.js';

export type RunnerStatus = 'stopped' | 'connecting' | 'online' | 'paused' | 'captcha' | 'error';

export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'cmd' | 'security';

export interface LogEntry {
  ts: number;
  level: LogLevel;
  module: string;
  message: string;
}

export interface PendingCaptcha {
  id: string;
  prompt: string;
  imageUrl: string | null;
  url: string | null;
  messageId: string | null;
  channelId: string;
  createdAt: number;
}

export interface SessionCallbacks {
  onStatus: (session: Session, status: RunnerStatus, detail: string) => void;
  onStats: (session: Session) => void;
  onLog: (session: Session, entry: LogEntry) => void;
  onCaptcha: (session: Session, captcha: PendingCaptcha | null) => void;
  onSnapshot: (session: Session) => void;
  onDirty: (session: Session) => void;
}

export interface SessionInit {
  accountId: string;
  userId: string;
  name: string;
  token: string;
  channelId: string;
  config: AccountConfig;
  stats: AccountStats;
}

interface QueueItem {
  id: number;
  content: string;
  priority: number;
  source: string;
  game?: GameKey;
  bet?: number;
}

interface QueueViewItem {
  id: number;
  content: string;
  source: string;
  priority: number;
}

interface CurrentCommand extends QueueViewItem {
  startedAt: number;
  phase: 'preparing' | 'sending';
}

interface RuntimeTask {
  id: string;
  priority: number;
  nextAt: number;
  queued: boolean;
  interval: () => number;
  build: () => { content: string; game?: GameKey; bet?: number } | null;
  enabled: () => boolean;
}

const SHORTFORMS: Record<string, string> = {
  hunt: 'h',
  battle: 'b',
  coinflip: 'cf',
  slots: 's',
  huntbot: 'hb',
  sacrifice: 'sc',
  inventory: 'inv',
  lootbox: 'lb',
  crate: 'wc',
};

const GAMBLE_ORDER: GameKey[] = ['coinflip', 'slots', 'blackjack'];

function toSimpleMessage(raw: any): SimpleMessage {
  const embeds = Array.isArray(raw.embeds) ? raw.embeds : [];
  return {
    id: String(raw.id ?? ''),
    content: String(raw.content ?? ''),
    embeds: embeds.map((embed: any) => ({
      title: String(embed?.title ?? ''),
      description: String(embed?.description ?? ''),
      authorName: String(embed?.author?.name ?? ''),
      footer: String(embed?.footer?.text ?? ''),
      fields: Array.isArray(embed?.fields)
        ? embed.fields.map((field: any) => ({
            name: String(field?.name ?? ''),
            value: String(field?.value ?? ''),
          }))
        : [],
      imageUrl: embed?.image?.url ?? embed?.thumbnail?.url ?? null,
      url: embed?.url ?? null,
    })),
    attachmentUrls: (() => {
      try {
        return Array.from(raw.attachments?.values?.() ?? [])
          .map((attachment: any) => attachment?.url)
          .filter((url: unknown): url is string => typeof url === 'string');
      } catch {
        return [];
      }
    })(),
  };
}

function fmt(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function formatSeconds(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '', seconds && !hours ? `${seconds}s` : '']
    .filter(Boolean)
    .join(' ') || '0s';
}

export class Session {
  readonly accountId: string;
  readonly userId: string;
  name: string;
  channelId: string;
  config: AccountConfig;
  stats: AccountStats;

  status: RunnerStatus = 'stopped';
  statusDetail = '';
  pendingCaptcha: PendingCaptcha | null = null;

  private readonly token: string;
  private readonly callbacks: SessionCallbacks;

  private client: any = null;
  private channel: any = null;
  private running = false;
  private starting = false;
  private paused = false;
  private pauseReason = '';
  private throttleUntil = 0;
  private lastSentAt = 0;
  private queue: QueueItem[] = [];
  private currentCommand: CurrentCommand | null = null;
  private autoHuntUntil = 0;
  private queueSeq = 0;
  private tasks: RuntimeTask[] = [];
  private loopTimer: NodeJS.Timeout | null = null;
  private workerActive = false;
  private expectation: { kind: string; until: number } | null = null;

  private betManager: BetManager;
  private activeGamble: { game: GameKey; bet: number; at: number } | null = null;
  private gambleIndex = 0;
  private gamblingHalted = false;
  private readonly rppUnavailableUntil = new Map<string, number>();

  private lastEventAt: Partial<Record<'hunt' | 'battle' | 'gamble' | 'daily' | 'quest', number>> = {};
  private processedMessages = new Map<string, number>();

  private consecutiveErrors = 0;
  private breakUntil = 0;
  private nextBreakAt = 0;
  private activeElapsedMs = 0;
  private nextBreakAtActiveMs = 0;
  private humanBreakActive = false;
  private cashPollAt = 0;
  private snapshotAt = 0;
  private statsFlushAt = 0;
  private statsDirty = false;
  private startedAtMs: number | null = null;
  private lastTickAt = Date.now();

  constructor(init: SessionInit, callbacks: SessionCallbacks) {
    this.accountId = init.accountId;
    this.userId = init.userId;
    this.name = init.name;
    this.channelId = init.channelId;
    this.token = init.token;
    this.config = init.config;
    this.stats = init.stats;
    this.callbacks = callbacks;
    this.betManager = new BetManager(() => this.config.gambling, () => this.stats.cash);
    this.rebuildTasks();
  }

  /* ------------------------------------------------------------- lifecycle */

  async start(): Promise<void> {
    if (this.running || this.starting) return;
    this.starting = true;
    this.running = true;
    this.gamblingHalted = false;
    this.setStatus('connecting', 'Logging in');

    let clientOptions: Record<string, unknown> = {};
    try {
      const fingerprint = await getDiscordFingerprint();
      clientOptions = {
        http: { headers: { 'User-Agent': fingerprint.userAgent } },
        ws: {
          properties: {
            os: 'Windows',
            browser: 'Chrome',
            browser_user_agent: fingerprint.userAgent,
            browser_version: fingerprint.browserVersion,
            client_build_number: fingerprint.buildNumber,
          },
        },
      };
      this.log(
        'info',
        'SYSTEM',
        `Discord client metadata refreshed (Chrome ${fingerprint.browserVersion}, build ${fingerprint.buildNumber})`,
      );
    } catch (error: any) {
      this.log('warn', 'SYSTEM', `Could not refresh Discord client metadata: ${error?.message ?? error}`);
    }

    try {
      this.client = new Client({ patchVoice: false, ...clientOptions } as any);
    } catch {
      this.client = new Client(clientOptions as any);
    }

    const authMatch = this.token.match(/^(Bot|Bearer)\s+(.+)$/i);
    if (authMatch && this.client.rest?.getAuth) {
      const authScheme = authMatch[1];
      const authToken = authMatch[2];
      this.client.rest.getAuth = () => `${authScheme} ${this.client?.token ?? authToken}`;
    }

    this.client.on('ready', () => {
      void this.onReady();
    });
    this.client.on('messageCreate', (message: any) => {
      void this.onMessage(message);
    });
    if (typeof this.client.on === 'function') {
      this.client.on('messageUpdate', (_before: any, after: any) => {
        void this.onMessage(after);
      });
      this.client.on('error', (error: any) => {
        this.log('error', 'SYSTEM', `Client error: ${error?.message ?? error}`);
      });
      this.client.on('warn', (warning: any) => {
        this.log('warn', 'SYSTEM', `Client warning: ${warning}`);
      });
    }

    try {
      await Promise.race([
        this.client.login(this.token),
        new Promise((_resolve, reject) => setTimeout(() => reject(new Error('Login timed out after 45s')), 45_000)),
      ]);
    } catch (error: any) {
      const message = String(error?.message ?? error);
      this.log('error', 'SYSTEM', `Login failed: ${message}`);
      this.running = false;
      this.starting = false;
      this.setStatus('error', message.slice(0, 180));
      this.safeDestroy();
      return;
    }
    this.starting = false;
  }

  private async onReady(): Promise<void> {
    if (!this.running) return;
    try {
      this.channel =
        this.client.channels.cache.get(this.channelId) ??
        (await this.client.channels.fetch(this.channelId));
    } catch (error: any) {
      this.log('error', 'SYSTEM', `Cannot resolve channel ${this.channelId}: ${error?.message ?? error}`);
      this.setStatus('error', 'Channel not found or no access');
      return;
    }

    const me = this.client.user;
    this.startedAtMs = Date.now();
    this.stats.startedAt = this.startedAtMs;
    this.stats.lastActiveAt = Date.now();
    this.activeElapsedMs = 0;
    this.nextBreakAtActiveMs = this.config.stealth.breaks.intervalMinutes * 60_000;
    this.nextBreakAt = Date.now() + this.config.stealth.breaks.intervalMinutes * 60_000;
    this.cashPollAt = Date.now() + 5 * 60_000;
    this.snapshotAt = Date.now() + 60_000;
    this.markDirty();
    this.setStatus('online', `Connected as ${me?.username ?? 'unknown'}`);
    this.log('success', 'SYSTEM', `Online as ${me?.username ?? 'unknown'} — channel ${this.channelId}`);
    this.startLoops();

    const invalidCashBaseline =
      !Number.isSafeInteger(this.stats.cash) ||
      (this.stats.gambling.rounds === 0 &&
        this.stats.startCash === Number.MAX_SAFE_INTEGER &&
        this.stats.peakCash === Number.MAX_SAFE_INTEGER);
    if (this.config.gambling.enabled && (this.stats.cashSyncedAt === null || invalidCashBaseline)) {
      this.log('info', 'CASH', 'Requesting a fresh OwO balance before gambling');
      this.enqueue(this.normalize('owo cash'), 2, 'cash-sync');
    }

  }

  async stop(reason = 'Stopped by operator'): Promise<void> {
    if (!this.running) {
      this.setStatus('stopped', reason);
      return;
    }
    this.running = false;
    this.stopLoops();
    this.flushStats(true);
    this.pendingCaptcha = null;
    this.callbacks.onCaptcha(this, null);
    this.safeDestroy();
    this.queue = [];
    this.setStatus('stopped', reason);
    this.log('info', 'SYSTEM', reason);
  }

  private safeDestroy(): void {
    try {
      this.client?.destroy?.();
    } catch {
      /* ignore */
    }
    this.client = null;
    this.channel = null;
  }

  applyConfig(config: AccountConfig): void {
    const channelChanged = config.general.owoBotId !== this.config.general.owoBotId;
    this.config = config;
    this.rebuildTasks();
    if (config.gambling.enabled) this.gamblingHalted = false;
    if (this.running && channelChanged) {
      this.log('warn', 'SYSTEM', 'Bot id changed — reconnecting to apply');
      void this.restart();
    }
  }

  async restart(): Promise<void> {
    await this.stop('Restarting');
    await this.start();
  }

  setPaused(paused: boolean, reason = 'Paused by operator'): void {
    this.paused = paused;
    this.pauseReason = paused ? reason : '';
    if (paused) {
      this.log('warn', 'SYSTEM', `Paused: ${reason}`);
      this.setStatus('paused', reason);
    } else {
      this.log('info', 'SYSTEM', 'Resumed');
      this.setStatus(
        this.pendingCaptcha ? 'captcha' : this.humanBreakActive ? 'paused' : 'online',
        this.humanBreakActive ? 'Human break' : 'Resumed',
      );
    }
  }

  /** Resolve a captcha: with an answer it is typed into the channel, without it we just resume. */
  async resolveCaptcha(answer?: string): Promise<void> {
    const captcha = this.pendingCaptcha;
    if (!captcha) return;
    const trimmed = (answer ?? '').trim();
    if (trimmed) {
      this.enqueue(trimmed, 1, 'captcha');
      await sleep(1500);
    }
    this.pendingCaptcha = null;
    this.callbacks.onCaptcha(this, null);
    this.paused = false;
    this.pauseReason = '';
    this.stats.captchas += 1;
    this.markDirty();
    this.setStatus(this.humanBreakActive ? 'paused' : 'online', this.humanBreakActive ? 'Human break' : 'Captcha cleared');
    this.log('success', 'SECURITY', trimmed ? 'Captcha answered from dashboard' : 'Captcha marked solved');
  }

  resetGambling(): void {
    this.gamblingHalted = false;
    this.activeGamble = null;
    this.betManager.reset();
    if (this.stats.gambling.stopReason) {
      this.stats.gambling.stopReason = null;
      this.markDirty();
    }
    this.log('info', 'GAMBLING', 'Gambling state reset');
  }

  /** Manual command from the dashboard. */
  sendManual(content: string): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    this.enqueue(this.normalize(trimmed), 0, 'manual');
  }

  snapshotPayload() {
    const upcomingCommands = this.tasks
      .filter((task) => task.enabled() && !task.queued && task.nextAt > Date.now())
      .map((task) => ({ source: task.id, content: this.previewTask(task.id), nextAt: task.nextAt }))
      .sort((a, b) => a.nextAt - b.nextAt)
      .slice(0, 10);
    return {
      accountId: this.accountId,
      name: this.name,
      channelId: this.channelId,
      status: this.status,
      statusDetail: this.statusDetail,
      stats: this.stats,
      captcha: this.pendingCaptcha,
      uptimeMs: this.startedAtMs ? Date.now() - this.startedAtMs : 0,
      throttleUntil: this.throttleUntil,
      nextBreakAt: this.nextBreakAt,
      breakUntil: this.breakUntil,
      gamblingHalted: this.gamblingHalted,
      queueSize: this.queue.length,
      currentCommand: this.currentCommand,
      commandQueue: this.queue.map(({ id, content, source, priority }) => ({ id, content, source, priority })),
      upcomingCommands,
    };
  }

  private previewTask(taskId: string): string {
    const cfg = this.config;
    switch (taskId) {
      case 'hunt': return this.normalize(cfg.advanced.templates.hunt);
      case 'battle': return this.normalize(cfg.advanced.templates.battle);
      case 'owo': return this.normalize(cfg.advanced.templates.owo);
      case 'daily': return this.normalize('owo daily');
      case 'pray': return this.normalize('owo pray');
      case 'quest': return this.normalize('owo quest');
      case 'rpp': {
        const command = cfg.utility.rpp.commands.find((item) => (this.rppUnavailableUntil.get(item) ?? 0) <= Date.now());
        return command ? this.normalize(`owo ${command}`) : 'RPP command (waiting for cooldown)';
      }
      case 'autosell': return this.normalize(`owo sell ${cfg.utility.autoSell.rarity}`);
      case 'gems': {
        const gemId = cfg.utility.gems.gemIds.split(/[\s,]+/).map((item) => item.trim()).find(Boolean);
        return gemId ? this.normalize(`owo use ${gemId}`) : 'Gem use (no gem ID configured)';
      }
      case 'huntbot': return this.normalize(`owo huntbot ${Math.floor(cfg.utility.huntbot.budget)}`);
      case 'cookie': return this.normalize(`owo cookie ${cfg.utility.cookie.targetId}`);
      case 'gamble': return 'Gambling command (game and bet selected when due)';
      default: {
        if (taskId.startsWith('extra:')) {
          const extra = cfg.advanced.extraCommands.find((item) => `extra:${item.id}` === taskId);
          if (extra) return this.normalize(extra.content);
        }
        return taskId;
      }
    }
  }

  dispose(): void {
    this.running = false;
    this.stopLoops();
    this.safeDestroy();
  }

  /* ----------------------------------------------------------------- loops */

  private startLoops(): void {
    this.stopLoops();
    this.lastTickAt = Date.now();
    this.loopTimer = setInterval(() => this.tick(), 1000);
    void this.worker();
    this.log('info', 'SYSTEM', 'Scheduler started');
  }

  private stopLoops(): void {
    if (this.loopTimer) clearInterval(this.loopTimer);
    this.loopTimer = null;
  }

  private tick(): void {
    const now = Date.now();
    const delta = Math.max(0, now - this.lastTickAt);
    this.lastTickAt = now;

    if (this.status === 'online') {
      this.activeElapsedMs += delta;
      this.stats.grindSeconds += delta / 1000;
      this.stats.lastActiveAt = now;
      this.markDirty();
    }

    if (!this.config.stealth.breaks.enabled) {
      this.breakUntil = 0;
      if (this.humanBreakActive) {
        this.humanBreakActive = false;
        this.setStatus(this.paused ? 'paused' : this.pendingCaptcha ? 'captcha' : 'online', 'Break disabled');
      }
      this.nextBreakAtActiveMs = this.activeElapsedMs + this.config.stealth.breaks.intervalMinutes * 60_000;
      this.nextBreakAt = now + this.config.stealth.breaks.intervalMinutes * 60_000;
    }

    if (this.humanBreakActive) {
      if (now >= this.breakUntil) {
        this.breakUntil = 0;
        this.humanBreakActive = false;
        this.nextBreakAtActiveMs = this.activeElapsedMs + this.config.stealth.breaks.intervalMinutes * 60_000;
        this.nextBreakAt = now + this.config.stealth.breaks.intervalMinutes * 60_000;
        this.stats.lastActiveAt = now;
        this.log('info', 'STEALTH', 'Break finished — resuming grind');
        this.setStatus(this.paused ? 'paused' : this.pendingCaptcha ? 'captcha' : 'online', 'Resumed after break');
      } else {
        return;
      }
    }

    if (this.paused || this.pendingCaptcha) return;
    if (
      this.config.stealth.breaks.enabled &&
      !this.humanBreakActive &&
      this.activeElapsedMs >= this.nextBreakAtActiveMs
    ) {
      this.breakUntil = now + this.config.stealth.breaks.durationMinutes * 60_000;
      this.humanBreakActive = true;
      this.log('info', 'STEALTH', `Human break: ${this.config.stealth.breaks.durationMinutes} min`);
      this.setStatus('paused', 'Human break');
      return;
    }

    if (this.config.gambling.enabled) {
      if (now >= this.cashPollAt) {
        this.cashPollAt = now + 5 * 60_000;
        this.enqueue(this.normalize('owo cash'), 2, 'cash-poll');
      }
    }

    for (const task of this.tasks) {
      if (!task.enabled() || task.queued) continue;
      if (now < task.nextAt) continue;
      if (this.queue.length > 40) break;
      let built: { content: string; game?: GameKey; bet?: number } | null = null;
      try {
        built = task.build();
      } catch (error: any) {
        this.log('error', 'TASK', `${task.id}: ${error?.message ?? error}`);
      }
      if (!built) {
        task.nextAt = now + task.interval();
        continue;
      }
      if (task.id === 'gamble') {
        this.activeGamble = built.game ? { game: built.game, bet: built.bet ?? 0, at: now } : null;
      }
      task.queued = true;
      this.enqueue(built.content, task.priority, task.id, built.game, built.bet);
    }

    if (now >= this.snapshotAt) {
      this.snapshotAt = now + 60_000;
      this.callbacks.onSnapshot(this);
    }
    if (this.statsDirty && now >= this.statsFlushAt) {
      this.flushStats();
    }
  }

  private async worker(): Promise<void> {
    if (this.workerActive) return;
    this.workerActive = true;
    while (this.running) {
      if (this.paused || this.pendingCaptcha || this.humanBreakActive) {
        await sleep(600);
        continue;
      }
      const item = this.dequeue();
      if (!item) {
        await sleep(250);
        continue;
      }
      this.currentCommand = { ...this.queueView(item), startedAt: Date.now(), phase: 'preparing' };
      this.publishQueue();
      try {
        await this.deliver(item);
      } catch (error: any) {
        const status = error?.httpStatus ?? error?.status;
        const code = error?.code;
        const route = [error?.method, error?.path].filter(Boolean).join(' ');
        const details = status
          ? ` [HTTP ${status}${code !== undefined ? `, code ${code}` : ''}${route ? `, ${route}` : ''}]`
          : '';
        this.log('error', 'SEND', `Failed to send "${item.content}": ${error?.message ?? error}${details}`);
      } finally {
        this.currentCommand = null;
        const task = this.tasks.find((candidate) => candidate.id === item.source);
        if (task) {
          task.queued = false;
          task.nextAt = Date.now() + task.interval();
        }
        this.publishQueue();
      }
    }
    this.workerActive = false;
  }

  private enqueue(content: string, priority: number, source: string, game?: GameKey, bet?: number): void {
    if (!this.running) return;
    if (this.queue.some((item) => item.content === content && item.source === source)) return;
    this.queue.push({ id: ++this.queueSeq, content, priority, source, game, bet });
    this.queue.sort((a, b) => a.priority - b.priority || a.id - b.id);
    this.publishQueue();
  }

  private queueView(item: QueueItem): QueueViewItem {
    return { id: item.id, content: item.content, source: item.source, priority: item.priority };
  }

  private publishQueue(): void {
    this.callbacks.onStats(this);
  }

  private dequeue(): QueueItem | null {
    return this.queue.shift() ?? null;
  }

  private async deliver(item: QueueItem): Promise<void> {
    while (this.running && (this.paused || this.pendingCaptcha || this.humanBreakActive)) {
      await sleep(500);
    }
    if (!this.running) return;

    const now = Date.now();
    if (this.throttleUntil > now) {
      await sleep(Math.min(15_000, this.throttleUntil - now));
      if (this.throttleUntil > Date.now()) return;
    }

    const gap = this.config.stealth.typingSimulation
      ? (item.priority <= 1 ? 1200 : this.config.stealth.minCommandGap * 1000)
      : 0;
    const wait = this.lastSentAt + gap - Date.now();
    if (wait > 0) await sleep(wait);

    if (!this.channel) {
      try {
        this.channel =
          this.client?.channels?.cache?.get(this.channelId) ??
          (await this.client?.channels?.fetch(this.channelId));
      } catch {
        this.channel = null;
      }
    }
    if (!this.channel) {
      this.log('error', 'SEND', `Channel ${this.channelId} unavailable`);
      return;
    }

    if (this.currentCommand) {
      this.currentCommand.phase = 'sending';
      this.publishQueue();
    }
    const typingSeconds = await humanSend(this.channel, item.content, this.config.stealth);
    this.lastSentAt = Date.now();
    this.stats.commands += 1;
    this.consecutiveErrors = 0;
    if (item.source === 'daily') this.stats.lastDailyAt = Date.now();
    this.markDirty();

    if (/\bowo\b\s*$|^owo$/i.test(item.content)) this.stats.owoCount += 1;
    if (item.game) this.activeGamble = { game: item.game, bet: item.bet ?? 0, at: Date.now() };
    this.setExpectation(item.content);

    const note = typingSeconds > 0 ? ` (${typingSeconds}s typing)` : '';
    this.log('cmd', 'COMMAND', `→ ${item.content}${note}`);
  }

  private setExpectation(content: string): void {
    const lower = content.toLowerCase();
    let kind: string | null = null;
    if (/\bcash\b/.test(lower)) kind = 'cash';
    else if (/\bdaily\b/.test(lower)) kind = 'daily';
    else if (/\bquest\b|checklist/.test(lower)) kind = 'quest';
    else if (/\bhunt\b|\bh$/.test(lower)) kind = 'hunt';
    else if (/\bbattle\b|\bb$/.test(lower)) kind = 'battle';
    else if (/cf |coinflip|slots|\bs |\bbj\b|blackjack/.test(lower)) kind = 'gamble';
    this.expectation = kind ? { kind, until: Date.now() + 25_000 } : null;
  }

  private consumeExpectation(): string | null {
    if (!this.expectation) return null;
    if (this.expectation.until < Date.now()) {
      this.expectation = null;
      return null;
    }
    const kind = this.expectation.kind;
    this.expectation = null;
    return kind;
  }

  /* --------------------------------------------------------------- messages */

  private async onMessage(raw: any): Promise<void> {
    if (!this.running) return;
    if (!raw) return;
    const authorId = String(raw.author?.id ?? '');
    if (authorId !== this.config.general.owoBotId) return;
    if (String(raw.channel?.id ?? '') !== this.channelId) return;

    const simple = toSimpleMessage(raw);
    const dedupeKey = `${simple.id}:${simple.content.length}:${simple.embeds.length}:${simple.embeds[0]?.footer ?? ''}`;
    const seen = this.processedMessages.get(dedupeKey);
    if (seen && Date.now() - seen < 3000) return;
    this.processedMessages.set(dedupeKey, Date.now());
    if (this.processedMessages.size > 300) {
      const cutoff = Date.now() - 60_000;
      for (const [key, ts] of this.processedMessages) if (ts < cutoff) this.processedMessages.delete(key);
    }

    const expected = this.consumeExpectation();
    const insight = parseOwO(simple, { expected: expected as any, selfUsername: this.name });
    const text = flattenMessage(simple);
    const messageId = simple.id;

    if (insight.autoHunt) {
      const task = this.tasks.find((item) => item.id === 'huntbot');
      if (task) {
        if (insight.autoHunt.state === 'running') {
          const delaySeconds = insight.autoHunt.remainingSeconds ?? Math.max(60, this.config.utility.huntbot.intervalMinutes * 60);
          this.autoHuntUntil = Date.now() + delaySeconds * 1000 + 30_000;
          task.nextAt = this.autoHuntUntil;
        } else {
          this.autoHuntUntil = 0;
          task.nextAt = Date.now() + 20_000;
        }
      }
      const progress = insight.autoHunt.progressPercent === null ? '' : ` — ${insight.autoHunt.progressPercent}% done`;
      const animals = insight.autoHunt.animalsCaptured === null ? '' : `, ${insight.autoHunt.animalsCaptured} animals captured`;
      const remaining = insight.autoHunt.remainingSeconds === null ? '' : `, back in ${formatSeconds(insight.autoHunt.remainingSeconds)}`;
      this.log('info', 'HUNTBOT', insight.autoHunt.state === 'running'
        ? `AutoHunt is running${progress}${animals}${remaining}`
        : 'AutoHunt returned with rewards');
    }

    if (expected === 'cash' && insight.cash === null) {
      this.log('warn', 'CASH', 'Could not read the balance from OwO response; saved balance was left unchanged');
    }

    if (this.config.utility.rpp.enabled) {
      const exhausted = /too tired to run/i.test(text)
        ? 'run'
        : /garden is out of carrots/i.test(text)
          ? 'piku'
          : /no puppies/i.test(text)
            ? 'pup'
            : /tomorrow|too many/i.test(text) && /(?:o|owo)\s+run\b/i.test(text)
              ? 'run'
              : /tomorrow|too many/i.test(text) && /(?:o|owo)\s+piku\b/i.test(text)
                ? 'piku'
                : /tomorrow|too many/i.test(text) && /(?:o|owo)\s+pup\b/i.test(text)
                  ? 'pup'
                  : null;
      if (exhausted && this.config.utility.rpp.commands.includes(exhausted)) {
        this.rppUnavailableUntil.set(exhausted, Date.now() + 24 * 60 * 60_000);
        this.log('info', 'RPP', `${exhausted} unavailable; retrying after 24 hours`);
      }
    }

    /* slow-down / rate limit */
    if (insight.slowDownSeconds !== null) {
      const seconds = Math.max(1, insight.slowDownSeconds);
      this.throttleUntil = Date.now() + seconds * 1000;
      this.log('warn', 'COOLDOWN', `OwO throttled — waiting ${seconds}s`);
      if (this.config.security.pauseOnSlowdown && seconds > 90) {
        this.setPaused(true, `OwO cooldown ${seconds}s`);
      }
      return;
    }

    /* captcha */
    if (insight.captcha) {
      if (this.config.security.pauseOnCaptcha) {
        this.pendingCaptcha = {
          id: `${messageId}-${Date.now()}`,
          prompt: insight.captcha.prompt,
          imageUrl: insight.captcha.imageUrl,
          url: insight.captcha.url,
          messageId,
          channelId: this.channelId,
          createdAt: Date.now(),
        };
        this.paused = true;
        this.pauseReason = 'Captcha required';
        this.setStatus('captcha', 'Captcha requires manual solve');
        this.callbacks.onCaptcha(this, this.pendingCaptcha);
        this.log('security', 'SECURITY', 'Captcha detected — automation paused');
        void this.notifyWebhook(`⚠️ **${this.name}** needs a captcha solved in Midzett Tools.`);
        return;
      }
      this.log('warn', 'SECURITY', 'Captcha detected (auto-pause disabled)');
    }

    if (/you (?:have been|are) banned|banned from using|account (?:has been )?flagged/i.test(text)) {
      this.paused = true;
      this.setStatus('error', 'OwO flagged this account');
      this.log('security', 'SECURITY', 'Ban/flag warning detected — stopped sending commands');
      void this.notifyWebhook(`🚫 **${this.name}** received a ban/flag warning from OwO.`);
      return;
    }

    /* auto open crates / lootboxes */
    if (this.config.utility.autoOpen.enabled && insight.autoOpen) {
      if (insight.autoOpen === 'crate' && this.config.utility.autoOpen.crates) {
        setTimeout(() => this.enqueue(this.normalize('owo crate'), 2, 'open-crate'), 1600);
      }
      if (insight.autoOpen === 'lootbox' && this.config.utility.autoOpen.lootboxes) {
        setTimeout(() => this.enqueue(this.normalize('owo lootbox'), 2, 'open-lootbox'), 1600);
      }
    }
    if (insight.noCrates) this.log('info', 'OPEN', 'No weapon crates available');
    if (insight.noLootboxes) this.log('info', 'OPEN', 'No lootboxes available');

    /* too tired */
    if (insight.tooTired) {
      this.throttleUntil = Math.max(this.throttleUntil, Date.now() + 60_000);
      this.log('warn', 'COOLDOWN', 'Pet too tired — pausing 60s');
    }

    /* gambling: blackjack reaction first */
    if (insight.blackjack && this.config.gambling.enabled && this.config.gambling.games.blackjack) {
      await this.handleBlackjack(raw, insight);
    }

    if (insight.gamble && insight.gamble.outcome) {
      this.resolveGamble(insight.gamble.game, insight.gamble.outcome, insight.gamble.amount);
    } else if (insight.gamble && insight.gamble.game !== 'blackjack' && !insight.gamble.outcome) {
      this.log('warn', 'GAMBLING', `Unrecognised ${insight.gamble.game} response: ${text.slice(0, 120)}`);
    }

    /* hunt */
    if (insight.hunt) {
      this.recordEvent('hunt', () => {
        this.stats.hunts += 1;
        const label = [insight.hunt?.rarity, insight.hunt?.animal].filter(Boolean).join(' ');
        if (insight.hunt?.rarity) {
          this.stats.animals[insight.hunt.rarity] = (this.stats.animals[insight.hunt.rarity] ?? 0) + 1;
        }
        this.pushRecent('hunt', label ? `Caught ${label}` : 'Hunt complete');
        this.log('success', 'HUNT', label ? `Found ${label}` : 'Hunt confirmed');
      });
    }

    /* battle */
    if (insight.battle) {
      this.recordEvent('battle', () => {
        this.stats.battles += 1;
        if (insight.battle?.won) {
          this.stats.battleWins += 1;
          this.log('success', 'BATTLE', `Victory${insight.battle.streak ? ` — streak ${insight.battle.streak}` : ''}`);
        } else {
          this.stats.battleLosses += 1;
          this.log('warn', 'BATTLE', 'Battle lost');
        }
        this.pushRecent('battle', insight.battle?.won ? 'Battle won' : 'Battle lost');
      });
    }

    /* cash sync */
    if (insight.cash !== null) {
      this.updateCash(insight.cash, 'response');
    }

    /* daily */
    if (insight.dailyReward !== null) {
      this.recordEvent('daily', () => {
        this.pushRecent('daily', `Daily reward ${fmt(insight.dailyReward ?? 0)}`);
        this.log('success', 'DAILY', `Daily collected: ${fmt(insight.dailyReward ?? 0)} cowoncy`);
        this.updateCash(this.stats.cash + (insight.dailyReward ?? 0), 'daily');
      });
    }
    if (insight.dailyWaitSeconds && insight.dailyWaitSeconds > 60) {
      const task = this.tasks.find((item) => item.id === 'daily');
      if (task) task.nextAt = Date.now() + (insight.dailyWaitSeconds + 30) * 1000;
      this.log('info', 'DAILY', `Next daily in ${Math.ceil(insight.dailyWaitSeconds / 60)} min`);
    }

    /* xp */
    if (insight.xpGained) {
      this.stats.xp += insight.xpGained;
      this.stats.level = Math.max(this.stats.level, Math.floor(Math.sqrt(this.stats.xp / 50)));
      this.markDirty();
    }

    /* quest */
    if (insight.questCompleted) {
      this.recordEvent('quest', () => {
        this.stats.quests += 1;
        this.pushRecent('quest', 'Quest completed');
        this.log('success', 'QUEST', 'Quest completed');
      });
    } else if (insight.questPrompt && this.config.utility.quest.autoChecklist) {
      this.handleQuestPrompt(text);
    }
  }

  private async handleBlackjack(raw: any, insight: OwOInsight): Promise<void> {
    const table = insight.blackjack;
    if (!table || table.finished || table.dealer === null || table.player === null) return;
    const move = blackjackMove(table.dealer, table.player, table.soft);
    const reaction = move === 'hit' ? '👊' : '🛑';
    await sleep(randomBetween(800, 2200));
    try {
      await raw.react(reaction);
      this.log('info', 'BLACKJACK', `Dealer ${table.dealer} vs ${table.player}${table.soft ? '*' : ''} → ${move.toUpperCase()}`);
    } catch (error: any) {
      this.log('error', 'BLACKJACK', `Reaction failed: ${error?.message ?? error}`);
    }
  }

  private resolveGamble(game: GameKey, outcome: GameOutcome, amountFromMessage: number | null): void {
    let active = this.activeGamble;
    if (!active || Date.now() - active.at > 5 * 60_000) {
      if (active) this.activeGamble = null;
      active = { game, bet: this.betManager.nextBet(game), at: Date.now() };
    }

    const bet = Math.max(1, Math.floor(active.bet || this.config.gambling.baseBet));
    const g = this.stats.gambling;
    g.rounds += 1;

    if (outcome === 'win') {
      const won = amountFromMessage ?? bet;
      g.wins += 1;
      g.net += won;
      g.won += won;
      g.streak = g.streak >= 0 ? g.streak + 1 : 1;
      g.bestStreak = Math.max(g.bestStreak, g.streak);
      g.biggestWin = Math.max(g.biggestWin, won);
      this.updateCash(this.stats.cash + won, 'gamble');
      this.log('success', 'GAMBLING', `WON ${fmt(won)} on ${game} (bet ${fmt(bet)})`);
      this.pushRecent('gamble', `Won ${fmt(won)} · ${game}`);
    } else if (outcome === 'loss') {
      const lost = amountFromMessage ?? bet;
      g.losses += 1;
      g.net -= lost;
      g.lost += lost;
      g.streak = g.streak <= 0 ? g.streak - 1 : -1;
      g.worstStreak = Math.min(g.worstStreak, g.streak);
      this.updateCash(Math.max(0, this.stats.cash - lost), 'gamble');
      this.log('warn', 'GAMBLING', `LOST ${fmt(lost)} on ${game} (bet ${fmt(bet)})`);
    } else {
      g.ties += 1;
    }

    g.wagered += bet;
    g.lastOutcome = outcome;
    this.betManager.report(game, outcome, bet);
    this.activeGamble = null;
    this.stats.gamblesResolved += 1;
    this.markDirty();

    if (this.stats.cash > 0) this.checkGamblingStops();

  }

  private checkGamblingStops(): void {
    const cfg = this.config.gambling;
    const g = this.stats.gambling;
    const profit = this.stats.cash - this.stats.startCash;
    let reason: string | null = null;

    if (cfg.stopLoss > 0 && this.stats.cash <= cfg.stopLoss) reason = `Stop-loss hit at ${fmt(this.stats.cash)}`;
    else if (cfg.takeProfit > 0 && profit >= cfg.takeProfit) reason = `Take-profit hit (+${fmt(profit)})`;
    else if (cfg.maxRounds > 0 && g.rounds >= cfg.maxRounds) reason = `${cfg.maxRounds} rounds reached`;

    if (reason) {
      this.gamblingHalted = true;
      g.stopReason = reason;
      this.log('info', 'GAMBLING', `Session stopped: ${reason}`);
      this.markDirty();
    }
  }

  private updateCash(value: number, source: string): void {
    if (!Number.isFinite(value) || value < 0) return;
    const previous = this.stats.cash;
    const invalidBaseline =
      source === 'response' &&
      this.stats.gambling.rounds === 0 &&
      this.stats.startCash === Number.MAX_SAFE_INTEGER &&
      this.stats.peakCash === Number.MAX_SAFE_INTEGER;
    this.stats.cash = Math.round(value);
    this.stats.cashSyncedAt = Date.now();
    if (invalidBaseline) {
      this.stats.startCash = this.stats.cash;
      this.stats.peakCash = this.stats.cash;
      this.log('warn', 'CASH', 'Replaced an unsafe saved cash baseline with the fresh OwO balance');
    } else {
      this.stats.peakCash = Math.max(this.stats.peakCash, this.stats.cash);
      if (this.stats.startCash === 0 && source !== 'daily') this.stats.startCash = this.stats.cash;
    }
    if (previous !== this.stats.cash) {
      this.log('info', 'CASH', `${fmt(previous)} → ${fmt(this.stats.cash)}`);
    }
    this.markDirty();
  }

  private handleQuestPrompt(text: string): void {
    if (/say\s+"?owo"?/.test(text)) {
      this.enqueue('owo', 4, 'quest-owo');
      return;
    }
    if (/gamble/.test(text) && this.config.gambling.enabled && !this.gamblingHalted) {
      const game = this.pickGame();
      if (game) this.enqueue(this.buildGambleCommand(game), 4, 'quest-gamble', game, this.betManager.nextBet(game));
    }
  }

  private recordEvent(kind: 'hunt' | 'battle' | 'gamble' | 'daily' | 'quest', fn: () => void): void {
    const now = Date.now();
    const last = this.lastEventAt[kind] ?? 0;
    if (now - last < 4000) return;
    this.lastEventAt[kind] = now;
    fn();
    this.markDirty();
  }

  private pushRecent(kind: 'hunt' | 'battle' | 'gamble' | 'quest' | 'daily' | 'captcha' | 'system', text: string): void {
    this.stats.recent.push({ ts: Date.now(), kind, text });
    if (this.stats.recent.length > 40) this.stats.recent = this.stats.recent.slice(-40);
  }

  /* ------------------------------------------------------------------ tasks */

  private rebuildTasks(): void {
    const cfg = this.config;
    const now = Date.now();
    const tasks: RuntimeTask[] = [];

    const grind = (
      id: string,
      enabled: boolean,
      minDelay: number,
      maxDelay: number,
      priority: number,
      initialOffsetSeconds: number,
      build: () => string,
    ): RuntimeTask => ({
      id,
      priority,
      nextAt: now + initialOffsetSeconds * 1000,
      queued: false,
      interval: () => jitterDelay(minDelay, maxDelay),
      build: () => ({ content: this.normalize(build()) }),
      enabled: () => enabled,
    });

    tasks.push(
      grind('hunt', cfg.grinding.hunt.enabled, cfg.grinding.hunt.minDelay, cfg.grinding.hunt.maxDelay, 3, 5, () =>
        cfg.advanced.templates.hunt,
      ),
      grind('battle', cfg.grinding.battle.enabled, cfg.grinding.battle.minDelay, cfg.grinding.battle.maxDelay, 3, 10, () =>
        cfg.advanced.templates.battle,
      ),
      grind('owo', cfg.grinding.owo.enabled, cfg.grinding.owo.minDelay, cfg.grinding.owo.maxDelay, 1, 15, () =>
        cfg.advanced.templates.owo,
      ),
    );

    tasks.push({
      id: 'daily',
      priority: 4,
      nextAt: Math.max(now + 3000, (this.stats.lastDailyAt ?? 0) + 86_400_000),
      queued: false,
      interval: () => 86_400_000,
      build: () => ({ content: this.normalize('owo daily') }),
      enabled: () => cfg.utility.daily.enabled,
    });

    tasks.push({
      id: 'pray',
      priority: 3,
      nextAt: now + 20_000,
      queued: false,
      interval: () => jitterDelay(cfg.utility.pray.minDelay, cfg.utility.pray.maxDelay),
      build: () => ({ content: this.normalize('owo pray') }),
      enabled: () => cfg.utility.pray.enabled,
    });

    tasks.push({
      id: 'quest',
      priority: 4,
      nextAt: now + 10_000,
      queued: false,
      interval: () => cfg.utility.quest.intervalMinutes * 60_000,
      build: () => ({ content: this.normalize('owo quest') }),
      enabled: () => cfg.utility.quest.enabled,
    });

    tasks.push({
      id: 'rpp',
      priority: 3,
      nextAt: now + 15_000,
      queued: false,
      interval: () => cfg.utility.rpp.intervalSeconds * 1000,
      build: () => {
        const now = Date.now();
        const available = cfg.utility.rpp.commands.filter(
          (command) => (this.rppUnavailableUntil.get(command) ?? 0) <= now,
        );
        if (!available.length) return null;
        const command = available[randomInt(0, available.length - 1)];
        return { content: this.normalize(`owo ${command}`) };
      },
      enabled: () => cfg.utility.rpp.enabled && cfg.utility.rpp.commands.length > 0,
    });

    tasks.push({
      id: 'autosell',
      priority: 4,
      nextAt: now + 60_000,
      queued: false,
      interval: () => cfg.utility.autoSell.intervalMinutes * 60_000,
      build: () => ({ content: this.normalize(`owo sell ${cfg.utility.autoSell.rarity}`) }),
      enabled: () => cfg.utility.autoSell.enabled,
    });

    tasks.push({
      id: 'gems',
      priority: 2,
      nextAt: now + 45_000,
      queued: false,
      interval: () => cfg.utility.gems.intervalMinutes * 60_000,
      build: () => {
        const ids = cfg.utility.gems.gemIds
          .split(/[\s,]+/)
          .map((value) => value.trim())
          .filter(Boolean);
        if (!ids.length) return null;
        return { content: this.normalize(`owo use ${ids[Math.floor(Math.random() * ids.length)]}`) };
      },
      enabled: () => cfg.utility.gems.enabled,
    });

    tasks.push({
      id: 'huntbot',
      priority: 4,
      nextAt: now + 30_000,
      queued: false,
      interval: () => cfg.utility.huntbot.intervalMinutes * 60_000,
      build: () => ({
        content: this.normalize(`owo huntbot ${Math.floor(cfg.utility.huntbot.budget)}`),
      }),
      enabled: () => cfg.utility.huntbot.enabled && Date.now() >= this.autoHuntUntil,
    });

    tasks.push({
      id: 'cookie',
      priority: 4,
      nextAt: now + 60_000,
      queued: false,
      interval: () => cfg.utility.cookie.intervalMinutes * 60_000,
      build: () =>
        cfg.utility.cookie.targetId ? { content: this.normalize(`owo cookie ${cfg.utility.cookie.targetId}`) } : null,
      enabled: () => cfg.utility.cookie.enabled,
    });

    for (const extra of cfg.advanced.extraCommands) {
      if (!extra.enabled || !extra.content.trim()) continue;
      tasks.push({
        id: `extra:${extra.id}`,
        priority: 4,
        nextAt: now + 20_000,
        queued: false,
        interval: () => extra.intervalMinutes * 60_000 + randomInt(0, 30_000),
        build: () => ({ content: this.normalize(extra.content) }),
        enabled: () => true,
      });
    }

    if (cfg.gambling.enabled) {
      const games = GAMBLE_ORDER.filter((game) => cfg.gambling.games[game]);
      tasks.push({
        id: 'gamble',
        priority: 3,
        nextAt: now + 15_000,
        queued: false,
        interval: () => jitterDelay(cfg.gambling.minDelay, cfg.gambling.maxDelay),
        enabled: () => cfg.gambling.enabled && Boolean(games.length) && !this.gamblingHalted && !this.paused,
        build: () => {
          if (this.gamblingHalted) return null;
          if (this.activeGamble && Date.now() - this.activeGamble.at < 120_000) return null;
          if (this.stats.cashSyncedAt === null && this.stats.cash <= 0) {
            this.log('info', 'GAMBLING', 'Cash balance is not synced yet; waiting for owo cash response');
            return null;
          }
          if (this.stats.cash < cfg.gambling.minBalance) {
            this.log('info', 'GAMBLING', `Balance ${fmt(this.stats.cash)} is below minimum ${fmt(cfg.gambling.minBalance)}`);
            return null;
          }
          if (cfg.gambling.maxBalance > 0 && this.stats.cash > cfg.gambling.maxBalance) {
            this.log('info', 'GAMBLING', `Balance ${fmt(this.stats.cash)} is above maximum ${fmt(cfg.gambling.maxBalance)}`);
            return null;
          }
          if (this.stats.cash > 0) {
            if (cfg.gambling.stopLoss > 0 && this.stats.cash <= cfg.gambling.stopLoss) {
              this.checkGamblingStops();
              return null;
            }
            const profit = this.stats.cash - this.stats.startCash;
            if (cfg.gambling.takeProfit > 0 && profit >= cfg.gambling.takeProfit) {
              this.checkGamblingStops();
              return null;
            }
          }
          const game = this.pickGame();
          if (!game) return null;
          const bet = this.betManager.nextBet(game);
          this.log('info', 'GAMBLING', `Next ${game} bet: ${fmt(bet)} (${cfg.gambling.strategy})`);
          return { content: this.buildGambleCommand(game, bet), game, bet };
        },
      });
    }

    // Preserve existing schedule for tasks that survive a config change.
    const previous = new Map(this.tasks.map((task) => [task.id, { nextAt: task.nextAt, queued: task.queued }]));
    for (const task of tasks) {
      const old = previous.get(task.id);
      if (old) {
        if (old.nextAt > now) task.nextAt = Math.min(task.nextAt, old.nextAt);
        task.queued = old.queued;
      }
    }
    this.tasks = tasks;
  }

  private pickGame(): GameKey | null {
    const enabled = GAMBLE_ORDER.filter((game) => this.config.gambling.games[game]);
    if (!enabled.length) return null;
    const game = enabled[this.gambleIndex % enabled.length];
    this.gambleIndex += 1;
    return game;
  }

  private buildGambleCommand(game: GameKey, bet?: number): string {
    const cfg = this.config;
    const amount = Math.max(1, Math.floor(bet ?? this.betManager.nextBet(game)));
    const side = cfg.gambling.side === 'heads' ? (cfg.general.useShortforms ? 'h' : 'heads') : cfg.general.useShortforms ? 't' : 'tails';
    const template =
      game === 'coinflip'
        ? cfg.advanced.templates.coinflip
        : game === 'slots'
          ? cfg.advanced.templates.slots
          : cfg.advanced.templates.blackjack;
    return this.normalize(formatTemplate(template, { amount, side }));
  }

  private normalize(input: string): string {
    const cfg = this.config;
    let content = input.trim().replace(/\s+/g, ' ');
    if (!content) return content;
    const prefix = cfg.general.prefix.trim() || 'owo';
    const prefixLower = prefix.toLowerCase();
    const parts = content.split(' ');
    const head = parts[0].toLowerCase();

    // Built-in templates use OwO's canonical prefix; replace it when a custom prefix is set.
    if (head === prefixLower) {
      if (prefixLower !== 'owo' && parts[1]?.toLowerCase() === 'owo') parts.splice(1, 1);
    } else if (head === 'owo') {
      parts[0] = prefix;
    } else {
      parts.unshift(prefix);
    }

    if (cfg.general.useShortforms) {
      if (parts[0].toLowerCase() === prefixLower && parts.length > 1) {
        const command = parts[1].toLowerCase();
        const short = SHORTFORMS[command];
        if (short) parts[1] = short;
      }
    }

    content = parts.join(' ');
    if (content.toLowerCase() === `${prefixLower} owo`) return prefix;
    return content;
  }

  /* ------------------------------------------------------------- scheduling */

  private setStatus(status: RunnerStatus, detail: string): void {
    this.status = status;
    this.statusDetail = detail;
    this.callbacks.onStatus(this, status, detail);
  }

  private markDirty(): void {
    this.statsDirty = true;
    this.callbacks.onStats(this);
    this.callbacks.onDirty(this);
  }

  private flushStats(force = false): void {
    if (!this.statsDirty && !force) return;
    this.statsDirty = false;
    this.statsFlushAt = Date.now() + 5000;
    this.callbacks.onDirty(this);
  }

  log(level: LogLevel, module: string, message: string): void {
    const entry: LogEntry = { ts: Date.now(), level, module, message };
    this.callbacks.onLog(this, entry);
    if (level === 'error') {
      this.consecutiveErrors += 1;
      this.stats.errors += 1;
      if (this.consecutiveErrors >= this.config.security.maxErrorsBeforePause && this.config.security.maxErrorsBeforePause > 0) {
        this.paused = true;
        this.setStatus('error', 'Too many consecutive errors — paused');
        this.consecutiveErrors = 0;
      }
    }
  }

  private async notifyWebhook(message: string): Promise<void> {
    const url = this.config.security.webhookUrl.trim();
    if (!url) return;
    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: message }),
      });
    } catch {
      /* webhook failures are non-fatal */
    }
  }
}
