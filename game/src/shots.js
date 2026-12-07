// The screenshot scenes behind ?shot=flight|starmap|discovery|report. Each one plays a real
// expedition forward from a fresh cluster with the game's own rules: a scripted pilot flies to
// worlds, holds the scan until it finishes, harvests ice when the tanks run low, docks at relays
// and jumps down lanes it can afford. So every frame shows what a run really looks like, and the
// same seed always gives the same picture.
import { otherEnd } from './cluster-gen.js';
import { bodyPositionAt } from './system-gen.js';
import { beginJump, chooseUpgrade, createGame, dismissCard, jumpCheck, updateFlight, updateWarp, useContextAction } from './game.js';
import { isLandable, landOn, liftOff, updateSurface } from './landing.js';
import { STEP } from './config.js';
import { weatherAt } from './weather.js';
import { FOCUS, createCamera, snapCamera } from './camera.js';
import { jumpFuelCost } from './ship.js';

const IDLE = { turn: 0, thrust: false, boost: false, brake: false, scan: false, action: false };

/** Put the ship `gap` px off `body`'s surface on its sunward side, matching its motion. */
function placeNear(game, body, gap, swing = 0.5) {
  const { ship, system } = game;
  const a = Math.atan2(-body.y, -body.x) + swing;
  const d = body.radius + gap;
  ship.x = body.x + Math.cos(a) * d;
  ship.y = body.y + Math.sin(a) * d;
  const p1 = bodyPositionAt(system, body, system.time + 0.05);
  ship.vx = (p1.x - body.x) / 0.05;
  ship.vy = (p1.y - body.y) / 0.05;
  ship.angle = a + Math.PI / 2;
  game.trail = [];
}

/** Fly up to `body` and hold the scan until the discovery card comes up; then close it. */
function surveyBody(game, body, keepCard = false) {
  // Off to the side of the world, not between it and the star (where the pull drags a ship in).
  placeNear(game, body, Math.min(170, game.ship.scanRange * 0.55), Math.PI / 2);
  game.scanner.lockId = body.id;
  for (let i = 0; i < 1200 && !game.card; i += 1) updateFlight(game, { ...IDLE, scan: true }, STEP);
  if (!game.card) return null;
  const card = game.card;
  if (keepCard) return card;
  if (card.choices) chooseUpgrade(game, 0);
  dismissCard(game);
  return card;
}

/** Use the E action on `body` (dock, harvest, salvage) from close by. */
function useSite(game, body) {
  placeNear(game, body, 30, 0);
  updateFlight(game, IDLE, STEP);
  return useContextAction(game);
}

/** Top up fuel in this system: dock at a relay, else harvest scanned or new ice. */
function refuel(game, need) {
  const { system } = game;
  const station = system.bodies.find((b) => b.kind === 'station');
  if (station) {
    useSite(game, station);
    if (game.ship.fuel >= need) return;
  }
  for (const body of system.bodies) {
    if (game.ship.fuel >= need) return;
    if ((body.type === 'iceMoon' || body.type === 'ice') && !body.harvested) {
      if (!body.scanned) surveyBody(game, body);
      useSite(game, body);
    }
  }
}

/** Shortest path of known lanes from here to `targetId` (system ids, excluding here). */
function routeTo(game, targetId) {
  const start = game.system.id;
  const prev = new Map([[start, -1]]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === targetId) break;
    for (const lane of game.cluster.lanes) {
      if (lane.hidden || (lane.a !== id && lane.b !== id)) continue;
      const next = otherEnd(lane, id);
      if (!prev.has(next)) {
        prev.set(next, id);
        queue.push(next);
      }
    }
  }
  if (!prev.has(targetId)) return [];
  const path = [];
  for (let id = targetId; id !== start; id = prev.get(id)) path.unshift(id);
  return path;
}

/** Jump once to the neighbouring system `id`, refuelling first if the lane needs it. */
function jump(game, id) {
  const check = jumpCheck(game, id);
  if (!check.lane) return false;
  const cost = jumpFuelCost(game.ship, check.lane);
  if (game.ship.fuel < cost + 4) refuel(game, cost + 4);
  if (!beginJump(game, id)) return false;
  while (game.warp) updateWarp(game, STEP);
  return true;
}

