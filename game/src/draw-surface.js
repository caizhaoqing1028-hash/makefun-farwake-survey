// The surface seen from the lander's drone: ground lit from its height field (each world type
// with its own palette: frost, dunes, cooling lava, crystal, canopy), hazards drawn so they read
// before they hurt, boulders, the rover's tracks and dust, the lander, the sites and the rover.
import { COLORS, FONT, VIEW } from './config.js';
import { SITE_KINDS } from './surface-gen.js';
import { ROVER } from './rover.js';
import { createNoise3, hashSeed } from './rng.js';

/** Ground colours from low to high, per world type. */
const PALETTES = {
  rocky: ['#2a2622', '#4f4740', '#7a7066', '#a89d90', '#d3c9bd'],
  desert: ['#5a3418', '#8f5a2c', '#c08447', '#e0ad6c', '#f6d9a3'],
  ice: ['#2c4c68', '#557f9f', '#86aecb', '#b8d6ea', '#e2f2fb'],
  iceMoon: ['#3a5670', '#6688a2', '#93b4cb', '#c0dbeb', '#e8f5fc'],
  lava: ['#120605', '#24100c', '#3a1c15', '#4d2a1f', '#66402f'],
  crystal: ['#0e2b2c', '#1b4f50', '#2f7f78', '#58c2b0', '#b8fff0'],
  jungle: ['#0d3a35', '#16502a', '#2d7a2e', '#5fa53c', '#a9cf6a'],
};
const BOULDER = { ice: '#d6ecf8', iceMoon: '#dcefff', lava: '#5a4038', crystal: '#7dffe6', jungle: '#8a9a6a', desert: '#c9a27a' };
/** Bare rock showing on steep slopes. */
const ROCK = { rocky: '#5b544d', desert: '#7d5a3c', ice: '#5d7f99', iceMoon: '#6a8aa2', lava: '#241615', crystal: '#1d3b3e', jungle: '#3e4a2e' };
const SKY_TINT = { rocky: '#8a7a6a', desert: '#ffb070', ice: '#bfe8ff', iceMoon: '#cfe6ff', lava: '#ff5a1e', crystal: '#6fffe0', jungle: '#9effc4' };

