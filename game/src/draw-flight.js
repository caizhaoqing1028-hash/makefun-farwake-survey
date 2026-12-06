// The flight view as one picture, back to front: sky and nebula, orbits and hazards, the star,
// every world and site with its name tag, the ship's wake and predicted path, the scan (rings,
// beam, target brackets and readings), particles, the ship, and arrows to worlds off screen.
import { drawPlanet } from './draw-planets.js';
import { drawAnomaly, drawRelic, drawSignalSource, drawStation, drawWreck } from './draw-sites.js';
import { drawParticles, drawShip, drawTrajectory, drawWake } from './draw-ship.js';
import { readingsShown } from './scanner.js';
import { discoveryInfo, discoveryValue } from './discoveries.js';
import { isLandable, openSites } from './landing.js';
import { COLORS, FONT, VIEW } from './config.js';
import { onScreen, worldToScreen } from './camera.js';
import { drawHazards, drawOrbits, drawSky, drawStar, drawStarlightFromEdge } from './draw-space.js';

/** Screen areas the flight HUD's panels cover: a name tag that would sit under one is not drawn. */
const HUD_ZONES = [
  { x: 14, y: 14, w: 318, h: 236 },
  { x: 342, y: 106, w: 600, h: 128 },
  { x: 14, y: 340, w: 318, h: 166 },
  { x: 14, y: 520, w: 186, h: 186 },
  { x: 952, y: 14, w: 314, h: 692 },
];

function underHud(x, y, w, h) {
  return HUD_ZONES.some((z) => x < z.x + z.w && x + w > z.x && y < z.y + z.h && y + h > z.y);
}

const KIND_TAG = { station: 'RELAY', relic: 'RELIC', anomaly: 'ANOMALY', wreck: 'WRECK', signal: 'SIGNAL' };

/** Draw one world or site at its place; returns its screen position and radius. */
function drawBody(ctx, body, camera, time, scanner, decoded) {
  const p = worldToScreen(camera, body.x, body.y);
  const r = Math.max(body.kind === 'moon' ? 3 : 5, body.radius * camera.zoom);
  if (!onScreen(p.x, p.y, r * 3)) return { ...p, r, visible: false };
  const glow = scanner.targetId === body.id ? 0.6 + 0.4 * Math.sin(time * 8) : 0;
  if (body.kind === 'planet' || body.kind === 'moon') drawPlanet(ctx, body, p.x, p.y, r, Math.atan2(-body.y, -body.x), glow);
  else if (body.kind === 'station') drawStation(ctx, p.x, p.y, r, time);
  else if (body.kind === 'relic') drawRelic(ctx, p.x, p.y, r, time, body.scanned);
  else if (body.kind === 'anomaly') drawAnomaly(ctx, p.x, p.y, r, time);
  else if (body.kind === 'wreck') drawWreck(ctx, p.x, p.y, r, time);
  else if (body.kind === 'signal') drawSignalSource(ctx, p.x, p.y, r, time, decoded);
  return { ...p, r, visible: true };
}

/**
 * Name tag under a world: its name on a dark plate, then one line saying what it is worth or
 * offers: the data a scan would bring before it is scanned, a relay's services, LANDABLE once a
 * scan has found ground with sites still waiting.
 */
