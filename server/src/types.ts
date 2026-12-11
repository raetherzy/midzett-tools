/* Shared configuration + statistics model for Midzett Tools. */

export type SpeedPreset = 'fast' | 'medium' | 'slow';
export type BetStrategy = 'flat' | 'martingale' | 'dalembert' | 'fibonacci' | 'percentage';
export type SellRarity =
  | 'all'
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'mythical'
  | 'legendary'
  | 'fabled';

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
    autoSell: { enabled: boolean; intervalMinutes: number; rarity: SellRarity };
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
    speedPreset: SpeedPreset;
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

export const DEFAULT_CONFIG: AccountConfig = {
  general: {
    prefix: 'owo',
    owoBotId: '408785106942164992',
    useShortforms: true,
    autoStart: true,
  },
  grinding: {
    hunt: { enabled: true, minDelay: 16, maxDelay: 21 },
    battle: { enabled: true, minDelay: 16, maxDelay: 22 },
    owo: { enabled: true, minDelay: 11, maxDelay: 16 },
  },
  utility: {
    daily: { enabled: true },
    pray: { enabled: true, minDelay: 320, maxDelay: 400 },
    quest: { enabled: true, intervalMinutes: 30, autoChecklist: true },
    rpp: { enabled: false, commands: ['run', 'pup', 'piku'], intervalSeconds: 60 },
    autoOpen: { enabled: true, crates: true, lootboxes: true },
    autoSell: { enabled: false, intervalMinutes: 45, rarity: 'all' },
    gems: { enabled: false, intervalMinutes: 20, gemIds: '', autoEquip: false },
    huntbot: { enabled: false, intervalMinutes: 60, budget: 3000, autoUpgrade: true },
    cookie: { enabled: false, targetId: '', intervalMinutes: 360 },
  },
  gambling: {
    enabled: false,
    games: { coinflip: false, slots: false, blackjack: false },
    strategy: 'martingale',
    baseBet: 100,
    maxBet: 10000,
    minBalance: 0,
    maxBalance: 1_000_000_000,
    multiplier: 2,
    percentage: 2,
    side: 'heads',
    minDelay: 20,
    maxDelay: 35,
    stopLoss: 0,
    takeProfit: 0,
    maxRounds: 0,
  },
  stealth: {
    typingSimulation: true,
    speedPreset: 'medium',
    reactionMin: 0.5,
    reactionMax: 1.4,
    keyDelayMin: 0.02,
    keyDelayMax: 0.06,
    enterDelayMin: 0.3,
    enterDelayMax: 0.7,
    breaks: { enabled: true, intervalMinutes: 55, durationMinutes: 8 },
    minCommandGap: 1.5,
  },
  security: {
    pauseOnCaptcha: true,
    pauseOnSlowdown: true,
    maxErrorsBeforePause: 6,
    webhookUrl: '',
  },
  advanced: {
    templates: {
      hunt: 'owo hunt',
      battle: 'owo battle',
      owo: 'owo',
      coinflip: 'owo cf {amount} {side}',
      slots: 'owo slots {amount}',
      blackjack: 'owo bj {amount}',
    },
    extraCommands: [],
  },
};

/* ------------------------------------------------------------------- stats */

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

export function emptyStats(): AccountStats {
  return {
    cash: 0,
    startCash: 0,
    peakCash: 0,
    hunts: 0,
    battles: 0,
    battleWins: 0,
    battleLosses: 0,
    owoCount: 0,
    commands: 0,
    errors: 0,
    xp: 0,
    level: 0,
    quests: 0,
    captchas: 0,
    gamblesResolved: 0,
    startedAt: null,
    lastActiveAt: null,
    grindSeconds: 0,
    lastDailyAt: null,
    cashSyncedAt: null,
    animals: {},
    recent: [],
    gambling: {
      rounds: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      wagered: 0,
      won: 0,
      lost: 0,
      net: 0,
      streak: 0,
      bestStreak: 0,
      worstStreak: 0,
      biggestWin: 0,
      lastOutcome: null,
      stopReason: null,
    },
  };
}

