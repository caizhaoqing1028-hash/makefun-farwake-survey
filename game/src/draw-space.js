// The sky and the star: three parallax layers of stars, a nebula tinted per system, the star's
// core, corona and flare (a pulsar's sweeping beams), the orbit lines, and the hazard zones.
import { VIEW } from './config.js';
import { createNoise3, createRng, hashSeed } from './rng.js';
import { worldToScreen } from './camera.js';

const TILE = 512;
const LAYERS = [
  { parallax: 0.04, count: 260, size: [0.5, 1.1], alpha: [0.25, 0.6] },
  { parallax: 0.12, count: 120, size: [0.8, 1.6], alpha: [0.4, 0.85] },
  { parallax: 0.25, count: 40, size: [1.2, 2.3], alpha: [0.6, 1] },
];
const STAR_TINTS = ['#ffffff', '#cfe2ff', '#ffe9c8', '#bfe9ff', '#ffd6d6'];

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/** Pre-render the three star layers as tiles that repeat across the sky. */
export function createStarfield(seed) {
  const rng = createRng(hashSeed(seed, 'stars'));
  return LAYERS.map((layer) => {
    const tile = makeCanvas(TILE, TILE);
    const ctx = tile.getContext('2d');
    for (let i = 0; i < layer.count; i += 1) {
      const x = rng.range(0, TILE);
      const y = rng.range(0, TILE);
      const r = rng.range(layer.size[0], layer.size[1]);
      ctx.globalAlpha = rng.range(layer.alpha[0], layer.alpha[1]);
      ctx.fillStyle = rng.pick(STAR_TINTS);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      if (r > 1.8) {
        ctx.globalAlpha *= 0.35;
        ctx.fillRect(x - r * 3, y - 0.5, r * 6, 1);
        ctx.fillRect(x - 0.5, y - r * 3, 1, r * 6);
      }
    }
    return { ...layer, tile };
  });
}