function drawBodyTag(ctx, body, p, scanning, system) {
  if (body.kind === 'moon' && p.r < 7 && !body.scanned) return;
  const y = p.y + p.r * (body.rings ? 1.05 : 1) + (scanning ? 50 : 22);
  let tag;
  if (body.kind === 'station') tag = { text: 'RELAY · UPLOAD · REFUEL', color: COLORS.amber };
  else if (body.scanned && isLandable(body) && openSites(body) !== 0) tag = { text: `✓ ${discoveryInfo(body).label} · LANDABLE`, color: COLORS.green };
  else if (body.scanned) tag = { text: `✓ ${discoveryInfo(body).label}`, color: COLORS.cyan };
  else tag = { text: `? ${KIND_TAG[body.kind] ?? 'UNSURVEYED'} · +${discoveryValue(body, system)} DATA`, color: COLORS.amber };
  ctx.textAlign = 'center';
  ctx.font = `700 ${body.kind === 'moon' ? 14 : 16}px ${FONT.ui}`;
  const label = body.name.toUpperCase();
  ctx.font = `700 13px ${FONT.ui}`;
  const tagW = ctx.measureText(tag.text).width;
  ctx.font = `700 ${body.kind === 'moon' ? 14 : 16}px ${FONT.ui}`;
  const w = Math.max(ctx.measureText(label).width, tagW) + 18;
  if (underHud(p.x - w / 2, y - 16, w, 38)) return;
  ctx.fillStyle = 'rgba(3, 7, 14, 0.78)';
  ctx.beginPath();
  ctx.roundRect(p.x - w / 2, y - 16, w, 38, 5);
  ctx.fill();
  ctx.strokeStyle = tag.color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = body.kind === 'station' ? COLORS.amber : COLORS.text;
  ctx.fillText(label, p.x, y);
  ctx.font = `700 13px ${FONT.ui}`;
  ctx.fillStyle = tag.color;
  ctx.fillText(tag.text, p.x, y + 16);
}

/** The scan: rings out from the ship, a beam, brackets and progress on the target, and readings. */
function drawScan(ctx, game, camera, time, screenOf) {
  const { scanner, ship, system } = game;
  const shipP = worldToScreen(camera, ship.x, ship.y);
  ctx.save();
  for (const wave of scanner.waves) {
    const r = wave.r * camera.zoom;
    const fade = 1 - wave.r / wave.max;
    ctx.strokeStyle = `rgba(79, 227, 255, ${0.15 * fade})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(shipP.x, shipP.y, r, 0, Math.PI * 2);
    ctx.stroke();
    const target = system.bodies[wave.targetId];
    if (target) {
      const tp = screenOf(target);
      const a = Math.atan2(tp.y - shipP.y, tp.x - shipP.x);
      ctx.strokeStyle = `rgba(79, 227, 255, ${0.85 * fade})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(shipP.x, shipP.y, r, a - 0.42, a + 0.42);
      ctx.stroke();
    }
  }
  const target = system.bodies[scanner.targetId];
  if (target && scanner.progress > 0) {
    const tp = screenOf(target);
    const rr = tp.r + 16;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -time * 40;
    ctx.strokeStyle = 'rgba(79, 227, 255, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(shipP.x, shipP.y);
    ctx.lineTo(tp.x, tp.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(79, 227, 255, 0.25)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, rr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = COLORS.cyan;
    ctx.beginPath();
    ctx.arc(tp.x, tp.y, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * scanner.progress);
    ctx.stroke();
    drawBrackets(ctx, tp.x, tp.y, rr + 12, time);
    const obstacles = system.bodies.filter((b) => b !== target).map((b) => {
      const p = screenOf(b);
      return { x: p.x - p.r - 70, y: p.y - p.r - 10, w: p.r * 2 + 140, h: p.r * 2 + 70 };
    });
    drawReadings(ctx, scanner, target, tp, rr, shipP, obstacles);
  } else {
    const locked = system.bodies[scanner.lockId];
    if (locked) {
      const tp = screenOf(locked);
      drawBrackets(ctx, tp.x, tp.y, tp.r + 22, time, COLORS.amber);
    }
  }
  ctx.restore();
}

function drawBrackets(ctx, x, y, r, time, color = COLORS.cyan) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  const len = Math.min(18, r * 0.5);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4 + time * 0.6;
    const cx = x + Math.cos(a) * r;
    const cy = y + Math.sin(a) * r;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a + Math.PI / 2) * len, cy + Math.sin(a + Math.PI / 2) * len);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - Math.PI / 2) * len, cy + Math.sin(a - Math.PI / 2) * len);
    ctx.stroke();
  }
}

