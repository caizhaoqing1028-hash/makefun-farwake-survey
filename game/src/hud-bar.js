// The cockpit instruments for the pilot's 3D view: one slim bar along the top (ship, fuel with the
// mark of the fuel the way home needs, hull, day, data and the relay route, the system), the survey
// computer's two moves in one strip beneath it, the cluster map and the survey log as small plates
// in the lower corners, and name tags and scan readings pinned to the worlds where the 3D view
// shows them. Most of the screen is left to the view outside.
import { COLORS, FONT, SHIP, SHIP_NAME, VIEW } from './config.js';
import { currentDay } from './expedition.js';
import { routeToRelay } from './route-planner.js';
import { discoveryInfo, discoveryValue } from './discoveries.js';
import { isLandable, openSites } from './landing.js';
import { readingsShown } from './scanner.js';
import { drawDamageVignette, drawMiniStarmap, drawSurveyLog, drawToasts, fitText } from './hud.js';
import { gauge, glassCard, hintBar, orDivider, spacedText, tickBar } from './ui-kit.js';

export const LOG_BOX = { x: 948, y: 446, w: 318, h: 260 };
export const MAP_BOX = { x: 14, y: 532, w: 270, h: 174 };

function barBackground(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(6, 12, 24, 0.72)');
  g.addColorStop(1, 'rgba(6, 12, 24, 0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, 64);
  ctx.fillStyle = 'rgba(120, 190, 230, 0.35)';
  ctx.fillRect(0, 64, VIEW.width, 1);
  for (let x = 0; x < VIEW.width; x += 10) ctx.fillRect(x, 64, 1, x % 50 === 0 ? 5 : 3);
}

function gaugeBlock(ctx, x, label, value, frac, color, warn, mark) {
  ctx.textAlign = 'left';
  ctx.font = `800 14px ${FONT.ui}`;
  ctx.fillStyle = color;
  ctx.fillText(label, x, 24);
  ctx.textAlign = 'right';
  ctx.font = `700 19px ${FONT.mono}`;
  ctx.fillStyle = warn ? COLORS.red : COLORS.text;
  ctx.fillText(value, x + 150, 25);
  gauge(ctx, x, 36, 150, 9, frac, color, warn, mark);
}

/** The instrument bar: everything a decision turns on, in one line across the top. */
export function drawTopBar(ctx, game, time, title, subtitle) {
  const { ship, expedition } = game;
  barBackground(ctx);
  ctx.fillStyle = COLORS.cyan;
  ctx.beginPath();
  ctx.roundRect(14, 12, 26, 17, 3);
  ctx.fill();
  ctx.fillStyle = '#04121c';
  ctx.font = `800 12px ${FONT.mono}`;
  ctx.textAlign = 'center';
  ctx.fillText('01', 27, 25);
  ctx.textAlign = 'left';
  ctx.font = `800 17px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  spacedText(ctx, SHIP_NAME, 48, 26, 1.5);
  ctx.font = `600 12px ${FONT.mono}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`VEL ${Math.round(Math.hypot(ship.vx, ship.vy))} · PILOT VIEW [V]`, 14, 50);
  const route = routeToRelay(game);
  const mark = route && route.jumps > 0 ? route.fuel / ship.maxFuel : null;
  for (const dx of [196, 718]) {
    const g = ctx.createLinearGradient(0, 8, 0, 56);
    g.addColorStop(0, 'rgba(160, 200, 230, 0)');
    g.addColorStop(0.5, 'rgba(160, 200, 230, 0.3)');
    g.addColorStop(1, 'rgba(160, 200, 230, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(dx, 8, 1, 48);
  }
  gaugeBlock(ctx, 214, 'FUEL', `${Math.round(ship.fuel)}/${ship.maxFuel}`, ship.fuel / ship.maxFuel, COLORS.fuel, ship.fuel < SHIP.lowFuel && Math.sin(time * 8) > 0, mark);
  gaugeBlock(ctx, 388, 'HULL', `${Math.round((ship.hull / ship.maxHull) * 100)}%`, ship.hull / ship.maxHull, COLORS.hull, ship.hull < 30);
  gaugeBlock(ctx, 562, 'DAY', `${currentDay(expedition)}/${expedition.maxDays}`, expedition.day / expedition.maxDays, COLORS.day, expedition.maxDays - expedition.day < 5);
  ctx.textAlign = 'left';
  ctx.font = `800 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.data;
  ctx.fillText('DATA', 736, 24);
  ctx.font = `700 19px ${FONT.mono}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(String(expedition.dataCargo), 784, 25);
  const cargoW = ctx.measureText(String(expedition.dataCargo)).width;
  ctx.font = `700 12px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText('UNSENT', 792 + cargoW, 24);
  ctx.font = `700 12px ${FONT.ui}`;
  ctx.fillStyle = route && route.fuel > ship.fuel ? COLORS.red : COLORS.cyan;
  const routeText = !route ? 'NO LANE TO A RELAY' : route.jumps === 0 ? `SENT ${expedition.dataUploaded} · RELAY HERE` : `SENT ${expedition.dataUploaded} · RELAY ${route.jumps} JUMPS · ${route.fuel} FUEL`;
  ctx.fillText(routeText, 736, 48);
  ctx.textAlign = 'right';
  ctx.font = `800 20px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  spacedText(ctx, title, 1266, 27, 2.5);
  ctx.font = `700 12px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(subtitle, 1266, 49);
}

/** The survey computer's two moves in one strip under the bar. */
export function drawNextStrip(ctx, moves, label) {
  if (!moves || moves.length === 0) return;
  const x = 250;
  const y = 74;
  const w = 780;
  const h = 58;
  ctx.fillStyle = 'rgba(6, 12, 24, 0.6)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 179, 71, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `800 11px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  spacedText(ctx, label, x + 12, y + 15, 1.5);
  const col = (w - 24) / 2;
  moves.slice(0, 2).forEach((m, i) => {
    const cx = x + 12 + i * col + (i ? 18 : 0);
    ctx.fillStyle = i === 0 ? COLORS.amber : COLORS.cyan;
    ctx.beginPath();
    ctx.roundRect(cx, y + 22, 20, 20, 4);
    ctx.fill();
    ctx.fillStyle = '#06101a';
    ctx.font = `800 13px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.fillText(i === 0 ? 'A' : 'B', cx + 10, y + 37);
    ctx.textAlign = 'left';
    ctx.font = `700 14px ${FONT.ui}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(fitText(ctx, m.title, col - 36 - (i ? 18 : 0)), cx + 28, y + 31);
    ctx.font = `800 17px ${FONT.ui}`;
    ctx.fillStyle = COLORS.amber;
    const gain = fitText(ctx, m.gain, col * 0.56);
    ctx.fillText(gain, cx + 28, y + 51);
    const gw = ctx.measureText(gain).width;
    ctx.font = `600 12px ${FONT.ui}`;
    ctx.fillStyle = '#a9c0d6';
    ctx.fillText(fitText(ctx, m.cost, col - 44 - gw - (i ? 18 : 0)), cx + 36 + gw, y + 50);
  });
  orDivider(ctx, x + 12 + col + 2, y + 6, h - 12, y + 36);
}

/** A world's name tag where the 3D view shows it. */
function drawTag(ctx, body, p, system, avoid) {
  if (!p.visible || p.y < 150 || p.y > 640 || p.x < 20 || p.x > 1260) return;
  if (body.kind === 'moon' && !body.scanned && p.r < 8) return;
  let tag;
  if (body.kind === 'station') tag = { text: 'RELAY · UPLOAD · REFUEL', color: COLORS.amber };
  else if (body.scanned && isLandable(body) && openSites(body) !== 0) tag = { text: `✓ ${discoveryInfo(body).label} · LANDABLE`, color: COLORS.green };
  else if (body.scanned) tag = { text: `✓ ${discoveryInfo(body).label}`, color: COLORS.cyan };
  else tag = { text: `? UNSURVEYED · +${discoveryValue(body, system)} DATA`, color: COLORS.amber };
  const y = p.y + Math.max(p.r, 8) + 26;
  const label = body.name.toUpperCase();
  ctx.font = `700 15px ${FONT.ui}`;
  const lw = ctx.measureText(label).width;
  ctx.font = `700 12px ${FONT.ui}`;
  const w = Math.max(lw, ctx.measureText(tag.text).width) + 18;
  if ((p.x + w / 2 > LOG_BOX.x && y + 22 > LOG_BOX.y) || (p.x - w / 2 < MAP_BOX.x + MAP_BOX.w && y + 22 > MAP_BOX.y)) return;
  if (y + 22 > VIEW.height - 48) return;
  if (avoid && p.x + w / 2 > avoid.x && p.x - w / 2 < avoid.x + avoid.w && y + 21 > avoid.y && y - 15 < avoid.y + avoid.h) return;
  ctx.fillStyle = 'rgba(3, 7, 14, 0.72)';
  ctx.beginPath();
  ctx.roundRect(p.x - w / 2, y - 15, w, 36, 5);
  ctx.fill();
  ctx.strokeStyle = tag.color;
  ctx.globalAlpha = 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.font = `700 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(label, p.x, y);
  ctx.font = `700 12px ${FONT.ui}`;
  ctx.fillStyle = tag.color;
  ctx.fillText(tag.text, p.x, y + 15);
}

/** Where the scan card goes beside the world being scanned, or null when nothing is being scanned. */
function scanCardBox(game, p) {
  const target = game.system.bodies[game.scanner.targetId];
  if (!target || game.scanner.progress <= 0 || !p) return null;
  const w = 250;
  const h = 132;
  let x = p.x + p.r + 40;
  if (x + w > 930) x = p.x - p.r - 40 - w;
  x = Math.max(14, Math.min(930 - w, x));
  const y = Math.max(150, Math.min(VIEW.height - h - 190, p.y - h / 2));
  return { x, y, w, h, target, p };
}

/** The scan's readings, on a card beside the target. */
function drawScanCard(ctx, game, box) {
  if (!box) return;
  const { scanner } = game;
  const { x, y, w, h, target, p } = box;
  glassCard(ctx, x, y, w, h);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.cyan;
  ctx.font = `800 14px ${FONT.ui}`;
  ctx.fillText(fitText(ctx, `SCANNING ${target.name.toUpperCase()}`, w - 70), x + 12, y + 22);
  ctx.textAlign = 'right';
  ctx.font = `800 16px ${FONT.mono}`;
  ctx.fillText(`${Math.floor(scanner.progress * 100)}%`, x + w - 12, y + 22);
  tickBar(ctx, x + 12, y + 31, w - 24, scanner.progress);
  const shown = readingsShown(scanner);
  scanner.readings.forEach((r, i) => {
    const ly = y + 56 + i * 20;
    ctx.textAlign = 'left';
    ctx.font = `600 12px ${FONT.ui}`;
    ctx.fillStyle = i < shown ? COLORS.dim : 'rgba(127, 151, 173, 0.45)';
    ctx.fillText(r.name, x + 12, ly);
    ctx.textAlign = 'right';
    ctx.font = `700 13px ${FONT.mono}`;
    ctx.fillStyle = i < shown ? COLORS.text : 'rgba(127, 151, 173, 0.45)';
    ctx.fillText(i < shown ? r.value : '· · ·', x + w - 12, ly);
  });
  // A leader line to the world's limb, unless the card already sits over the disc.
  const edge = x < p.x ? x + w : x;
  const limb = p.x + (x < p.x ? -p.r : p.r);
  if ((x < p.x) === (edge < limb)) {
    ctx.strokeStyle = 'rgba(79, 227, 255, 0.6)';
    ctx.beginPath();
    ctx.moveTo(edge, y + h / 2);
    ctx.lineTo(limb, p.y);
    ctx.stroke();
  }
}

/** Everything over the pilot's view. `placed` is what renderView3D returned. */
export function drawCockpitHud(ctx, game, time, placed, logGlow) {
  const { system, ship } = game;
  drawDamageVignette(ctx, game);
  // Tag the scan target and what is near the ship; skip anything hidden behind a nearer world's disc.
  const targetId = game.scanner.targetId >= 0 ? game.scanner.targetId : game.scanner.lockId;
  const card = scanCardBox(game, placed.bodies[game.scanner.targetId]);
  for (const body of system.bodies) {
    const p = placed.bodies[body.id];
    const near = Math.hypot(body.x - ship.x, body.y - ship.y) < 650 || body.id === targetId;
    if (!near) continue;
    const hidden = system.bodies.some((o) => {
      const q = placed.bodies[o.id];
      return o !== body && q.visible && q.r > p.r && Math.hypot(q.x - p.x, q.y - p.y) < q.r * 0.95;
    });
    if (!hidden || body.id === targetId) drawTag(ctx, body, p, system, card);
  }
  drawScanCard(ctx, game, card);
  drawTopBar(ctx, game, time, `${system.name.toUpperCase()} SYSTEM`, `${system.star.label} · DEPTH ${system.depth} · DATA x${system.multiplier} PER SCAN`);
  if (!game.card) drawNextStrip(ctx, game.advice?.moves, 'SURVEY COMPUTER · NEXT MOVE');
  drawMiniStarmap(ctx, game, time, MAP_BOX);
  drawSurveyLog(ctx, game, logGlow, LOG_BOX);
  if (!game.card) drawToasts(ctx, game);
  const action = game.landing && game.landing.ready ? `[L] LAND ON ${game.landing.body.name.toUpperCase()}` : '[W] THRUST · [A][D] TURN · [SPACE] SCAN · [V] MAP VIEW';
  if (!game.card) hintBar(ctx, action, 616, VIEW.height - 24, COLORS.text);
}
