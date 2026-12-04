// The cluster: 10 systems in five depths from Wake Station out to the signal source, the jump
// lanes between them with their fuel and day costs, and three secrets the expedition can uncover:
// a hidden system, a shortcut lane (both shown only once a relic is scanned) and the fold lane
// home that decoding the signal opens.
import { DEPTH_MULTIPLIER, HIDDEN_MULTIPLIER } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { makeSystemName } from './names.js';

const COLUMNS = [1, 3, 3, 2, 1];
const MAP = { left: 150, right: 1010, top: 200, bottom: 580 };
const STAR_BY_DEPTH = [
  ['yellow'],
  ['yellow', 'orange', 'red', 'white'],
  ['orange', 'red', 'blue', 'white'],
  ['blue', 'red', 'white'],
  ['pulsar'],
];
const NEBULA_HUES = [205, 265, 320, 170, 25, 290, 190];

/** Fuel and days a lane of starmap length `length` costs. */
export function laneCost(length, kind) {
  if (kind === 'fold') return { fuel: 8, days: 2 };
  if (kind === 'shortcut') return { fuel: Math.round(8 + length * 0.022), days: 3 };
  return { fuel: Math.round(5 + length * 0.042), days: 2 + Math.round(length / 230) };
}

function addLane(cluster, a, b, kind = 'normal') {
  if (cluster.lanes.some((l) => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id))) return null;
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  const lane = { id: cluster.lanes.length, a: a.id, b: b.id, kind, hidden: kind !== 'normal', ...laneCost(length, kind) };
  cluster.lanes.push(lane);
  return lane;
}

