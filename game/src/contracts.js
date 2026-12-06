// Survey contracts: three side jobs from the Frontier Survey Service, drawn at the start of every
// expedition, each paying a data bonus when done. They pull the route one way or another (down to
// a ruin-strewn surface, out to the hidden system, into a gas giant's upper air), so they are
// another reason a route is a decision.
import { currentDay } from './expedition.js';
import { createRng, hashSeed } from './rng.js';
import { logEvent } from './survey-log.js';

/** Every contract the service can post: what it asks, how many, and what it pays. */
const CONTRACT_POOL = [
  { id: 'ruins', title: 'Drill 2 ancient ruins', goal: 2, reward: 320, on: (e) => e.type === 'sample' && e.kind === 'ruin' },
  { id: 'samples', title: 'Drill 5 surface samples', goal: 5, reward: 260, on: (e) => e.type === 'sample' },
  { id: 'skim', title: 'Skim 30 fuel from giants', goal: 30, reward: 180, on: (e) => e.type === 'skim', amount: (e) => e.amount },
  { id: 'life', title: 'Find 2 living worlds', goal: 2, reward: 280, on: (e) => e.type === 'scan' && (e.body.type === 'ocean' || e.body.type === 'jungle') },
  { id: 'relics', title: 'Scan 2 relics or anomalies', goal: 2, reward: 260, on: (e) => e.type === 'scan' && (e.body.kind === 'relic' || e.body.kind === 'anomaly') },
  { id: 'hidden', title: 'Reach the hidden system', goal: 1, reward: 360, on: (e) => e.type === 'enter' && e.system.revealed },
  { id: 'deep', title: 'Fully survey a deep system', goal: 1, reward: 420, on: (e) => e.type === 'fullsurvey' && e.system.depth >= 3 },
  { id: 'moons', title: 'Scan 4 moons', goal: 4, reward: 200, on: (e) => e.type === 'scan' && e.body.kind === 'moon' },
];

/** Three contracts for this expedition, chosen by its seed. */
export function drawContracts(seed) {
  const rng = createRng(hashSeed(seed, 'contracts'));
  return rng.shuffle(CONTRACT_POOL).slice(0, 3).map((c) => ({ ...c, progress: 0, done: false }));
}

/**
 * Tell the contracts something happened: { type: 'scan', body } | { type: 'sample', kind } |
 * { type: 'skim', amount } | { type: 'enter', system } | { type: 'fullsurvey', system }.
 * Returns the contracts this event completed.
 */
export function contractEvent(contracts, event) {
  const finished = [];
  for (const c of contracts) {
    if (c.done || !c.on(event)) continue;
    c.progress = Math.min(c.goal, c.progress + (c.amount ? c.amount(event) : 1));
    if (c.progress >= c.goal - 1e-6) {
      c.done = true;
      finished.push(c);
    }
  }
  return finished;
}

/** Feed an event to the expedition's contracts and pay out any it completes. */
export function reportContractEvent(game, event) {
  const before = game.contracts.map((c) => c.progress);
  const finished = contractEvent(game.contracts, event);
  const advanced = game.contracts.filter((c, i) => c.progress > before[i]);
  for (const c of finished) {
    game.expedition.dataCargo += c.reward;
    logEvent(game.log, currentDay(game.expedition), `Contract done: ${c.title}`, `+${c.reward} data bonus`, 'reveal');
    game.toasts.unshift({ text: `CONTRACT COMPLETE: +${c.reward} DATA`, tone: 'reveal', life: 3.6 });
    game.sfx.push('upload');
  }
  return advanced;
}

/** How a contract's progress reads on the HUD: "1/2" or "18/30". */
export function contractProgressText(c) {
  return `${Math.floor(c.progress)}/${c.goal}`;
}
