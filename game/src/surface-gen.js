// A world's surface, built from the world's own seed: a height field (rolling ground, craters,
// ridges), the sites a rover can sample (mineral veins, ice lenses, ruins, crashed probes, living
// colonies), boulders to steer round, hazards that suit the world (lava pools, radiation fields,
// crevasse fields, dust storms), and where the lander set down.
import { createNoise3, createRng, hashSeed } from './rng.js';

export const SURFACE = { width: 2200, height: 1400, cell: 3 };

/** World types a lander can set down on. Gas giants have no ground; ocean worlds no dry land. */
export const LANDABLE = new Set(['rocky', 'desert', 'ice', 'iceMoon', 'lava', 'crystal', 'jungle']);

/** What a site is, what it pays (before the depth multiplier) and its colour. */
export const SITE_KINDS = {
  vein: { label: 'MINERAL VEIN', data: 70, color: '#ffb347' },
  ice: { label: 'ICE LENS', data: 30, fuel: 12, color: '#7fe6ff' },
  ruin: { label: 'ANCIENT RUIN', data: 230, color: '#ffd56b' },
  probe: { label: 'CRASHED PROBE', data: 60, hull: 14, color: '#c9d6e3' },
  colony: { label: 'LIFE COLONY', data: 170, color: '#7dff9e' },
  geode: { label: 'CRYSTAL GEODE', data: 150, color: '#7dffe6' },
};

/** Which sites each kind of world tends to hold. */
const SITE_TABLE = {
  rocky: ['vein', 'vein', 'probe', 'ruin', 'ice'],
  desert: ['vein', 'ruin', 'probe', 'vein', 'ruin'],
  ice: ['ice', 'ice', 'vein', 'probe', 'ruin'],
  iceMoon: ['ice', 'ice', 'vein', 'probe'],
  lava: ['vein', 'vein', 'geode', 'ruin', 'probe'],
  crystal: ['geode', 'geode', 'vein', 'ruin', 'probe'],
  jungle: ['colony', 'colony', 'ruin', 'vein', 'probe'],
};

/** The hazard each world brings: name, hull per second inside, and how much it slows the rover. */
const HAZARD_BY_TYPE = {
  lava: { kind: 'lava', label: 'LAVA POOL', dps: 7, slow: 0.5, count: 5 },
  crystal: { kind: 'radiation', label: 'RADIATION FIELD', dps: 3.5, slow: 0.9, count: 4 },
  ice: { kind: 'crevasse', label: 'CREVASSE FIELD', dps: 2, slow: 0.45, count: 4 },
  iceMoon: { kind: 'crevasse', label: 'CREVASSE FIELD', dps: 2, slow: 0.45, count: 3 },
  desert: { kind: 'storm', label: 'DUST STORM', dps: 1.2, slow: 0.4, count: 3 },
  rocky: { kind: 'crevasse', label: 'BOULDER FIELD', dps: 1.5, slow: 0.5, count: 3 },
  jungle: { kind: 'swamp', label: 'BOG', dps: 0.6, slow: 0.35, count: 4 },
};

/** Ground height in [0, 1] at cell (x, y): rolling noise, ridges and the craters stamped in. */
function heightField(noise, craters, w, h, cell, type) {
  const field = new Float32Array(w * h);
  const ridged = type === 'lava' || type === 'ice' || type === 'iceMoon';
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const x = (i * cell) / 330;
      const y = (j * cell) / 330;
      let v = noise.fbm(x, y, 0.37, 6);
      if (ridged) v = v * 0.6 + (1 - Math.abs(noise.fbm(x * 1.7 + 4, y * 1.7, 2.1, 3) * 2 - 1)) * 0.4;
      if (type === 'desert') v = v * 0.7 + 0.3 * (0.5 + 0.5 * Math.sin((x * 3 + y * 7) * 2.4 + v * 8));
      field[j * w + i] = v;
    }
  }
  for (const c of craters) {
    const r = c.r / cell;
    const cx = c.x / cell;
    const cy = c.y / cell;
    const x0 = Math.max(0, Math.floor(cx - r * 1.4));
    const x1 = Math.min(w - 1, Math.ceil(cx + r * 1.4));
    const y0 = Math.max(0, Math.floor(cy - r * 1.4));
    const y1 = Math.min(h - 1, Math.ceil(cy + r * 1.4));
    for (let j = y0; j <= y1; j += 1) {
      for (let i = x0; i <= x1; i += 1) {
        const d = Math.hypot(i - cx, j - cy) / r;
        let dh = 0;
        // A smooth bowl that meets a raised rim with no seam at the lip.
        if (d < 1) dh = -c.depth * (1 - d * d) * (1 - d * d) + c.depth * 0.25 * Math.sin((Math.PI / 2) * d * d) * d;
        else if (d < 1.5) dh = c.depth * 0.25 * Math.cos((Math.PI / 2) * ((d - 1) / 0.5)) ** 2;
        field[j * w + i] += dh;
      }
    }
  }
  return field;
}

