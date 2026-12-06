// The expedition as one object and the rules that move it: entering a system, a flight step
// (burns, gravity, hazards, scanning, the clock), the context key E (dock and upload, harvest
// ice, skim a gas giant, salvage a wreck), jumping down a lane and the discovery card.
import { stepFlight } from './flight-physics.js';
import { adviseNextMoves } from './advisor.js';
import { findLandingTarget, isLandable } from './landing.js';
import { discoveryValue } from './discoveries.js';
import { generateCluster, knownLanesFrom, otherEnd } from './cluster-gen.js';
import { bodyPositionAt, generateSystem, updateBodyPositions } from './system-gen.js';
import { createScanner, surfaceDistance, updateScanner } from './scanner.js';
import { addSurveyData, advanceTime, checkExpeditionEnd, createExpedition, currentDay, recordRoute, uploadSurveyData } from './expedition.js';
import { generateSurface } from './surface-gen.js';
import { drawContracts, reportContractEvent } from './contracts.js';
import { ACTIONS, EXPEDITION } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { addFuel, createShip, installUpgrade, jumpFuelCost, repairHull, damageHull } from './ship.js';
import { createSurveyLog, logDiscovery, logEvent, markUploaded } from './survey-log.js';
import { createParticles, spawnBrakePuff, spawnBurst, spawnExhaust, updateParticles } from './particles.js';

export const WARP_SECONDS = 1.7;

/** A fresh expedition at Wake Station. */
export function createGame(seed) {
  const cluster = generateCluster(seed);
  const game = {
    seed,
    rng: createRng(hashSeed(seed, 'play')),
    cluster,
    systems: {},
    system: null,
    ship: createShip(),
    scanner: createScanner(),
    log: createSurveyLog(),
    expedition: createExpedition(),
    particles: createParticles(),
    trail: [],
    trailTimer: 0,
    toasts: [],
    sfx: [],
    card: null,
    warp: null,
    shake: 0,
    time: 0,
    pendingStarmapPing: -1,
    starmapPing: -1,
    selectedSystemId: -1,
    action: null,
    landing: null,
    surface: null,
    rover: null,
    surfaceFx: [],
    skimming: false,
    tutorial: { thrusted: false, scanned: false, mapped: false },
    contracts: drawContracts(seed),
  };
  enterSystem(game, cluster.homeId);
  logEvent(game.log, 1, 'Departed Wake Station', 'Find the source of the signal', 'event');
  return game;
}

/** The system with `id`, generated on the first visit and kept (with what was scanned) after. */
export function getSystem(game, id) {
  if (!game.systems[id]) game.systems[id] = generateSystem(game.cluster, game.cluster.systems[id]);
  return game.systems[id];
}

/** Arrive in system `id`: place the ship at its arrival point drifting inward. */
export function enterSystem(game, id) {
  const system = getSystem(game, id);
  const info = game.cluster.systems[id];
  info.visited = true;
  game.system = system;
  const ship = game.ship;
  const a = system.arrival;
  ship.x = a.x;
  ship.y = a.y;
  const inward = Math.atan2(-a.y, -a.x);
  ship.angle = inward + 0.5;
  ship.vx = Math.cos(inward + 0.5) * 60;
  ship.vy = Math.sin(inward + 0.5) * 60;
  game.trail = [];
  game.particles.length = 0;
  game.scanner = createScanner();
  recordRoute(game.expedition, id);
  if (game.contracts) reportContractEvent(game, { type: 'enter', system: info });
}

export function toast(game, text, tone = 'info') {
  game.toasts.unshift({ text, tone, life: 3.2 });
  if (game.toasts.length > 3) game.toasts.length = 3;
}

function stationVelocity(system, body) {
  const a = bodyPositionAt(system, body, system.time);
  const b = bodyPositionAt(system, body, system.time + 0.05);
  return { vx: (b.x - a.x) / 0.05, vy: (b.y - a.y) / 0.05 };
}

