// The instrument look of Farwake Survey: every panel is a numbered survey plate (hairline frame,
// registration corners, an index tab, a title ruled like a scale bar), gauges are graduated like
// rulers and can carry a mark (the fuel the way home needs), and key hints are drawn as keycaps.
// One language for the whole ship, so every screen reads as the same instrument.
import { COLORS, FONT } from './config.js';

const EDGE = 'rgba(120, 190, 230, 0.3)';
const CORNER = 'rgba(79, 227, 255, 0.95)';

/** Letter-spaced caps for titles (Chrome's canvas letterSpacing), restored after. */
export function spacedText(ctx, text, x, y, spacing = 2) {
  ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(text, x, y);
  ctx.letterSpacing = '0px';
}

/** A horizontal rule with tick marks every `step` px and a longer one every fifth: a scale bar. */
export function ruler(ctx, x, y, w, color = 'rgba(120, 190, 230, 0.4)', step = 8) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, 1);
  for (let i = 0, k = 0; i <= w; i += step, k += 1) ctx.fillRect(x + i, y - (k % 5 === 0 ? 4 : 2), 1, k % 5 === 0 ? 4 : 2);
  ctx.restore();
}

/**
 * A survey plate: dark glass, a hairline frame with registration corners, and (with a title) an
 * index tab, the title in spaced caps and a scale-bar rule under it.
 */
/** Over the 3D views the plates are frosted glass (the view blurs beneath them), so they fill lighter. */
export const glass = { on: false };

export function plate(ctx, x, y, w, h, title, index) {
  ctx.save();
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, glass.on ? 'rgba(14, 26, 46, 0.6)' : 'rgba(14, 25, 44, 0.9)');
  fill.addColorStop(1, glass.on ? 'rgba(5, 10, 20, 0.66)' : 'rgba(5, 10, 20, 0.86)');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  if (glass.on) {
    // The pane's sheen along its top edge.
    const sheen = ctx.createLinearGradient(0, y, 0, y + 26);
    sheen.addColorStop(0, 'rgba(200, 230, 255, 0.09)');
    sheen.addColorStop(1, 'rgba(200, 230, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fill();
  }
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = CORNER;
  ctx.lineWidth = 2;
  const c = 12;
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * c, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * c);
    ctx.stroke();
  }
  if (title) {
    let tx = x + 14;
    if (index) {
      ctx.fillStyle = COLORS.cyan;
      ctx.beginPath();
      ctx.roundRect(x + 12, y + 11, 26, 17, 3);
      ctx.fill();
      ctx.fillStyle = '#04121c';
      ctx.font = `800 12px ${FONT.mono}`;
      ctx.textAlign = 'center';
      ctx.fillText(index, x + 25, y + 24);
      tx = x + 46;
    }
    ctx.textAlign = 'left';
    ctx.font = `700 18px ${FONT.ui}`;
    ctx.fillStyle = COLORS.text;
    spacedText(ctx, title, tx, y + 26, 1.5);
    ruler(ctx, x + 12, y + 38, w - 24);
  }
  ctx.restore();
}

/** A readout card: deep glass with a hairline frame and registration corners in `color`. */
export function glassCard(ctx, x, y, w, h, color = COLORS.cyan) {
  ctx.save();
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, 'rgba(10, 26, 42, 0.88)');
  fill.addColorStop(1, 'rgba(4, 12, 22, 0.92)');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 10, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 10);
    ctx.stroke();
  }
  ctx.restore();
}

/** A thin progress bar that brightens toward its head, graduated in tenths below. */
export function tickBar(ctx, x, y, w, frac) {
  ctx.save();
  ctx.fillStyle = 'rgba(79, 227, 255, 0.16)';
  ctx.fillRect(x, y, w, 3);
  const prog = ctx.createLinearGradient(x, 0, x + Math.max(1, w * frac), 0);
  prog.addColorStop(0, 'rgba(79, 227, 255, 0.5)');
  prog.addColorStop(1, COLORS.cyan);
  ctx.fillStyle = prog;
  ctx.fillRect(x, y, w * frac, 3);
  ctx.fillStyle = 'rgba(79, 227, 255, 0.45)';
  for (let k = 0; k <= 10; k += 1) ctx.fillRect(x + (w * k) / 10, y + 5, 1, k % 5 === 0 ? 4 : 2);
  ctx.restore();
}

