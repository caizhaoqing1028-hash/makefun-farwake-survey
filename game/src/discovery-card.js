// The discovery moment: a card that swings open over the flight view with the world up close,
// what it is, three traits, and what it is worth and changes. An anomaly's card offers three
// upgrades to choose from instead.
import { drawPlanet } from './draw-planets.js';
import { drawAnomaly, drawRelic, drawSignalSource, drawWreck } from './draw-sites.js';
import { COLORS, FONT } from './config.js';

const CARD = { x: 152, y: 112, w: 640, h: 470 };
const TONES = { data: COLORS.data, fuel: COLORS.fuel, hull: COLORS.hull, warn: COLORS.red, reveal: COLORS.violet };

/** The box of upgrade choice `i` on an anomaly's card (for clicks). */
export function choiceRect(i) {
  return { x: CARD.x + 300, y: CARD.y + 262 + i * 62, w: 316, h: 54 };
}

function drawSubject(ctx, body, x, y, time, decoded) {
  const r = body.kind === 'signal' ? 70 : body.kind === 'moon' ? 74 : 108;
  // A soft warm bloom behind the subject, crossed by fine slow-turning rays.
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  const halo = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, 240);
  halo.addColorStop(0, 'rgba(255, 196, 120, 0.26)');
  halo.addColorStop(0.45, 'rgba(255, 170, 90, 0.08)');
  halo.addColorStop(1, 'rgba(255, 170, 90, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-240, -240, 480, 480);
  ctx.rotate(time * 0.06);
  for (let i = 0; i < 24; i += 1) {
    ctx.rotate(Math.PI / 12);
    const len = 150 + ((i * 53) % 90);
    const g = ctx.createLinearGradient(r * 0.8, 0, len + r * 0.4, 0);
    g.addColorStop(0, `rgba(255, 210, 150, ${i % 3 === 0 ? 0.16 : 0.07})`);
    g.addColorStop(1, 'rgba(255, 210, 150, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(r * 0.8, -1.6);
    ctx.lineTo(len + r * 0.4, -0.3);
    ctx.lineTo(len + r * 0.4, 0.3);
    ctx.lineTo(r * 0.8, 1.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  if (body.kind === 'planet' || body.kind === 'moon') drawPlanet(ctx, body, x, y, r, -2.4);
  else if (body.kind === 'relic') drawRelic(ctx, x, y, 70, time, true);
  else if (body.kind === 'anomaly') drawAnomaly(ctx, x, y, 80, time);
  else if (body.kind === 'wreck') drawWreck(ctx, x, y, 75, time);
  else if (body.kind === 'signal') drawSignalSource(ctx, x, y, r, time, decoded);
}

/**
 * Draw `card` (from applyDiscovery); `age` is seconds since it opened. Everything is dimmed but
 * the `keep` box (the survey log, where the find has just been written).
 */
export function drawDiscoveryCard(ctx, card, time, age, decoded, keep = { x: 944, y: 0, w: 336, h: 720 }) {
  const open = Math.min(1, age / 0.28);
  const ease = 1 - Math.pow(1 - open, 3);
  const { x, y, w, h } = CARD;
  ctx.save();
  ctx.fillStyle = `rgba(0, 0, 0, ${0.45 * ease})`;
  ctx.beginPath();
  ctx.rect(0, 0, 1280, 720);
  ctx.rect(keep.x, keep.y, keep.w, keep.h);
  ctx.fill('evenodd');
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(0.85 + 0.15 * ease, 0.85 + 0.15 * ease);
  ctx.translate(-(x + w / 2), -(y + h / 2));
  ctx.globalAlpha = ease;

  // The card: deep glass with rounded corners, a soft drop shadow, a hairline frame and an amber
  // accent along its head that fades toward the right.
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  const body = ctx.createLinearGradient(0, y, 0, y + h);
  body.addColorStop(0, 'rgba(14, 22, 38, 0.97)');
  body.addColorStop(1, 'rgba(6, 10, 20, 0.97)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 196, 120, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const accent = ctx.createLinearGradient(x, 0, x + w, 0);
  accent.addColorStop(0, COLORS.amber);
  accent.addColorStop(0.7, 'rgba(255, 179, 71, 0.35)');
  accent.addColorStop(1, 'rgba(255, 179, 71, 0)');
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x, y, w, 3, [10, 10, 0, 0]);
  ctx.fill();
  const head = ctx.createLinearGradient(0, y, 0, y + 40);
  head.addColorStop(0, 'rgba(255, 179, 71, 0.14)');
  head.addColorStop(1, 'rgba(255, 179, 71, 0)');
  ctx.fillStyle = head;
  ctx.fillRect(x + 1, y + 3, w - 2, 38);
  // Registration corners, as on every plate.
  ctx.strokeStyle = 'rgba(255, 196, 120, 0.9)';
  ctx.lineWidth = 2;
  for (const [cx, cy, dx, dy] of [[x + 6, y + h - 6, 1, -1], [x + w - 6, y + h - 6, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 14, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * 14);
    ctx.stroke();
  }
  // Kicker: a pulsing dot and the event in spaced caps; the system on a chip to the right.
  ctx.fillStyle = COLORS.amber;
  ctx.globalAlpha = ease * (0.55 + 0.45 * Math.sin(time * 5));
  ctx.beginPath();
  ctx.arc(x + 22, y + 23, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = ease;
  ctx.font = `800 15px ${FONT.ui}`;
  ctx.textAlign = 'left';
  ctx.letterSpacing = '2.5px';
  ctx.fillText(card.body.kind === 'signal' ? 'SIGNAL SOURCE FOUND' : 'NEW DISCOVERY · SCAN COMPLETE', x + 36, y + 28);
  ctx.letterSpacing = '0px';
  ctx.font = `700 13px ${FONT.mono}`;
  const sys = card.systemName.toUpperCase();
  const sw = ctx.measureText(sys).width + 20;
  ctx.fillStyle = 'rgba(255, 179, 71, 0.12)';
  ctx.beginPath();
  ctx.roundRect(x + w - 18 - sw, y + 12, sw, 22, 11);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 179, 71, 0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COLORS.amber;
  ctx.textAlign = 'center';
  ctx.fillText(sys, x + w - 18 - sw / 2, y + 28);
  ctx.fillStyle = 'rgba(255, 196, 120, 0.18)';
  ctx.fillRect(x + 14, y + 42, w - 28, 1);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 43, 284, h - 45, [0, 0, 0, 9]);
  ctx.clip();
  const bg = ctx.createRadialGradient(x + 145, y + 250, 10, x + 145, y + 250, 220);
  bg.addColorStop(0, 'rgba(40, 60, 100, 0.6)');
  bg.addColorStop(1, 'rgba(6, 12, 24, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y + 40, 288, h - 40);
  drawSubject(ctx, card.body, x + 145, y + 250, time, decoded);
  ctx.restore();
  // A hairline between the portrait and the text.
  const divide = ctx.createLinearGradient(0, y + 60, 0, y + h - 30);
  divide.addColorStop(0, 'rgba(120, 190, 230, 0)');
  divide.addColorStop(0.5, 'rgba(120, 190, 230, 0.3)');
  divide.addColorStop(1, 'rgba(120, 190, 230, 0)');
  ctx.fillStyle = divide;
  ctx.fillRect(x + 287, y + 60, 1, h - 90);

  const tx = x + 300;
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.text;
  ctx.font = `800 34px ${FONT.ui}`;
  ctx.fillText(card.title.toUpperCase(), tx, y + 86);
  ctx.fillStyle = COLORS.cyan;
  ctx.font = `700 19px ${FONT.ui}`;
  ctx.fillText(card.label, tx, y + 114);
  ctx.font = `600 16px ${FONT.ui}`;
  ctx.fillStyle = '#b8c8d8';
  card.traits.forEach((trait, i) => ctx.fillText(`· ${trait}`, tx, y + 146 + i * 24));

  let ry = y + 232;
  ctx.strokeStyle = 'rgba(255, 179, 71, 0.35)';
  ctx.beginPath();
  ctx.moveTo(tx, ry - 16);
  ctx.lineTo(x + w - 20, ry - 16);
  ctx.stroke();
  if (card.choices) {
    ctx.fillStyle = COLORS.violet;
    ctx.font = `700 18px ${FONT.ui}`;
    ctx.fillText(`+${card.value} DATA · CHOOSE ONE UPGRADE`, tx, ry + 6);
    card.choices.forEach((choice, i) => {
      const r = choiceRect(i);
      const chosen = card.chosen === i;
      ctx.fillStyle = chosen ? 'rgba(196, 139, 255, 0.35)' : 'rgba(196, 139, 255, 0.1)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = COLORS.violet;
      ctx.lineWidth = chosen ? 3 : 1.5;
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      ctx.fillStyle = COLORS.text;
      ctx.font = `700 17px ${FONT.ui}`;
      ctx.fillText(`[${i + 1}] ${choice.name}`, r.x + 12, r.y + 23);
      ctx.fillStyle = COLORS.dim;
      ctx.font = `600 14px ${FONT.ui}`;
      ctx.fillText(choice.detail, r.x + 12, r.y + 43);
    });
  } else {
    for (const reward of card.rewards) {
      ctx.fillStyle = TONES[reward.tone] ?? COLORS.text;
      ctx.font = reward.tone === 'data' ? `800 32px ${FONT.ui}` : `700 18px ${FONT.ui}`;
      const lines = wrap(ctx, reward.text, x + w - 20 - tx);
      for (const line of lines) {
        ctx.fillText(line, tx, ry + (reward.tone === 'data' ? 8 : 0));
        ry += reward.tone === 'data' ? 34 : 26;
      }
      if (reward.tone === 'data') {
        // Why it is worth that much: the depth bonus is the reason to fly further out.
        ctx.font = `600 15px ${FONT.ui}`;
        ctx.fillStyle = COLORS.dim;
        ctx.fillText(`${card.base} BASE x${card.multiplier} DEPTH BONUS`, tx, ry + 2);
        ry += 32;
      }
    }
    // The scan's four readings, settled.
    const gy = y + h - 104;
    ctx.strokeStyle = 'rgba(79, 227, 255, 0.3)';
    ctx.beginPath();
    ctx.moveTo(tx, gy - 18);
    ctx.lineTo(x + w - 20, gy - 18);
    ctx.stroke();
    card.readings.forEach((reading, i) => {
      const cx = tx + (i % 2) * 165;
      const cy = gy + Math.floor(i / 2) * 40;
      // Each reading on a faint cell with a cyan tick at its left edge.
      ctx.fillStyle = 'rgba(79, 227, 255, 0.05)';
      ctx.fillRect(cx - 8, cy - 13, 156, 37);
      ctx.fillStyle = 'rgba(79, 227, 255, 0.6)';
      ctx.fillRect(cx - 8, cy - 13, 2, 37);
      ctx.font = `600 12px ${FONT.ui}`;
      ctx.fillStyle = COLORS.dim;
      ctx.fillText(reading.name, cx, cy);
      ctx.font = `700 16px ${FONT.mono}`;
      ctx.fillStyle = COLORS.cyan;
      ctx.fillText(reading.value, cx, cy + 19);
    });
  }
  ctx.textAlign = 'right';
  ctx.font = `700 16px ${FONT.ui}`;
  ctx.fillStyle = card.choices && card.chosen === undefined ? COLORS.violet : COLORS.amber;
  ctx.fillText(card.choices && card.chosen === undefined ? 'PRESS 1, 2 OR 3' : '[SPACE] CONTINUE', x + w - 18, y + h - 16);
  ctx.restore();
}

function wrap(ctx, text, width) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
