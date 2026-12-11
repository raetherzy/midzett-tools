import type { AccountConfig } from '../types.js';
import type { GameKey } from './parser.js';

export type GamblingConfig = AccountConfig['gambling'];
export type GameOutcome = 'win' | 'loss' | 'tie';

const FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610];

interface GameState {
  bet: number;
  losses: number;
  wins: number;
  fibIndex: number;
}

/**
 * Progressive betting engine.
 * Each game keeps its own ladder so a martingale on slots cannot poison a
 * coinflip streak.
 */
export class BetManager {
  private states = new Map<GameKey, GameState>();

  constructor(
    private readonly cfg: () => GamblingConfig,
    private readonly cash: () => number,
  ) {}

  reset(): void {
    this.states.clear();
  }

  state(game: GameKey): GameState {
    let state = this.states.get(game);
    if (!state) {
      state = { bet: this.cfg().baseBet, losses: 0, wins: 0, fibIndex: 0 };
      this.states.set(game, state);
    }
    return state;
  }

  /** Amount to send for the next round of a game. */
  nextBet(game: GameKey): number {
    const cfg = this.cfg();
    const state = this.state(game);
    const base = Math.max(1, Math.floor(cfg.baseBet));
    let bet = base;

    switch (cfg.strategy) {
      case 'flat':
        bet = base;
        break;
      case 'martingale':
        bet = base * Math.pow(cfg.multiplier, state.losses);
        break;
      case 'dalembert':
        bet = base + base * state.losses;
        break;
      case 'fibonacci':
        bet = base * FIB[Math.min(state.fibIndex, FIB.length - 1)];
        break;
      case 'percentage': {
        const cash = this.cash();
        bet = Math.max(1, Math.round((cash * cfg.percentage) / 100));
        break;
      }
    }

    bet = Math.floor(Math.min(bet, cfg.maxBet));
    const cash = this.cash();
    if (cash > 0) {
      // Never stake more than 90% of the balance — OwO rejects oversized bets.
      bet = Math.min(bet, Math.max(1, Math.floor(cash * 0.9)));
    }
    return Math.max(1, bet);
  }

  /** Feed the round result back into the ladder. */
  report(game: GameKey, outcome: GameOutcome, bet: number): void {
    const cfg = this.cfg();
    const state = this.state(game);

    if (outcome === 'tie') {
      state.bet = bet;
      return;
    }

    if (outcome === 'win') {
      state.wins += 1;
      state.losses = 0;
      state.fibIndex = Math.max(0, state.fibIndex - 2);
      state.bet = Math.max(1, Math.floor(cfg.baseBet));
    } else {
      state.losses += 1;
      state.wins = 0;
      state.fibIndex += 1;
      switch (cfg.strategy) {
        case 'flat':
          state.bet = Math.max(1, Math.floor(cfg.baseBet));
          break;
        case 'martingale':
          state.bet = Math.min(
            Math.floor(cfg.maxBet),
            Math.max(1, Math.floor(bet * cfg.multiplier)),
          );
          break;
        case 'dalembert':
          state.bet = Math.min(Math.floor(cfg.maxBet), Math.floor(bet + cfg.baseBet));
          break;
        case 'fibonacci':
          state.bet = Math.min(
            Math.floor(cfg.maxBet),
            Math.floor(cfg.baseBet * FIB[Math.min(state.fibIndex, FIB.length - 1)]),
          );
          break;
        case 'percentage':
          state.bet = Math.max(1, Math.floor(cfg.baseBet));
          break;
      }
    }
    state.bet = Math.max(1, Math.min(state.bet, Math.floor(cfg.maxBet)));
  }
}

/** Basic-strategy decision for a 21 table that only offers hit/stand. */
export function blackjackMove(dealer: number, player: number, soft: boolean): 'hit' | 'stand' {
  if (soft) {
    if (player <= 17) return 'hit';
    if (player === 18) return dealer >= 9 ? 'hit' : 'stand';
    return 'stand';
  }
  if (player <= 11) return 'hit';
  if (player === 12) return dealer >= 4 && dealer <= 6 ? 'stand' : 'hit';
  if (player >= 13 && player <= 16) return dealer >= 2 && dealer <= 6 ? 'stand' : 'hit';
  return 'stand';
}

export const STRATEGY_LABELS: Record<GamblingConfig['strategy'], string> = {
  flat: 'Flat bet',
  martingale: 'Martingale',
  dalembert: "D'Alembert",
  fibonacci: 'Fibonacci',
  percentage: 'Percentage of balance',
};

export function formatTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
