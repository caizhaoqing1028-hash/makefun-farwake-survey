// Full-screen moments: the title over a live system, the pause and help card, the warp between
// systems, and the expedition report with the route flown, the best finds and the rating.
import { COLORS, FONT, GAME_TITLE, SHIP_NAME, VIEW } from './config.js';
import { OUTCOMES, currentDay, finalScore, rateExpedition } from './expedition.js';
import { bestFinds } from './survey-log.js';
import { mapPoint } from './starmap.js';
import { drawShipHull } from './draw-ship.js';
import { PLANET_TYPES } from './config.js';
import { UPGRADES } from './ship.js';

const CONTROLS = [
  ['W / ↑', 'Thrust'],
  ['A D / ← →', 'Turn'],
  ['S / ↓', 'Brake'],
  ['SHIFT', 'Boost (burns more)'],
  ['SPACE / RMB', 'Hold to scan'],
  ['LEFT CLICK', 'Lock a target'],
  ['E', 'Dock · harvest · skim · salvage'],
  ['L', 'Land on a scanned world'],
  ['ON THE GROUND', 'Drive W A S D · drill SPACE · lift off E'],
  ['M', 'Star map and jumps'],
  ['WHEEL', 'Zoom'],
  ['P · H · ESC', 'Pause, help · N: sound'],
];

