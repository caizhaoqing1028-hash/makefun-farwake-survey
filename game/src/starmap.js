// The star map: the cluster's systems by depth, every known jump lane with its fuel and day cost,
// fog over what has not been sighted, the route flown so far, secrets a relic revealed, and the
// panel where a jump is chosen. Planning on the map stops the clock.
import { COLORS, FONT, STAR_TYPES, VIEW } from './config.js';
import { otherEnd, systemKnowledge } from './cluster-gen.js';
import { currentDay } from './expedition.js';
import { getSystem, jumpCheck } from './game.js';
import { withAlpha } from './draw-space.js';

const PANEL = { x: 992, y: 92, w: 272, h: 520 };

/** Where system `s` sits on the map screen. */
export function mapPoint(s) {
  return { x: 34 + s.x * 0.885, y: s.y };
}

/** The visible system under screen point (x, y), or null. */
export function systemAt(cluster, x, y) {
  for (const s of cluster.systems) {
    if (s.hidden) continue;
    const p = mapPoint(s);
    if (Math.hypot(p.x - x, p.y - y) < 30) return s;
  }
  return null;
}

/** A short list of what a charted or visited system holds. */
export function systemFeatures(game, s) {
  const system = getSystem(game, s.id);
  const counts = new Map();
  const names = { station: 'Relay station', relic: 'Ancient relic', anomaly: 'Anomaly', wreck: 'Derelict wreck', signal: 'SIGNAL SOURCE' };
  for (const body of system.bodies) {
    let key;
    if (names[body.kind]) key = names[body.kind];
    else if (body.type === 'iceMoon' || body.type === 'ice') key = 'Ice (fuel)';
    else if (body.type === 'gas' || body.type === 'violetGas') key = 'Gas giant (fuel)';
    else if (body.kind === 'planet') key = 'World';
    else continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const scanned = system.bodies.filter((b) => b.scanned).length;
  const scannable = system.bodies.filter((b) => b.kind !== 'station').length;
  return { list: [...counts].map(([k, n]) => (n > 1 ? `${k} x${n}` : k)), scanned, scannable };
}

function signalBars(depth) {
  return '▮'.repeat(depth) + '▯'.repeat(4 - depth);
}

/** Find a spot along the lane for its cost label that covers no node and no other label. */
function placeLabel(pa, pb, w, taken) {
  for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73]) {
    const mx = pa.x + (pb.x - pa.x) * t;
    const my = pa.y + (pb.y - pa.y) * t;
    const rect = { x: mx - w / 2 - 3, y: my - 12, w: w + 6, h: 24 };
    if (!taken.some((r) => rect.x < r.x + r.w && rect.x + rect.w > r.x && rect.y < r.y + r.h && rect.y + rect.h > r.y)) {
      taken.push(rect);
      return { x: mx, y: my };
    }
  }
  return null;
}