function farEnough(points, x, y, min) {
  return points.every((p) => Math.hypot(p.x - x, p.y - y) >= min);
}

/** Build the surface of `body` (a landable world) in `system`. */
export function generateSurface(system, body) {
  const seed = hashSeed(body.textureSeed, 'surface');
  const rng = createRng(seed);
  const noise = createNoise3(seed);
  const { width, height, cell } = SURFACE;
  const type = body.type;

  const craters = [];
  const craterCount = type === 'jungle' ? 2 : type === 'desert' ? 4 : 9;
  for (let i = 0; i < craterCount; i += 1) {
    craters.push({ x: rng.range(100, width - 100), y: rng.range(100, height - 100), r: rng.range(50, 160), depth: rng.range(0.12, 0.28) });
  }
  const w = Math.ceil(width / cell);
  const h = Math.ceil(height / cell);
  const field = heightField(noise, craters, w, h, cell, type);

  const lander = { x: width * rng.range(0.42, 0.58), y: height * rng.range(0.45, 0.6) };
  const placed = [lander];

  const sites = [];
  const table = SITE_TABLE[type] ?? SITE_TABLE.rocky;
  const count = Math.min(table.length, 4 + (system.depth >= 2 ? 1 : 0));
  for (let i = 0; i < count; i += 1) {
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 60; tries += 1) {
      const a = rng.range(0, Math.PI * 2);
      const d = rng.range(320, 860);
      x = lander.x + Math.cos(a) * d * 1.3;
      y = lander.y + Math.sin(a) * d * 0.8;
      if (x > 90 && x < width - 90 && y > 90 && y < height - 90 && farEnough(placed, x, y, 260)) break;
    }
    const kind = table[i];
    const site = { id: i, kind, x, y, sampled: false, name: `${SITE_KINDS[kind].label} ${String.fromCharCode(65 + i)}` };
    sites.push(site);
    placed.push(site);
  }

  const hazardInfo = HAZARD_BY_TYPE[type] ?? HAZARD_BY_TYPE.rocky;
  const hazards = [];
  for (let i = 0; i < hazardInfo.count; i += 1) {
    // Hazards sit near the richest sites, so the best samples cost something to reach.
    const near = sites[(i + 2) % sites.length];
    const a = rng.range(0, Math.PI * 2);
    const x = Math.min(width - 60, Math.max(60, near.x + Math.cos(a) * rng.range(110, 190)));
    const y = Math.min(height - 60, Math.max(60, near.y + Math.sin(a) * rng.range(110, 190)));
    if (Math.hypot(x - lander.x, y - lander.y) < 220) continue;
    hazards.push({ ...hazardInfo, x, y, r: rng.range(80, 140), phase: rng.range(0, Math.PI * 2) });
  }

  const boulders = [];
  for (let i = 0; i < 26; i += 1) {
    const x = rng.range(40, width - 40);
    const y = rng.range(40, height - 40);
    if (farEnough(placed, x, y, 110)) boulders.push({ x, y, r: rng.range(10, 26), rot: rng.range(0, 6.28) });
  }

  return { system: system.name, body, type, width, height, cell, w, h, field, sites, hazards, boulders, lander, seed };
}

/** The hazard the rover is in at (x, y), or null. */
export function surfaceHazardAt(surface, x, y) {
  for (const hz of surface.hazards) if (Math.hypot(x - hz.x, y - hz.y) < hz.r) return hz;
  return null;
}

/** The ground height at world point (x, y). */
export function groundHeight(surface, x, y) {
  const i = Math.min(surface.w - 1, Math.max(0, Math.floor(x / surface.cell)));
  const j = Math.min(surface.h - 1, Math.max(0, Math.floor(y / surface.cell)));
  return surface.field[j * surface.w + i];
}