function drawControls(ctx, x, y, columns = 1) {
  const perColumn = Math.ceil(CONTROLS.length / columns);
  CONTROLS.forEach(([key, what], i) => {
    const col = Math.floor(i / perColumn);
    const row = i % perColumn;
    const cx = x + col * 330;
    const cy = y + row * 28;
    ctx.textAlign = 'left';
    ctx.font = `700 16px ${FONT.mono}`;
    ctx.fillStyle = COLORS.amber;
    ctx.fillText(key, cx, cy);
    ctx.font = `600 16px ${FONT.ui}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(what, cx + 136, cy);
  });
}

/** The title over a live system: name, premise, controls, best survey. */
export function drawTitleScreen(ctx, time, best) {
  const g = ctx.createLinearGradient(0, 0, 760, 0);
  g.addColorStop(0, 'rgba(2, 4, 10, 0.92)');
  g.addColorStop(0.75, 'rgba(2, 4, 10, 0.6)');
  g.addColorStop(1, 'rgba(2, 4, 10, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.cyan;
  ctx.font = `700 18px ${FONT.ui}`;
  ctx.fillText(`${SHIP_NAME} · FRONTIER SURVEY SERVICE`, 64, 96);
  ctx.fillStyle = COLORS.text;
  ctx.font = `800 76px ${FONT.ui}`;
  ctx.fillText(GAME_TITLE, 60, 170);
  ctx.fillStyle = COLORS.amber;
  ctx.fillRect(64, 188, 120, 4);
  ctx.font = `600 21px ${FONT.ui}`;
  ctx.fillStyle = '#c4d3e2';
  const lines = [
    'No one has charted the Farwake Cluster. Something deep inside',
    'it keeps repeating a signal. You have 40 days and one tank.',
    'Scan worlds, land the rover, upload data at relays, find the source.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, 64, 232 + i * 30));
  drawControls(ctx, 64, 352, 2);
  const pulse = 0.6 + 0.4 * Math.sin(time * 4);
  ctx.fillStyle = `rgba(255, 179, 71, ${pulse})`;
  ctx.font = `800 30px ${FONT.ui}`;
  ctx.fillText('PRESS SPACE TO LAUNCH', 64, 568);
  if (best && best.score > 0) {
    ctx.fillStyle = COLORS.data;
    ctx.font = `700 18px ${FONT.ui}`;
    ctx.fillText(`BEST SURVEY: ${best.score} DATA · RATING ${best.grade}`, 64, 606);
  }
  ctx.fillStyle = COLORS.dim;
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillText('Every cluster is generated fresh · all art and sound made in code', 64, VIEW.height - 32);
}

/** Paused: the controls and how to win. */
export function drawPauseScreen(ctx) {
  ctx.fillStyle = 'rgba(2, 4, 10, 0.8)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.text;
  ctx.font = `800 52px ${FONT.ui}`;
  ctx.fillText('PAUSED', VIEW.width / 2, 130);
  ctx.font = `600 19px ${FONT.ui}`;
  ctx.fillStyle = '#c4d3e2';
  ctx.fillText('Scan worlds for DATA. Deeper systems pay more. Upload at a RELAY to keep it.', VIEW.width / 2, 180);
  ctx.fillText('Find the SIGNAL SOURCE at depth 4, decode it, upload it at a relay to win.', VIEW.width / 2, 210);
  drawControls(ctx, 320, 280, 2);
  ctx.fillStyle = COLORS.amber;
  ctx.font = `700 22px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.fillText('P / ESC TO RESUME', VIEW.width / 2, 470);
}

/** The jump: star streaks rushing out from the centre, a flash at the midpoint. */
export function drawWarp(ctx, warp, toName, rng) {
  const t = warp.t;
  const k = Math.sin(Math.min(1, t / 1.7) * Math.PI);
  ctx.fillStyle = `rgba(2, 4, 12, ${0.5 + 0.5 * k})`;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const cx = 480;
  const cy = VIEW.height / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 160; i += 1) {
    const a = rng.range(0, Math.PI * 2);
    const d0 = rng.range(20, 700);
    const len = 40 + k * 420 * rng.range(0.4, 1);
    const d = (d0 + t * 900) % 760;
    ctx.strokeStyle = `rgba(${150 + rng.int(0, 100)}, ${200 + rng.int(0, 55)}, 255, ${0.25 + k * 0.6})`;
    ctx.lineWidth = rng.range(1, 2.5);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    ctx.lineTo(cx + Math.cos(a) * (d + len), cy + Math.sin(a) * (d + len));
    ctx.stroke();
  }
  ctx.restore();
  const flash = Math.max(0, 1 - Math.abs(t - 0.85) * 5);
  if (flash > 0) {
    ctx.fillStyle = `rgba(220, 240, 255, ${flash * 0.85})`;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(217, 232, 245, ${k})`;
  ctx.font = `800 40px ${FONT.ui}`;
  ctx.fillText(`JUMPING TO ${toName.toUpperCase()}`, cx, cy + 150);
}

/** The route on a small cluster map: every system seen, the lanes flown in amber. */
function drawRouteMap(ctx, game, x, y, w, h) {
  const { cluster } = game;
  const pt = (s) => {
    const p = mapPoint(s);
    return { x: x + 10 + ((p.x - 150) / 820) * (w - 20), y: y + 20 + ((p.y - 90) / 600) * (h - 40) };
  };
  for (const lane of cluster.lanes) {
    if (lane.hidden) continue;
    const pa = pt(cluster.systems[lane.a]);
    const pb = pt(cluster.systems[lane.b]);
    ctx.strokeStyle = 'rgba(150, 180, 210, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
  }
  const route = game.expedition.route;
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  route.forEach((id, i) => {
    const p = pt(cluster.systems[id]);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();
  for (const s of cluster.systems) {
    if (s.hidden) continue;
    const p = pt(s);
    ctx.fillStyle = s.visited ? (s.isSignal ? COLORS.cyan : COLORS.text) : 'rgba(127, 151, 173, 0.5)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, s.visited ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (s.visited) {
      ctx.font = `600 13px ${FONT.ui}`;
      ctx.textAlign = 'center';
      ctx.fillText(s.name.toUpperCase(), p.x, p.y - 12);
    }
  }
}

/** The expedition report: outcome, route, best finds, figures and the rating. */
export function drawReportScreen(ctx, game, time, best) {
  const exp = game.expedition;
  const outcome = OUTCOMES[exp.outcome] ?? OUTCOMES.recalled;
  const score = finalScore(exp);
  const rating = rateExpedition(score);
  ctx.fillStyle = 'rgba(2, 4, 10, 0.88)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.dim;
  ctx.font = `700 18px ${FONT.ui}`;
  ctx.fillText('EXPEDITION REPORT', 48, 58);
  ctx.fillStyle = outcome.win ? COLORS.amber : COLORS.text;
  ctx.font = `800 48px ${FONT.ui}`;
  ctx.fillText(outcome.title, 48, 110);
  ctx.fillStyle = '#c4d3e2';
  ctx.font = `600 19px ${FONT.ui}`;
  ctx.fillText(outcome.line, 48, 142);

  const boxes = [
    { x: 48, y: 172, w: 420, h: 300, title: 'ROUTE FLOWN' },
    { x: 488, y: 172, w: 400, h: 470, title: 'BEST FINDS' },
    { x: 908, y: 172, w: 326, h: 470, title: 'RATING' },
  ];
  for (const b of boxes) {
    ctx.fillStyle = COLORS.panel;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = COLORS.panelEdge;
    ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 19px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.fillText(b.title, b.x + 16, b.y + 30);
  }
  drawRouteMap(ctx, game, 58, 210, 400, 250);

  const finds = bestFinds(game.log, 8);
  finds.forEach((f, i) => {
    const fy = 240 + i * 50;
    const info = PLANET_TYPES[f.type];
    ctx.fillStyle = info ? info.ramp[2] : f.kind === 'signal' ? COLORS.cyan : f.kind === 'anomaly' ? COLORS.violet : COLORS.amber;
    ctx.beginPath();
    ctx.arc(512, fy - 6, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 17px ${FONT.ui}`;
    ctx.fillText(f.name, 532, fy - 4);
    ctx.fillStyle = COLORS.dim;
    ctx.font = `600 13px ${FONT.ui}`;
    ctx.fillText(`${f.label} · ${f.system.toUpperCase()} · DAY ${f.day}`, 532, fy + 14);
    ctx.textAlign = 'right';
    ctx.font = `700 18px ${FONT.mono}`;
    ctx.fillStyle = f.uploaded ? COLORS.green : 'rgba(255, 90, 90, 0.8)';
    ctx.fillText(f.uploaded ? `+${f.value}` : 'LOST', 872, fy);
  });
  if (finds.length === 0) {
    ctx.fillStyle = COLORS.dim;
    ctx.font = `600 16px ${FONT.ui}`;
    ctx.textAlign = 'left';
    ctx.fillText('No worlds surveyed.', 508, 240);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.amber;
  ctx.font = `800 130px ${FONT.ui}`;
  ctx.fillText(rating.grade, 1071, 330);
  ctx.font = `700 19px ${FONT.ui}`;
  ctx.fillText(rating.title, 1071, 366);
  const stats = [
    ['DATA UPLOADED', String(exp.dataUploaded), COLORS.green],
    ['DATA LOST', String(exp.dataCargo), exp.dataCargo > 0 && !outcome.win ? COLORS.red : COLORS.dim],
    ['FINDS LOGGED', String(exp.scans), COLORS.text],
    ['SYSTEMS VISITED', String(new Set(exp.route).size), COLORS.text],
    ['DAYS', `${currentDay(exp)}/${exp.maxDays}`, COLORS.day],
    ['FINAL SCORE', String(score), COLORS.amber],
  ];
  stats.forEach(([label, value, color], i) => {
    const sy = 410 + i * 37;
    ctx.textAlign = 'left';
    ctx.font = `600 15px ${FONT.ui}`;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(label, 926, sy);
    ctx.textAlign = 'right';
    ctx.font = `700 20px ${FONT.mono}`;
    ctx.fillStyle = color;
    ctx.fillText(value, 1216, sy);
  });

  // The ship as it came back: its upgrades, tanks and hull.
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(48, 490, 420, 152);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.strokeRect(48.5, 490.5, 419, 151);
  drawShipHull(ctx, 132, 566, -0.45, 2.1, { thrusting: true, boosting: false }, time);
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.text;
  ctx.font = `700 19px ${FONT.ui}`;
  ctx.fillText(SHIP_NAME, 232, 520);
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`FUEL ${Math.round(game.ship.fuel)}/${game.ship.maxFuel} · HULL ${Math.round((game.ship.hull / game.ship.maxHull) * 100)}%`, 232, 542);
  const upgrades = UPGRADES.filter((u) => game.ship.upgrades.includes(u.id));
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.violet;
  (upgrades.length ? upgrades.map((u) => `+ ${u.name}`) : ['NO UPGRADES FITTED']).slice(0, 4).forEach((line, i) => ctx.fillText(line, 232, 568 + i * 22));
  ctx.textAlign = 'left';
  ctx.fillStyle = `rgba(255, 179, 71, ${0.8 + 0.2 * Math.sin(time * 4)})`;
  ctx.font = `800 24px ${FONT.ui}`;
  ctx.fillText('SPACE: NEW EXPEDITION', 48, 680);
  if (best && best.score > 0) {
    ctx.fillStyle = COLORS.data;
    ctx.font = `700 16px ${FONT.ui}`;
    ctx.fillText(`BEST: ${best.score} · ${best.grade}`, 360, 680);
  }
}
