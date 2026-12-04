// Newtonian flight inside a system: turning, thrust, the brake, the star's and every world's
// pull, collisions, hazards that wear the hull, and the predicted path drawn ahead of the ship.
import { PHYSICS, SHIP } from './config.js';
import { bodyPositionAt } from './system-gen.js';
import { damageHull, spendBurnFuel } from './ship.js';

const EDGE_PULL = 70;
/** Hull a graze of the star costs. */
const STAR_HIT = 22;

/** Gravitational acceleration at (x, y) at system time t, from the star and every world. */
export function applyGravity(system, x, y, t, positions) {
  const soft2 = PHYSICS.softening * PHYSICS.softening;
  let r2 = x * x + y * y + soft2;
  let inv = system.starGM / (r2 * Math.sqrt(r2));
  let ax = -x * inv;
  let ay = -y * inv;
  for (let i = 0; i < system.bodies.length; i += 1) {
    const body = system.bodies[i];
    if (body.gm <= 0) continue;
    const p = positions ? positions[i] : bodyPositionAt(system, body, t);
    const dx = p.x - x;
    const dy = p.y - y;
    r2 = dx * dx + dy * dy + soft2;
    inv = body.gm / (r2 * Math.sqrt(r2));
    ax += dx * inv;
    ay += dy * inv;
  }
  const r = Math.hypot(x, y);
  if (r > system.edge) {
    ax -= (x / r) * EDGE_PULL;
    ay -= (y / r) * EDGE_PULL;
  }
  return { ax, ay };
}

/** Push the ship out of anything solid it has run into; returns the body hit (or 'star') and the impact speed. */
function resolveCollisions(ship, system) {
  const starR = system.starRadius + SHIP.radius;
  const d = Math.hypot(ship.x, ship.y);
  if (d < starR) {
    // Grazing the star: a fixed, heavy toll, and the flare throws the ship clear of the well
    // (fast enough to climb out), so a mistake costs hull but never traps the ship.
    const nx = ship.x / (d || 1);
    const ny = ship.y / (d || 1);
    const escape = Math.sqrt((2 * system.starGM) / starR) * 0.75;
    ship.x = nx * starR;
    ship.y = ny * starR;
    ship.vx = nx * escape;
    ship.vy = ny * escape;
    return { body: 'star', speed: escape };
  }
  for (const body of system.bodies) {
    if (body.kind !== 'planet' && body.kind !== 'moon') continue;
    const dx = ship.x - body.x;
    const dy = ship.y - body.y;
    const dist = Math.hypot(dx, dy);
    const min = body.radius + SHIP.radius;
    if (dist >= min) continue;
    const nx = dx / (dist || 1);
    const ny = dy / (dist || 1);
    const vn = ship.vx * nx + ship.vy * ny;
    ship.x = body.x + nx * min;
    ship.y = body.y + ny * min;
    // A soft touch just slides along the surface; a real impact bounces.
    const bounce = -vn > PHYSICS.safeImpactSpeed ? PHYSICS.bounce : 0;
    if (vn < 0) {
      ship.vx -= (1 + bounce) * vn * nx;
      ship.vy -= (1 + bounce) * vn * ny;
    }
    return { body, speed: Math.abs(vn) };
  }
  return null;
}

/** Hull lost per second to whatever the ship is flying through, and what that is. */
export function hazardAt(system, x, y) {
  const coronaR = system.starRadius * 2.3;
  const d = Math.hypot(x, y);
  if (d < coronaR) return { name: 'STELLAR CORONA', dps: 9 * (1 - d / coronaR) + 2 };
  for (const body of system.bodies) {
    if (!body.hazard) continue;
    if (Math.hypot(x - body.x, y - body.y) < body.hazard.radius) {
      return { name: body.hazard.kind === 'heat' ? 'HEAT BLOOM' : 'RADIATION BELT', dps: body.hazard.dps };
    }
  }
  return null;
}

/**
 * Advance the ship by dt under `controls` ({ turn, thrust, boost, brake }). Returns what happened:
 * { impact, burning, dry } so the game can shake the camera, play sounds and spawn exhaust.
 */
export function stepFlight(ship, system, controls, dt) {
  ship.angle += controls.turn * SHIP.turnRate * dt;
  ship.turning = controls.turn;
  const wantsBurn = controls.thrust || controls.brake;
  const fuelled = wantsBurn ? spendBurnFuel(ship, controls, dt) : true;
  ship.thrusting = controls.thrust && fuelled;
  ship.boosting = ship.thrusting && controls.boost;
  ship.braking = controls.brake && fuelled;

  let ax = 0;
  let ay = 0;
  if (ship.thrusting) {
    const power = ship.boosting ? SHIP.boostThrust : SHIP.thrust;
    ax += Math.cos(ship.angle) * power;
    ay += Math.sin(ship.angle) * power;
  }
  if (ship.braking) {
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > 4) {
      ax -= (ship.vx / speed) * SHIP.brakeThrust * 1;
      ay -= (ship.vy / speed) * SHIP.brakeThrust * 1;
    } else {
      ship.vx = 0;
      ship.vy = 0;
    }
  }
  const g = applyGravity(system, ship.x, ship.y, system.time);
  ship.vx += (ax + g.ax) * dt;
  ship.vy += (ay + g.ay) * dt;
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;

  const impact = resolveCollisions(ship, system);
  if (impact) {
    impact.damage = impact.body === 'star' ? STAR_HIT : Math.max(0, impact.speed - PHYSICS.safeImpactSpeed) * PHYSICS.impactDamagePerSpeed;
    damageHull(ship, impact.damage);
  }
  const hazard = hazardAt(system, ship.x, ship.y);
  ship.hazardName = hazard ? hazard.name : null;
  if (hazard) damageHull(ship, hazard.dps * dt);
  ship.damageFlash = Math.max(0, ship.damageFlash - dt * 1.5);
  return { impact, burning: ship.thrusting || ship.braking, dry: wantsBurn && !fuelled };
}

/**
 * Where the ship will coast with no burn over the next `seconds`: a list of points, and the
 * body it would hit first (or null). Bodies move on their orbits during the look-ahead.
 */
export function planTrajectory(ship, system, seconds = PHYSICS.trajectorySeconds, step = PHYSICS.trajectoryStep) {
  let x = ship.x;
  let y = ship.y;
  let vx = ship.vx;
  let vy = ship.vy;
  const points = [{ x, y }];
  const positions = system.bodies.map(() => ({ x: 0, y: 0 }));
  const steps = Math.round(seconds / step);
  for (let i = 1; i <= steps; i += 1) {
    const t = system.time + i * step;
    for (let b = 0; b < system.bodies.length; b += 1) positions[b] = bodyPositionAt(system, system.bodies[b], t);
    const g = applyGravity(system, x, y, t, positions);
    vx += g.ax * step;
    vy += g.ay * step;
    x += vx * step;
    y += vy * step;
    points.push({ x, y });
    if (Math.hypot(x, y) < system.starRadius + SHIP.radius) return { points, impact: { name: system.name.toUpperCase() + ' STAR', x, y } };
    for (let b = 0; b < system.bodies.length; b += 1) {
      const body = system.bodies[b];
      if (body.kind !== 'planet' && body.kind !== 'moon') continue;
      if (Math.hypot(x - positions[b].x, y - positions[b].y) < body.radius + SHIP.radius) return { points, impact: { name: body.name, x, y } };
    }
  }
  return { points, impact: null };
}