/** What E would do here and now: { kind, body, label, ready, why } or null. */
export function findContextAction(game) {
  const { ship, system } = game;
  let best = null;
  let bestD = Infinity;
  for (const body of system.bodies) {
    const d = surfaceDistance(ship, body);
    let option = null;
    if (body.kind === 'station' && d < ACTIONS.dockRange + 60) {
      const v = stationVelocity(system, body);
      const rel = Math.hypot(ship.vx - v.vx, ship.vy - v.vy);
      const ready = d < ACTIONS.dockRange && rel < ACTIONS.dockMaxSpeed;
      option = { kind: 'dock', label: `DOCK AT ${body.name.toUpperCase()}: UPLOAD, REFUEL, REPAIR`, ready, why: rel >= ACTIONS.dockMaxSpeed ? 'TOO FAST TO DOCK: BRAKE [S]' : 'CLOSER TO DOCK' };
    } else if (body.harvestable && !body.harvested && d < ACTIONS.harvestRange + 80) {
      option = { kind: 'harvest', label: `HARVEST ICE ON ${body.name.toUpperCase()}: +${ACTIONS.harvestFuel} FUEL, 1 DAY`, ready: d < ACTIONS.harvestRange, why: 'CLOSER TO HARVEST' };
    } else if (body.skimmable && body.skimmed < ACTIONS.skimLimit && d < body.radius * 0.9 + 60) {
      option = { kind: 'skim', label: `HOLD E TO SKIM ${body.name.toUpperCase()}: FUEL UP, HULL WEARS`, ready: d < body.radius * 0.9, why: 'DIVE INTO THE UPPER ATMOSPHERE' };
    } else if (body.salvageable && !body.salvaged && d < 180) {
      option = { kind: 'salvage', label: `SALVAGE ${body.name.toUpperCase()}: +${ACTIONS.salvageHull} HULL`, ready: d < 120, why: 'CLOSER TO SALVAGE' };
    }
    if (option && d < bestD) {
      best = { ...option, body };
      bestD = d;
    }
  }
  return best;
}

/** Press E: do the context action if it is ready. */
export function useContextAction(game) {
  const action = findContextAction(game);
  if (!action || !action.ready) return false;
  const { ship, expedition, log, body } = { ...game, body: action.body };
  const day = currentDay(expedition);
  if (action.kind === 'dock') {
    const uploaded = uploadSurveyData(expedition);
    markUploaded(log);
    const home = game.cluster.systems[game.system.id].isHome;
    const fuel = addFuel(ship, home ? ship.maxFuel : ACTIONS.relayFuel);
    const hull = repairHull(ship, home ? ship.maxHull : ACTIONS.relayHull);
    advanceTime(expedition, EXPEDITION.dockDays);
    logEvent(log, day, `Docked at ${body.name}`, `Uploaded ${uploaded} data`, 'upload');
    toast(game, `DATA UPLOADED: ${uploaded}`, 'data');
    const topUp = [fuel > 0.5 ? `+${Math.round(fuel)} FUEL` : '', hull > 0.5 ? `+${Math.round(hull)} HULL` : ''].filter(Boolean).join('  ');
    if (topUp) toast(game, topUp, 'fuel');
    game.sfx.push('upload');
  } else if (action.kind === 'harvest') {
    body.harvested = true;
    const fuel = addFuel(ship, ACTIONS.harvestFuel);
    advanceTime(expedition, EXPEDITION.harvestDays);
    logEvent(log, day, `Harvested ice on ${body.name}`, `+${Math.round(fuel)} fuel`, 'fuel');
    toast(game, `+${Math.round(fuel)} FUEL FROM ${body.name.toUpperCase()}`, 'fuel');
    spawnBurst(game.particles, ship.x, ship.y, game.rng, 30, 'ice', 120);
    game.sfx.push('harvest');
  } else if (action.kind === 'salvage') {
    body.salvaged = true;
    const hull = repairHull(ship, ACTIONS.salvageHull);
    logEvent(log, day, `Salvaged ${body.name}`, `+${Math.round(hull)} hull`, 'hull');
    toast(game, `+${Math.round(hull)} HULL SALVAGED`, 'hull');
    game.sfx.push('harvest');
  } else {
    return false;
  }
  return true;
}

