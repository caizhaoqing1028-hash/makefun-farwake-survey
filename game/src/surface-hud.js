// Instruments on the surface: the ship's figures and the survey log stay up, the header names the
// world, the rover panel shows battery and samples, a surface map shows every site, the hazard
// zones, the lander and the rover, and the prompt bar says what the keys do here.
import { SITE_KINDS } from './surface-gen.js';
import { atLander, siteInReach } from './rover.js';
import { drawContractsPanel, drawDamageVignette, drawResourcePanel, drawSurveyLog, drawToasts, panel } from './hud.js';
import { drawRoverBody, renderTerrain } from './draw-surface.js';
import { adviseSurfaceMoves } from './advisor.js';
import { weatherAt } from './weather.js';
import { COLORS, FONT, PLANET_TYPES, VIEW } from './config.js';
import { hintBar, movesPlate, ruler, spacedText } from './ui-kit.js';
import { LOG_BOX, MAP_BOX as CORNER_BOX, drawNextStrip, drawTopBar } from './hud-bar.js';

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
  spacedText(ctx, `SURFACE OF ${surface.body.name.toUpperCase()}`, 642, 44, 3);
  ctx.font = `600 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  const left = surface.sites.filter((s) => !s.sampled).length;
  ctx.fillText(`${label} · ${system.name.toUpperCase()} SYSTEM · ${surface.sites.length - left}/${surface.sites.length} SITES SAMPLED`, 642, 68);
  ctx.font = `700 15px ${FONT.ui}`;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(`ROVER SURVEY · DATA x${system.multiplier} PER SAMPLE`, 642, 90);
  ruler(ctx, 642 - 210, 102, 420, 'rgba(120, 190, 230, 0.35)', 10);
}

function drawRoverPanel(ctx, game, time) {
  const { rover, surface } = game;
  const { x, y, w, h } = ROVER_BOX;
  panel(ctx, x, y, w, h, 'ROVER', '03');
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

function drawSurfaceMap(ctx, game, time, box = MAP_BOX) {
  const { surface, rover } = game;
  const { x, y, w, h } = box;
  panel(ctx, x, y, w, h, 'SURFACE MAP', '05');
  // The map keeps its shape inside the plate, under the plate's title.
  const room = h - 52;
  const mw = Math.min(w - 24, (room * surface.width) / surface.height);
  const mh = (mw * surface.height) / surface.width;
  const mx = x + (w - mw) / 2;
  const my = y + 42 + (room - mh) / 2;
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
    hintBar(ctx, line.text, 642, VIEW.height - 30 - (all.length - 1 - i) * 40, line.color);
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
  drawContractsPanel(ctx, game);
  movesPlate(ctx, 'ROVER COMPUTER · NEXT MOVE', adviseSurfaceMoves(game));
  drawToasts(ctx, game);
  drawSurfacePrompt(ctx, game, time);
}

/** The rover's figures in one plate: speed, battery, samples, the ground under it. */
function drawRoverStrip(ctx, game, time, x, y, w, h) {
  const { rover, surface } = game;
  panel(ctx, x, y, w, h, 'ROVER', '03');
  const frac = rover.battery / rover.maxBattery;
  const low = frac < 0.25;
  ctx.textAlign = 'right';
  ctx.font = `600 12px ${FONT.ui}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`MULE-6 · ${Math.round(Math.abs(rover.speed) / 10)} km/h`, x + w - 12, y + 25);
  ctx.textAlign = 'left';
  ctx.font = `800 13px ${FONT.ui}`;
  ctx.fillStyle = COLORS.green;
  ctx.fillText('BATTERY', x + 12, y + 56);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x + 82, y + 47, 92, 10);
  ctx.fillStyle = low && Math.sin(time * 8) > 0 ? COLORS.red : COLORS.green;
  ctx.fillRect(x + 82, y + 47, 92 * frac, 10);
  ctx.textAlign = 'right';
  ctx.font = `700 15px ${FONT.mono}`;
  ctx.fillStyle = low ? COLORS.red : COLORS.text;
  ctx.fillText(`${Math.round(frac * 100)}%`, x + 214, y + 57);
  const done = surface.sites.filter((s) => s.sampled).length;
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(`${done}/${surface.sites.length}`, x + w - 12, y + 57);
  ctx.font = `600 12px ${FONT.ui}`;
  ctx.textAlign = 'left';
  const weather = weatherAt(surface, surface.clock ?? 0);
  if (rover.hazard) {
    ctx.fillStyle = COLORS.red;
    ctx.fillText(`IN ${rover.hazard.label}: HULL WEARS`, x + 12, y + 78);
  } else if (weather.active) {
    ctx.fillStyle = COLORS.amber;
    ctx.fillText(`${weather.name} · SLOWED · ${Math.ceil(weather.left)} S LEFT`, x + 12, y + 78);
  } else if (weather.warn) {
    ctx.fillStyle = COLORS.amber;
    ctx.fillText(`${weather.name} IN ${Math.ceil(weather.eta)} S · FIND COVER OR DRILL`, x + 12, y + 78);
  } else {
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(`WIND ${Math.round(weather.level * 100)}% · TERRAIN NOMINAL`, x + 12, y + 78);
  }
  // The weather gauge: a thin bar along the strip's foot, amber when a storm is due or blowing.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fillRect(x + 12, y + h - 6, w - 24, 2);
  ctx.fillStyle = weather.active || weather.warn ? COLORS.amber : COLORS.cyan;
  ctx.fillRect(x + 12, y + h - 6, (w - 24) * weather.level, 2);
}