/** Build the whole cluster for `seed`: systems, lanes and which system holds which special site. */
export function generateCluster(seed) {
  const rng = createRng(hashSeed(seed, 'cluster'));
  const taken = new Set(['Wake']);
  const cluster = { seed, systems: [], lanes: [], homeId: 0, signalId: -1, hiddenId: -1 };
  const byDepth = [];

  COLUMNS.forEach((count, depth) => {
    byDepth[depth] = [];
    const x = MAP.left + ((MAP.right - MAP.left) * depth) / (COLUMNS.length - 1);
    for (let i = 0; i < count; i += 1) {
      const slot = (i + 1) / (count + 1);
      const y = MAP.top + (MAP.bottom - MAP.top) * slot + (count > 1 ? rng.range(-14, 14) : 0);
      const system = {
        id: cluster.systems.length,
        name: depth === 0 ? 'Wake' : makeSystemName(rng, taken),
        x: x + (depth > 0 && depth < 4 ? rng.range(-40, 40) : 0),
        y,
        depth,
        multiplier: DEPTH_MULTIPLIER[depth],
        star: rng.pick(STAR_BY_DEPTH[depth]),
        hue: rng.pick(NEBULA_HUES),
        hidden: false,
        isHome: depth === 0,
        isSignal: depth === COLUMNS.length - 1,
        visited: depth === 0,
        charted: depth === 0,
        specials: [],
      };
      cluster.systems.push(system);
      byDepth[depth].push(system);
    }
  });

  // Lanes forward: every system links to its nearest one or two in the next depth, and every
  // system in that depth gets at least one way in.
  for (let depth = 0; depth < COLUMNS.length - 1; depth += 1) {
    const next = byDepth[depth + 1];
    for (const system of byDepth[depth]) {
      const sorted = next.slice().sort((p, q) => Math.abs(p.y - system.y) - Math.abs(q.y - system.y));
      addLane(cluster, system, sorted[0]);
      if (sorted.length > 1 && (depth === 0 || rng.chance(0.55))) addLane(cluster, system, sorted[1]);
      if (depth === 0) for (const other of sorted) addLane(cluster, system, other);
    }
    for (const target of next) {
      if (!cluster.lanes.some((l) => l.b === target.id || l.a === target.id)) {
        const nearest = byDepth[depth].slice().sort((p, q) => Math.abs(p.y - target.y) - Math.abs(q.y - target.y))[0];
        addLane(cluster, nearest, target);
      }
    }
  }
  // A cross lane inside depths 1 and 2 gives sideways choices.
  for (const depth of [1, 2]) {
    const column = byDepth[depth];
    const i = rng.int(0, column.length - 2);
    addLane(cluster, column[i], column[i + 1]);
  }

  // The hidden system, off the main lanes between depth 2 and 3, far richer than its neighbours.
  const hiddenAbove = rng.chance(0.5);
  const hidden = {
    id: cluster.systems.length,
    name: makeSystemName(rng, taken),
    x: (byDepth[2][0].x + byDepth[3][0].x) / 2 + 20,
    y: hiddenAbove ? MAP.top - 72 : MAP.bottom + 48,
    depth: 3,
    multiplier: HIDDEN_MULTIPLIER,
    star: 'blue',
    hue: 300,
    hidden: true,
    isHome: false,
    isSignal: false,
    visited: false,
    charted: false,
    specials: ['anomaly', 'crystal', 'jungle'],
  };
  cluster.systems.push(hidden);
  cluster.hiddenId = hidden.id;
  const nearest = (list, target) => list.slice().sort((p, q) => Math.hypot(p.x - target.x, p.y - target.y) - Math.hypot(q.x - target.x, q.y - target.y))[0];
  addLane(cluster, nearest(byDepth[2], hidden), hidden, 'secret');
  addLane(cluster, hidden, nearest(byDepth[3], hidden), 'secret');

  // The shortcut: depth 1 straight to depth 3.
  const shortFrom = rng.pick(byDepth[1]);
  addLane(cluster, shortFrom, nearest(byDepth[3], shortFrom), 'shortcut');

  // The fold lane home, opened by decoding the signal.
  const signal = byDepth[4][0];
  cluster.signalId = signal.id;
  addLane(cluster, signal, byDepth[0][0], 'fold');

  // Special sites: relays at home and one depth-2 system, relics that reveal the secrets,
  // anomalies that upgrade the ship, wrecks that repair it and chart a distant system.
  byDepth[0][0].specials.push('relay');
  rng.pick(byDepth[2]).specials.push('relay');
  const relicSecret = rng.pick(byDepth[1]);
  relicSecret.specials.push('relic:secret');
  const relicShort = rng.pick(byDepth[2].filter((s) => !s.specials.includes('relay')).concat(byDepth[2]));
  relicShort.specials.push('relic:shortcut');
  rng.pick(byDepth[1]).specials.push('anomaly');
  rng.pick(byDepth[3]).specials.push('anomaly');
  rng.pick(byDepth[1].concat(byDepth[2])).specials.push('wreck');
  rng.pick(byDepth[3]).specials.push('wreck');
  signal.specials.push('signal');

  return cluster;
}

/** The lanes leaving `systemId` that the expedition can see. */
export function knownLanesFrom(cluster, systemId) {
  return cluster.lanes.filter((l) => !l.hidden && (l.a === systemId || l.b === systemId));
}

export function otherEnd(lane, systemId) {
  return lane.a === systemId ? lane.b : lane.a;
}

/** How much the expedition knows about a system: hidden, fog, sighted, charted or visited. */
export function systemKnowledge(cluster, system) {
  if (system.hidden) return 'hidden';
  if (system.visited) return 'visited';
  if (system.charted) return 'charted';
  if (system.revealed) return 'sighted';
  const visible = cluster.lanes.some((l) => !l.hidden && (l.a === system.id || l.b === system.id) && cluster.systems[otherEnd(l, system.id)].visited);
  return visible ? 'sighted' : 'fog';
}

/** Make a secret lane (and the system at its end, if hidden) show on the starmap. */
export function revealLane(cluster, lane) {
  lane.hidden = false;
  lane.revealed = true;
  for (const id of [lane.a, lane.b]) {
    const system = cluster.systems[id];
    if (system.hidden) {
      system.hidden = false;
      system.revealed = true;
    }
  }
}