/** Holding E inside a gas giant's upper atmosphere: fuel in, hull out. */
function updateSkim(game, holdingAction, dt) {
  const action = game.action;
  game.skimming = false;
  if (!holdingAction || !action || action.kind !== 'skim' || !action.ready) return;
  const body = action.body;
  const room = Math.min(ACTIONS.skimLimit - body.skimmed, ACTIONS.skimFuelPerSecond * dt);
  const got = addFuel(game.ship, room);
  body.skimmed += Math.max(room, 0.001);
  damageHull(game.ship, ACTIONS.skimHullPerSecond * dt);
  game.skimming = got > 0;
  if (got > 0) reportContractEvent(game, { type: 'skim', amount: got });
  if (body.skimmed >= ACTIONS.skimLimit) {
    logEvent(game.log, currentDay(game.expedition), `Skimmed ${body.name}`, `+${ACTIONS.skimLimit} fuel`, 'fuel');
    toast(game, `${body.name.toUpperCase()} SKIMMED DRY`, 'fuel');
  }
}

/**
 * One fixed step of flight. `controls` is { turn, thrust, boost, brake, scan, action }.
 * Returns the finished discovery card, if a scan completed this step.
 */
export function updateFlight(game, controls, dt) {
  const { ship, system, expedition } = game;
  game.time += dt;
  updateBodyPositions(system, system.time + dt);
  const result = stepFlight(ship, system, controls, dt);
  if (ship.thrusting) {
    game.tutorial.thrusted = true;
    spawnExhaust(game.particles, ship, game.rng, ship.boosting);
  }
  if (ship.braking && game.rng.chance(0.5)) spawnBrakePuff(game.particles, ship, game.rng);
  if (result.impact && result.impact.damage > 0) {
    game.shake = Math.min(1, game.shake + result.impact.speed / 220);
    spawnBurst(game.particles, ship.x, ship.y, game.rng, 18, 'spark', 140);
    game.sfx.push('impact');
    toast(game, `IMPACT: HULL ${Math.round(ship.hull)}%`, 'warn');
  }
  game.shake = Math.max(0, game.shake - dt * 2.2);
  updateParticles(game.particles, dt);

  game.trailTimer -= dt;
  if (game.trailTimer <= 0) {
    game.trailTimer = 0.08;
    game.trail.push({ x: ship.x, y: ship.y });
    if (game.trail.length > 90) game.trail.shift();
  }

  advanceTime(expedition, dt / EXPEDITION.secondsPerDay);
  game.action = findContextAction(game);
  game.landing = findLandingTarget(game);
  refreshAdvice(game);
  updateSkim(game, controls.action, dt);

  const scan = updateScanner(game, controls.scan, dt);
  if (scan.ping) game.sfx.push('ping');
  for (const t of game.toasts) t.life -= dt;
  game.toasts = game.toasts.filter((t) => t.life > 0);

  if (scan.card) {
    game.tutorial.scanned = true;
    addSurveyData(expedition, scan.card.value);
    logDiscovery(game.log, scan.card, currentDay(expedition));
    spawnBurst(game.particles, scan.card.body.x, scan.card.body.y, game.rng, 60, 'discovery', 220);
    game.card = scan.card;
    game.sfx.push('discovery');
    // Map the ground now, while the card is up, so pricing a landing later costs no frame.
    if (isLandable(scan.card.body) && !scan.card.body.surface) scan.card.body.surface = generateSurface(game.system, scan.card.body);
    for (const c of reportContractEvent(game, { type: 'scan', body: scan.card.body })) {
      scan.card.rewards.push(c.done ? { text: `CONTRACT DONE: +${c.reward} DATA`, tone: 'reveal' } : { text: `CONTRACT ${Math.floor(c.progress)}/${c.goal}: ${c.id.toUpperCase()}`, tone: 'reveal' });
    }
    awardFullSurvey(game);
  }
  checkExpeditionEnd(expedition, ship);
  return scan.card;
}

