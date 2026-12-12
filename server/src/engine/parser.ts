/* OwO message parsing — pure functions, no Discord dependency.
   Session converts discord.js messages into SimpleMessage before parsing. */

export interface SimpleEmbedField {
  name: string;
  value: string;
}

export interface SimpleEmbed {
  title: string;
  description: string;
  authorName: string;
  footer: string;
  fields: SimpleEmbedField[];
  imageUrl: string | null;
  url: string | null;
}

export interface SimpleMessage {
  id: string;
  content: string;
  embeds: SimpleEmbed[];
  attachmentUrls: string[];
}

export type GameKey = 'coinflip' | 'slots' | 'blackjack';

export interface ParsedHunt {
  rarity: string | null;
  animal: string | null;
}

export interface ParsedBattle {
  won: boolean;
  streak: number | null;
}

export interface ParsedGamble {
  game: GameKey;
  outcome: 'win' | 'loss' | 'tie' | null;
  amount: number | null;
}

export interface ParsedBlackjack {
  dealer: number | null;
  player: number | null;
  soft: boolean;
  finished: boolean;
  outcome: 'win' | 'loss' | 'tie' | null;
}

export interface ParsedAutoHunt {
  state: 'running' | 'returned';
  remainingSeconds: number | null;
  progressPercent: number | null;
  animalsCaptured: number | null;
}

export interface OwOInsight {
  slowDownSeconds: number | null;
  captcha: { prompt: string; imageUrl: string | null; url: string | null } | null;
  autoHunt: ParsedAutoHunt | null;
  hunt: ParsedHunt | null;
  battle: ParsedBattle | null;
  gamble: ParsedGamble | null;
  blackjack: ParsedBlackjack | null;
  cash: number | null;
  dailyReward: number | null;
  dailyWaitSeconds: number | null;
  xpGained: number | null;
  questCompleted: boolean;
  questPrompt: boolean;
  autoOpen: 'crate' | 'lootbox' | null;
  noCrates: boolean;
  noLootboxes: boolean;
  tooTired: boolean;
  votePrompt: boolean;
}

const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'mythical', 'legendary', 'fabled', 'patreon'] as const;

const CAPTCHA_MARKERS = [
  'captcha',
  'verify that you are human',
  'verify you are human',
  'are you a real human',
  'beep boop',
  'please use the link below',
  'human verification',
  'complete your captcha',
  'solve the captcha',
  'captcha required',
  'please include your password',
  'please dm me with',
];

const BATTLE_MARKERS = ['goes into battle', 'won the battle', 'lost the battle', 'battle!', 'streak:', 'team gained', 'wins!'];
const HUNT_MARKERS = ['you found', 'caught a', 'caught an', 'and found'];

export function flattenEmbed(embed: SimpleEmbed): string {
  return [
    embed.title,
    embed.authorName,
    embed.description,
    embed.footer,
    ...embed.fields.map((field) => `${field.name} ${field.value}`),
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
}

export function flattenMessage(message: SimpleMessage): string {
  const parts = [message.content || ''];
  for (const embed of message.embeds) parts.push(flattenEmbed(embed));
  return parts.join('\n').toLowerCase();
}

function parseNumber(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const value = Number(digits);
  return Number.isFinite(value) ? value : null;
}

function cleanNumericText(text: string): string {
  return text
    .replace(/\[[^\]]*\]\(https?:\/\/[^)]*\)/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<a?:[a-z0-9_]+:\d+>/gi, ' ')
    .replace(/<@!?\d+>/g, ' ');
}

