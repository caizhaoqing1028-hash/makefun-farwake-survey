// Instruments on the surface: the ship's figures and the survey log stay up, the header names the
// world, the rover panel shows battery and samples, a surface map shows every site, the hazard
// zones, the lander and the rover, and the prompt bar says what the keys do here.
import { COLORS, FONT, PLANET_TYPES, VIEW } from './config.js';
import { SITE_KINDS } from './surface-gen.js';
import { atLander, siteInReach } from './rover.js';
import { drawDamageVignette, drawResourcePanel, drawSurveyLog, drawToasts, panel } from './hud.js';
import { drawRoverBody, renderTerrain } from './draw-surface.js';

const ROVER_BOX = { x: 14, y: 520, w: 318, h: 186 };
const MAP_BOX = { x: 952, y: 456, w: 314, h: 250 };

function drawSurfaceHeader(ctx, game) {
  const { surface, system } = game;
  const label = PLANET_TYPES[surface.type]?.label ?? 'WORLD';
  const plate = ctx.createLinearGradient(0, 8, 0, 104);
  plate.addColorStop(0, 'rgba(4, 8, 16, 0.78)');
  plate.addColorStop(1, 'rgba(4, 8, 16, 0)');
  ctx.fillStyle = plate;
  ctx.fillRect(342, 6, 600, 100);
  ctx.textAlign = 'center';
  ctx.font = `700 30px ${FONT.ui}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`SURFACE OF ${surface.body.name.toUpperCase()}`, 642, 44);
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  const left = surface.sites.filter((s) => !s.sampled).length;
  ctx.fillText(`${label} · ${system.name.toUpperCase()} SYSTEM · ${surface.sites.length - left}/${surface.sites.length} SITES SAMPLED`, 642, 68);
  ctx.font = `700 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(`ROVER SURVEY · DATA x${system.multiplier} PER SAMPLE`, 642, 90);
}

function drawRoverPanel(ctx, game, time) {
  const { rover, surface } = game;
  const { x, y, w, h } = ROVER_BOX;
  panel(ctx, x, y, w, h, 'ROVER');
  ctx.textAlign = 'right';
  ctx.font = `600 13px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`MULE-6 · ${Math.round(Math.abs(rover.speed) / 10)} km/h`, x + w - 14, y + 27);
  drawRoverBody(ctx, x + 62, y + 98, -0.5, 1.9, time, false);
  const frac = rover.battery / rover.maxBattery;
  const low = frac < 0.25;
  ctx.textAlign = 'left';
  ctx.font = `700 19px ${FONT.ui}`;
  ctx.fillStyle = COLORS.green;
  ctx.fillText('BATTERY', x + 128, y + 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x + 128, y + 74, 170, 14);
  ctx.fillStyle = low && Math.sin(time * 8) > 0 ? COLORS.red : COLORS.green;
  ctx.fillRect(x + 128, y + 74, 170 * frac, 14);
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT.mono}`;
  ctx.fillStyle = low ? COLORS.red : COLORS.text;
  ctx.fillText(`${Math.round(frac * 100)}%`, x + w - 14, y + 64);
  const done = surface.sites.filter((s) => s.sampled).length;
  ctx.textAlign = 'left';
  ctx.font = `700 19px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText('SAMPLES', x + 128, y + 122);
  ctx.textAlign = 'right';
  ctx.font = `700 22px ${FONT.mono}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(`${done}/${surface.sites.length}`, x + w - 14, y + 122);
  ctx.textAlign = 'left';
  ctx.font = `600 14px ${FONT.ui}`;
  ctx.fillStyle = rover.hazard ? COLORS.red : COLORS.dim;
  ctx.fillText(rover.hazard ? `IN ${rover.hazard.label}: HULL WEARS` : 'TERRAIN NOMINAL', x + 128, y + 154);
}

