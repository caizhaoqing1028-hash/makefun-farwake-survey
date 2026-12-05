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
export function plate(ctx, x, y, w, h, title, index) {
  ctx.save();
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, 'rgba(14, 25, 44, 0.9)');
  fill.addColorStop(1, 'rgba(5, 10, 20, 0.86)');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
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
  ctx.fillStyle = 'rgba(4, 10, 20, 0.88)';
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
