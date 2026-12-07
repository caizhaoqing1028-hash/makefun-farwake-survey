// The survey ship's instruments over the flight view: fuel, hull, day and data (top left), the
// system's name and depth (top), the survey log (right), the cluster map and the system chart
// (corners), and the prompt bar that says what the keys do here and now.
import { currentDay } from './expedition.js';
import { mapPoint } from './starmap.js';
import { systemKnowledge } from './cluster-gen.js';
import { SITE_KINDS } from './surface-gen.js';
import { contractProgressText } from './contracts.js';
import { routeToRelay } from './route-planner.js';
import { adviseNextMoves } from './advisor.js';
import { COLORS, FONT, PLANET_TYPES, SHIP, SHIP_NAME, VIEW } from './config.js';
import { latestEntries } from './survey-log.js';
import { withAlpha } from './draw-space.js';
import { drawPlanet } from './draw-planets.js';
import { gauge, hintBar, movesPlate, plate, ruler, spacedText } from './ui-kit.js';

const LOG_BOX = { x: 952, y: 14, w: 314, h: 432 };
const MAP_BOX = { x: 952, y: 456, w: 314, h: 250 };
const CHART_BOX = { x: 14, y: 520, w: 186, h: 186 };
const CONTRACT_BOX = { x: 14, y: 340, w: 318, h: 166 };

const TONES = { data: COLORS.data, fuel: COLORS.fuel, hull: COLORS.hull, warn: COLORS.red, reveal: COLORS.violet, upload: COLORS.green, jump: COLORS.cyan, event: COLORS.dim, info: COLORS.text };

/** An instrument panel: a numbered survey plate (see ui-kit.js). */
export function panel(ctx, x, y, w, h, title, index) {
  plate(ctx, x, y, w, h, title, index);
}

function bar(ctx, x, y, w, h, frac, color, warn) {
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = warn ? COLORS.red : color;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  for (let i = 1; i < 10; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x + (w * i) / 10, y);
    ctx.lineTo(x + (w * i) / 10, y + h);
    ctx.stroke();
  }
}

/** FUEL, HULL, DAY and DATA: the figures every decision turns on. */
export function drawResourcePanel(ctx, game, time) {
  const { ship, expedition } = game;
  const x = 14;
  const y = 14;
  const w = 318;
  panel(ctx, x, y, w, 236, SHIP_NAME, '01');
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.dim;
  ctx.font = `600 13px ${FONT.mono}`;
  ctx.fillText(`VEL ${Math.round(Math.hypot(ship.vx, ship.vy))}`, x + w - 14, y + 25);
  const route = routeToRelay(game);
  const homeMark = route && route.jumps > 0 ? route.fuel / ship.maxFuel : null;
  const rows = [
    { label: 'FUEL', value: `${Math.round(ship.fuel)}/${ship.maxFuel}`, frac: ship.fuel / ship.maxFuel, color: COLORS.fuel, warn: ship.fuel < SHIP.lowFuel && Math.sin(time * 8) > 0, mark: homeMark },
    { label: 'HULL', value: `${Math.round((ship.hull / ship.maxHull) * 100)}%`, frac: ship.hull / ship.maxHull, color: COLORS.hull, warn: ship.hull < 30 && Math.sin(time * 8) > 0 },
    { label: 'DAY', value: `${currentDay(expedition)}/${expedition.maxDays}`, frac: expedition.day / expedition.maxDays, color: COLORS.day, warn: expedition.maxDays - expedition.day < 5 },
  ];
  rows.forEach((row, i) => {
    const ry = y + 60 + i * 33;
    ctx.textAlign = 'left';
    ctx.font = `700 21px ${FONT.ui}`;
    ctx.fillStyle = row.color;
    ctx.fillText(row.label, x + 14, ry + 4);
    gauge(ctx, x + 72, ry - 10, 128, 12, row.frac, row.color, row.warn, row.mark ?? null);
    ctx.textAlign = 'right';
    ctx.font = `700 25px ${FONT.mono}`;
    ctx.fillStyle = row.warn ? COLORS.red : COLORS.text;
    ctx.fillText(row.value, x + w - 12, ry + 5);
  });
  const dy = y + 164;
  ctx.textAlign = 'left';
  ctx.font = `700 21px ${FONT.ui}`;
  ctx.fillStyle = COLORS.data;
  ctx.fillText('DATA', x + 14, dy + 4);
  ctx.font = `700 25px ${FONT.mono}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(String(expedition.dataCargo), x + 72, dy + 5);
  const cargoW = ctx.measureText(String(expedition.dataCargo)).width;
  ctx.font = `600 13px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText('UNSENT', x + 78 + cargoW, dy + 4);
  ctx.textAlign = 'right';
  ctx.font = `700 25px ${FONT.mono}`;
  ctx.fillStyle = COLORS.green;
  ctx.fillText(String(expedition.dataUploaded), x + w - 62, dy + 5);
  ctx.font = `600 13px ${FONT.ui}`;
  ctx.fillText('SENT', x + w - 14, dy + 4);
  drawRelayRoute(ctx, game, x, dy + 22, w);
}

