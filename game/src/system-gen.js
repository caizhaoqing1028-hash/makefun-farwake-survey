// One star system, built from the cluster seed and the system's id: its star, 3 to 6 worlds on
// slow orbits, their moons, and the special sites the cluster placed here (relay station, relic,
// anomaly, wreck, the signal source). Also where every body is at any moment: orbits are pure
// functions of time, so the trajectory planner can look ahead exactly.
import { HAZARD, PHYSICS, PLANET_TYPES, STAR_TYPES } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { makeAnomalyName, makeMoonName, makePlanetName, makeRelayName, makeRelicName, makeWreckName } from './names.js';

const INNER_TYPES = ['lava', 'desert', 'rocky', 'lava', 'desert'];
const MID_TYPES = ['ocean', 'jungle', 'desert', 'crystal', 'rocky', 'ice', 'ocean'];
const OUTER_TYPES = ['gas', 'violetGas', 'ice', 'gas', 'ice'];
const ORBIT_SLOW = 0.16;

function planetRadius(rng, type) {
  if (type === 'gas' || type === 'violetGas') return rng.range(74, 96);
  if (type === 'iceMoon') return rng.range(13, 18);
  return rng.range(30, 46);
}

function makeBody(system, fields) {
  const body = {
    id: system.bodies.length,
    parent: -1,
    orbitR: 0,
    phase: 0,
    speed: 0,
    radius: 20,
    gm: 0,
    scanned: false,
    x: 0,
    y: 0,
    ...fields,
  };
  system.bodies.push(body);
  return body;
}

function orbitSpeed(gm, r, rng) {
  return Math.sqrt(gm / (r * r * r)) * ORBIT_SLOW * (rng.chance(0.15) ? -1 : 1);
}

function addPlanet(system, rng, type, orbitR, index) {
  const info = PLANET_TYPES[type];
  const radius = planetRadius(rng, type);
  const planet = makeBody(system, {
    kind: 'planet',
    type,
    discovery: type,
    name: makePlanetName(system.name, index),
    orbitR,
    phase: rng.range(0, Math.PI * 2),
    speed: orbitSpeed(system.starGM, orbitR, rng),
    radius,
    gm: PHYSICS.planetGMPerRadius2 * radius * radius,
    textureSeed: rng.int(1, 1e9),
    atmosphere: info.atmosphere,
    hazard: null,
  });
  if (type === 'gas' || type === 'violetGas') {
    planet.rings = rng.chance(0.75) ? { inner: radius * 1.35, outer: radius * rng.range(1.9, 2.3), tilt: rng.range(0.28, 0.42), angle: rng.range(-0.5, 0.5) } : null;
    planet.skimmed = 0;
  }
  if (type === 'lava') planet.hazard = { kind: 'heat', radius: radius * HAZARD.heatFactor, dps: HAZARD.heatDamage };
  if (type === 'crystal') planet.hazard = { kind: 'radiation', radius: HAZARD.radiationRadius, dps: HAZARD.radiationDamage };
  if (type === 'ice') planet.harvested = false;
  return planet;
}

function addMoon(system, rng, planet, index, type) {
  const radius = type === 'iceMoon' ? planetRadius(rng, type) : rng.range(10, 15);
  return makeBody(system, {
    kind: 'moon',
    type,
    discovery: type,
    name: makeMoonName(planet.name, index),
    parent: planet.id,
    orbitR: planet.radius * 2.4 + 46 + index * 48,
    phase: rng.range(0, Math.PI * 2),
    speed: rng.range(0.16, 0.26) * (index % 2 === 0 ? 1 : -1),
    radius,
    gm: PHYSICS.planetGMPerRadius2 * radius * radius * 0.6,
    textureSeed: rng.int(1, 1e9),
    atmosphere: null,
    harvested: type === 'iceMoon' ? false : undefined,
    hazard: null,
  });
}

function addSite(system, rng, kind, orbitR, fields = {}) {
  return makeBody(system, {
    kind,
    type: kind,
    orbitR,
    phase: rng.range(0, Math.PI * 2),
    speed: orbitSpeed(system.starGM, orbitR, rng) * 0.6,
    radius: 24,
    gm: 0,
    ...fields,
  });
}