function drawReadings(ctx, scanner, target, tp, rr, shipP, obstacles) {
  const w = 270;
  const h = 150;
  // Beside the target, in the spot that covers the least: never the ship, as few worlds and
  // name tags as possible, and inside the free part of the screen.
  const spots = [
    { x: tp.x + rr + 34, y: tp.y - h / 2 - 30 },
    { x: tp.x - rr - 34 - w, y: tp.y - h / 2 - 30 },
    { x: tp.x - w / 2, y: tp.y - rr - 40 - h },
    { x: tp.x - w / 2, y: tp.y + rr + 70 },
    { x: tp.x - rr - w, y: tp.y - rr - h },
    { x: tp.x + rr, y: tp.y - rr - h },
    { x: tp.x - rr - w, y: tp.y + rr },
    { x: tp.x + rr, y: tp.y + rr },
  ];
  const overlap = (p, o) => Math.max(0, Math.min(p.x + w, o.x + o.w) - Math.max(p.x, o.x)) * Math.max(0, Math.min(p.y + h, o.y + o.h) - Math.max(p.y, o.y));
  const cost = (p) => {
    if (p.x < 12 || p.x + w > 940 || p.y < 242 || p.y + h > VIEW.height - 64) return Infinity;
    let c = overlap(p, { x: shipP.x - 60, y: shipP.y - 60, w: 120, h: 120 }) * 50;
    for (const o of obstacles) c += overlap(p, o);
    return c;
  };
  const spot = spots.reduce((best, p) => (cost(p) < cost(best) ? p : best), spots[0]);
  const x = Math.min(940 - w, Math.max(12, spot.x));
  const y = Math.min(VIEW.height - h - 64, Math.max(242, spot.y));
  ctx.fillStyle = 'rgba(4, 16, 28, 0.96)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.cyan;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.cyan;
  ctx.font = `700 16px ${FONT.ui}`;
  ctx.fillText(`SCANNING ${target.name.toUpperCase()}`, x + 12, y + 24);
  ctx.textAlign = 'right';
  ctx.font = `700 18px ${FONT.mono}`;
  ctx.fillText(`${Math.floor(scanner.progress * 100)}%`, x + w - 12, y + 24);
  ctx.fillStyle = 'rgba(79, 227, 255, 0.2)';
  ctx.fillRect(x + 12, y + 33, w - 24, 5);
  ctx.fillStyle = COLORS.cyan;
  ctx.fillRect(x + 12, y + 33, (w - 24) * scanner.progress, 5);
  const shown = readingsShown(scanner);
  scanner.readings.forEach((reading, i) => {
    const ly = y + 62 + i * 23;
    ctx.textAlign = 'left';
    ctx.font = `600 14px ${FONT.ui}`;
    ctx.fillStyle = i < shown ? COLORS.dim : 'rgba(127, 151, 173, 0.45)';
    ctx.fillText(reading.name, x + 12, ly);
    ctx.textAlign = 'right';
    ctx.font = `700 15px ${FONT.mono}`;
    ctx.fillStyle = i < shown ? COLORS.text : 'rgba(127, 151, 173, 0.45)';
    ctx.fillText(i < shown ? reading.value : '· · ·', x + w - 12, ly);
  });
}