/** A nebula for one system, rendered once at half size from seeded noise in the system's hue. */
export function createNebula(seed, hue) {
  const w = 320;
  const h = 180;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(w, h);
  const noise = createNoise3(seed);
  const hue2 = (hue + 50) % 360;
  const c1 = hslToRgb(hue / 360, 0.65, 0.45);
  const c2 = hslToRgb(hue2 / 360, 0.6, 0.35);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const n = noise.fbm(x / 70, y / 70, 0.5, 5);
      const m = noise.fbm(x / 40 + 9, y / 40, 3.1, 4);
      const density = Math.max(0, n - 0.42) * 2.4;
      const mix = Math.min(1, Math.max(0, m * 1.6 - 0.4));
      const i = (y * w + x) * 4;
      image.data[i] = c1[0] * (1 - mix) + c2[0] * mix;
      image.data[i + 1] = c1[1] * (1 - mix) + c2[1] * mix;
      image.data[i + 2] = c1[2] * (1 - mix) + c2[2] * mix;
      image.data[i + 3] = Math.min(185, density * density * 300);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function hslToRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Fill the screen with space, the nebula and the star layers, shifted by the camera. */
export function drawSky(ctx, starfield, nebula, camX, camY) {
  ctx.fillStyle = '#03050b';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  if (nebula) {
    const ox = -((camX * 0.02) % 400) - 200;
    const oy = -((camY * 0.02) % 200) - 100;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(nebula, ox, oy, VIEW.width + 400, VIEW.height + 260);
    ctx.restore();
  }
  for (const layer of starfield) {
    const ox = -(((camX * layer.parallax) % TILE) + TILE) % TILE;
    const oy = -(((camY * layer.parallax) % TILE) + TILE) % TILE;
    for (let x = ox; x < VIEW.width; x += TILE) {
      for (let y = oy; y < VIEW.height; y += TILE) ctx.drawImage(layer.tile, x, y);
    }
  }
}

/** The star: corona, core, flare rays; a pulsar adds two sweeping beams. */
export function drawStar(ctx, system, camera, time) {
  const p = worldToScreen(camera, 0, 0);
  const r = system.starRadius * camera.zoom;
  const star = system.star;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const pulse = 1 + Math.sin(time * 1.7) * 0.03;
  const halo = ctx.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, r * 7 * pulse);
  halo.addColorStop(0, withAlpha(star.glow, 0.55));
  halo.addColorStop(0.25, withAlpha(star.glow, 0.18));
  halo.addColorStop(1, withAlpha(star.glow, 0));
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 7 * pulse, 0, Math.PI * 2);
  ctx.fill();

  if (system.starType === 'pulsar') {
    const a = time * 1.6;
    for (const side of [0, Math.PI]) {
      const beam = ctx.createLinearGradient(p.x, p.y, p.x + Math.cos(a + side) * 900 * camera.zoom, p.y + Math.sin(a + side) * 900 * camera.zoom);
      beam.addColorStop(0, 'rgba(160, 245, 255, 0.55)');
      beam.addColorStop(1, 'rgba(160, 245, 255, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, 900 * camera.zoom, a + side - 0.07, a + side + 0.07);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Flare rays.
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = withAlpha(star.glow, 0.5);
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 4 + 0.3;
    const len = r * (i % 2 === 0 ? 4.5 : 2.8);
    ctx.beginPath();
    ctx.moveTo(p.x - Math.cos(a) * len, p.y - Math.sin(a) * len);
    ctx.lineTo(p.x + Math.cos(a) * len, p.y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const core = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 1.25);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.55, star.core);
  core.addColorStop(0.85, withAlpha(star.glow, 0.9));
  core.addColorStop(1, withAlpha(star.glow, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 1.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** When the star is off screen, its light still pours in from the edge it lies beyond. */
export function drawStarlightFromEdge(ctx, system, camera) {
  const p = worldToScreen(camera, 0, 0);
  const margin = system.starRadius * camera.zoom * 2;
  if (p.x > -margin && p.x < VIEW.width + margin && p.y > -margin && p.y < VIEW.height + margin) return;
  const cx = VIEW.width / 2;
  const cy = VIEW.height / 2;
  const a = Math.atan2(p.y - cy, p.x - cx);
  const ex = cx + Math.cos(a) * VIEW.width * 0.62;
  const ey = cy + Math.sin(a) * VIEW.height * 0.75;
  const far = Math.hypot(p.x - cx, p.y - cy);
  const strength = Math.max(0.12, Math.min(0.42, 900 / far));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, VIEW.width * 0.75);
  g.addColorStop(0, withAlpha(system.star.glow, strength));
  g.addColorStop(0.35, withAlpha(system.star.glow, strength * 0.3));
  g.addColorStop(1, withAlpha(system.star.glow, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Lens ghosts strung from the star's edge through the middle of the frame.
  for (const [t, size, alpha] of [[0.35, 34, 0.08], [0.62, 16, 0.12], [0.9, 58, 0.05], [1.25, 24, 0.09]]) {
    const gx = ex + (cx - ex) * t * 2;
    const gy = ey + (cy - ey) * t * 2;
    const ghost = ctx.createRadialGradient(gx, gy, 0, gx, gy, size);
    ghost.addColorStop(0, withAlpha(system.star.glow, alpha * strength * 4));
    ghost.addColorStop(0.7, withAlpha(system.star.glow, alpha * strength * 2));
    ghost.addColorStop(1, withAlpha(system.star.glow, 0));
    ctx.fillStyle = ghost;
    ctx.beginPath();
    ctx.arc(gx, gy, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Faint orbit circles for each world and moon. */
export function drawOrbits(ctx, system, camera) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 8]);
  for (const body of system.bodies) {
    if (body.kind === 'moon') continue;
    const c = worldToScreen(camera, 0, 0);
    ctx.strokeStyle = body.scanned ? 'rgba(79, 227, 255, 0.16)' : 'rgba(150, 175, 205, 0.13)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, body.orbitR * camera.zoom, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

/** Heat blooms and radiation belts, so the danger is visible before it hurts. */
export function drawHazards(ctx, system, camera, time) {
  ctx.save();
  for (const body of system.bodies) {
    if (!body.hazard) continue;
    const p = worldToScreen(camera, body.x, body.y);
    const r = body.hazard.radius * camera.zoom;
    if (body.hazard.kind === 'heat') {
      const g = ctx.createRadialGradient(p.x, p.y, body.radius * camera.zoom, p.x, p.y, r);
      g.addColorStop(0, 'rgba(255, 110, 40, 0.28)');
      g.addColorStop(1, 'rgba(255, 110, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(120, 255, 220, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 6]);
      ctx.lineDashOffset = -time * 20;
      for (let k = 0; k < 3; k += 1) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * (0.72 + k * 0.14), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const g = ctx.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, r);
      g.addColorStop(0, 'rgba(90, 255, 210, 0)');
      g.addColorStop(0.85, 'rgba(90, 255, 210, 0.08)');
      g.addColorStop(1, 'rgba(90, 255, 210, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** '#rrggbb' with an alpha, as an rgba() string. */
export function withAlpha(hex, alpha) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