/** Dock at this system's relay, if it has one, to upload what the ship carries. */
function uploadHere(game) {
  const station = game.system.bodies.find((b) => b.kind === 'station');
  if (station && game.expedition.dataCargo > 0) useSite(game, station);
}

function travel(game, targetId, perSystem) {
  for (const id of routeTo(game, targetId)) {
    if (!jump(game, id)) return false;
    if (perSystem) perSystem(game);
    uploadHere(game);
  }
  return true;
}

/** Scan up to `count` unscanned bodies here, the best-paying first. */
function surveySystem(game, count, skip = () => false) {
  const order = { signal: 0, relic: 1, anomaly: 2, planet: 3, wreck: 4, moon: 5 };
  const todo = game.system.bodies
    .filter((b) => b.kind !== 'station' && !b.scanned && !skip(b))
    .sort((a, b) => (order[a.kind] - order[b.kind]) || b.radius - a.radius)
    .slice(0, count);
  for (const body of todo) surveyBody(game, body);
}

function systemWith(game, special) {
  return game.cluster.systems.find((s) => s.specials.includes(special));
}

const PHOTOGENIC = ['gas', 'violetGas', 'jungle', 'ocean', 'crystal', 'ice', 'lava', 'desert'];

function pickSubject(system) {
  for (const type of PHOTOGENIC) {
    const pick = system.bodies.find((b) => b.kind === 'planet' && b.type === type && !b.scanned && (type !== 'gas' && type !== 'violetGas' ? true : b.rings));
    if (pick) return pick;
  }
  return system.bodies.find((b) => b.kind === 'planet' && !b.scanned);
}

/** The first part of every run: survey home, take the relic system, then on to depth 2. */
function openingRun(game) {
  surveySystem(game, 2);
  uploadHere(game);
  const relic = systemWith(game, 'relic:secret');
  travel(game, relic.id, (g) => surveySystem(g, 3));
  const hidden = game.cluster.systems[game.cluster.hiddenId];
  const gate = game.cluster.lanes.find((l) => l.kind === 'secret' && (l.a === hidden.id || l.b === hidden.id) && game.cluster.systems[otherEnd(l, hidden.id)].depth === 2);
  const gateId = otherEnd(gate, hidden.id);
  travel(game, gateId, (g) => surveySystem(g, 2, (b) => PHOTOGENIC.includes(b.type) && b.kind === 'planet' && b.radius > 60));
  return { hidden, gateId };
}

export { openingRun as stageOpeningRun };

/** Cover: mid-scan of a beautiful world, engine lit, path bending round the gravity well. */
function stageFlight(game, camera, deep = false) {
  const opening = openingRun(game);
  if (deep) goDeep(game, opening.hidden);
  const subject = pickCoverSubject(game.system);
  const { ship, system } = game;
  // Survey the landable moon or world nearest the subject first: it shows as LANDABLE.
  const landable = system.bodies
    .filter((b) => isLandable(b) && !b.scanned && b !== subject)
    .sort((a, b) => Math.hypot(a.x - subject.x, a.y - subject.y) - Math.hypot(b.x - subject.x, b.y - subject.y))[0];
  if (landable) surveyBody(game, landable);
  game.toasts = [];
  // Come in on the world's left, slow and low, falling round it: the predicted path curls under it.
  const next = bodyPositionAt(system, subject, system.time + 0.05);
  const d = subject.radius + 115;
  ship.x = subject.x - d;
  ship.y = subject.y - 40;
  ship.vx = (next.x - subject.x) / 0.05 + 8;
  ship.vy = (next.y - subject.y) / 0.05 + 64;
  game.trail = [];
  game.scanner.lockId = subject.id;
  for (let i = 0; i < 400 && game.scanner.progress < 0.62; i += 1) {
    ship.angle = Math.atan2(ship.vy, ship.vx) - 0.25;
    updateFlight(game, { ...IDLE, scan: true, thrust: game.scanner.progress > 0.46 }, STEP);
  }
  // One hero subject: the world being scanned large in the free middle of the screen, below the
  // survey computer's advice, with the ship on its near side.
  camera.zoom = Math.max(0.92, Math.min(1.7, 85 / subject.radius));
  camera.x = subject.x - (735 - FOCUS.x) / camera.zoom;
  camera.y = subject.y - (430 - FOCUS.y) / camera.zoom;
  game.toasts = [];
  return { mode: 'flight', logGlow: 0, pilot: false };
}