/** The choice between two columns: a hairline fading at both ends, ringed "OR" on it. */
export function orDivider(ctx, x, y, h, cy = y + h / 2) {
  ctx.save();
  const rule = ctx.createLinearGradient(0, y, 0, y + h);
  rule.addColorStop(0, 'rgba(160, 200, 230, 0)');
  rule.addColorStop(0.5, 'rgba(160, 200, 230, 0.35)');
  rule.addColorStop(1, 'rgba(160, 200, 230, 0)');
  ctx.fillStyle = rule;
  ctx.fillRect(x, y, 1, h);
  ctx.fillStyle = 'rgba(8, 14, 26, 0.95)';
  ctx.beginPath();
  ctx.arc(x, cy, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 200, 230, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COLORS.dim;
  ctx.font = `800 10px ${FONT.ui}`;
  ctx.textAlign = 'center';
  ctx.fillText('OR', x, cy + 4);
  ctx.restore();
}

/**
 * A graduated gauge: track, fill, a tick every tenth, and optional `mark` (a fraction where a
 * white line and a small flag show a threshold, such as the fuel the way home needs).
 */
export function gauge(ctx, x, y, w, h, frac, color, warn = false, mark = null) {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 2);
  ctx.fill();
  const f = Math.max(0, Math.min(1, frac));
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, warn ? '#8a1f1f' : `${color}99`);
  g.addColorStop(1, warn ? COLORS.red : color);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(2, f * w), h, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  for (let i = 1; i < 10; i += 1) ctx.fillRect(x + (w * i) / 10, y, 1, h);
  ctx.fillStyle = 'rgba(160, 200, 230, 0.5)';
  for (let i = 0; i <= 10; i += 1) ctx.fillRect(x + (w * i) / 10, y + h + 2, 1, i % 5 === 0 ? 4 : 2);
  if (mark !== null && mark > 0) {
    const mx = x + Math.min(1, mark) * w;
    ctx.fillStyle = mark > frac ? COLORS.red : '#ffffff';
    ctx.fillRect(mx - 1, y - 3, 2, h + 6);
    ctx.beginPath();
    ctx.moveTo(mx, y - 3);
    ctx.lineTo(mx + 6, y - 7);
    ctx.lineTo(mx, y - 11);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * The survey computer's advice: a plate under the header with up to two priced moves side by
 * side, A and B, each with what it pays (amber) and what it costs (fuel and days).
 */
export function movesPlate(ctx, title, moves, x = 342, y = 110, w = 600) {
  const h = 124;
  plate(ctx, x, y, w, h, title, '◆');
  const col = (w - 28) / 2;
  moves.slice(0, 2).forEach((m, i) => {
    const cx = x + 14 + i * (col + 0) + (i ? 14 : 0);
    const keyColor = i === 0 ? COLORS.amber : COLORS.cyan;
    ctx.fillStyle = keyColor;
    ctx.beginPath();
    ctx.roundRect(cx, y + 50, 22, 22, 4);
    ctx.fill();
    ctx.fillStyle = '#06101a';
    ctx.font = `800 15px ${FONT.ui}`;
    ctx.textAlign = 'center';
    ctx.fillText(i === 0 ? 'A' : 'B', cx + 11, y + 67);
    ctx.textAlign = 'left';
    ctx.font = `700 18px ${FONT.ui}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(fitWidth(ctx, m.title, col - 40), cx + 30, y + 67);
    ctx.font = `800 24px ${FONT.ui}`;
    ctx.fillStyle = COLORS.amber;
    ctx.fillText(fitWidth(ctx, m.gain, col - 10), cx, y + 96);
    ctx.font = `700 15px ${FONT.ui}`;
    ctx.fillStyle = '#a9c0d6';
    ctx.fillText(fitWidth(ctx, m.cost, col - 10), cx, y + 116);
  });
  if (moves.length > 1) orDivider(ctx, x + w / 2, y + 46, 74, y + 84);
}

function fitWidth(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Width of `text` with its [KEY] tokens drawn as keycaps, in the current font. */
function keyTextWidth(ctx, parts) {
  let w = 0;
  for (const p of parts) w += p.key ? ctx.measureText(p.text).width + 14 : ctx.measureText(p.text).width;
  return w;
}

function splitKeys(text) {
  const parts = [];
  const re = /\[([^\]]+)\]/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ text: m[1], key: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * A hint bar: a slim plate centred at (cx, y) holding `text`, where every [KEY] is drawn as a
 * keycap in `color` and the rest as plain text.
 */
export function hintBar(ctx, text, cx, y, color) {
  ctx.save();
  ctx.font = `700 16px ${FONT.ui}`;
  const parts = splitKeys(text);
  const w = keyTextWidth(ctx, parts) + 32;
  ctx.fillStyle = glass.on ? 'rgba(4, 10, 20, 0.62)' : 'rgba(4, 10, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y - 21, w, 32, 6);
  ctx.fill();
  ctx.strokeStyle = `${color.startsWith('#') ? color : '#7f97ad'}88`;
  ctx.lineWidth = 1;
  ctx.stroke();
  let x = cx - w / 2 + 16;
  ctx.textAlign = 'left';
  for (const p of parts) {
    const tw = ctx.measureText(p.text).width;
    if (p.key) {
      ctx.fillStyle = 'rgba(230, 240, 250, 0.12)';
      ctx.beginPath();
      ctx.roundRect(x, y - 16, tw + 10, 22, 4);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(x + 2, y + 5, tw + 6, 2);
      ctx.fillStyle = COLORS.text;
      ctx.fillText(p.text, x + 5, y);
      x += tw + 14;
    } else {
      ctx.fillStyle = color;
      ctx.fillText(p.text, x, y);
      x += tw;
    }
  }
  ctx.restore();
}
