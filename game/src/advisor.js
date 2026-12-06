// The survey computer: from where the ship is, what it carries and what it knows, it prices the
// moves open right now (land and drill, survey the rest of the system, jump down a lane, run home
// to a relay, refuel, decode the signal) and puts the two best side by side, each with what it
// pays and what it costs in fuel and days. The choice stays the player's.
import { discoveryValue } from './discoveries.js';
import { isLandable, LANDING } from './landing.js';
import { generateSurface, SITE_KINDS } from './surface-gen.js';
import { knownLanesFrom, otherEnd, systemKnowledge } from './cluster-gen.js';
import { routeToRelay } from './route-planner.js';
import { daysLeft } from './expedition.js';
import { ROVER } from './rover.js';
import { jumpFuelCost } from './ship.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');

/** What drilling every open site on `body` would pay (the surface is built once and kept). */
function landingValue(game, body) {
  if (!body.surface) body.surface = generateSurface(game.system, body);
  const open = body.surface.sites.filter((s) => !s.sampled);
  const data = open.reduce((sum, s) => sum + SITE_KINDS[s.kind].data * game.system.multiplier, 0);
  return { data, sites: open.length };
}

/** Every move worth pricing now: { kind, title, gain, cost, score }. */
export function priceMoves(game) {
  const { ship, system, expedition, cluster } = game;
  const moves = [];
  const route = routeToRelay(game);
  const reserve = route ? route.fuel : 0;
  const spare = ship.fuel - reserve;

  const lattice = system.bodies.find((b) => b.kind === 'signal' && !b.scanned);
  if (lattice) moves.push({ kind: 'signal', title: 'SCAN THE LATTICE', gain: `+${fmt(discoveryValue(lattice, system))} DATA · DECODE`, cost: 'CLOSE PASS · 6 S SCAN', score: 1e6 });

  for (const body of system.bodies) {
    if (!isLandable(body) || !body.scanned) continue;
    const { data, sites } = landingValue(game, body);
    if (sites === 0) continue;
    const fuel = LANDING.descentFuel + LANDING.ascentFuel;
    const days = LANDING.descentDays + sites * 0.45;
    moves.push({ kind: 'land', title: `LAND ON ${body.name.toUpperCase()}`, gain: `+${fmt(data)} DATA · ${sites} SITES`, cost: `${fuel} FUEL · ${days.toFixed(1)} DAYS`, score: data / (fuel + 4) - (fuel > spare ? 400 : 0) });
  }

  const unscanned = system.bodies.filter((b) => b.kind !== 'station' && !b.scanned);
  if (unscanned.length > 0) {
    const all = system.bodies.filter((b) => b.kind !== 'station');
    const value = unscanned.reduce((sum, b) => sum + discoveryValue(b, system), 0);
    const bonus = Math.round(all.reduce((sum, b) => sum + discoveryValue(b, system), 0) * 0.25);
    const fuel = unscanned.length * 4;
    moves.push({ kind: 'survey', title: `SURVEY ${unscanned.length} MORE HERE`, gain: `+${fmt(value + bonus)} DATA WITH BONUS`, cost: `~${fuel} FUEL · ~${(unscanned.length * 0.4).toFixed(1)} DAYS`, score: (value + bonus) / (fuel + 4) });
  }

  for (const lane of knownLanesFrom(cluster, system.id)) {
    const to = cluster.systems[otherEnd(lane, system.id)];
    if (to.visited && !to.isHome) continue;
    const fuel = jumpFuelCost(ship, lane);
    if (fuel > ship.fuel) continue;
    const know = systemKnowledge(cluster, to);
    const tag = to.isSignal ? ' · SIGNAL' : to.revealed ? ' · REVEALED' : know === 'fog' ? ' · UNCHARTED' : '';
    const score = (to.multiplier * 180) / (fuel + 4) + (to.revealed ? 20 : 0) + (to.isSignal && expedition.day > 18 ? 30 : 0);
    if (to.isHome) continue;
    moves.push({ kind: 'jump', title: `JUMP TO ${to.name.toUpperCase()}`, gain: `DATA x${to.multiplier}${tag}`, cost: `${fuel} FUEL · ${lane.days} DAYS · DEPTH ${to.depth}`, score });
  }

  if (expedition.dataCargo >= 300 && route) {
    const urgency = expedition.dataCargo / 400 + (daysLeft(expedition) < route.days + 6 ? 40 : 0) + (spare < 15 ? 30 : 0);
    moves.push({
      kind: 'upload',
      title: route.jumps === 0 ? `DOCK AT ${route.to.name.toUpperCase()} RELAY` : `RUN HOME TO ${route.to.name.toUpperCase()}`,
      gain: `SAVE ${fmt(expedition.dataCargo)} DATA`,
      cost: route.jumps === 0 ? 'NO JUMP · 1 DAY' : `${route.fuel} FUEL · ${route.days} DAYS`,
      score: urgency,
    });
  }

  if (spare < 20) {
    const ice = system.bodies.find((b) => b.harvestable && !b.harvested);
    if (ice) moves.push({ kind: 'refuel', title: `HARVEST ICE ON ${ice.name.toUpperCase()}`, gain: '+22 FUEL', cost: '1 DAY', score: 50 });
  }
  return moves;
}

/** The two best moves of different kinds, best first (fewer when fewer are open). */
export function adviseNextMoves(game) {
  const moves = priceMoves(game).sort((a, b) => b.score - a.score);
  // Carrying a lot of unsent data far from a relay, the real question is greed or safety: the
  // best paying move beside the run home.
  const home = moves.find((m) => m.kind === 'upload');
  if (home && game.expedition.dataCargo >= 1000 && !home.title.startsWith('DOCK')) {
    const greed = moves.find((m) => m.kind !== 'upload');
    return greed ? [greed, home] : [home];
  }
  const picked = [];
  for (const m of moves) {
    if (picked.some((p) => p.kind === m.kind)) continue;
    picked.push(m);
    if (picked.length === 2) break;
  }
  return picked;
}

/** On the ground: the best site to drill next (value for the drive), and the way back up. */
export function adviseSurfaceMoves(game) {
  const { surface, rover, system } = game;
  const moves = [];
  for (const site of surface.sites) {
    if (site.sampled) continue;
    if (Math.hypot(site.x - rover.x, site.y - rover.y) < ROVER.sampleRange) continue;
    const metres = Math.hypot(site.x - rover.x, site.y - rover.y);
    const data = SITE_KINDS[site.kind].data * system.multiplier;
    const battery = (metres / (ROVER.maxSpeed * 0.7)) * ROVER.drainPerSecond;
    const risky = surface.hazards.some((hz) => distanceToSegment(hz.x, hz.y, rover.x, rover.y, site.x, site.y) < hz.r);
    moves.push({
      kind: 'site',
      title: `DRILL ${SITE_KINDS[site.kind].label}`,
      gain: `+${fmt(data)} DATA`,
      cost: `${Math.round(metres / 10) * 10} M · ${Math.ceil(battery)}% BATTERY${risky ? ' · HAZARD ON ROUTE' : ''}`,
      score: data / (battery + 5) - (risky ? 3 : 0),
    });
  }
  moves.sort((a, b) => b.score - a.score);
  const best = moves.slice(0, 1);
  best.push({ kind: 'lift', title: 'LIFT OFF FROM THE LANDER', gain: `KEEP ${fmt(game.expedition.dataCargo)} DATA ABOARD`, cost: `${LANDING.ascentFuel} FUEL · BACK TO ORBIT`, score: 0 });
  return best;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