/**
 * Further out: jump into the hidden system the relic revealed, survey a few of its sites and
 * moons, land on one of its worlds and drill two samples, then climb back to orbit. The ship now
 * carries a load of unsent data far from a relay, and the fuel gauge marks the way home.
 */
function goDeep(game, hidden) {
  jump(game, hidden.id);
  surveySystem(game, 3, (b) => b.kind === 'planet' && b.radius > 60);
  const world = game.system.bodies.find((b) => isLandable(b) && b.scanned);
  if (world) {
    landOn(game, world);
    const sites = game.surface.sites.slice().sort((a, b) => Math.hypot(a.x - game.surface.lander.x, a.y - game.surface.lander.y) - Math.hypot(b.x - game.surface.lander.x, b.y - game.surface.lander.y));
    driveAndDrill(game, sites[0]);
    driveAndDrill(game, sites[1]);
    for (let i = 0; i < 60 * 30 && Math.hypot(game.rover.x - game.surface.lander.x, game.rover.y - game.surface.lander.y) > 60; i += 1) {
      const r = game.rover;
      let diff = Math.atan2(game.surface.lander.y - r.y, game.surface.lander.x - r.x) - r.angle;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      updateSurface(game, { ...IDLE, turn: diff > 0.08 ? 1 : diff < -0.08 ? -1 : 0, thrust: Math.abs(diff) < 0.7 }, STEP);
    }
    liftOff(game);
  }
}

/**
 * The cover in the pilot's 3D view: the deep-run pass, seen from just behind and beside the ship,
 * the ship large in the foreground and the world it is scanning ahead.
 */
function stagePilot(game, camera) {
  const staged = stageFlight(game, camera, true);
  const { ship, system } = game;
  const target = system.bodies[game.scanner.targetId] ?? system.bodies[game.scanner.lockId];
  const dx = target.x - ship.x;
  const dz = target.y - ship.y;
  const dist = Math.hypot(dx, dz);
  const fx = dx / dist;
  const fz = dz / dist;
  // Stand on the star's side of the ship, so the world ahead shows its lit face.
  const sx = -target.x;
  const sz = -target.y;
  const sl = Math.hypot(sx, sz) || 1;
  const px = -fz;
  const pz = fx;
  const side = px * sx + pz * sz > 0 ? 1 : -1;
  const shotCamera = {
    pos: [ship.x - fx * 108 + px * 86 * side + (sx / sl) * 40, 48, ship.y - fz * 108 + pz * 86 * side + (sz / sl) * 40],
    target: [ship.x + fx * dist * 0.28, 6, ship.y + fz * dist * 0.28],
  };
  return { ...staged, pilot: true, shotCamera };
}

/** The cover deep in the cluster: the same pass, after the run has gone out to the hidden system. */
function stageDeepFlight(game, camera) {
  return stageFlight(game, camera, true);
}

/** The unscanned world with the most worth seeing around it: moons, sites, other worlds, rings. */
function pickCoverSubject(system) {
  let best = null;
  let bestScore = -1;
  for (const focus of system.bodies) {
    if (focus.kind !== 'planet' || focus.scanned) continue;
    const near = system.bodies.filter((b) => b !== focus && Math.abs(b.x - focus.x) < 520 && Math.abs(b.y - focus.y) < 300);
    const sites = near.some((b) => ['station', 'relic', 'anomaly', 'wreck'].includes(b.kind)) ? 2 : 0;
    const score = near.length + (focus.rings ? 3 : 0) + (focus.radius > 60 ? 2 : 0) + sites + new Set(near.map((b) => b.kind)).size;
    if (score > bestScore) {
      best = focus;
      bestScore = score;
    }
  }
  return best ?? pickSubject(system);
}

