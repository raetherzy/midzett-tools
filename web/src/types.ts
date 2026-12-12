/* Shared API types for the Midzett dashboard. */

export type RunnerStatus = 'stopped' | 'connecting' | 'online' | 'paused' | 'captcha' | 'error';
export type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'cmd' | 'security';
export type BetStrategy = 'flat' | 'martingale' | 'dalembert' | 'fibonacci' | 'percentage';

export interface GrindConfig {
  enabled: boolean;
  minDelay: number;
  maxDelay: number;
}

export interface ExtraCommand {
  id: string;
  label: string;
  content: string;
  intervalMinutes: number;
  enabled: boolean;
}

export interface AccountConfig {
  general: {
    prefix: string;
    owoBotId: string;
    useShortforms: boolean;
    autoStart: boolean;
  };
  grinding: {
    hunt: GrindConfig;
    battle: GrindConfig;
    owo: GrindConfig;
  };
  utility: {
    daily: { enabled: boolean };
    pray: { enabled: boolean; minDelay: number; maxDelay: number };
    quest: { enabled: boolean; intervalMinutes: number; autoChecklist: boolean };
    rpp: { enabled: boolean; commands: string[]; intervalSeconds: number };
    autoOpen: { enabled: boolean; crates: boolean; lootboxes: boolean };
    autoSell: { enabled: boolean; intervalMinutes: number; rarity: string };
    gems: { enabled: boolean; intervalMinutes: number; gemIds: string; autoEquip: boolean };
    huntbot: { enabled: boolean; intervalMinutes: number; budget: number; autoUpgrade: boolean };
    cookie: { enabled: boolean; targetId: string; intervalMinutes: number };
  };
  gambling: {
    enabled: boolean;
    games: { coinflip: boolean; slots: boolean; blackjack: boolean };
    strategy: BetStrategy;
    baseBet: number;
    maxBet: number;
    minBalance: number;
    maxBalance: number;
    multiplier: number;
    percentage: number;
    side: 'heads' | 'tails';
    minDelay: number;
    maxDelay: number;
    stopLoss: number;
    takeProfit: number;
    maxRounds: number;
  };
  stealth: {
    typingSimulation: boolean;
    speedPreset: 'fast' | 'medium' | 'slow';
    reactionMin: number;
    reactionMax: number;
    keyDelayMin: number;
    keyDelayMax: number;
    enterDelayMin: number;
    enterDelayMax: number;
    breaks: { enabled: boolean; intervalMinutes: number; durationMinutes: number };
    minCommandGap: number;
  };
  security: {
    pauseOnCaptcha: boolean;
    pauseOnSlowdown: boolean;
    maxErrorsBeforePause: number;
    webhookUrl: string;
  };
  advanced: {
    templates: {
      hunt: string;
      battle: string;
      owo: string;
      coinflip: string;
      slots: string;
      blackjack: string;
    };
    extraCommands: ExtraCommand[];
  };
}

export interface GamblingStats {
  rounds: number;
  wins: number;
  losses: number;
  ties: number;
  wagered: number;
  won: number;
  lost: number;
  net: number;
  streak: number;
  bestStreak: number;
  worstStreak: number;
  biggestWin: number;
  lastOutcome: 'win' | 'loss' | 'tie' | null;
  stopReason: string | null;
}

export interface RecentEvent {
  ts: number;
  kind: 'hunt' | 'battle' | 'gamble' | 'quest' | 'daily' | 'captcha' | 'system';
  text: string;
}

export interface AccountStats {
  cash: number;
  startCash: number;
  peakCash: number;
  hunts: number;
  battles: number;
  battleWins: number;
  battleLosses: number;
  owoCount: number;
  commands: number;
  errors: number;
  xp: number;
  level: number;
  quests: number;
  captchas: number;
  gamblesResolved: number;
  startedAt: number | null;
  lastActiveAt: number | null;
  grindSeconds: number;
  lastDailyAt: number | null;
  cashSyncedAt: number | null;
  animals: Record<string, number>;
  recent: RecentEvent[];
  gambling: GamblingStats;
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

export interface AccountView {
  id: string;
  name: string;
  channelId: string;
  guildId: string;
  createdAt: number;
  updatedAt: number;
  status: RunnerStatus;
  statusDetail: string;
  stats: AccountStats;
  captcha: PendingCaptcha | null;
  queueSize: number;
  currentCommand: {
    id: number;
    content: string;
    source: string;
    priority: number;
    startedAt: number;
    phase: 'preparing' | 'sending';
  } | null;
  commandQueue: Array<{
    id: number;
    content: string;
    source: string;
    priority: number;
  }>;
  upcomingCommands: Array<{
    source: string;
    content: string;
    nextAt: number;
  }>;
  uptimeMs: number;
  gamblingHalted: boolean;
  throttleUntil: number;
  running: boolean;
  config: {
    autoStart: boolean;
    hunt: boolean;
    battle: boolean;
    gambling: boolean;
  };
}

export interface LogEntry {
  id?: number;
  ts: number;
  level: LogLevel;
  module: string;
  message: string;
}

export interface Snapshot {
  ts: number;
  cash: number;
  hunts: number;
  battles: number;
  wagered: number;
  net: number;
}

export interface User {
  id: string;
  username: string;
  createdAt: number;
}