/** The way back to safety: the nearest relay, how many jumps, what fuel and days it takes. */
function drawRelayRoute(ctx, game, x, y, w) {
  const route = routeToRelay(game);
  ctx.fillStyle = 'rgba(120, 190, 230, 0.12)';
  ctx.fillRect(x + 10, y, w - 20, 1);
  ctx.textAlign = 'left';
  ctx.font = `700 14px ${FONT.ui}`;
  let text;
  let color;
  if (!route) {
    text = 'NO KNOWN LANE TO A RELAY';
    color = COLORS.red;
  } else if (route.jumps === 0) {
    text = 'RELAY IN THIS SYSTEM · DOCK TO SAVE DATA';
    color = COLORS.green;
  } else {
    const short = route.fuel > game.ship.fuel;
    text = `NEAREST RELAY ${route.jumps} JUMP${route.jumps > 1 ? 'S' : ''} · ${route.fuel} FUEL · ${route.days} DAYS`;
    color = short ? COLORS.red : COLORS.cyan;
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x + 14, y + 24);
}

/** The survey service's three contracts: what each asks, how far along, what it pays. */
export function drawContractsPanel(ctx, game) {
  if (!game.contracts) return;
  const { x, y, w, h } = CONTRACT_BOX;
  panel(ctx, x, y, w, h, 'CONTRACTS', '02');
  ctx.textAlign = 'right';
  ctx.font = `600 13px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`${game.contracts.filter((c) => c.done).length}/3 DONE`, x + w - 14, y + 28);
  game.contracts.forEach((c, i) => {
    const cy = y + 54 + i * 37;
    ctx.strokeStyle = c.done ? COLORS.green : 'rgba(127, 151, 173, 0.8)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 14, cy - 6, 14, 14);
    if (c.done) {
      ctx.beginPath();
      ctx.moveTo(x + 17, cy + 1);
      ctx.lineTo(x + 21, cy + 5);
      ctx.lineTo(x + 26, cy - 3);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.font = `700 15px ${FONT.ui}`;
    ctx.fillStyle = c.done ? COLORS.green : COLORS.text;
    ctx.fillText(fitText(ctx, c.title, 200), x + 38, cy + 6);
    ctx.textAlign = 'right';
    ctx.font = `700 15px ${FONT.mono}`;
    ctx.fillStyle = c.done ? COLORS.green : COLORS.amber;
    ctx.fillText(c.done ? `+${c.reward}` : contractProgressText(c), x + w - 14, cy + 6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fillRect(x + 38, cy + 12, w - 52, 3);
    ctx.fillStyle = c.done ? COLORS.green : COLORS.amber;
    ctx.fillRect(x + 38, cy + 12, (w - 52) * Math.min(1, c.progress / c.goal), 3);
  });
}

/** The system's name, star and depth, centred over the flight view. */
export function drawSystemHeader(ctx, game) {
  const { system } = game;
  const cx = 642;
  ctx.textAlign = 'center';
  ctx.font = `700 30px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  spacedText(ctx, `${system.name.toUpperCase()} SYSTEM`, cx, 44, 3);
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  const scanned = system.bodies.filter((b) => b.scanned).length;
  const total = system.bodies.filter((b) => b.kind !== 'station').length;
  ctx.fillText(`${system.star.label} · DEPTH ${system.depth} · SURVEYED ${scanned}/${total}`, cx, 68);
  ctx.font = `700 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(system.fullySurveyed ? `DATA x${system.multiplier} · FULLY SURVEYED` : `DATA x${system.multiplier} PER SCAN · SURVEY ALL FOR +25%`, cx, 90);
  ruler(ctx, cx - 210, 102, 420, 'rgba(120, 190, 230, 0.35)', 10);
}

function entryIcon(ctx, entry, x, y) {
  if (entry.look) {
    drawPlanet(ctx, entry.look, x, y, entry.look.rings ? 7 : 10.5, -2.4);
    return;
  }
  if (entry.kind === 'planet' || entry.kind === 'moon') {
    const info = PLANET_TYPES[entry.type] ?? PLANET_TYPES.rocky;
    const g = ctx.createRadialGradient(x - 4, y - 4, 1, x, y, 11);
    g.addColorStop(0, info.ramp[3]);
    g.addColorStop(0.5, info.ramp[2]);
    g.addColorStop(1, info.ramp[0]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (entry.kind === 'site') {
    // A cut gem: the hexagon lit from the upper left, with a table facet and a glint.
    const site = SITE_KINDS[entry.type];
    const base = site ? site.color : COLORS.amber;
    const hex = (r) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) ctx.lineTo(x + Math.cos((i * Math.PI) / 3) * r, y + Math.sin((i * Math.PI) / 3) * r);
      ctx.closePath();
    };
    const g = ctx.createLinearGradient(x - 10, y - 10, x + 10, y + 10);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, base);
    g.addColorStop(1, 'rgba(20, 12, 4, 0.9)');
    hex(10.5);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    hex(5.5);
    ctx.fillStyle = base;
    ctx.globalAlpha *= 0.85;
    ctx.fill();
    ctx.globalAlpha /= 0.85;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(x - 3.5, y - 4.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const color = { relic: COLORS.amber, anomaly: COLORS.violet, wreck: '#9aa6b2', signal: COLORS.cyan, event: TONES[entry.tone] ?? COLORS.dim }[entry.kind] ?? COLORS.dim;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (entry.kind === 'event') {
    ctx.arc(x, y, 4, 0, Math.PI * 2);
  } else {
    ctx.moveTo(x, y - 11);
    ctx.lineTo(x + 9, y);
    ctx.lineTo(x, y + 11);
    ctx.lineTo(x - 9, y);
  }
  ctx.fill();
}

/** The survey log: the latest finds, what each was worth and what it changed. */
export function drawSurveyLog(ctx, game, highlightNewest = 0, box = LOG_BOX) {
  const { x, y, w, h } = box;
  panel(ctx, x, y, w, h, 'SURVEY LOG', '04');
  const finds = game.log.entries.filter((e) => e.kind !== 'event').length;
  ctx.textAlign = 'right';
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.font = `600 13px ${FONT.mono}`;
  ctx.fillText(`${finds} FINDS`, x + w - 14, y + 25);
  // Finds take two lines (name and worth, then what it changed); other events one short line.
  let ey = y + 44;
  const bottom = y + h - 6;
  for (const [i, entry] of latestEntries(game.log, 12).entries()) {
    const event = entry.kind === 'event';
    const rowH = event ? 28 : 54;
    if (ey + rowH > bottom) break;
    if (i === 0 && highlightNewest > 0) {
      ctx.fillStyle = `rgba(255, 179, 71, ${0.2 * highlightNewest})`;
      ctx.fillRect(x + 4, ey, w - 8, rowH - 3);
    }
    ctx.textAlign = 'left';
    if (event) {
      entryIcon(ctx, entry, x + 24, ey + 13);
      ctx.font = `600 14px ${FONT.ui}`;
      ctx.fillStyle = '#9fb1c3';
      const dayText = `D${entry.day}`;
      ctx.fillText(fitText(ctx, `${entry.name} · ${entry.note}`, w - 88), x + 44, ey + 18);
      ctx.textAlign = 'right';
      ctx.font = `600 12px ${FONT.mono}`;
      ctx.fillStyle = COLORS.dim;
      ctx.fillText(dayText, x + w - 12, ey + 18);
    } else {
      entryIcon(ctx, entry, x + 24, ey + 25);
      ctx.font = `700 18px ${FONT.ui}`;
      ctx.fillStyle = COLORS.text;
      ctx.fillText(fitText(ctx, entry.name, w - 130), x + 44, ey + 20);
      ctx.font = `600 14px ${FONT.ui}`;
      ctx.fillStyle = TONES[entry.tone] ?? COLORS.dim;
      ctx.fillText(fitText(ctx, entry.note || entry.label, w - 96), x + 44, ey + 42);
      ctx.textAlign = 'right';
      ctx.font = `700 18px ${FONT.mono}`;
      ctx.fillStyle = entry.uploaded ? COLORS.green : COLORS.data;
      ctx.fillText(`+${entry.value}`, x + w - 12, ey + 20);
      ctx.font = `600 12px ${FONT.mono}`;
      ctx.fillStyle = COLORS.dim;
      ctx.fillText(`D${entry.day}`, x + w - 12, ey + 42);
    }
    ey += rowH;
    ctx.strokeStyle = 'rgba(120, 190, 230, 0.12)';
    ctx.beginPath();
    ctx.moveTo(x + 12, ey - 3);
    ctx.lineTo(x + w - 12, ey - 3);
    ctx.stroke();
  }
}

/** `text` cut with an ellipsis to fit `width` in the current font. */
export function fitText(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The whole cluster in miniature: where you are, where you have been, what is out there. */
export function drawMiniStarmap(ctx, game, time, box = MAP_BOX) {
  const { x, y, w, h } = box;
  panel(ctx, x, y, w, h, 'CLUSTER MAP', '05');
  ctx.textAlign = 'right';
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText('[M] OPEN', x + w - 14, y + 28);
  const { cluster } = game;
  const sx = (w - 28) / 1000;
  const sy = (h - 56) / 640;
  const pt = (s) => {
    const p = mapPoint(s);
    return { x: x + 6 + (p.x - 120) * sx * 1.12, y: y + 40 + (p.y - 50) * sy * 1.12 };
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y + 36, w - 4, h - 38);
  ctx.clip();
  for (const lane of cluster.lanes) {
    if (lane.hidden) continue;
    const a = cluster.systems[lane.a];
    const b = cluster.systems[lane.b];
    if (a.hidden || b.hidden) continue;
    const pa = pt(a);
    const pb = pt(b);
    const route = game.expedition.route;
    let flown = false;
    for (let i = 1; i < route.length; i += 1) if ((route[i - 1] === lane.a && route[i] === lane.b) || (route[i - 1] === lane.b && route[i] === lane.a)) flown = true;
    if (flown) {
      // The route flown glows a little, under its line.
      ctx.strokeStyle = 'rgba(255, 179, 71, 0.22)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.strokeStyle = flown ? COLORS.amber : lane.kind === 'normal' ? 'rgba(150, 180, 210, 0.35)' : 'rgba(196, 139, 255, 0.8)';
    ctx.lineWidth = flown ? 2.5 : 1.5;
    if (lane.kind !== 'normal' && !flown) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const s of cluster.systems) {
    if (s.hidden) continue;
    const p = pt(s);
    const know = systemKnowledge(cluster, s);
    const current = s.id === game.system.id;
    if (know === 'fog' && !s.isSignal) {
      ctx.fillStyle = 'rgba(160, 175, 195, 0.45)';
      ctx.font = `700 13px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.fillText('?', p.x, p.y + 5);
      continue;
    }
    const dot = s.isSignal ? COLORS.cyan : s.revealed && !s.visited ? COLORS.violet : s.visited ? COLORS.text : COLORS.dim;
    ctx.fillStyle = dot;
    ctx.beginPath();
    ctx.arc(p.x, p.y, s.isSignal ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (current) {
      const halo = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 18);
      halo.addColorStop(0, 'rgba(79, 227, 255, 0.45)');
      halo.addColorStop(1, 'rgba(79, 227, 255, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(p.x - 18, p.y - 18, 36, 36);
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8 + Math.sin(time * 5) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (current || s.isSignal || (s.revealed && !s.visited)) {
      ctx.fillStyle = dot;
      ctx.font = `600 12px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.fillText(s.isSignal && !s.visited ? 'SIGNAL' : s.name.toUpperCase(), p.x, p.y - 11);
    }
  }
  ctx.restore();
}

/** The system from above: orbits, worlds (cyan once surveyed), relays and the ship. */
export function drawSystemChart(ctx, game) {
  const { x, y, w, h } = CHART_BOX;
  const { system, ship } = game;
  panel(ctx, x, y, w, h, 'CHART', '03');
  // Scaled to the outermost orbit, so the system fills the plate.
  const cx = x + w / 2;
  const cy = y + 40 + (h - 40) / 2;
  const R = Math.min(w / 2, (h - 40) / 2) - 10;
  const outer = Math.max(1, ...system.bodies.filter((b) => b.kind !== 'moon').map((b) => b.orbitR));
  const scale = R / (outer * 1.04);
  ctx.save();
  // Crosshair and range rings.
  ctx.fillStyle = 'rgba(120, 190, 230, 0.12)';
  ctx.fillRect(cx - R, cy, R * 2, 1);
  ctx.fillRect(cx, cy - R, 1, R * 2);
  ctx.lineWidth = 1;
  for (const body of system.bodies) {
    if (body.kind === 'moon') continue;
    ctx.strokeStyle = body.scanned ? 'rgba(79, 227, 255, 0.22)' : 'rgba(150, 180, 210, 0.16)';
    ctx.beginPath();
    ctx.arc(cx, cy, body.orbitR * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
  glow.addColorStop(0, system.star.glow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 14, cy - 14, 28, 28);
  ctx.fillStyle = '#fff8ea';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.fill();
  for (const body of system.bodies) {
    if (body.kind === 'moon') continue;
    const bx = cx + body.x * scale;
    const by = cy + body.y * scale;
    if (body.kind === 'station') {
      ctx.fillStyle = COLORS.amber;
      ctx.fillRect(bx - 2.5, by - 2.5, 5, 5);
      continue;
    }
    const tone = PLANET_TYPES[body.type]?.ramp?.[2] ?? '#c8d4e0';
    ctx.fillStyle = body.kind === 'planet' ? tone : '#c8d4e0';
    ctx.beginPath();
    ctx.arc(bx, by, body.kind === 'planet' ? Math.max(2.5, Math.min(5, body.radius * 0.05)) : 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = body.scanned ? 'rgba(79, 227, 255, 0.8)' : COLORS.amberDim;
    ctx.beginPath();
    ctx.arc(bx, by, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The ship, held to the chart's rim when it is out beyond the last orbit.
  let px = ship.x * scale;
  let py = ship.y * scale;
  const d = Math.hypot(px, py);
  if (d > R) {
    px *= R / d;
    py *= R / d;
  }
  ctx.translate(cx + px, cy + py);
  ctx.rotate(ship.angle);
  ctx.fillStyle = COLORS.green;
  ctx.beginPath();
  ctx.moveTo(7, 0);
  ctx.lineTo(-5, -4);
  ctx.lineTo(-5, 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** What the keys do here: the context action, the scan, a hint, or a warning. */
export function drawPromptBar(ctx, game, time, target) {
  const { ship, scanner } = game;
  const lines = [];
  if (game.ship.fuel < 0.5 && !game.action) lines.push({ text: 'TANKS DRY · DRIFT TO ICE OR A RELAY, OR PRESS [R] TO CALL A TOW', color: COLORS.red });
  if (game.action) lines.push({ text: game.action.ready ? `[E] ${game.action.label}` : `${game.action.why} · ${game.action.label}`, color: game.action.ready ? COLORS.amber : COLORS.dim });
  const landing = game.landing;
  if (landing && lines.length < 2) {
    const name = landing.body.name.toUpperCase();
    lines.push(landing.ready ? { text: `[L] LAND ON ${name}: ROVER SURVEY`, color: COLORS.green } : { text: `${landing.why} · LAND ON ${name}`, color: COLORS.dim });
  }
  if (target && !scanner.holding) lines.push({ text: `HOLD [SPACE] TO SCAN ${target.name.toUpperCase()}`, color: COLORS.cyan });
  if (lines.length === 0 && !scanner.holding && game.expedition.route.length < 2) {
    const t = game.tutorial;
    if (!t.thrusted) lines.push({ text: '[W] THRUST · [A][D] TURN · [S] BRAKE · [SHIFT] BOOST', color: COLORS.text });
    else if (!t.scanned) lines.push({ text: 'FLY WITHIN SCANNER RANGE OF A WORLD, THEN HOLD [SPACE]', color: COLORS.text });
    else lines.push({ text: 'DOCK [E] AT WAKE STATION TO UPLOAD · [M] STAR MAP TO JUMP', color: COLORS.text });
  }
  if (ship.hazardName && Math.sin(time * 10) > -0.3) lines.unshift({ text: `WARNING: ${ship.hazardName} · HULL ${Math.round((ship.hull / ship.maxHull) * 100)}%`, color: COLORS.red });
  const shown = lines.slice(0, 2);
  shown.forEach((line, i) => {
    hintBar(ctx, line.text, 540, VIEW.height - 30 - (shown.length - 1 - i) * 40, line.color);
  });
}

/** Messages that float under the header: harvests, uploads, impacts. */
export function drawToasts(ctx, game) {
  game.toasts.forEach((t, i) => {
    const alpha = Math.min(1, t.life * 2);
    ctx.globalAlpha = alpha;
    ctx.font = `700 17px ${FONT.ui}`;
    ctx.textAlign = 'center';
    const y = 262 + i * 34;
    const w = ctx.measureText(t.text).width + 40;
    const tone = TONES[t.tone] ?? COLORS.text;
    ctx.fillStyle = 'rgba(6, 12, 24, 0.8)';
    ctx.beginPath();
    ctx.roundRect(642 - w / 2, y - 21, w, 30, 15);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 200, 230, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.arc(642 - w / 2 + 15, y - 6, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(t.text, 642 + 8, y);
    ctx.globalAlpha = 1;
  });
}

/** A red edge when the hull is being hurt. */
export function drawDamageVignette(ctx, game) {
  const k = Math.max(game.ship.damageFlash, game.ship.hazardName ? 0.35 : 0);
  if (k <= 0) return;
  const g = ctx.createRadialGradient(VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.45, VIEW.width / 2, VIEW.height / 2, VIEW.width * 0.7);
  g.addColorStop(0, 'rgba(255, 40, 40, 0)');
  g.addColorStop(1, `rgba(255, 40, 40, ${0.35 * k})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
}

/** The full HUD for the flight view. */
export function drawHud(ctx, game, time, target, logGlow) {
  drawDamageVignette(ctx, game);
  drawSystemHeader(ctx, game);
  drawResourcePanel(ctx, game, time);
  drawSurveyLog(ctx, game, logGlow);
  drawMiniStarmap(ctx, game, time);
  drawSystemChart(ctx, game);
  drawContractsPanel(ctx, game);
  drawNextMoves(ctx, game);
  drawToasts(ctx, game);
  if (!game.card) drawPromptBar(ctx, game, time, target);
}

/** The survey computer's two best moves, priced, under the header (refreshed twice a second). */
function drawNextMoves(ctx, game) {
  if (game.card || game.warp) return;
  if (!game.advice || game.advice.system !== game.system.id) game.advice = { stamp: -1, system: game.system.id, moves: adviseNextMoves(game) };
  if (game.advice.moves.length > 0) movesPlate(ctx, 'SURVEY COMPUTER · NEXT MOVE', game.advice.moves);
}
