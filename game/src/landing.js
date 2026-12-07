// Going down and coming back up: which worlds the lander can reach from orbit, the descent (fuel
// and half a day), one step of the surface expedition (driving, hazards, sampling, the clock),
// the climb back to orbit, and the winch that drags a flat-battery rover home.
import { bodyPositionAt } from './system-gen.js';
import { LANDABLE, SITE_KINDS, generateSurface, surfaceHazardAt } from './surface-gen.js';
import { atLander, createRover, siteInReach, stepRover, updateSampling } from './rover.js';
import { surfaceDistance } from './scanner.js';
import { addSurveyData, advanceTime, checkExpeditionEnd, currentDay } from './expedition.js';
import { reportContractEvent } from './contracts.js';
import { addFuel, damageHull, repairHull } from './ship.js';
import { logDiscovery, logEvent } from './survey-log.js';
import { EXPEDITION } from './config.js';
import { weatherAt, weatherDrag } from './weather.js';

export const LANDING = { range: 170, maxSpeed: 110, descentFuel: 6, ascentFuel: 5, descentDays: 0.5, winchDays: 1 };

/** Can this world be landed on at all? */
export function isLandable(body) {
  return (body.kind === 'planet' || body.kind === 'moon') && LANDABLE.has(body.type);
}

function bodyVelocity(system, body) {
  const a = bodyPositionAt(system, body, system.time);
  const b = bodyPositionAt(system, body, system.time + 0.05);
  return { vx: (b.x - a.x) / 0.05, vy: (b.y - a.y) / 0.05 };
}

/** Sites still waiting on a world's surface (all of them before the first landing). */
export function openSites(body) {
  if (!body.surface) return null;
  return body.surface.sites.filter((s) => !s.sampled).length;
}

/** The world the lander could go down to now: { body, ready, why } or null. */
export function findLandingTarget(game) {
  const { ship, system } = game;
  let best = null;
  let bestD = Infinity;
  for (const body of system.bodies) {
    if (!isLandable(body)) continue;
    const d = surfaceDistance(ship, body);
    // Only worlds a scan has shown ground on are offered.
    if (!body.scanned || d > LANDING.range + 120 || d >= bestD) continue;
    if (openSites(body) === 0) continue;
    const v = bodyVelocity(system, body);
    const rel = Math.hypot(ship.vx - v.vx, ship.vy - v.vy);
    let why = '';
    if (d > LANDING.range) why = 'CLOSER TO LAND';
    else if (rel > LANDING.maxSpeed) why = 'TOO FAST TO LAND: BRAKE [S]';
    else if (ship.fuel < LANDING.descentFuel) why = `NEEDS ${LANDING.descentFuel} FUEL`;
    best = { body, ready: why === '', why };
    bestD = d;
  }
  return best;
}

/** Take the lander down to `body`: the surface is built on the first visit and kept after. */
export function landOn(game, body) {
  if (!body.surface) body.surface = generateSurface(game.system, body);
  game.ship.fuel = Math.max(0, game.ship.fuel - LANDING.descentFuel);
  advanceTime(game.expedition, LANDING.descentDays);
  game.surface = body.surface;
  game.rover = createRover(body.surface.lander);
  game.surfaceFx = [];
  logEvent(game.log, currentDay(game.expedition), `Landed on ${body.name}`, `${openSites(body)} sites to sample`, 'jump');
  game.sfx.push('land');
}

/** Back to orbit from the lander pad: the ship comes up beside the world, moving with it. */
export function liftOff(game) {
  const surface = game.surface;
  const body = surface.body;
  const ship = game.ship;
  ship.fuel = Math.max(0, ship.fuel - LANDING.ascentFuel);
  const a = Math.atan2(-body.y, -body.x) + 1.2;
  ship.x = body.x + Math.cos(a) * (body.radius + 90);
  ship.y = body.y + Math.sin(a) * (body.radius + 90);
  const v = bodyVelocity(game.system, body);
  ship.vx = v.vx + Math.cos(a) * 25;
  ship.vy = v.vy + Math.sin(a) * 25;
  ship.angle = a;
  game.trail = [];
  const left = openSites(body);
  logEvent(game.log, currentDay(game.expedition), `Lifted off ${body.name}`, left ? `${left} sites left` : 'every site sampled', 'jump');
  game.surface = null;
  game.rover = null;
  game.sfx.push('jump');
}

/** A flat battery: the lander's winch hauls the rover back, at the cost of a day. */
export function winchRover(game) {
  const { rover, surface } = game;
  rover.x = surface.lander.x + 70;
  rover.y = surface.lander.y + 26;
  rover.speed = 0;
  rover.battery = rover.maxBattery * 0.35;
  advanceTime(game.expedition, LANDING.winchDays);
  logEvent(game.log, currentDay(game.expedition), 'Rover winched to the lander', 'battery flat, 1 day lost', 'warn');
}