/** Build the system `info` (one entry of cluster.systems) describes. */
export function generateSystem(cluster, info) {
  const rng = createRng(hashSeed(cluster.seed, 'system', info.id));
  const star = STAR_TYPES[info.star];
  const system = {
    id: info.id,
    name: info.name,
    depth: info.depth,
    multiplier: info.multiplier,
    starType: info.star,
    star,
    starRadius: star.radius,
    starGM: PHYSICS.starGM * (info.star === 'blue' ? 1.25 : info.star === 'red' ? 0.8 : info.star === 'pulsar' ? 1.1 : 1),
    hue: info.hue,
    bodies: [],
    time: 0,
    edge: 0,
    arrival: { x: 0, y: 0, angle: 0 },
    noiseSeed: hashSeed(cluster.seed, 'sky', info.id),
  };

  const specials = info.specials.slice();
  const forced = specials.filter((s) => PLANET_TYPES[s]);
  let count = info.isHome ? 3 : info.isSignal ? 3 : rng.int(4, 5);
  if (forced.length > 0) count = Math.max(count, forced.length + 2);
  let orbitR = 430 + rng.range(0, 60);
  const planets = [];
  for (let i = 0; i < count; i += 1) {
    const zone = i / Math.max(1, count - 1);
    let type = zone < 0.3 ? rng.pick(INNER_TYPES) : zone < 0.7 ? rng.pick(MID_TYPES) : rng.pick(OUTER_TYPES);
    if (forced.length > 0 && i >= 1 && i <= forced.length) type = forced[i - 1];
    if (info.isHome) type = ['desert', 'ocean', 'gas'][i];
    if (info.isSignal) type = ['crystal', 'lava', 'violetGas'][i];
    if (info.depth <= 1 && type === 'crystal') type = 'ocean';
    const planet = addPlanet(system, rng, type, orbitR, i);
    planets.push(planet);
    orbitR += 300 + planet.radius * 1.6 + rng.range(0, 90);
  }

  // Moons: gas giants carry one or two, the rest sometimes one. Ice moons are the fuel stops.
  let iceMoons = 0;
  for (const planet of planets) {
    const gas = planet.type === 'gas' || planet.type === 'violetGas';
    const moons = gas ? rng.int(1, 2) : rng.chance(0.35) ? 1 : 0;
    for (let m = 0; m < moons; m += 1) {
      const type = rng.chance(gas ? 0.65 : 0.45) ? 'iceMoon' : 'rocky';
      if (type === 'iceMoon') iceMoons += 1;
      addMoon(system, rng, planet, m, type);
    }
  }
  // Every system away from a relay has at least one place to refuel.
  const hasFuel = iceMoons > 0 || planets.some((p) => p.type === 'ice' || p.type === 'gas' || p.type === 'violetGas');
  if (!hasFuel && !specials.includes('relay')) addMoon(system, rng, rng.pick(planets), 2, 'iceMoon');

  const outer = orbitR;
  const between = (k) => planets[Math.min(planets.length - 1, k)].orbitR + 150 + rng.range(0, 60);
  for (const special of specials) {
    if (special === 'relay') {
      addSite(system, rng, 'station', between(0), { name: info.isHome ? 'Wake Station' : makeRelayName(rng, info.id), radius: 30, speed: 0.02 });
    } else if (special.startsWith('relic')) {
      addSite(system, rng, 'relic', between(rng.int(0, 2)), { name: makeRelicName(rng, info.id), discovery: special, radius: 26 });
    } else if (special === 'anomaly') {
      addSite(system, rng, 'anomaly', between(rng.int(1, 3)), { name: makeAnomalyName(rng, info.id), discovery: 'anomaly', radius: 34 });
    } else if (special === 'wreck') {
      addSite(system, rng, 'wreck', between(rng.int(0, 3)), { name: makeWreckName(rng, info.id), discovery: 'wreck', radius: 26, salvaged: false });
    } else if (special === 'signal') {
      addSite(system, rng, 'signal', between(1) + 120, { name: 'The Lattice', discovery: 'signal', radius: 62, speed: 0.006 });
    }
  }

  system.edge = outer + 260;
  const arrivalAngle = rng.range(0, Math.PI * 2);
  system.arrival = {
    x: Math.cos(arrivalAngle) * (outer - 40),
    y: Math.sin(arrivalAngle) * (outer - 40),
    angle: arrivalAngle + Math.PI * 0.62,
  };
  updateBodyPositions(system, 0);
  return system;
}

/** Where `body` is at system time `t` (moons ride on their planet). */
export function bodyPositionAt(system, body, t) {
  const angle = body.phase + body.speed * t;
  let x = Math.cos(angle) * body.orbitR;
  let y = Math.sin(angle) * body.orbitR;
  if (body.parent >= 0) {
    const parent = bodyPositionAt(system, system.bodies[body.parent], t);
    x += parent.x;
    y += parent.y;
  }
  return { x, y };
}

/** Move every body to where it is at time `t`. */
export function updateBodyPositions(system, t) {
  system.time = t;
  for (const body of system.bodies) {
    const p = bodyPositionAt(system, body, t);
    body.x = p.x;
    body.y = p.y;
  }
}

/** True when the body can be scanned at all (stations cannot; everything else once). */
export function isScannable(body) {
  return body.kind !== 'station' && !body.scanned;
}