function hex(h) {
  const n = Number.parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ramp(colors, t) {
  const x = Math.min(0.9999, Math.max(0, t)) * (colors.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = colors[i];
  const b = colors[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * Paint the ground once per surface. Height picks the colour, slope turns steep ground to bare
 * rock, light comes from the upper left, low ground gathers shadow, and each world type adds its
 * own mark: glowing cracks and pools on molten worlds, blue fractures in ice, canopy and rivers on
 * verdant worlds, ripples on dunes, facets on crystal. Pebbles give the ground its scale.
 */
export function renderTerrain(surface) {
  if (surface.terrain) return surface.terrain;
  const { w, h, field, type, cell } = surface;
  const colors = (PALETTES[type] ?? PALETTES.rocky).map(hex);
  const rock = hex(ROCK[type] ?? '#6a625a');
  const noise = createNoise3(hashSeed(surface.seed, 'paint'));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(w, h);
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < field.length; k += 1) {
    if (field[k] < min) min = field[k];
    if (field[k] > max) max = field[k];
  }
  const span = max - min || 1;
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const k = j * w + i;
      const v = (field[k] - min) / span;
      const dx = (field[j * w + Math.min(w - 1, i + 1)] - field[j * w + Math.max(0, i - 1)]) / span;
      const dy = (field[Math.min(h - 1, j + 1) * w + i] - field[Math.max(0, j - 1) * w + i]) / span;
      const slope = Math.min(1, Math.hypot(dx, dy) * 9);
      const light = Math.max(0.45, Math.min(1.35, 1 - (dx + dy) * 7));
      const wx = (i * cell) / 90;
      const wy = (j * cell) / 90;
      const detail = noise.noise(wx, wy, 1.3) * 0.6 + noise.noise(wx * 3.1, wy * 3.1, 7.7) * 0.4;
      let c = ramp(colors, v * 0.85 + detail * 0.15);
      c = mix(c, rock, slope * 0.55);
      let emissive = 0;
      if (type === 'lava') {
        const crack = 1 - Math.abs(noise.fbm(wx * 0.45, wy * 0.45, 3.3, 3) * 2 - 1);
        if (v < 0.3) emissive = Math.min(1, (0.3 - v) * 7);
        if (crack > 0.95) emissive = Math.max(emissive, (crack - 0.95) * 16);
        if (emissive > 0) c = mix(c, [255, 120 + 120 * emissive, 30 + 50 * emissive], Math.min(1, emissive));
      } else if (type === 'ice' || type === 'iceMoon') {
        const crack = 1 - Math.abs(noise.fbm(wx * 0.6, wy * 0.6, 5.1, 3) * 2 - 1);
        if (crack > 0.95) c = mix(c, [40, 110, 170], Math.min(0.8, (crack - 0.95) * 16));
      } else if (type === 'jungle') {
        const canopy = noise.fbm(wx * 1.4, wy * 1.4, 2.2, 3);
        c = mix(c, canopy > 0.55 ? [24, 74, 30] : [96, 160, 60], Math.abs(canopy - 0.5) * 1.4);
        if (v < 0.27) c = [22, 72 + v * 60, 82 + v * 50];
      } else if (type === 'desert') {
        const ripple = 0.5 + 0.5 * Math.sin((wx * 2.2 + wy * 0.8) * 3 + detail * 6);
        c = mix(c, [c[0] * 0.8, c[1] * 0.78, c[2] * 0.75], ripple * 0.35);
      } else if (type === 'crystal') {
        const facet = Math.floor(noise.noise(wx * 0.9, wy * 0.9, 9.1) * 6) / 6;
        c = mix(c, ramp(colors, facet), 0.3);
      }
      const shade = (0.72 + v * 0.38) * light;
      let hsh = Math.imul(i, 374761393) + Math.imul(j, 668265263);
      hsh = Math.imul(hsh ^ (hsh >>> 13), 1274126177);
      const pebble = ((hsh ^ (hsh >>> 16)) & 127) === 0 ? 0.6 : 1;
      const lit = emissive > 0.2 ? 1 + emissive * 0.2 : shade * pebble;
      image.data[k * 4] = Math.min(255, c[0] * lit);
      image.data[k * 4 + 1] = Math.min(255, c[1] * lit);
      image.data[k * 4 + 2] = Math.min(255, c[2] * lit);
      image.data[k * 4 + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  surface.terrain = canvas;
  return canvas;
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Where the surface camera looks: centred on the rover, kept inside the map. */
export function surfaceCamera(surface, rover, zoom = 1.2) {
  // The view's centre sits 120 px left of the screen's (clear of the survey log), so the map
  // edges are kept off screen with that offset in mind.
  const left = (VIEW.width / 2 - 120) / zoom;
  const right = (VIEW.width / 2 + 120) / zoom;
  const half = VIEW.height / 2 / zoom;
  return {
    x: Math.max(left, Math.min(surface.width - right, rover.x + Math.cos(rover.angle) * rover.speed * 0.4)),
    y: Math.max(half, Math.min(surface.height - half, rover.y + Math.sin(rover.angle) * rover.speed * 0.4)),
    zoom,
  };
}

function toScreen(cam, x, y) {
  return { x: VIEW.width / 2 + (x - cam.x) * cam.zoom - 120, y: VIEW.height / 2 + (y - cam.y) * cam.zoom };
}

function drawHazard(ctx, hz, p, r, time) {
  ctx.save();
  if (hz.kind === 'lava') {
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, 'rgba(255, 230, 120, 0.85)');
    g.addColorStop(0.45, 'rgba(255, 110, 30, 0.6)');
    g.addColorStop(1, 'rgba(255, 60, 10, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 3; i += 1) {
      const t = (time * 0.6 + i / 3 + hz.phase) % 1;
      ctx.strokeStyle = `rgba(255, 200, 90, ${0.5 * (1 - t)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(i * 2.1) * r * 0.3, p.y + Math.sin(i * 2.1) * r * 0.3, r * 0.15 + t * r * 0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (hz.kind === 'radiation') {
    const g = ctx.createRadialGradient(p.x, p.y, r * 0.2, p.x, p.y, r);
    g.addColorStop(0, 'rgba(120, 255, 200, 0.22)');
    g.addColorStop(1, 'rgba(120, 255, 200, 0.03)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 255, 210, 0.55)';
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -time * 24;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (hz.kind === 'crevasse') {
    ctx.strokeStyle = 'rgba(10, 20, 40, 0.75)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i += 1) {
      const a = hz.phase + i * 0.9;
      const len = r * (0.5 + ((i * 37) % 5) / 10);
      const ox = Math.cos(a * 1.7) * r * 0.45;
      const oy = Math.sin(a * 1.3) * r * 0.45;
      for (const pass of [0, 1]) {
        ctx.strokeStyle = pass === 0 ? 'rgba(150, 215, 255, 0.5)' : 'rgba(8, 24, 48, 0.85)';
        ctx.lineWidth = (pass === 0 ? 4 : 2) + (i % 3);
        ctx.beginPath();
        ctx.moveTo(p.x + ox - Math.cos(a) * len * 0.5, p.y + oy - Math.sin(a) * len * 0.5 + pass);
        ctx.lineTo(p.x + ox + Math.cos(a + 0.3) * len * 0.1, p.y + oy + Math.sin(a + 0.3) * len * 0.1 + pass);
        ctx.lineTo(p.x + ox + Math.cos(a) * len * 0.5, p.y + oy + Math.sin(a) * len * 0.5 + pass);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(120, 200, 255, 0.35)';
    ctx.setLineDash([4, 10]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
  } else if (hz.kind === 'storm') {
    for (let i = 0; i < 5; i += 1) {
      ctx.strokeStyle = `rgba(240, 200, 140, ${0.18 + i * 0.04})`;
      ctx.lineWidth = 10 - i;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * (0.3 + i * 0.15), time * (0.8 + i * 0.2) + i, time * (0.8 + i * 0.2) + i + 2.4);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = 'rgba(20, 50, 30, 0.45)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawLander(ctx, p, time) {
  ctx.save();
  ctx.translate(p.x, p.y);
  const scorch = ctx.createRadialGradient(0, 0, 10, 0, 0, 70);
  scorch.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
  scorch.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = scorch;
  ctx.beginPath();
  ctx.arc(0, 0, 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8d9aa8';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i += 1) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
    ctx.lineTo(Math.cos(a) * 34, Math.sin(a) * 34);
    ctx.stroke();
    ctx.fillStyle = '#c3ccd6';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * 34, Math.sin(a) * 34, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const body = ctx.createLinearGradient(-20, -20, 20, 20);
  body.addColorStop(0, '#ffe39a');
  body.addColorStop(0.5, '#d9a441');
  body.addColorStop(1, '#8a5d1e');
  ctx.fillStyle = body;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#5a3d12';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e9f1f8';
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fill();
  const blink = Math.sin(time * 4) > 0;
  ctx.globalCompositeOperation = 'lighter';
  const beacon = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
  beacon.addColorStop(0, blink ? 'rgba(255, 179, 71, 0.9)' : 'rgba(255, 179, 71, 0.2)');
  beacon.addColorStop(1, 'rgba(255, 179, 71, 0)');
  ctx.fillStyle = beacon;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSiteIcon(ctx, kind, x, y, s, color) {
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (kind === 'vein' || kind === 'geode') {
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.7, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s * 0.7, y);
  } else if (kind === 'ice') {
    for (let i = 0; i < 6; i += 1) ctx.lineTo(x + Math.cos((i * Math.PI) / 3) * s, y + Math.sin((i * Math.PI) / 3) * s);
  } else if (kind === 'ruin') {
    ctx.rect(x - s * 0.8, y - s * 0.2, s * 0.35, s * 1.1);
    ctx.rect(x + s * 0.45, y - s * 0.2, s * 0.35, s * 1.1);
    ctx.rect(x - s * 0.9, y - s * 0.6, s * 1.8, s * 0.4);
  } else if (kind === 'probe') {
    ctx.arc(x, y, s * 0.55, 0, Math.PI * 2);
    ctx.moveTo(x + s, y - s * 0.2);
    ctx.lineTo(x + s * 0.4, y);
  } else {
    for (let i = 0; i < 3; i += 1) ctx.arc(x + Math.cos(i * 2.1) * s * 0.45, y + Math.sin(i * 2.1) * s * 0.45, s * 0.45, 0, Math.PI * 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawSiteMarker(ctx, site, p, time) {
  const info = SITE_KINDS[site.kind];
  ctx.save();
  if (!site.sampled) {
    const pulse = (time * 0.8 + site.id * 0.23) % 1;
    ctx.strokeStyle = info.color;
    ctx.globalAlpha = 1 - pulse;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 18 + pulse * 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = 'rgba(4, 10, 20, 0.6)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = site.sampled ? COLORS.cyan : info.color;
  ctx.lineWidth = 2;
  ctx.stroke();
  drawSiteIcon(ctx, site.kind, p.x, p.y, 10, site.sampled ? '#7f97ad' : info.color);
  ctx.restore();
}

/** A site's name and what drilling it pays, on a plate under its marker. */
function drawSiteLabel(ctx, site, p, multiplier) {
  const info = SITE_KINDS[site.kind];
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `700 15px ${FONT.ui}`;
  const label = info.label;
  const w = ctx.measureText(label).width + 14;
  ctx.fillStyle = 'rgba(3, 6, 12, 0.75)';
  ctx.fillRect(p.x - w / 2, p.y + 24, w, 38);
  ctx.fillStyle = site.sampled ? COLORS.dim : COLORS.text;
  ctx.fillText(label, p.x, p.y + 40);
  ctx.font = `700 13px ${FONT.ui}`;
  ctx.fillStyle = site.sampled ? COLORS.cyan : info.color;
  const reward = [`+${Math.round(info.data * multiplier)} DATA`, info.fuel ? `+${info.fuel} FUEL` : '', info.hull ? `+${info.hull} HULL` : ''].filter(Boolean).join(' · ');
  ctx.fillText(site.sampled ? '✓ SAMPLED' : reward, p.x, p.y + 56);
  ctx.restore();
}

function drawTracks(ctx, cam, tracks) {
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = 5 * cam.zoom;
  ctx.lineJoin = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    let last = null;
    for (const t of tracks) {
      const p = toScreen(cam, t.x - Math.sin(t.angle) * 11 * side, t.y + Math.cos(t.angle) * 11 * side);
      if (last && Math.hypot(p.x - last.x, p.y - last.y) > 60) ctx.moveTo(p.x, p.y);
      else if (last) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      last = p;
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** The rover from above: six wheels, solar deck, mast and dish, headlights reaching ahead. */
export function drawRoverBody(ctx, x, y, angle, scale, time, lights = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (lights) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const side of [-1, 1]) {
      const g = ctx.createRadialGradient(20, side * 6, 0, 20, side * 6, 120);
      g.addColorStop(0, 'rgba(255, 245, 210, 0.38)');
      g.addColorStop(1, 'rgba(255, 245, 210, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(18, side * 6);
      ctx.arc(18, side * 6, 120, -0.32 + side * 0.08, 0.32 + side * 0.08);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(-20, -14, 44, 32);
  ctx.fillStyle = '#20252b';
  for (const wx of [-14, 0, 14]) {
    for (const side of [-1, 1]) {
      ctx.fillRect(wx - 5, side * 13 - 4, 10, 8);
    }
  }
  ctx.fillStyle = '#e9edf1';
  ctx.strokeStyle = '#3a4654';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-19, -10, 38, 20, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2c5aa0';
  ctx.fillRect(-15, -7, 18, 14);
  ctx.strokeStyle = 'rgba(160, 200, 255, 0.6)';
  ctx.beginPath();
  ctx.moveTo(-15, 0);
  ctx.lineTo(3, 0);
  ctx.moveTo(-6, -7);
  ctx.lineTo(-6, 7);
  ctx.stroke();
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(6, -6, 9, 12);
  ctx.fillStyle = '#c9d4de';
  ctx.beginPath();
  ctx.arc(10, -3, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4fe3ff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(10, -3, 6.5, -0.9 + time * 2, 0.9 + time * 2);
  ctx.stroke();
  ctx.restore();
}

/** Arrow at the screen edge pointing to the nearest site still to sample. */
function drawSiteArrow(ctx, cam, rover, site) {
  if (!site) return;
  const p = toScreen(cam, site.x, site.y);
  if (p.x > 40 && p.x < 900 && p.y > 120 && p.y < VIEW.height - 90) return;
  const r = toScreen(cam, rover.x, rover.y);
  const a = Math.atan2(p.y - r.y, p.x - r.x);
  const x = Math.min(900, Math.max(250, r.x + Math.cos(a) * 260));
  const y = Math.min(VIEW.height - 100, Math.max(230, r.y + Math.sin(a) * 200));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = SITE_KINDS[site.kind].color;
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-8, -9);
  ctx.lineTo(-8, 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.font = `700 13px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = SITE_KINDS[site.kind].color;
  ctx.fillText(`${SITE_KINDS[site.kind].label} · ${Math.round(Math.hypot(site.x - rover.x, site.y - rover.y) / 10) * 10} m`, x, y + 26);
}

/** The whole surface scene (no HUD). */
export function drawSurfaceScene(ctx, game, time, guide) {
  const { surface, rover } = game;
  const cam = surfaceCamera(surface, rover);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const terrain = renderTerrain(surface);
  const origin = toScreen(cam, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(terrain, origin.x, origin.y, surface.width * cam.zoom, surface.height * cam.zoom);

  for (const hz of surface.hazards) drawHazard(ctx, hz, toScreen(cam, hz.x, hz.y), hz.r * cam.zoom, time);
  drawTracks(ctx, cam, rover.tracks);
  for (const b of surface.boulders) {
    const p = toScreen(cam, b.x, b.y);
    if (p.x < -40 || p.x > VIEW.width + 40 || p.y < -40 || p.y > VIEW.height + 40) continue;
    const br = b.r * cam.zoom;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(p.x + br * 0.35, p.y + br * 0.35, br, br * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(p.x - br * 0.4, p.y - br * 0.4, 1, p.x, p.y, br);
    g.addColorStop(0, BOULDER[surface.type] ?? '#b8aea4');
    g.addColorStop(1, '#2d2824');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let k = 0; k < 7; k += 1) {
      const a = b.rot + (k * Math.PI * 2) / 7;
      const rr = br * (0.82 + 0.18 * Math.sin(k * 2.3 + b.rot));
      ctx.lineTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }
  const lp = toScreen(cam, surface.lander.x, surface.lander.y);
  drawLander(ctx, lp, time);
  ctx.textAlign = 'center';
  ctx.font = `700 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText('LANDER · LIFT OFF HERE', lp.x, lp.y - 46);

  for (const site of surface.sites) drawSiteMarker(ctx, site, toScreen(cam, site.x, site.y), time);

  const rp = toScreen(cam, rover.x, rover.y);
  const sampling = rover.sampleProgress > 0 ? surface.sites[rover.sampleId] : null;
  if (sampling) {
    const sp = toScreen(cam, sampling.x, sampling.y);
    ctx.save();
    ctx.strokeStyle = COLORS.cyan;
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -time * 30;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rp.x, rp.y);
    ctx.lineTo(sp.x, sp.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(79, 227, 255, 0.25)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = COLORS.cyan;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * rover.sampleProgress);
    ctx.stroke();
    ctx.font = `800 16px ${FONT.mono}`;
    ctx.fillStyle = COLORS.cyan;
    ctx.fillText(`DRILLING ${Math.floor(rover.sampleProgress * 100)}%`, sp.x, sp.y - 64);
    ctx.restore();
  }
  for (const p of game.surfaceFx) {
    const s = toScreen(cam, p.x, p.y);
    const t = p.life / p.max;
    if (p.spark) {
      ctx.fillStyle = p.spark;
      ctx.globalAlpha = t;
    } else {
      ctx.fillStyle = 'rgba(200, 180, 150, 1)';
      ctx.globalAlpha = 0.25 * t;
    }
    ctx.beginPath();
    ctx.arc(s.x, s.y, p.size * (p.spark ? 1 : 1.6 - t * 0.6), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  drawRoverBody(ctx, rp.x, rp.y, rover.angle, 2.1, time);
  for (const site of surface.sites) {
    const sp = toScreen(cam, site.x, site.y);
    const under = Math.hypot(sp.x - rp.x, sp.y - rp.y) < 70;
    drawSiteLabel(ctx, site, { x: sp.x, y: under ? rp.y + 26 : sp.y }, game.system.multiplier);
  }
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.18)';
  ctx.setLineDash([3, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(rp.x, rp.y, ROVER.sampleRange * cam.zoom, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Thin air: a haze in the world's colour toward the top, and a vignette.
  const haze = ctx.createLinearGradient(0, 0, 0, VIEW.height * 0.5);
  haze.addColorStop(0, `${SKY_TINT[surface.type] ?? '#8a7a6a'}40`);
  haze.addColorStop(1, `${SKY_TINT[surface.type] ?? '#8a7a6a'}00`);
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const vig = ctx.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.4, VIEW.width / 2, VIEW.height / 2, VIEW.width * 0.75);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  drawSiteArrow(ctx, cam, rover, guide);
}

export { toScreen as surfaceToScreen };