function parseCash(text: string, expected: boolean): number | null {
  const clean = cleanNumericText(text);
  const match = firstMatch(clean, [
    /(?:you\s+currently\s+have|currently\s+have|you\s+have)[^\d]{0,80}([\d,]+)(?=[^\d]{0,24}(?:cowoncy|coins)\b)/i,
    /(?:cash|balance)[^\d]{0,40}([\d,]+)\s*(?=(?:\*\*)?\s*(?:cowoncy|coins)\b)/i,
    /([\d,]+)\s*(?:\*\*)?\s*(?:cowoncy|coins)\b/i,
  ]);
  if (match) return parseNumber(match[1]);
  if (!expected) return null;

  const labeled = clean.match(
    /(?:you\s+currently\s+have|currently\s+have|you\s+have|cash(?:\s+balance)?|balance)[^\d]{0,80}([\d,]{3,})/i,
  );
  return parseNumber(labeled?.[1]);
}

function firstMatch(text: string, patterns: RegExp[]): RegExpMatchArray | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match;
  }
  return null;
}

function detectRarity(text: string): string | null {
  for (const rarity of RARITIES) {
    if (new RegExp(`\\b${rarity}\\b`).test(text)) return rarity;
  }
  return null;
}

function detectAnimal(message: SimpleMessage, text: string): string | null {
  const foundAt = text.search(/(?:you found|caught an?|and found)\s*:?/);
  if (foundAt >= 0) {
    const foundText = text.slice(foundAt).split(/\s*\|\s*|gained\s+\d+\s*xp/i, 1)[0];
    const emojiNames = [...foundText.matchAll(/<a?:([a-z0-9_]+):\d+>|:([a-z0-9_]+):/gi)]
      .map((match) => match[1] ?? match[2])
      .filter((name) => name && !['blank', 'cowoncy', 'fire'].includes(name));
    if (emojiNames.length) return [...new Set(emojiNames)].join(', ');
  }

  const bold = [...text.matchAll(/\*\*([^*\n]{2,32})\*\*/g)].map((m) => m[1].trim()).filter(Boolean);
  for (const candidate of bold) {
    const lower = candidate.toLowerCase();
    if ((RARITIES as readonly string[]).includes(lower)) continue;
    if (lower.includes('cowoncy') || lower.includes('streak')) continue;
    if (/[|\d]/.test(lower)) continue;
    return candidate;
  }
  const plain = text.match(/(?:you found|caught an?|and found)\s+(?:a|an)?\s*\*{0,2}([a-z][a-z '-]{2,30})/);
  if (plain && plain[1]) {
    const value = plain[1].trim();
    if (!(RARITIES as readonly string[]).includes(value)) return value;
  }
  if (message.embeds.length && message.embeds[0].imageUrl) return null;
  return null;
}

function parseSlowDown(text: string): number | null {
  if (!/slow down|too fast|try the command again|cooldown/i.test(text)) return null;
  const timestamp = text.match(/<t:(\d+):r>/);
  if (timestamp) {
    const target = Number(timestamp[1]) * 1000;
    return Math.max(0, Math.ceil((target - Date.now()) / 1000));
  }
  const seconds = text.match(/(\d+)\s*seconds?/);
  if (seconds) return Number(seconds[1]);
  const clock = text.match(/(\d+)\s*h(?:ours?)?\s*(\d+)?\s*m?/);
  if (clock) {
    const hours = Number(clock[1]);
    const minutes = clock[2] ? Number(clock[2]) : 0;
    return hours * 3600 + minutes * 60;
  }
  return 5;
}

function parseBlackjack(embeds: SimpleEmbed[]): ParsedBlackjack | null {
  const embed = embeds.find((item) =>
    item.fields.some((field) => /dealer/i.test(field.name)) &&
    item.fields.some((field) => /\[\d+\]/.test(field.name)),
  );
  if (!embed) return null;

  let dealer: number | null = null;
  let player: number | null = null;
  let soft = false;

  for (const field of embed.fields) {
    const dealerMatch = field.name.match(/dealer\s*`?\[(\d+)(?:\+\?)?\]`?/i);
    if (dealerMatch) {
      dealer = Number(dealerMatch[1]);
      continue;
    }
    if (/dealer/i.test(field.name)) continue;
    const playerMatch = field.name.match(/`?\[(\d+)\](\*?)`?/);
    if (playerMatch) {
      player = Number(playerMatch[1]);
      soft = Boolean(playerMatch[2]);
    }
  }

  const footer = `${embed.footer} ${embed.description} ${embed.title}`.toLowerCase();
  let outcome: ParsedBlackjack['outcome'] = null;
  if (/both bust|you tied|it'?s a tie|\btied\b/.test(footer)) outcome = 'tie';
  else if (/you lost|lost the hand/.test(footer)) outcome = 'loss';
  else if (/you won|won the hand/.test(footer)) outcome = 'win';

  return { dealer, player, soft, finished: outcome !== null, outcome };
}

function parseGamble(text: string, embeds: SimpleEmbed[]): ParsedGamble | null {
  const blackjack = parseBlackjack(embeds);
  const isCoinflip = /coinflip|chose\s*\**\s*(heads|tails)/.test(text);
  const isSlots = /slots|___slots___/.test(text);
  if (!isCoinflip && !isSlots && !blackjack) return null;

  let game: GameKey = 'slots';
  if (isCoinflip) game = 'coinflip';
  else if (blackjack) game = 'blackjack';

  let outcome: ParsedGamble['outcome'] = null;
  if (blackjack) {
    outcome = blackjack.outcome;
  } else if (/both bust|\btied\b|it'?s a tie/.test(text)) {
    outcome = 'tie';
  } else if (/you lost|lost your|you lose/.test(text)) {
    outcome = 'loss';
  } else if (/you won|you win|won the|wins?/.test(text)) {
    outcome = 'win';
  }

  const amountMatch = firstMatch(text, [
    /(?:won|lost|bet)\s*(?:\*\*)?([\d,]+)(?:\*\*)?\s*cowoncy/,
    /([\d,]+)\s*cowoncy\s*(?:bet)?/,
  ]);

  return { game, outcome, amount: parseNumber(amountMatch?.[1]) };
}

export interface ParseOptions {
  /** What we asked for, used to disambiguate generic replies. */
  expected?: 'cash' | 'daily' | 'quest' | 'hunt' | 'battle' | 'gamble' | null;
  selfUsername?: string;
}

export function parseOwO(message: SimpleMessage, options: ParseOptions = {}): OwOInsight {
  const text = flattenMessage(message);
  const autoHunt = parseAutoHunt(text);
  const insight: OwOInsight = {
    slowDownSeconds: null,
    captcha: null,
    autoHunt,
    hunt: null,
    battle: null,
    gamble: null,
    blackjack: null,
    cash: null,
    dailyReward: null,
    dailyWaitSeconds: null,
    xpGained: null,
    questCompleted: false,
    questPrompt: false,
    autoOpen: null,
    noCrates: false,
    noLootboxes: false,
    tooTired: false,
    votePrompt: false,
  };

  /* ------------------------------------------------------------- security */
  if (!autoHunt && CAPTCHA_MARKERS.some((marker) => text.includes(marker))) {
    const urlMatch = text.match(/https?:\/\/[^\s<>)"']+/);
    const embedImage =
      message.embeds.find((embed) => embed.imageUrl)?.imageUrl ?? message.attachmentUrls[0] ?? null;
    insight.captcha = {
      prompt: (message.content || message.embeds[0]?.description || 'Captcha required').slice(0, 500),
      imageUrl: embedImage,
      url: urlMatch ? urlMatch[0] : null,
    };
  }

  insight.slowDownSeconds = parseSlowDown(text);
  insight.tooTired = text.includes('too tired to run');

  /* ---------------------------------------------------------------- hunt */
  if (HUNT_MARKERS.some((marker) => text.includes(marker))) {
    insight.hunt = { rarity: detectRarity(text), animal: detectAnimal(message, text) };
  }

  /* -------------------------------------------------------------- battle */
  if (
    BATTLE_MARKERS.some((marker) => text.includes(marker)) &&
    !/coinflip|chose\s*\**\s*(heads|tails)/.test(text)
  ) {
    const lost = /you lost|lost the battle|lost in/.test(text);
    const won = /you won|won the battle|won in|wins!/.test(text) && !lost;
    const streak = text.match(/streak[^\d]{0,10}(\d+)/);
    if (lost || won || text.includes('goes into battle')) {
      insight.battle = { won: won && !lost, streak: streak ? Number(streak[1]) : null };
    }
  }

  /* ------------------------------------------------------------ gambling */
  insight.blackjack = parseBlackjack(message.embeds);
  if (options.expected === 'gamble' || insight.blackjack || /coinflip|chose\s*\**\s*(heads|tails)|slots/.test(text)) {
    insight.gamble = options.expected === 'gamble' ? parseGamble(text, message.embeds) : parseGamble(text, message.embeds);
  }

  /* ---------------------------------------------------------------- cash */
  insight.cash = parseCash(text, options.expected === 'cash');

  /* -------------------------------------------------------------- daily */
  const dailyWait = text.match(/come back in ([^.\n]+)/);
  if (dailyWait) {
    const segment = dailyWait[1];
    const h = segment.match(/(\d+)\s*h/);
    const m = segment.match(/(\d+)\s*m/);
    const s = segment.match(/(\d+)\s*s/);
    insight.dailyWaitSeconds = (h ? Number(h[1]) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0) + (s ? Number(s[1]) : 0);
  }
  if (/daily/i.test(text)) {
    const reward =
      text.match(/(?:received|collected|claimed|got)[^.\n]{0,40}?([\d,]+)(?:\*\*)?\s*cowoncy/) ??
      text.match(/daily reward[^.\n]{0,40}?([\d,]+)(?:\*\*)?\s*cowoncy/);
    if (reward) insight.dailyReward = parseNumber(reward[1]);
  }

  /* ----------------------------------------------------------------- xp */
  const xp = text.match(/\+([\d,]+)\s*xp/);
  if (xp) insight.xpGained = parseNumber(xp[1]);

  /* --------------------------------------------------------------- quest */
  insight.questCompleted = /quest (?:completed|complete)|completed your quest/.test(text);
  insight.questPrompt = /quest/i.test(text) && /checklist|quest/i.test(text);

  /* ----------------------------------------------------------- auto open */
  if (/(?:received|found|got)\s+(?:a|an)\s+(?:\*\*)?weapon crate/.test(text)) insight.autoOpen = 'crate';
  else if (/(?:received|found|got)\s+(?:a|an)\s+(?:\*\*)?lootbox/.test(text)) insight.autoOpen = 'lootbox';
  insight.noCrates = /don'?t have any (?:weapon )?crates|no weapon crates/.test(text);
  insight.noLootboxes = /don'?t have any lootboxes|no lootboxes/.test(text);
  insight.votePrompt = /vote for|voted? for (?:me|owo)/.test(text);

  return insight;
}

function parseAutoHunt(text: string): ParsedAutoHunt | null {
  const running = /i am still hunting/.test(text) && /i will be back in/.test(text);
  const returned = /i am back with/.test(text);
  if (!running && !returned) return null;

  let remainingSeconds: number | null = null;
  if (running) {
    const time = text.match(/i will be back in\s+([^|\n]+)/);
    const duration = time?.[1]?.match(/(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?/i);
    if (duration && duration.slice(1).some(Boolean)) {
      remainingSeconds =
        Number(duration[1] ?? 0) * 86_400 +
        Number(duration[2] ?? 0) * 3600 +
        Number(duration[3] ?? 0) * 60 +
        Number(duration[4] ?? 0);
    }
  }

  const progress = text.match(/([\d]+(?:\.\d+)?)\s*%\s*done/i);
  const captured = text.match(/([\d,]+)\s+animals?\s+captured/i);
  return {
    state: running ? 'running' : 'returned',
    remainingSeconds,
    progressPercent: progress ? Number(progress[1]) : null,
    animalsCaptured: captured ? parseNumber(captured[1]) : null,
  };
}