function spawnDust(game, rover, rng) {
  const fx = game.surfaceFx;
  if (Math.abs(rover.speed) < 30) return;
  const back = rover.angle + Math.PI;
  for (const side of [-1, 1]) {
    fx.push({
      x: rover.x + Math.cos(back) * 14 - Math.sin(back) * side * 9,
      y: rover.y + Math.sin(back) * 14 + Math.cos(back) * side * 9,
      vx: Math.cos(back + rng.range(-0.5, 0.5)) * rng.range(20, 60),
      vy: Math.sin(back + rng.range(-0.5, 0.5)) * rng.range(20, 60),
      life: rng.range(0.5, 1.1),
      max: 1.1,
      size: rng.range(4, 9),
    });
  }
  if (fx.length > 300) fx.splice(0, fx.length - 300);
}

/** Record a finished sample: its data (and fuel or hull), a log line, a burst. Returns the find. */
function collectSample(game, site) {
  const { ship, expedition, surface } = game;
  const info = SITE_KINDS[site.kind];
  site.sampled = true;
  const value = Math.round(info.data * game.system.multiplier);
  addSurveyData(expedition, value);
  const rewards = [{ text: `+${value} SURVEY DATA`, tone: 'data' }];
  if (info.fuel) {
    const got = Math.round(addFuel(ship, info.fuel));
    rewards.push({ text: got > 0 ? `+${got} FUEL FROM ICE` : 'ICE LOGGED · TANKS FULL', tone: 'fuel' });
  }
  if (info.hull) rewards.push({ text: `+${Math.round(repairHull(ship, info.hull))} HULL FROM PARTS`, tone: 'hull' });
  if (rewards.length === 1) rewards.push({ text: `${info.label} ON ${surface.body.name.toUpperCase()}`, tone: site.kind === 'ruin' ? 'reveal' : 'data' });
  const find = { body: { kind: 'site', type: site.kind }, title: site.name, label: info.label, value, rewards, systemName: surface.body.name };
  logDiscovery(game.log, find, currentDay(expedition));
  for (let i = 0; i < 40; i += 1) {
    const a = game.rng.range(0, Math.PI * 2);
    const s = game.rng.range(40, 160);
    game.surfaceFx.push({ x: site.x, y: site.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: game.rng.range(0.5, 1.2), max: 1.2, size: game.rng.range(2, 5), spark: info.color });
  }
  game.sfx.push('discovery');
  reportContractEvent(game, { type: 'sample', kind: site.kind });
  return find;
}

/**
 * One fixed step on the surface. `controls` is the flight controls ({ turn, thrust, brake, scan }).
 * Returns the sample collected this step (a log-style find) or null.
 */
export function updateSurface(game, controls, dt) {
  const { surface, rover, ship, expedition } = game;
  game.time += dt;
  const hazard = surfaceHazardAt(surface, rover.x, rover.y);
  rover.hazard = hazard;
  // The weather on this world's own clock: called ahead, and felt while it blows.
  surface.clock = (surface.clock ?? 0) + dt;
  const weather = weatherAt(surface, surface.clock);
  const phase = weather.active ? 'storm' : weather.warn ? 'warn' : 'calm';
  if (phase !== (rover.weatherPhase ?? 'calm')) {
    if (phase === 'warn') {
      game.toasts.unshift({ text: `${weather.name} INBOUND · ${Math.ceil(weather.eta)} S`, tone: 'warn', life: 3.2 });
      game.sfx.push('alarm');
    } else if (phase === 'storm') game.toasts.unshift({ text: `${weather.name} · ROVER SLOWED, BATTERY DRAINS FASTER`, tone: 'warn', life: 3.2 });
    else if (rover.weatherPhase === 'storm') game.toasts.unshift({ text: `${weather.name} PASSED`, tone: 'info', life: 3.2 });
    if (game.toasts.length > 3) game.toasts.length = 3;
    rover.weatherPhase = phase;
  }
  if (stepRover(surface, rover, controls, hazard, dt, weatherDrag(weather))) {
    damageHull(ship, 2);
    game.sfx.push('impact');
  }
  if (hazard) damageHull(ship, hazard.dps * dt);
  ship.damageFlash = Math.max(0, ship.damageFlash - dt * 1.5);
  spawnDust(game, rover, game.rng);
  for (const p of game.surfaceFx) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96;
    p.vy *= 0.96;
  }
  game.surfaceFx = game.surfaceFx.filter((p) => p.life > 0);
  advanceTime(expedition, dt / EXPEDITION.secondsPerDay);
  for (const t of game.toasts) t.life -= dt;
  game.toasts = game.toasts.filter((t) => t.life > 0);

  const site = siteInReach(surface, rover);
  let find = null;
  if (updateSampling(rover, site, controls.scan, dt)) find = collectSample(game, site);
  if (rover.sampling && game.rng.chance(0.4)) game.surfaceFx.push({ x: rover.x + game.rng.range(-8, 8), y: rover.y + game.rng.range(-8, 8), vx: game.rng.range(-30, 30), vy: game.rng.range(-30, 30), life: 0.5, max: 0.5, size: 2.5, spark: SITE_KINDS[site.kind].color });
  checkExpeditionEnd(expedition, ship);
  return find;
}

export { atLander };