/** Every world and site in a system surveyed: a bonus of a quarter of all it was worth. */
function awardFullSurvey(game) {
  const { system, expedition } = game;
  const all = system.bodies.filter((b) => b.kind !== 'station');
  if (system.fullySurveyed || all.some((b) => !b.scanned)) return;
  system.fullySurveyed = true;
  const bonus = Math.round(all.reduce((sum, b) => sum + discoveryValue(b, system), 0) * ACTIONS.fullSurveyBonus);
  expedition.dataCargo += bonus;
  logEvent(game.log, currentDay(expedition), `${system.name} fully surveyed`, `+${bonus} data bonus`, 'data');
  game.card.rewards.push({ text: `SYSTEM FULLY SURVEYED: +${bonus} BONUS`, tone: 'reveal' });
  reportContractEvent(game, { type: 'fullsurvey', system });
}

/** The survey computer's two best moves, priced again twice a second and on every new system. */
export function refreshAdvice(game, force = false) {
  const stamp = Math.floor(game.time * 2);
  if (!force && game.advice && game.advice.stamp === stamp && game.advice.system === game.system.id) return;
  game.advice = { stamp, system: game.system.id, moves: adviseNextMoves(game) };
}

/** Keep (one of) the anomaly's upgrades. */
export function chooseUpgrade(game, index) {
  const card = game.card;
  if (!card || !card.choices || !card.choices[index]) return false;
  const upgrade = card.choices[index];
  installUpgrade(game.ship, upgrade);
  logEvent(game.log, currentDay(game.expedition), `Installed ${upgrade.name.toLowerCase()}`, upgrade.detail, 'reveal');
  card.chosen = index;
  return true;
}

/** Close the discovery card (an anomaly's needs a choice first). */
export function dismissCard(game) {
  if (!game.card || (game.card.choices && game.card.chosen === undefined)) return false;
  game.card = null;
  if (game.pendingStarmapPing >= 0) {
    game.starmapPing = game.pendingStarmapPing;
    game.pendingStarmapPing = -1;
    toast(game, 'NEW ROUTE ON THE STAR MAP  [M]', 'reveal');
  }
  return true;
}

/** The known lane from the current system to `targetId`, or null. */
export function laneTo(game, targetId) {
  return knownLanesFrom(game.cluster, game.system.id).find((l) => otherEnd(l, game.system.id) === targetId) ?? null;
}

/** Can the ship jump to `targetId` now? { ok, lane, fuel, days, why }. */
export function jumpCheck(game, targetId) {
  const lane = laneTo(game, targetId);
  if (!lane) return { ok: false, lane: null, why: 'NO KNOWN LANE FROM HERE' };
  const fuel = jumpFuelCost(game.ship, lane);
  if (game.ship.fuel < fuel) return { ok: false, lane, fuel, days: lane.days, why: `NEEDS ${fuel} FUEL` };
  return { ok: true, lane, fuel, days: lane.days, why: '' };
}

/** Commit to a jump: pay fuel and days and start the warp. */
export function beginJump(game, targetId) {
  const check = jumpCheck(game, targetId);
  if (!check.ok) return false;
  game.ship.fuel -= check.fuel;
  advanceTime(game.expedition, check.days);
  const to = game.cluster.systems[targetId];
  logEvent(game.log, currentDay(game.expedition), `Jumped to ${to.name}`, `-${check.fuel} fuel, ${check.days} days`, 'jump');
  game.warp = { t: 0, from: game.system.id, to: targetId };
  game.sfx.push('jump');
  return true;
}

/** Advance the warp; arrive when it is done. Returns true on arrival. */
export function updateWarp(game, dt) {
  if (!game.warp) return false;
  game.warp.t += dt;
  if (game.warp.t >= WARP_SECONDS * 0.5 && !game.warp.arrived) {
    game.warp.arrived = true;
    enterSystem(game, game.warp.to);
  }
  if (game.warp.t >= WARP_SECONDS) {
    game.warp = null;
    checkExpeditionEnd(game.expedition, game.ship);
    return true;
  }
  return false;
}

/** The tanks are dry and nothing nearby can fill them: the tow is the only way out. */
export function isStranded(game) {
  return game.ship.fuel < 0.5 && !(game.action && (game.action.kind === 'harvest' || game.action.kind === 'skim' || game.action.kind === 'dock'));
}