function drawSurfaceMap(ctx, game, time) {
  const { surface, rover } = game;
  const { x, y, w, h } = MAP_BOX;
  panel(ctx, x, y, w, h, 'SURFACE MAP');
  const mw = w - 24;
  const mh = (mw * surface.height) / surface.width;
  const mx = x + 12;
  const my = y + 42 + (h - 52 - mh) / 2;
  ctx.drawImage(renderTerrain(surface), mx, my, mw, mh);
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.strokeRect(mx + 0.5, my + 0.5, mw - 1, mh - 1);
  const k = mw / surface.width;
  for (const hz of surface.hazards) {
    ctx.strokeStyle = hz.kind === 'lava' ? 'rgba(255, 120, 40, 0.9)' : 'rgba(255, 90, 90, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mx + hz.x * k, my + hz.y * k, hz.r * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const site of surface.sites) {
    ctx.fillStyle = site.sampled ? COLORS.cyan : SITE_KINDS[site.kind].color;
    ctx.beginPath();
    ctx.arc(mx + site.x * k, my + site.y * k, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = COLORS.amber;
  ctx.fillRect(mx + surface.lander.x * k - 4, my + surface.lander.y * k - 4, 8, 8);
  ctx.save();
  ctx.translate(mx + rover.x * k, my + rover.y * k);
  ctx.rotate(rover.angle);
  ctx.fillStyle = COLORS.green;
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-5, -5);
  ctx.lineTo(-5, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = `rgba(109, 255, 158, ${0.5 + 0.5 * Math.sin(time * 5)})`;
  ctx.beginPath();
  ctx.arc(mx + rover.x * k, my + rover.y * k, 9, 0, Math.PI * 2);
  ctx.stroke();
}

function drawSurfacePrompt(ctx, game, time) {
  const { surface, rover } = game;
  const lines = [];
  const site = siteInReach(surface, rover);
  if (rover.battery <= 0) lines.push({ text: 'BATTERY FLAT · [R] WINCH BACK TO THE LANDER (1 DAY)', color: COLORS.red });
  if (site && !rover.sampling) lines.push({ text: `HOLD [SPACE] TO DRILL ${SITE_KINDS[site.kind].label}`, color: COLORS.cyan });
  if (atLander(surface, rover)) lines.push({ text: `[E] LIFT OFF TO ORBIT (${game.ship.fuel >= 5 ? '5 FUEL' : 'NO FUEL: [R] CALL A TOW'})`, color: COLORS.amber });
  if (lines.length === 0) lines.push({ text: '[W] DRIVE · [S] REVERSE · [A][D] STEER · PARK AT A SITE', color: COLORS.text });
  if (rover.hazard && Math.sin(time * 10) > -0.3) lines.unshift({ text: `WARNING: ${rover.hazard.label} · HULL ${Math.round((game.ship.hull / game.ship.maxHull) * 100)}%`, color: COLORS.red });
  lines.slice(0, 2).forEach((line, i, all) => {
    const y = VIEW.height - 30 - (all.length - 1 - i) * 38;
    ctx.font = `700 17px ${FONT.ui}`;
    const w = ctx.measureText(line.text).width + 32;
    const cx = 642;
    ctx.fillStyle = 'rgba(4, 10, 20, 0.85)';
    ctx.fillRect(cx - w / 2, y - 21, w, 31);
    ctx.strokeStyle = 'rgba(127, 151, 173, 0.6)';
    ctx.strokeRect(cx - w / 2 + 0.5, y - 20.5, w - 1, 30);
    ctx.fillStyle = line.color;
    ctx.textAlign = 'center';
    ctx.fillText(line.text, cx, y);
  });
}

/** Every instrument for the surface view. */
export function drawSurfaceHud(ctx, game, time, logGlow) {
  drawDamageVignette(ctx, game);
  drawSurfaceHeader(ctx, game);
  drawResourcePanel(ctx, game, time);
  drawSurveyLog(ctx, game, logGlow);
  drawSurfaceMap(ctx, game, time);
  drawRoverPanel(ctx, game, time);
  drawToasts(ctx, game);
  drawSurfacePrompt(ctx, game, time);
}