/** Arrows at the screen edge pointing to unsurveyed worlds and relays out of view. */
function drawOffscreenMarkers(ctx, game, camera, screenOf) {
  const { system, ship } = game;
  const cx = 470;
  const cy = VIEW.height / 2;
  const box = { left: 30, right: 930, top: 160, bottom: VIEW.height - 100 };
  ctx.save();
  const used = [];
  for (const body of system.bodies) {
    if (body.scanned && body.kind !== 'station') continue;
    if (body.kind === 'moon') continue;
    const p = screenOf(body);
    if (p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom) continue;
    const a = Math.atan2(p.y - cy, p.x - cx);
    const tx = Math.cos(a);
    const ty = Math.sin(a);
    const s = Math.min(tx > 0 ? (box.right - cx) / tx : tx < 0 ? (box.left - cx) / tx : Infinity, ty > 0 ? (box.bottom - cy) / ty : ty < 0 ? (box.top - cy) / ty : Infinity);
    let mx = cx + tx * s;
    let my = cy + ty * s;
    // Keep clear of the resource panel (top left) and the system chart (bottom left).
    if (mx < 360 && my < 520) {
      if (tx < 0 && my < 260) my = 260;
      mx = Math.max(mx, 360);
    }
    if (mx < 230 && my > 500) mx = 230;
    if (used.some((u) => Math.abs(u.x - mx) < 120 && Math.abs(u.y - my) < 30)) continue;
    if (underHud(mx - 90, my - 14, 180, 44)) continue;
    used.push({ x: mx, y: my });
    const color = body.kind === 'station' ? COLORS.amber : body.kind === 'signal' ? COLORS.cyan : 'rgba(217, 232, 245, 0.85)';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(mx + tx * 12, my + ty * 12);
    ctx.lineTo(mx - ty * 7, my + tx * 7);
    ctx.lineTo(mx + ty * 7, my - tx * 7);
    ctx.closePath();
    ctx.fill();
    const dist = Math.round(Math.hypot(body.x - ship.x, body.y - ship.y) / 100) / 10;
    ctx.font = `600 13px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${body.name.toUpperCase()} · ${dist.toFixed(1)} Gm`, mx - tx * 40, my - ty * 22 + 4);
  }
  ctx.restore();
}

/** The scanner's reach: a faint dashed ring round the ship, brighter while it is working. */
function drawScannerRange(ctx, camera, ship, scanner, time) {
  const p = worldToScreen(camera, ship.x, ship.y);
  ctx.save();
  ctx.setLineDash([3, 9]);
  ctx.lineDashOffset = -time * 12;
  ctx.strokeStyle = scanner.holding ? 'rgba(79, 227, 255, 0.4)' : 'rgba(79, 227, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, ship.scanRange * camera.zoom, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Paint the whole flight scene (no HUD). `plan` is the predicted path from planTrajectory. */
export function drawFlightScene(ctx, game, camera, view, time, plan, quiet = false) {
  const { system } = game;
  drawSky(ctx, view.starfield, view.nebula, camera.x, camera.y);
  drawStarlightFromEdge(ctx, system, camera);
  drawOrbits(ctx, system, camera);
  drawHazards(ctx, system, camera, time);
  drawStar(ctx, system, camera, time);
  const decoded = game.expedition.signalDecoded;
  const placed = new Map();
  const screenOf = (body) => placed.get(body.id) ?? { ...worldToScreen(camera, body.x, body.y), r: body.radius * camera.zoom };
  const order = system.bodies.slice().sort((a, b) => (a.kind === 'moon') - (b.kind === 'moon'));
  for (const body of order) placed.set(body.id, drawBody(ctx, body, camera, time, game.scanner, decoded));
  for (const body of order) {
    const p = placed.get(body.id);
    if (p.visible && !quiet) drawBodyTag(ctx, body, p, game.scanner.targetId === body.id && game.scanner.progress > 0, system);
  }
  if (!quiet) {
    drawScannerRange(ctx, camera, game.ship, game.scanner, time);
    drawWake(ctx, camera, game.trail, game.ship);
    if (plan) drawTrajectory(ctx, camera, plan, time);
    drawOffscreenMarkers(ctx, game, camera, screenOf);
  }
  drawScan(ctx, game, camera, time, screenOf);
  drawParticles(ctx, camera, game.particles);
  drawShip(ctx, camera, game.ship, time);
}
