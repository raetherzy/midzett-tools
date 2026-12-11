import type { AccountConfig } from '../types.js';

const PRESETS: Record<AccountConfig['stealth']['speedPreset'], { key: [number, number]; enter: [number, number]; reaction: [number, number] }> = {
  fast: { key: [0.01, 0.03], enter: [0.2, 0.4], reaction: [0.1, 0.4] },
  medium: { key: [0.02, 0.05], enter: [0.3, 0.6], reaction: [0.4, 1.0] },
  slow: { key: [0.04, 0.08], enter: [0.5, 1.0], reaction: [1.0, 2.2] },
};

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function randomBetween(min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.random() * (hi - lo);
}

export function randomInt(min: number, max: number): number {
  return Math.floor(randomBetween(min, max + 1));
}

/** Slightly human-biased jitter around a nominal delay. */
export function jitterDelay(min: number, max: number, spread = 0.12): number {
  const base = randomBetween(min, max);
  const wobble = base * spread * (Math.random() * 2 - 1);
  return Math.max(1, Math.round((base + wobble) * 1000));
}

interface TypingChannel {
  sendTyping?: () => Promise<unknown>;
  send: (content: string) => Promise<unknown>;
}

/**
 * Sends a message with a typing simulation: reaction pause, per-character
 * keypress delays, then the message. Returns the typing duration in seconds.
 */
export async function humanSend(
  channel: TypingChannel,
  content: string,
  config: AccountConfig['stealth'],
): Promise<number> {
  const preset = PRESETS[config.speedPreset] ?? PRESETS.medium;
  const keyMin = config.keyDelayMin > 0 ? config.keyDelayMin : preset.key[0];
  const keyMax = config.keyDelayMax > 0 ? config.keyDelayMax : preset.key[1];
  const enterMin = config.enterDelayMin > 0 ? config.enterDelayMin : preset.enter[0];
  const enterMax = config.enterDelayMax > 0 ? config.enterDelayMax : preset.enter[1];
  const reactionMin = config.reactionMin > 0 ? config.reactionMin : preset.reaction[0];
  const reactionMax = config.reactionMax > 0 ? config.reactionMax : preset.reaction[1];

  if (!config.typingSimulation) {
    await channel.send(content);
    return 0;
  }

  const reaction = randomBetween(reactionMin, reactionMax);
  if (reaction > 0.05) await sleep(reaction * 1000);

  const started = Date.now();
  try {
    await channel.sendTyping?.();
  } catch {
    /* typing indicator is optional */
  }

  for (const char of content) {
    let delay = randomBetween(keyMin, keyMax);
    if ('.,!?;'.includes(char)) delay += randomBetween(0.08, 0.2);
    await sleep(delay * 1000);
  }

  await sleep(randomBetween(enterMin, enterMax) * 1000);

  // Keep the typing indicator alive for long messages.
  if (Date.now() - started > 7000) {
    try {
      await channel.sendTyping?.();
    } catch {
      /* ignore */
    }
  }

  await channel.send(content);
  return Math.round((Date.now() - started) / 10) / 100;
}