/** The star map after the relic: route flown, fog ahead, the hidden system lit up. */
function stageStarmap(game, camera) {
  const { hidden } = openingRun(game);
  snapCamera(camera, game.ship);
  return { mode: 'starmap', selectedId: hidden.id, hoverId: -1, pilot: false };
}

/** A discovery landing: the hidden system's richest world opens its card. */
function stageDiscovery(game, camera) {
  const { hidden } = openingRun(game);
  jump(game, hidden.id);
  surveySystem(game, 1, (b) => b.kind === 'planet');
  const subject = game.system.bodies.find((b) => b.type === 'jungle') ?? pickSubject(game.system);
  const card = surveyBody(game, subject, true);
  placeNear(game, subject, 150, 1.2);
  camera.zoom = 0.9;
  snapCamera(camera, game.ship);
  camera.x = (game.ship.x + subject.x) / 2 + 120;
  camera.y = (game.ship.y + subject.y) / 2;
  // In the pilot's view: stand on the star's side of the world, close, so it fills the space
  // right of the card, lit.
  const d = Math.hypot(subject.x, subject.y) || 1;
  const sx = -subject.x / d;
  const sz = -subject.y / d;
  const R = subject.radius;
  const shotCamera = {
    pos: [subject.x + sx * R * 4.8 - sz * R * 1.4, R * 1.1, subject.y + sz * R * 4.8 + sx * R * 1.4],
    target: [subject.x - sz * R * 1.5, -R * 0.15, subject.y + sx * R * 1.5],
  };
  return { mode: 'card', cardAge: 2, logGlow: 1, card, shotCamera };
}

/** An anomaly's card: three upgrades, one to keep. */
function stageAnomaly(game, camera) {
  surveySystem(game, 2);
  uploadHere(game);
  const target = game.cluster.systems.find((s) => s.depth === 1 && s.specials.includes('anomaly'));
  travel(game, target.id, (g) => surveySystem(g, 2, (b) => b.kind === 'anomaly'));
  const anomaly = game.system.bodies.find((b) => b.kind === 'anomaly');
  const card = surveyBody(game, anomaly, true);
  snapCamera(camera, game.ship);
  return { mode: 'card', cardAge: 2, logGlow: 1, card };
}

/** Drive the rover with its own controls to `site` and drill it (to `stopAt` progress, 1 = done). */
function driveAndDrill(game, site, stopAt = 1) {
  const rover = game.rover;
  for (let i = 0; i < 60 * 40; i += 1) {
    const dx = site.x - rover.x;
    const dy = site.y - rover.y;
    const d = Math.hypot(dx, dy);
    if (d < 36 && Math.abs(rover.speed) < 30) break;
    let diff = Math.atan2(dy, dx) - rover.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const slow = d < 90 && rover.speed > 45;
    updateSurface(game, { ...IDLE, turn: diff > 0.08 ? 1 : diff < -0.08 ? -1 : 0, thrust: !slow && Math.abs(diff) < 0.7, brake: slow }, STEP);
  }
  for (let i = 0; i < 60 * 4 && !site.sampled; i += 1) {
    updateSurface(game, { ...IDLE, scan: true, brake: Math.abs(game.rover.speed) > 5 }, STEP);
    if (stopAt < 1 && game.rover.sampleProgress >= stopAt) break;
  }
}

/** Drive the rover toward `site` until it is `until` away, still rolling. */
function driveToward(game, site, until) {
  const rover = game.rover;
  for (let i = 0; i < 60 * 40; i += 1) {
    const dx = site.x - rover.x;
    const dy = site.y - rover.y;
    if (Math.hypot(dx, dy) < until) break;
    let diff = Math.atan2(dy, dx) - rover.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    updateSurface(game, { ...IDLE, turn: diff > 0.08 ? 1 : diff < -0.08 ? -1 : 0, thrust: Math.abs(diff) < 0.7 }, STEP);
  }
}

const SURFACE_PREFERENCE = ['crystal', 'lava', 'ice', 'jungle', 'desert', 'iceMoon', 'rocky'];