/* -------------------------------------------------------------- normaliser */

type AnyRecord = Record<string, unknown>;

function num(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function str(value: unknown, fallback: string, maxLength = 400): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : fallback;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function rec(value: unknown): AnyRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : {};
}

function grind(value: unknown, fallback: GrindConfig): GrindConfig {
  const v = rec(value);
  const min = num(v.minDelay, fallback.minDelay, 3, 86400);
  const max = num(v.maxDelay, fallback.maxDelay, min, 86400);
  return { enabled: bool(v.enabled, fallback.enabled), minDelay: min, maxDelay: Math.max(min, max) };
}

/** Merge untrusted input onto defaults, clamping every field. */
export function normalizeConfig(input: unknown): AccountConfig {
  const root = rec(input);
  const d = DEFAULT_CONFIG;

  const general = rec(root.general);
  const grinding = rec(root.grinding);
  const utility = rec(root.utility);
  const gambling = rec(root.gambling);
  const games = rec(gambling.games);
  const stealth = rec(root.stealth);
  const breaks = rec(stealth.breaks);
  const security = rec(root.security);
  const advanced = rec(root.advanced);
  const templates = rec(advanced.templates);
  const extraRaw = Array.isArray(advanced.extraCommands) ? advanced.extraCommands : [];

  const extraCommands: ExtraCommand[] = extraRaw
    .slice(0, 12)
    .map((entry, index) => {
      const e = rec(entry);
      return {
        id: str(e.id, `extra-${index + 1}`, 40),
        label: str(e.label, `Command ${index + 1}`, 40),
        content: str(e.content, '', 200),
        intervalMinutes: num(e.intervalMinutes, 60, 1, 1440),
        enabled: bool(e.enabled, false),
      };
    })
    .filter((entry) => entry.content.trim().length > 0 || entry.enabled === false);

  const dailyEnabled = bool(rec(utility.daily).enabled, d.utility.daily.enabled);
  const rpp = rec(utility.rpp);
  const rppCommands = Array.isArray(rpp.commands)
    ? [...new Set(rpp.commands.map((command) => String(command).toLowerCase()))]
        .filter((command) => ['run', 'pup', 'piku'].includes(command))
        .slice(0, 3)
    : d.utility.rpp.commands;

  return {
    general: {
      prefix: str(general.prefix, d.general.prefix, 12).trim() || 'owo',
      owoBotId: str(general.owoBotId, d.general.owoBotId, 30).replace(/\D/g, '') || d.general.owoBotId,
      useShortforms: bool(general.useShortforms, d.general.useShortforms),
      autoStart: bool(general.autoStart, d.general.autoStart),
    },
    grinding: {
      hunt: grind(grinding.hunt, d.grinding.hunt),
      battle: grind(grinding.battle, d.grinding.battle),
      owo: grind(grinding.owo, d.grinding.owo),
    },
    utility: {
      daily: { enabled: dailyEnabled },
      pray: {
        enabled: bool(rec(utility.pray).enabled, d.utility.pray.enabled),
        minDelay: num(rec(utility.pray).minDelay, d.utility.pray.minDelay, 60, 3600),
        maxDelay: num(rec(utility.pray).maxDelay, d.utility.pray.maxDelay, 120, 7200),
      },
      quest: {
        enabled: bool(rec(utility.quest).enabled, d.utility.quest.enabled),
        intervalMinutes: num(rec(utility.quest).intervalMinutes, d.utility.quest.intervalMinutes, 5, 1440),
        autoChecklist: bool(rec(utility.quest).autoChecklist, d.utility.quest.autoChecklist),
      },
      rpp: {
        enabled: bool(rpp.enabled, d.utility.rpp.enabled),
        commands: rppCommands,
        intervalSeconds: num(rpp.intervalSeconds, d.utility.rpp.intervalSeconds, 30, 86400),
      },
      autoOpen: {
        enabled: bool(rec(utility.autoOpen).enabled, d.utility.autoOpen.enabled),
        crates: bool(rec(utility.autoOpen).crates, d.utility.autoOpen.crates),
        lootboxes: bool(rec(utility.autoOpen).lootboxes, d.utility.autoOpen.lootboxes),
      },
      autoSell: {
        enabled: bool(rec(utility.autoSell).enabled, d.utility.autoSell.enabled),
        intervalMinutes: num(rec(utility.autoSell).intervalMinutes, d.utility.autoSell.intervalMinutes, 5, 1440),
        rarity: pickEnum(rec(utility.autoSell).rarity, ['all', 'common', 'uncommon', 'rare', 'epic', 'mythical', 'legendary', 'fabled'] as const, d.utility.autoSell.rarity),
      },
      gems: {
        enabled: bool(rec(utility.gems).enabled, d.utility.gems.enabled),
        intervalMinutes: num(rec(utility.gems).intervalMinutes, d.utility.gems.intervalMinutes, 5, 1440),
        gemIds: str(rec(utility.gems).gemIds, d.utility.gems.gemIds, 300),
        autoEquip: bool(rec(utility.gems).autoEquip, d.utility.gems.autoEquip),
      },
      huntbot: {
        enabled: bool(rec(utility.huntbot).enabled, d.utility.huntbot.enabled),
        intervalMinutes: num(rec(utility.huntbot).intervalMinutes, d.utility.huntbot.intervalMinutes, 10, 1440),
        budget: num(rec(utility.huntbot).budget, d.utility.huntbot.budget, 0, 10_000_000),
        autoUpgrade: bool(rec(utility.huntbot).autoUpgrade, d.utility.huntbot.autoUpgrade),
      },
      cookie: {
        enabled: bool(rec(utility.cookie).enabled, d.utility.cookie.enabled),
        targetId: str(rec(utility.cookie).targetId, d.utility.cookie.targetId, 30).replace(/\D/g, ''),
        intervalMinutes: num(rec(utility.cookie).intervalMinutes, d.utility.cookie.intervalMinutes, 30, 1440),
      },
    },
    gambling: {
      enabled: bool(gambling.enabled, d.gambling.enabled),
      games: {
        coinflip: bool(games.coinflip, d.gambling.games.coinflip),
        slots: bool(games.slots, d.gambling.games.slots),
        blackjack: bool(games.blackjack, d.gambling.games.blackjack),
      },
      strategy: pickEnum(gambling.strategy, ['flat', 'martingale', 'dalembert', 'fibonacci', 'percentage'] as const, d.gambling.strategy),
      baseBet: num(gambling.baseBet, d.gambling.baseBet, 0, 100_000_000),
      maxBet: num(gambling.maxBet, d.gambling.maxBet, 1, 100_000_000),
      minBalance: num(gambling.minBalance, d.gambling.minBalance, 0, 1_000_000_000),
      maxBalance: num(gambling.maxBalance, d.gambling.maxBalance, 0, 1_000_000_000),
      multiplier: num(gambling.multiplier, d.gambling.multiplier, 1.1, 10),
      percentage: num(gambling.percentage, d.gambling.percentage, 0.1, 100),
      side: pickEnum(gambling.side, ['heads', 'tails'] as const, d.gambling.side),
      minDelay: num(gambling.minDelay, d.gambling.minDelay, 5, 3600),
      maxDelay: num(gambling.maxDelay, d.gambling.maxDelay, 5, 3600),
      stopLoss: num(gambling.stopLoss, d.gambling.stopLoss, 0, 1_000_000_000),
      takeProfit: num(gambling.takeProfit, d.gambling.takeProfit, 0, 1_000_000_000),
      maxRounds: num(gambling.maxRounds, d.gambling.maxRounds, 0, 1_000_000),
    },
    stealth: {
      typingSimulation: bool(stealth.typingSimulation, d.stealth.typingSimulation),
      speedPreset: pickEnum(stealth.speedPreset, ['fast', 'medium', 'slow'] as const, d.stealth.speedPreset),
      reactionMin: num(stealth.reactionMin, d.stealth.reactionMin, 0, 30),
      reactionMax: num(stealth.reactionMax, d.stealth.reactionMax, 0, 30),
      keyDelayMin: num(stealth.keyDelayMin, d.stealth.keyDelayMin, 0, 1),
      keyDelayMax: num(stealth.keyDelayMax, d.stealth.keyDelayMax, 0, 1),
      enterDelayMin: num(stealth.enterDelayMin, d.stealth.enterDelayMin, 0, 10),
      enterDelayMax: num(stealth.enterDelayMax, d.stealth.enterDelayMax, 0, 10),
      breaks: {
        enabled: bool(breaks.enabled, d.stealth.breaks.enabled),
        intervalMinutes: num(breaks.intervalMinutes, d.stealth.breaks.intervalMinutes, 5, 1440),
        durationMinutes: num(breaks.durationMinutes, d.stealth.breaks.durationMinutes, 1, 720),
      },
      minCommandGap: num(stealth.minCommandGap, d.stealth.minCommandGap, 0, 600),
    },
    security: {
      pauseOnCaptcha: bool(security.pauseOnCaptcha, d.security.pauseOnCaptcha),
      pauseOnSlowdown: bool(security.pauseOnSlowdown, d.security.pauseOnSlowdown),
      maxErrorsBeforePause: num(security.maxErrorsBeforePause, d.security.maxErrorsBeforePause, 1, 100),
      webhookUrl: str(security.webhookUrl, d.security.webhookUrl, 300),
    },
    advanced: {
      templates: {
        hunt: str(templates.hunt, d.advanced.templates.hunt, 120),
        battle: str(templates.battle, d.advanced.templates.battle, 120),
        owo: str(templates.owo, d.advanced.templates.owo, 120),
        coinflip: str(templates.coinflip, d.advanced.templates.coinflip, 120),
        slots: str(templates.slots, d.advanced.templates.slots, 120),
        blackjack: str(templates.blackjack, d.advanced.templates.blackjack, 120),
      },
      extraCommands,
    },
  };
}

