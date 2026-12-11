/* Offline checks for the OwO parser and staking math.
   Run: npx tsx server/scripts/engine-check.ts */

import { parseOwO } from '../src/engine/parser';
import type { SimpleMessage } from '../src/engine/parser';
import { BetManager, blackjackMove, formatTemplate } from '../src/engine/strategies';
import type { AccountConfig } from '../src/types';

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail = ''): void {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function message(content: string, embeds: SimpleMessage['embeds'] = []): SimpleMessage {
  return { id: '1', content, embeds, attachmentUrls: [] };
}

/* ------------------------------------------------------------------ parser */

const hunt = parseOwO(message('You found a :rabbit: **Rabbit**\n**Common** animal!'));
check('hunt rarity', hunt.hunt?.rarity === 'common', String(hunt.hunt?.rarity));
check('hunt animal', (hunt.hunt?.animal ?? '').toLowerCase() === 'rabbit', String(hunt.hunt?.animal));

const battle = parseOwO(message('You won the battle! Streak: 6'));
check('battle win', battle.battle?.won === true && battle.battle?.streak === 6, JSON.stringify(battle.battle));

const coinflip = parseOwO(message('You chose **heads** and the coin landed on heads — you won 200 cowoncy!'));
check(
  'coinflip win + amount',
  coinflip.gamble?.game === 'coinflip' && coinflip.gamble?.outcome === 'win' && coinflip.gamble?.amount === 200,
  JSON.stringify(coinflip.gamble),
);

const slots = parseOwO(message('**___SLOTS___**\nYou won 500 cowoncy!'));
check(
  'slots win + amount',
  slots.gamble?.game === 'slots' && slots.gamble?.outcome === 'win' && slots.gamble?.amount === 500,
  JSON.stringify(slots.gamble),
);

const blackjack = parseOwO(
  message('', [
    {
      title: 'Blackjack',
      description: 'Your hand',
      fields: [
        { name: 'Dealer `[10]`', value: ':spades:', inline: true },
        { name: '`[16]`', value: ':hearts: :clubs:', inline: true },
      ],
    },
  ]),
);
check(
  'blackjack table parsed',
  blackjack.blackjack?.dealer === 10 && blackjack.blackjack?.player === 16,
  JSON.stringify(blackjack.blackjack),
);
const blackjackWon = parseOwO(
  message('', [
    {
      title: 'Blackjack',
      footer: 'You won the hand!',
      fields: [
        { name: 'Dealer `[18]`', value: '', inline: true },
        { name: '`[20]`', value: '', inline: true },
      ],
    },
  ]),
);
check('blackjack outcome', blackjackWon.blackjack?.outcome === 'win' && blackjackWon.gamble?.game === 'blackjack');

const cash = parseOwO(message('**Cash:** 12,345 <:cowoncy:123456789>'), { expected: 'cash' });
check('cash balance', cash.cash === 12345, String(cash.cash));

const daily = parseOwO(message('Here is your daily reward: **1,000** cowoncy! Come back in 20h 13m'));
check('daily reward', daily.dailyReward === 1000, String(daily.dailyReward));
check('daily cooldown', daily.dailyWaitSeconds === 20 * 3600 + 13 * 60, String(daily.dailyWaitSeconds));

const future = Math.floor(Date.now() / 1000) + 42;
const slow = parseOwO(message(`Slow down~ <t:${future}:R>`));
check('slowdown relative timestamp', slow.slowDownSeconds !== null && slow.slowDownSeconds >= 38 && slow.slowDownSeconds <= 42, String(slow.slowDownSeconds));

const captcha = parseOwO(message('Please verify that you are human\nhttps://example.com/verify'));
check('captcha detection', Boolean(captcha.captcha?.url), captcha.captcha?.url ?? 'none');

const crate = parseOwO(message('You received a **weapon crate**!'));
check('auto-open crate', crate.autoOpen === 'crate');

/* --------------------------------------------------------------- strategies */

const config = {
  gambling: {
    strategy: 'martingale',
    baseBet: 100,
    maxBet: 10000,
    multiplier: 2,
    percentage: 5,
  },
} as unknown as AccountConfig;

let cashBalance = 1_000_000;
const manager = new BetManager(() => config.gambling, () => cashBalance);

check('martingale opens at base', manager.nextBet('coinflip') === 100, String(manager.nextBet('coinflip')));
manager.report('coinflip', 'loss', 100);
check('martingale doubles after loss', manager.nextBet('coinflip') === 200, String(manager.nextBet('coinflip')));
manager.report('coinflip', 'loss', 200);
check('martingale doubles again', manager.nextBet('coinflip') === 400, String(manager.nextBet('coinflip')));
manager.report('coinflip', 'win', 400);
check('martingale resets on win', manager.nextBet('coinflip') === 100, String(manager.nextBet('coinflip')));

const pegged = { ...config.gambling, strategy: 'martingale' as const };
config.gambling = pegged;
cashBalance = 1000;
const guarded = new BetManager(() => config.gambling, () => cashBalance);
guarded.report('slots', 'loss', 100);
check('90% balance cap', guarded.nextBet('slots') <= 900, String(guarded.nextBet('slots')));

config.gambling = { ...config.gambling, strategy: 'fibonacci' };
const fib = new BetManager(() => config.gambling, () => 1_000_000);
const ladder = [fib.nextBet('blackjack')];
for (const loss of [1, 2, 3, 4]) {
  fib.report('blackjack', 'loss', ladder[ladder.length - 1]);
  ladder.push(fib.nextBet('blackjack'));
}
check('fibonacci ladder', ladder.slice(0, 5).join(',') === '100,100,200,300,500', ladder.join(','));

check('blackjack hit on 12 vs 10', blackjackMove(10, 12, false) === 'hit');
check('blackjack stand on 12 vs 5', blackjackMove(5, 12, false) === 'stand');
check('blackjack stand on 17', blackjackMove(9, 17, false) === 'stand');
check('blackjack soft 18 vs 9 hits', blackjackMove(9, 18, true) === 'hit');
check('blackjack soft 18 vs 8 stands', blackjackMove(8, 18, true) === 'stand');

check(
  'template substitution',
  formatTemplate('owo {command} {amount}', { command: 'cf', amount: 200 }) === 'owo cf 200',
  formatTemplate('owo {command} {amount}', { command: 'cf', amount: 200 }),
);

console.log(`\n${passed}/${passed + failures.length} checks passed`);
if (failures.length) {
  console.log(`Failed: ${failures.join(', ')}`);
  process.exit(1);
}