/**
 * The storm warning over the rover's cab: a pulsing amber sign with "!" and a line under it, from the
 * moment a storm is called until it has passed. `at` is the rover's screen point.
 */
export function drawWeatherWarning(ctx, game, at, time) {
  const weather = weatherAt(game.surface, game.surface.clock ?? 0);
  if (!at || !at.visible || (!weather.warn && !weather.active)) return;
  const x = at.x;
  const y = at.y - 62 + Math.sin(time * 4) * 3;
  const blowing = weather.active;
  const pulse = 0.65 + 0.35 * Math.sin(time * (blowing ? 9 : 6));
  ctx.save();
  // A soft ring going out from the sign.
  const ring = (time * 1.4) % 1;
  ctx.strokeStyle = `rgba(255, 176, 58, ${0.5 * (1 - ring)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y - 4, 16 + ring * 26, 0, Math.PI * 2);
  ctx.stroke();
  // The sign: a rounded amber triangle with a dark "!".
  ctx.shadowColor = 'rgba(255, 160, 40, 0.8)';
  ctx.shadowBlur = 14 * pulse;
  ctx.fillStyle = blowing ? `rgba(255, 92, 60, ${0.85 + 0.15 * pulse})` : `rgba(255, 176, 58, ${0.85 + 0.15 * pulse})`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 6;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  ctx.moveTo(x, y - 22);
  ctx.lineTo(x + 18, y + 9);
  ctx.lineTo(x - 18, y + 9);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#16110a';
  ctx.textAlign = 'center';
  ctx.font = `900 23px ${FONT.ui}`;
  ctx.fillText('!', x, y + 7);
  // What it is and when.
  const text = blowing ? `${weather.name} · ${Math.ceil(weather.left)} S` : `${weather.name} IN ${Math.ceil(weather.eta)} S`;
  ctx.font = `800 12px ${FONT.ui}`;
  const tw = ctx.measureText(text).width + 16;
  ctx.fillStyle = 'rgba(12, 14, 20, 0.72)';
  ctx.beginPath();
  ctx.roundRect(x - tw / 2, y + 16, tw, 18, 9);
  ctx.fill();
  ctx.fillStyle = blowing ? '#ff8a66' : COLORS.amber;
  ctx.fillText(text, x, y + 29);
  ctx.restore();
}

/** The instruments over the 3D ground: the pilot view's bar and strip, the log, the rover, the map. */
export function drawGroundHud(ctx, game, time, logGlow) {
  const { surface, system } = game;
  drawDamageVignette(ctx, game);
  const label = PLANET_TYPES[surface.type]?.label ?? 'WORLD';
  const done = surface.sites.filter((s) => s.sampled).length;
  drawTopBar(ctx, game, time, `SURFACE OF ${surface.body.name.toUpperCase()}`, `${label} · ${done}/${surface.sites.length} SITES · DATA x${system.multiplier} PER SAMPLE`);
  drawNextStrip(ctx, adviseSurfaceMoves(game), 'ROVER COMPUTER · NEXT MOVE');
  drawSurveyLog(ctx, game, logGlow, LOG_BOX);
  drawRoverStrip(ctx, game, time, CORNER_BOX.x, CORNER_BOX.y - 98, CORNER_BOX.w, 90);
  drawSurfaceMap(ctx, game, time, CORNER_BOX);
  drawToasts(ctx, game);
  drawSurfacePrompt(ctx, game, time);
}
