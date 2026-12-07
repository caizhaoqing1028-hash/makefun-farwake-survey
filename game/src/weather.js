// Surface weather. Every world's air turns between calm spells, gusts and storms on a schedule drawn
// from its seed, so a landing always plays the same and a screenshot is the same on every run. A storm
// is called a few seconds before it arrives (the rover shows a warning over its cab), slows the rover
// and drains its battery faster while it blows, then dies away. The 3D ground reads the same level to
// thicken its snow, sand, ash or motes, its mist and its cloud.
import { createRng, hashSeed } from './rng.js';

/** What a storm is called on each kind of world. */
export const STORM_NAME = {
  ice: 'BLIZZARD',
  iceMoon: 'FROST SQUALL',
  desert: 'DUST STORM',
  lava: 'ASH STORM',
  crystal: 'SHARD STORM',
  jungle: 'SPORE SQUALL',
  rocky: 'DUST SQUALL',
};

export const WEATHER = {
  warnSeconds: 8,
  rampUp: 4,
  rampDown: 6,
  /** At the height of a storm: top speed x(1 - slow), battery drain x(1 + drain). */
  slow: 0.42,
  drain: 1.2,
};

const schedules = new WeakMap();

/** The storms over the first hour on `surface`: [{ start, end, strength }], seconds on its clock. */
export function stormSchedule(surface) {
  let list = schedules.get(surface);
  if (list) return list;
  const rng = createRng(hashSeed(surface.seed, 'storms'));
  list = [];
  let t = rng.range(28, 50);
  while (t < 3600) {
    const length = rng.range(16, 28);
    list.push({ start: t, end: t + length, strength: rng.range(0.8, 1) });
    t += length + rng.range(40, 75);
  }
  schedules.set(surface, list);
  return list;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The weather on `surface` at its clock `t`: `level` 0..1 (gusts sit near 0.2-0.4, a storm reaches 1),
 * `storm` (0..1, how much of a storm is blowing), `active` (a storm is on, from its start to its end),
 * `warn` (a storm is due within warnSeconds), `eta`
 * seconds until it arrives, `left` seconds until it passes, and its `name`.
 */
export function weatherAt(surface, t) {
  const name = STORM_NAME[surface.type] ?? 'DUST SQUALL';
  const gust = 0.26 + 0.1 * Math.sin(t * 0.37 + surface.seed % 7) + 0.06 * Math.sin(t * 1.3 + 2);
  let storm = 0;
  let warn = false;
  let eta = Infinity;
  let left = 0;
  let active = false;
  for (const s of stormSchedule(surface)) {
    if (t < s.start - WEATHER.warnSeconds) break;
    if (t < s.start) {
      warn = true;
      eta = s.start - t;
    }
    if (t >= s.start && t < s.end + WEATHER.rampDown) {
      storm = Math.max(storm, s.strength * smooth(s.start, s.start + WEATHER.rampUp, t) * (1 - smooth(s.end, s.end + WEATHER.rampDown, t)));
      left = Math.max(0, s.end - t);
      active = active || t < s.end;
    }
  }
  const brewing = warn ? smooth(WEATHER.warnSeconds, 0, eta) * 0.25 : 0;
  return { level: Math.min(1, Math.max(gust + brewing, storm)), storm, active, warn, eta, left, name };
}

/** How the weather bears on the rover: a top-speed factor and a battery-drain factor. */
export function weatherDrag(weather) {
  const s = smooth(0.35, 1, weather.storm);
  return { speed: 1 - WEATHER.slow * s, drain: 1 + WEATHER.drain * s };
}