function drawLane(ctx, game, lane, highlight, taken) {
  const { cluster } = game;
  const a = cluster.systems[lane.a];
  const b = cluster.systems[lane.b];
  if (a.hidden || b.hidden) return;
  const pa = mapPoint(a);
  const pb = mapPoint(b);
  const ka = systemKnowledge(cluster, a);
  const kb = systemKnowledge(cluster, b);
  const foggy = ka === 'fog' || kb === 'fog';
  const route = game.expedition.route;
  let flown = false;
  for (let i = 1; i < route.length; i += 1) {
    if ((route[i - 1] === lane.a && route[i] === lane.b) || (route[i - 1] === lane.b && route[i] === lane.a)) flown = true;
  }
  ctx.save();
  ctx.lineCap = 'round';
  if (lane.kind !== 'normal') ctx.setLineDash([10, 7]);
  else if (foggy) ctx.setLineDash([3, 7]);
  let color = foggy ? 'rgba(130, 150, 175, 0.28)' : 'rgba(150, 180, 210, 0.5)';
  let width = 2;
  if (lane.kind === 'secret' || lane.kind === 'shortcut') color = 'rgba(196, 139, 255, 0.85)';
  if (lane.kind === 'fold') color = 'rgba(255, 210, 120, 0.9)';
  if (highlight) {
    color = highlight === 'ok' ? COLORS.cyan : COLORS.red;
    width = 3;
  }
  if (flown) {
    color = COLORS.amber;
    width = 4;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!foggy || highlight) {
    const fuel = Math.round(lane.fuel * game.ship.jumpFactor);
    const text = `${fuel} FUEL · ${lane.days} D`;
    ctx.font = `700 13px ${FONT.ui}`;
    const w = ctx.measureText(text).width + 12;
    const spot = placeLabel(pa, pb, w, taken);
    if (!spot) {
      ctx.restore();
      return;
    }
    const mx = spot.x;
    const my = spot.y;
    ctx.fillStyle = 'rgba(4, 8, 16, 0.88)';
    ctx.fillRect(mx - w / 2, my - 10, w, 20);
    ctx.strokeStyle = withAlpha(highlight === 'bad' ? '#ff5a5a' : lane.kind === 'normal' ? '#7f97ad' : '#c48bff', 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(mx - w / 2 + 0.5, my - 9.5, w - 1, 19);
    ctx.fillStyle = highlight === 'bad' ? COLORS.red : highlight === 'ok' ? COLORS.cyan : COLORS.text;
    ctx.textAlign = 'center';
    ctx.fillText(text, mx, my + 5);
  }
  ctx.restore();
}

function drawNode(ctx, game, s, time, selected) {
  const { cluster } = game;
  const p = mapPoint(s);
  const know = systemKnowledge(cluster, s);
  const star = STAR_TYPES[s.star];
  const current = game.system.id === s.id;
  ctx.save();
  if (know === 'fog' && !s.isSignal) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 40);
    g.addColorStop(0, 'rgba(110, 130, 160, 0.35)');
    g.addColorStop(1, 'rgba(110, 130, 160, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(200, 215, 230, 0.7)';
    ctx.font = `700 22px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.fillText('?', p.x, p.y + 8);
    ctx.font = `600 13px ${FONT.ui}`;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('UNCHARTED', p.x, p.y + 36);
    ctx.fillStyle = COLORS.cyan;
    ctx.fillText(`SIGNAL ${signalBars(s.depth)}`, p.x, p.y + 52);
    ctx.restore();
    return;
  }
  const r = s.isSignal ? 12 : 8 + star.radius / 14;
  const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
  g.addColorStop(0, withAlpha(star.glow, 0.7));
  g.addColorStop(1, withAlpha(star.glow, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = star.core;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  if (s.isSignal) {
    const pulse = (time * 0.8) % 1;
    ctx.strokeStyle = `rgba(120, 240, 255, ${1 - pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + pulse * 34, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (s.revealed && !s.visited) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 4);
    ctx.strokeStyle = `rgba(196, 139, 255, ${0.5 + pulse * 0.5})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 10 + pulse * 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (current) {
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = COLORS.cyan;
    ctx.font = `700 12px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.fillText('▼ YOU', p.x, p.y - r - 14);
  }
  if (selected) {
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.textAlign = 'center';
  ctx.font = `700 16px ${FONT.ui}`;
  ctx.fillStyle = s.isSignal ? COLORS.cyan : s.revealed ? COLORS.violet : COLORS.text;
  ctx.fillText(s.isSignal && know === 'fog' ? 'SIGNAL SOURCE' : s.name.toUpperCase(), p.x, p.y + r + 22);
  ctx.font = `600 13px ${FONT.ui}`;
  let sub;
  if (s.isSignal && !s.visited) sub = { text: `SIGNAL ▮▮▮▮ · DATA x${s.multiplier}`, color: COLORS.cyan };
  else if (s.revealed && !s.visited) sub = { text: `REVEALED · DATA x${s.multiplier}`, color: COLORS.violet };
  else if (s.visited) sub = { text: s.isHome ? 'HOME · RELAY' : `SURVEYED · DATA x${s.multiplier}`, color: COLORS.dim };
  else sub = { text: `DATA x${s.multiplier}${know === 'charted' ? ' · CHARTED' : ''}`, color: COLORS.amber };
  ctx.fillStyle = sub.color;
  ctx.fillText(sub.text, p.x, p.y + r + 39);
  if (s.specials.includes('relay') && know !== 'fog' && !s.isHome) {
    ctx.fillStyle = COLORS.amber;
    ctx.fillText('◆ RELAY', p.x, p.y + r + 55);
  }
  ctx.restore();
}

function drawInfoPanel(ctx, game, s) {
  const { x, y, w, h } = PANEL;
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.textAlign = 'left';
  if (!s) {
    ctx.fillStyle = COLORS.dim;
    ctx.font = `600 16px ${FONT.ui}`;
    const lines = ['Click a system to plan a jump.', '', 'Lanes cost FUEL and DAYS.', 'Deeper systems pay more', 'DATA per scan.', '', 'Upload data at a RELAY', 'before it can be lost.'];
    lines.forEach((line, i) => ctx.fillText(line, x + 16, y + 34 + i * 24));
    return;
  }
  const know = systemKnowledge(game.cluster, s);
  ctx.fillStyle = s.revealed ? COLORS.violet : COLORS.text;
  ctx.font = `700 26px ${FONT.ui}`;
  ctx.fillText(know === 'fog' && !s.isSignal ? 'UNCHARTED' : s.name.toUpperCase(), x + 16, y + 38);
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`DEPTH ${s.depth} · ${know === 'fog' ? 'UNKNOWN STAR' : STAR_TYPES[s.star].label}`, x + 16, y + 62);
  ctx.fillStyle = COLORS.amber;
  ctx.font = `700 20px ${FONT.ui}`;
  ctx.fillText(`DATA x${s.multiplier} PER SCAN`, x + 16, y + 94);
  let ly = y + 128;
  ctx.font = `600 15px ${FONT.ui}`;
  if (know === 'visited' || know === 'charted') {
    const f = systemFeatures(game, s);
    ctx.fillStyle = COLORS.cyan;
    ctx.fillText(`SURVEYED ${f.scanned} / ${f.scannable}`, x + 16, ly);
    ly += 24;
    ctx.fillStyle = COLORS.text;
    for (const item of f.list.slice(0, 7)) {
      ctx.fillText(`· ${item}`, x + 16, ly);
      ly += 22;
    }
  } else {
    if (s.revealedBy) {
      ctx.fillStyle = COLORS.violet;
      ctx.fillText(`Revealed by the ${s.revealedBy}.`, x + 16, ly);
      ly += 22;
      ctx.fillText('On no chart before you.', x + 16, ly);
      ly += 34;
    }
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('Contents unknown until visited', x + 16, ly);
    ly += 22;
    ctx.fillText('or charted by a flight log.', x + 16, ly);
    ly += 22;
  }
  const by = y + h - 150;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.beginPath();
  ctx.moveTo(x + 12, by);
  ctx.lineTo(x + w - 12, by);
  ctx.stroke();
  if (s.id === game.system.id) {
    ctx.fillStyle = COLORS.cyan;
    ctx.font = `700 18px ${FONT.ui}`;
    ctx.fillText('YOU ARE HERE', x + 16, by + 34);
    return;
  }
  const check = jumpCheck(game, s.id);
  if (!check.lane) {
    ctx.fillStyle = COLORS.dim;
    ctx.font = `600 16px ${FONT.ui}`;
    ctx.fillText('No known lane from here.', x + 16, by + 34);
    return;
  }
  const ship = game.ship;
  const exp = game.expedition;
  ctx.font = `700 18px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`JUMP: ${check.fuel} FUEL · ${check.days} DAYS`, x + 16, by + 30);
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`ARRIVE: FUEL ${Math.max(0, Math.round(ship.fuel - check.fuel))} · DAY ${Math.min(exp.maxDays, currentDay(exp) + check.days)}/${exp.maxDays}`, x + 16, by + 56);
  const bx = x + 16;
  const bw = w - 32;
  ctx.fillStyle = check.ok ? 'rgba(79, 227, 255, 0.18)' : 'rgba(255, 90, 90, 0.15)';
  ctx.fillRect(bx, by + 76, bw, 52);
  ctx.strokeStyle = check.ok ? COLORS.cyan : COLORS.red;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx + 1, by + 77, bw - 2, 50);
  ctx.fillStyle = check.ok ? COLORS.cyan : COLORS.red;
  ctx.font = `700 20px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.fillText(check.ok ? 'JUMP  [ENTER]' : check.why, bx + bw / 2, by + 109);
}

/** What the map's marks mean, along its bottom edge. */
function drawLegend(ctx, x, y) {
  const items = [
    { draw: (lx) => { ctx.strokeStyle = COLORS.amber; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 30, y); ctx.stroke(); }, text: 'ROUTE FLOWN' },
    { draw: (lx) => { ctx.strokeStyle = 'rgba(150, 180, 210, 0.7)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 30, y); ctx.stroke(); }, text: 'JUMP LANE · FUEL · DAYS' },
    { draw: (lx) => { ctx.strokeStyle = COLORS.violet; ctx.lineWidth = 2; ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + 30, y); ctx.stroke(); ctx.setLineDash([]); }, text: 'LANE A RELIC REVEALED' },
    { draw: (lx) => { ctx.fillStyle = 'rgba(200, 215, 230, 0.8)'; ctx.font = `700 18px ${FONT.ui}`; ctx.textAlign = 'center'; ctx.fillText('?', lx + 15, y + 6); }, text: 'UNCHARTED' },
    { draw: (lx) => { ctx.fillStyle = COLORS.amber; ctx.font = `700 14px ${FONT.ui}`; ctx.textAlign = 'center'; ctx.fillText('x3', lx + 15, y + 5); }, text: 'DATA PER SCAN: DEEPER PAYS MORE' },
  ];
  ctx.save();
  ctx.fillStyle = 'rgba(6, 12, 22, 0.75)';
  ctx.fillRect(x - 12, y - 20, 944, 40);
  let lx = x;
  for (const item of items) {
    item.draw(lx);
    ctx.textAlign = 'left';
    ctx.font = `600 13px ${FONT.ui}`;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(item.text, lx + 38, y + 5);
    lx += 38 + ctx.measureText(item.text).width + 26;
  }
  ctx.restore();
}

/** The jump button's box (for clicks). */
export function jumpButtonRect() {
  return { x: PANEL.x + 16, y: PANEL.y + PANEL.h - 150 + 76, w: PANEL.w - 32, h: 52 };
}

/** Draw the whole star map over `drawBackground`'s sky. */
export function drawStarmap(ctx, game, time, selectedId, hoverId) {
  ctx.fillStyle = 'rgba(2, 4, 10, 0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < VIEW.width; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 80);
    ctx.lineTo(gx, VIEW.height - 50);
    ctx.stroke();
  }
  for (let gy = 80; gy < VIEW.height - 50; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(980, gy);
    ctx.stroke();
  }
  const { cluster } = game;
  // Header.
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 30px ${FONT.ui}`;
  ctx.fillText('STAR MAP', 28, 46);
  ctx.font = `600 16px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('THE FARWAKE CLUSTER · FURTHER OUT, RICHER DATA', 180, 45);
  const exp = game.expedition;
  ctx.textAlign = 'right';
  ctx.font = `700 20px ${FONT.mono}`;
  ctx.fillStyle = COLORS.fuel;
  ctx.fillText(`FUEL ${Math.round(game.ship.fuel)}/${game.ship.maxFuel}`, 960, 45);
  ctx.fillStyle = COLORS.day;
  ctx.fillText(`DAY ${currentDay(exp)}/${exp.maxDays}`, 1110, 45);
  ctx.fillStyle = COLORS.data;
  ctx.fillText(`DATA ${exp.dataCargo + exp.dataUploaded}`, 1260, 45);

  // Depth columns.
  ctx.textAlign = 'center';
  ctx.font = `600 13px ${FONT.ui}`;
  for (let d = 0; d < 5; d += 1) {
    const s = cluster.systems.find((q) => q.depth === d && !q.hidden && q.id !== cluster.hiddenId);
    if (!s) continue;
    const p = mapPoint(s);
    ctx.fillStyle = 'rgba(127, 151, 173, 0.8)';
    ctx.fillText(`DEPTH ${d}`, p.x, 100);
  }

  const reach = new Map();
  for (const lane of cluster.lanes) {
    if (lane.hidden) continue;
    if (lane.a !== game.system.id && lane.b !== game.system.id) continue;
    const other = otherEnd(lane, game.system.id);
    reach.set(lane.id, jumpCheck(game, other).ok ? 'ok' : 'bad');
  }
  const focusId = selectedId >= 0 ? selectedId : hoverId;
  // Nodes and their names are reserved first; lanes from here label first, then the rest.
  const taken = [];
  for (const s of cluster.systems) {
    if (s.hidden) continue;
    const p = mapPoint(s);
    taken.push({ x: p.x - 22, y: p.y - 22, w: 44, h: 44 });
    taken.push({ x: p.x - 62, y: p.y + 12, w: 124, h: 50 });
  }
  const lanes = cluster.lanes.filter((l) => !l.hidden).sort((p, q) => (reach.has(q.id) ? 1 : 0) - (reach.has(p.id) ? 1 : 0));
  for (const lane of lanes) {
    const touchesFocus = focusId >= 0 && (lane.a === focusId || lane.b === focusId);
    drawLane(ctx, game, lane, reach.has(lane.id) && (touchesFocus || focusId < 0) ? reach.get(lane.id) : null, taken);
  }
  for (const s of cluster.systems) if (!s.hidden) drawNode(ctx, game, s, time, s.id === selectedId);
  drawInfoPanel(ctx, game, focusId >= 0 ? cluster.systems[focusId] : null);

  drawLegend(ctx, 28, 628);
  ctx.textAlign = 'center';
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('CLICK A SYSTEM · ENTER OR CLICK JUMP · M / ESC: BACK TO FLIGHT · THE CLOCK STOPS WHILE YOU PLAN', 490, VIEW.height - 14);
}