/** On the ground: the rover between sites on a world it landed on, drilling its third sample. */
function stageSurface(game, camera) {
  openingRun(game);
  const landables = game.system.bodies.filter(isLandable);
  landables.sort((a, b) => SURFACE_PREFERENCE.indexOf(a.type) - SURFACE_PREFERENCE.indexOf(b.type));
  const world = landables[0];
  if (!world.scanned) surveyBody(game, world);
  landOn(game, world);
  const order = game.surface.sites.slice().sort((a, b) => Math.hypot(a.x - game.surface.lander.x, a.y - game.surface.lander.y) - Math.hypot(b.x - game.surface.lander.x, b.y - game.surface.lander.y));
  driveAndDrill(game, order[0]);
  driveAndDrill(game, order[1]);
  // Parked, until the next storm is called; then off toward the third site with the warning up.
  for (let i = 0; i < 60 * 150; i += 1) {
    const w = weatherAt(game.surface, game.surface.clock ?? 0);
    if (w.warn && w.eta < 7.6) break;
    updateSurface(game, IDLE, STEP);
  }
  driveToward(game, order[2], 240);
  snapCamera(camera, game.ship);
  return { mode: 'surface', logGlow: 0.6 };
}

/** Just down: the rover rolling off beside the lander, nothing sampled yet. */
function stageTouchdown(game, camera) {
  openingRun(game);
  const landables = game.system.bodies.filter(isLandable);
  landables.sort((a, b) => SURFACE_PREFERENCE.indexOf(a.type) - SURFACE_PREFERENCE.indexOf(b.type));
  const world = landables[0];
  if (!world.scanned) surveyBody(game, world);
  landOn(game, world);
  const lander = game.surface.lander;
  // A short roll out, turned back toward the lander so it stands ahead of the rover.
  driveToward(game, { x: lander.x + 160, y: lander.y + 90 }, 20);
  driveToward(game, { x: lander.x - 300, y: lander.y - 40 }, 360);
  snapCamera(camera, game.ship);
  return { mode: 'surface' };
}

/** The end of a winning run: decoded, home by the fold lane, uploaded, rated. */
function stageReport(game, camera) {
  const { hidden } = openingRun(game);
  jump(game, hidden.id);
  surveySystem(game, 4);
  refuel(game, game.ship.maxFuel);
  travel(game, game.cluster.signalId, (g) => surveySystem(g, 2));
  const lattice = game.system.bodies.find((b) => b.kind === 'signal');
  surveyBody(game, lattice);
  surveySystem(game, 2);
  jump(game, game.cluster.homeId);
  const station = game.system.bodies.find((b) => b.kind === 'station');
  useSite(game, station);
  snapCamera(camera, game.ship);
  return { mode: 'report', reportAge: 2, pilot: false };
}

/**
 * The title's backdrop: Kestrel-9 burning past Wake's ocean world, the world large on the right.
 * main.js calls this every frame on the title screen as the world turns.
 */
export function stageTitleScene(game, camera) {
  const ocean = game.system.bodies.find((b) => b.type === 'ocean') ?? game.system.bodies[0];
  const ship = game.ship;
  ship.x = ocean.x - 52;
  ship.y = ocean.y + 34;
  ship.angle = -0.5;
  ship.vx = 0;
  ship.vy = 0;
  ship.thrusting = true;
  ship.boosting = false;
  camera.zoom = 4.6;
  camera.targetZoom = 4.6;
  camera.x = ocean.x - 96;
  camera.y = ocean.y + 4;
  return { mode: 'title', pilot: false };
}

const SCENES = { pilot: stagePilot, deep: stageDeepFlight, title: stageTitleScene, anomaly: stageAnomaly, surface: stageSurface, touchdown: stageTouchdown, flight: stageFlight, starmap: stageStarmap, discovery: stageDiscovery, report: stageReport };

/** Build the named scene for `seed`; returns the state main.js renders. */
export function stageShot(name, seed) {
  const game = createGame(seed);
  const camera = createCamera();
  snapCamera(camera, game.ship);
  const stage = SCENES[name] ?? stageFlight;
  const extra = stage(game, camera);
  return { game, camera, time: 12.4, best: { score: 0, grade: '' }, selectedId: -1, hoverId: -1, ...extra };
}
