// Route planning over the known lanes: the cheapest way, in fuel, from where the ship is to the
// nearest relay, where its data is safe. The HUD shows it so every jump outward is weighed
// against the way back.
import { otherEnd } from './cluster-gen.js';
import { jumpFuelCost } from './ship.js';

/** Systems that hold a relay station (home among them). */
function relaySystems(cluster) {
  return new Set(cluster.systems.filter((s) => s.specials.includes('relay')).map((s) => s.id));
}

/**
 * The cheapest known route from system `fromId` to a relay: { jumps, fuel, days, to } with `to`
 * the relay's system, or null when no relay can be reached on known lanes.
 */
export function routeToRelay(game, fromId = game.system.id) {
  const { cluster, ship } = game;
  const relays = relaySystems(cluster);
  const best = new Map([[fromId, { fuel: 0, days: 0, jumps: 0 }]]);
  const open = [fromId];
  while (open.length > 0) {
    open.sort((a, b) => best.get(a).fuel - best.get(b).fuel);
    const id = open.shift();
    const here = best.get(id);
    if (relays.has(id)) return { ...here, to: cluster.systems[id] };
    for (const lane of cluster.lanes) {
      if (lane.hidden || (lane.a !== id && lane.b !== id)) continue;
      const next = otherEnd(lane, id);
      const cost = { fuel: here.fuel + jumpFuelCost(ship, lane), days: here.days + lane.days, jumps: here.jumps + 1 };
      const known = best.get(next);
      if (!known || cost.fuel < known.fuel) {
        best.set(next, cost);
        if (!open.includes(next)) open.push(next);
      }
    }
  }
  return null;
}