export function normalizeStats(input: unknown): AccountStats {
  const base = emptyStats();
  const raw = rec(input);
  const g = rec(raw.gambling);
  const r = rec(raw.recent);
  void r;
  return {
    cash: num(raw.cash, base.cash),
    startCash: num(raw.startCash, base.startCash),
    peakCash: num(raw.peakCash, base.peakCash),
    hunts: num(raw.hunts, 0),
    battles: num(raw.battles, 0),
    battleWins: num(raw.battleWins, 0),
    battleLosses: num(raw.battleLosses, 0),
    owoCount: num(raw.owoCount, 0),
    commands: num(raw.commands, 0),
    errors: num(raw.errors, 0),
    xp: num(raw.xp, 0),
    level: num(raw.level, 0),
    quests: num(raw.quests, 0),
    captchas: num(raw.captchas, 0),
    gamblesResolved: num(raw.gamblesResolved, 0),
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    lastActiveAt: typeof raw.lastActiveAt === 'number' ? raw.lastActiveAt : null,
    grindSeconds: num(raw.grindSeconds, 0),
    lastDailyAt: typeof raw.lastDailyAt === 'number' ? raw.lastDailyAt : null,
    cashSyncedAt: typeof raw.cashSyncedAt === 'number' ? raw.cashSyncedAt : null,
    animals: rec(raw.animals) as Record<string, number>,
    recent: Array.isArray(raw.recent) ? (raw.recent as RecentEvent[]).slice(-40) : [],
    gambling: {
      rounds: num(g.rounds, 0),
      wins: num(g.wins, 0),
      losses: num(g.losses, 0),
      ties: num(g.ties, 0),
      wagered: num(g.wagered, 0),
      won: num(g.won, 0),
      lost: num(g.lost, 0),
      net: num(g.net, 0),
      streak: num(g.streak, 0),
      bestStreak: num(g.bestStreak, 0),
      worstStreak: num(g.worstStreak, 0),
      biggestWin: num(g.biggestWin, 0),
      lastOutcome: (g.lastOutcome as GamblingStats['lastOutcome']) ?? null,
      stopReason: typeof g.stopReason === 'string' ? g.stopReason : null,
    },
  };
}
