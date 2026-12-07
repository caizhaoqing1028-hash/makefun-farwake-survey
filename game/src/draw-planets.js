// Worlds and moons, painted from seeded 3D noise on a sphere so each one is its own place:
// continents and cloud under an ocean world's sky, a gas giant's bands and storm, cracked lava,
// faceted crystal, cratered rock. Surfaces render once per size and are cached; the star-side
// light, the terminator, the atmosphere's glow and the rings are drawn every frame.
import { PLANET_TYPES } from './config.js';
import { createNoise3, createRng } from './rng.js';
import { withAlpha } from './draw-space.js';

const cache = new Map();

function hexToRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rampColor(ramp, t) {
  const x = Math.min(0.9999, Math.max(0, t)) * (ramp.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = ramp[i];
  const b = ramp[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

const LAND = ['#3b2f1e', '#6d5a35', '#8e8a4a', '#d8d2b0'].map(hexToRgb);
const JUNGLE_LAND = ['#0d3014', '#1f6a24', '#4e9a33', '#a9c86a'].map(hexToRgb);

/** The colour of the surface at sphere point (x, y, z) for a world of `type`. */
function surfaceColor(type, ramp, noise, x, y, z, craters) {
  switch (type) {
    case 'gas':
    case 'violetGas': {
      const warp = noise.fbm(x * 2.2, y * 2.2, z * 2.2, 4);
      const band = 0.5 + 0.5 * Math.sin(y * 13 + warp * 5.5);
      const fine = noise.fbm(x * 1.2, y * 18, z * 1.2, 2);
      let c = rampColor(ramp, band * 0.7 + fine * 0.35);
      const sx = x - 0.35;
      const sy = y - 0.28;
      const storm = Math.exp(-(sx * sx * 18 + sy * sy * 60)) * (z > 0 ? 1 : 0);
      if (storm > 0.05) c = mix(c, [235, 120, 80], storm * 0.75);
      return c;
    }
    case 'ocean':
    case 'jungle': {
      const h = noise.fbm(x * 1.6 + 3, y * 1.6, z * 1.6, 5);
      const threshold = type === 'jungle' ? 0.46 : 0.56;
      let c;
      if (h > threshold) {
        const t = (h - threshold) / (1 - threshold);
        c = rampColor(type === 'jungle' ? JUNGLE_LAND : LAND, t * 1.8);
      } else {
        c = rampColor(ramp, (h / threshold) * 0.66);
      }
      const pole = Math.abs(y) + noise.noise(x * 6, y * 6, z * 6) * 0.12;
      if (pole > 0.86) c = mix(c, [240, 248, 255], Math.min(1, (pole - 0.86) * 12));
      const cloud = noise.fbm(x * 2.6 + 11, y * 4.4, z * 2.6, 4);
      if (cloud > 0.52) c = mix(c, [250, 252, 255], Math.min(0.85, (cloud - 0.52) * 4.2));
      return c;
    }
    case 'lava': {
      const h = noise.fbm(x * 2, y * 2, z * 2, 4);
      const ridge = 1 - Math.abs(noise.fbm(x * 3.3 + 7, y * 3.3, z * 3.3, 4) * 2 - 1);
      let c = rampColor(ramp, h * 0.5);
      if (ridge > 0.82) c = mix(c, rampColor(ramp, 0.75 + (ridge - 0.82) * 1.3), Math.min(1, (ridge - 0.82) * 7));
      return c;
    }
    case 'crystal': {
      const h = noise.fbm(x * 2.4, y * 2.4, z * 2.4, 3);
      const facet = Math.floor(h * 7) / 7;
      const glint = Math.abs(Math.sin((x + y) * 18 + facet * 30));
      let c = rampColor(ramp, facet * 1.2);
      if (glint > 0.94) c = mix(c, [230, 255, 250], 0.7);
      return c;
    }
    case 'desert': {
      const h = noise.fbm(x * 1.8, y * 1.8, z * 1.8, 4);
      const dunes = 0.5 + 0.5 * Math.sin((x * 3 + y * 9) * 3 + h * 9);
      return rampColor(ramp, h * 0.75 + dunes * 0.2);
    }
    case 'ice': {
      const h = noise.fbm(x * 2, y * 2, z * 2, 4);
      const crack = 1 - Math.abs(noise.fbm(x * 4 + 5, y * 4, z * 4, 3) * 2 - 1);
      let c = rampColor(ramp, 0.35 + h * 0.6);
      if (crack > 0.9) c = mix(c, [70, 130, 190], Math.min(0.8, (crack - 0.9) * 9));
      return c;
    }
    default: {
      const h = noise.fbm(x * 2.5, y * 2.5, z * 2.5, 4);
      let c = rampColor(ramp, h);
      for (const crater of craters) {
        const d = Math.hypot(x - crater.x, y - crater.y, z - crater.z);
        if (d < crater.r) c = mix(c, [c[0] * 0.6, c[1] * 0.6, c[2] * 0.62], 0.7);
        else if (d < crater.r * 1.25) c = mix(c, [Math.min(255, c[0] * 1.3), Math.min(255, c[1] * 1.3), Math.min(255, c[2] * 1.3)], 0.5);
      }
      return c;
    }
  }
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Paint (or fetch from the cache) the surface of `body` at radius `size` pixels. */
export function renderPlanetSurface(body, size) {
  const px = Math.max(6, Math.round(size));
  const key = `${body.textureSeed}:${px}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const info = PLANET_TYPES[body.type] ?? PLANET_TYPES.rocky;
  const ramp = info.ramp.map(hexToRgb);
  const noise = createNoise3(body.textureSeed);
  const rng = createRng(body.textureSeed);
  const craters = [];
  for (let i = 0; i < 9; i += 1) {
    const a = rng.range(0, Math.PI * 2);
    const zc = rng.range(-0.2, 1);
    const s = Math.sqrt(1 - zc * zc);
    craters.push({ x: Math.cos(a) * s, y: Math.sin(a) * s, z: zc, r: rng.range(0.08, 0.22) });
  }
  const d = px * 2;
  const canvas = document.createElement('canvas');
  canvas.width = d;
  canvas.height = d;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(d, d);
  const tilt = rng.range(-0.35, 0.35);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  for (let j = 0; j < d; j += 1) {
    for (let i = 0; i < d; i += 1) {
      const nx = (i + 0.5 - px) / px;
      const ny = (j + 0.5 - px) / px;
      const rr = nx * nx + ny * ny;
      if (rr > 1) continue;
      const nz = Math.sqrt(1 - rr);
      const x = nx * ct - ny * st;
      const y = nx * st + ny * ct;
      const c = surfaceColor(body.type, ramp, noise, x, y, nz, craters);
      const limb = 0.62 + 0.38 * Math.pow(nz, 0.6);
      const edge = Math.min(1, (1 - Math.sqrt(rr)) * px * 1.5);
      const k = (j * d + i) * 4;
      image.data[k] = c[0] * limb;
      image.data[k + 1] = c[1] * limb;
      image.data[k + 2] = c[2] * limb;
      image.data[k + 3] = 255 * edge;
    }
  }
  ctx.putImageData(image, 0, 0);
  cache.set(key, canvas);
  return canvas;
}

/** A texture size bucket so zooming does not repaint every frame. */
function sizeBucket(r) {
  if (r <= 12) return 12;
  if (r <= 24) return 24;
  if (r <= 48) return 48;
  if (r <= 80) return 80;
  if (r <= 128) return 128;
  return 180;
}

/**
 * The rings, half at a time (the back half before the world, the front half after), drawn in
 * short arcs so the stretch lying in the world's shadow, away from the star, falls dark.
 */
function drawRings(ctx, body, x, y, r, half, lightAngle) {
  const ring = body.rings;
  const scale = r / body.radius;
  const lx = Math.cos(lightAngle);
  const ly = Math.sin(lightAngle);
  const ca = Math.cos(ring.angle);
  const sa = Math.sin(ring.angle);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ring.angle);
  ctx.scale(1, ring.tilt);
  ctx.beginPath();
  if (half === 'back') ctx.rect(-ring.outer * scale - 2, -ring.outer * scale - 2, ring.outer * scale * 2 + 4, ring.outer * scale + 2);
  else ctx.rect(-ring.outer * scale - 2, 0, ring.outer * scale * 2 + 4, ring.outer * scale + 2);
  ctx.clip();
  const base = PLANET_TYPES[body.type].ramp;
  const bands = 7;
  const segments = 72;
  for (let i = 0; i < bands; i += 1) {
    const t = i / bands;
    const rad = (ring.inner + (ring.outer - ring.inner) * t) * scale;
    const alpha = 0.25 + 0.35 * Math.abs(Math.sin(i * 2.1));
    ctx.lineWidth = ((ring.outer - ring.inner) * scale) / bands + 0.5;
    // Is this stretch of ring (at angle `mid` round it) on the far side of the world from the star?
    const inShadow = (mid) => {
      const px = Math.cos(mid) * rad;
      const py = Math.sin(mid) * rad * ring.tilt;
      const sx = px * ca - py * sa;
      const sy = px * sa + py * ca;
      return sx * lx + sy * ly < 0 && Math.abs(sx * ly - sy * lx) < r * 0.98;
    };
    // Draw each run of lit or shadowed ring as one arc, so no seams show between pieces.
    let start = 0;
    let shadowed = inShadow(Math.PI / segments);
    for (let k = 1; k <= segments; k += 1) {
      const next = k < segments ? inShadow(((k + 0.5) / segments) * Math.PI * 2) : !shadowed;
      if (next === shadowed) continue;
      ctx.strokeStyle = withAlpha(base[2 + (i % 2)], shadowed ? alpha * 0.18 : alpha);
      ctx.beginPath();
      ctx.arc(0, 0, rad, (start / segments) * Math.PI * 2, (k / segments) * Math.PI * 2);
      ctx.stroke();
      start = k;
      shadowed = next;
    }
  }
  ctx.restore();
}

/** The rings' shadow across the world's face, cast away from the star. */
function drawRingShadow(ctx, body, x, y, r, lightAngle) {
  const ring = body.rings;
  const scale = r / body.radius;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x - Math.cos(lightAngle) * r * 0.22, y - Math.sin(lightAngle) * r * 0.22);
  ctx.rotate(ring.angle);
  ctx.scale(1, ring.tilt);
  ctx.beginPath();
  ctx.arc(0, 0, ring.outer * scale, 0, Math.PI * 2);
  ctx.arc(0, 0, ring.inner * scale, 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(0, 0, 8, 0.38)';
  ctx.fill();
  ctx.restore();
}

/**
 * Draw world `body` at screen (x, y) with screen radius r, lit from `lightAngle` (the direction
 * of its star). `glow` adds the scan highlight.
 */
// Where the 3D view can, it hands in shader-rendered portraits of each world (see
// createPortraits in pilot-view-3d.js); the painted discs below are the fallback.
let portraits = null;
export function usePlanetPortraits(source) {
  portraits = source;
}

export function drawPlanet(ctx, body, x, y, r, lightAngle, glow = 0) {
  const portrait = portraits ? portraits(body, r, lightAngle) : null;
  if (portrait) {
    if (glow > 0) {
      const g = ctx.createRadialGradient(x, y, r, x, y, r * 1.6);
      g.addColorStop(0, `rgba(79, 227, 255, ${0.35 * glow})`);
      g.addColorStop(1, 'rgba(79, 227, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    const s = portrait.half * r;
    ctx.drawImage(portrait.canvas, x - s, y - s, s * 2, s * 2);
    return;
  }
  const atmosphere = PLANET_TYPES[body.type]?.atmosphere;
  if (atmosphere) {
    const g = ctx.createRadialGradient(x, y, r * 0.92, x, y, r * 1.32);
    g.addColorStop(0, withAlpha(atmosphere, 0.55));
    g.addColorStop(0.35, withAlpha(atmosphere, 0.18));
    g.addColorStop(1, withAlpha(atmosphere, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.32, 0, Math.PI * 2);
    ctx.fill();
  }
  if (glow > 0) {
    const g = ctx.createRadialGradient(x, y, r, x, y, r * 1.6);
    g.addColorStop(0, `rgba(79, 227, 255, ${0.35 * glow})`);
    g.addColorStop(1, 'rgba(79, 227, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  if (body.rings) drawRings(ctx, body, x, y, r, 'back', lightAngle);
  const surface = renderPlanetSurface(body, sizeBucket(r));
  ctx.drawImage(surface, x - r, y - r, r * 2, r * 2);

  // Night side: a gradient across the disc away from the star.
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r + 0.5, 0, Math.PI * 2);
  ctx.clip();
  const lx = Math.cos(lightAngle);
  const ly = Math.sin(lightAngle);
  const shade = ctx.createLinearGradient(x + lx * r, y + ly * r, x - lx * r, y - ly * r);
  shade.addColorStop(0, 'rgba(0, 0, 8, 0)');
  shade.addColorStop(0.42, 'rgba(0, 0, 8, 0.05)');
  shade.addColorStop(0.62, 'rgba(0, 0, 10, 0.7)');
  shade.addColorStop(1, 'rgba(0, 0, 12, 0.93)');
  ctx.fillStyle = shade;
  ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
  const shine = ctx.createRadialGradient(x + lx * r * 0.45, y + ly * r * 0.45, 0, x + lx * r * 0.45, y + ly * r * 0.45, r * 0.9);
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = shine;
  ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
  ctx.restore();

  if (atmosphere && r > 6) {
    ctx.save();
    ctx.strokeStyle = withAlpha(atmosphere, 0.75);
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.01, lightAngle - 1.25, lightAngle + 1.25);
    ctx.stroke();
    ctx.restore();
  }
  if (body.rings) {
    drawRingShadow(ctx, body, x, y, r, lightAngle);
    drawRings(ctx, body, x, y, r, 'front', lightAngle);
  }
}
