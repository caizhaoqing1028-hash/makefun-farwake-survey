// The surface rover: six wheels and a battery. It drives like a car (throttle, reverse, steering
// that bites harder at speed), bumps off boulders, bogs down in hazards, leaves tracks, and
// samples a site when it is parked close and the sample key is held.

export const ROVER = {
  accel: 190,
  reverse: 120,
  maxSpeed: 180,
  steer: 2.5,
  drag: 1.4,
  battery: 100,
  drainPerSecond: 1.6,
  sampleRange: 56,
  sampleSeconds: 1.6,
  landerRange: 80,
  radius: 14,
};

export function createRover(lander) {
  return {
    x: lander.x + 70,
    y: lander.y + 26,
    angle: -0.3,
    speed: 0,
    battery: ROVER.battery,
    maxBattery: ROVER.battery,
    tracks: [],
    trackTimer: 0,
    sampleId: -1,
    sampleProgress: 0,
    sampling: false,
    hazard: null,
    bump: 0,
  };
}

/**
 * Drive the rover for dt seconds. `controls` is { turn, thrust, brake }. `hazard` is the zone it is
 * in (or null); `drag` is the weather's { speed, drain } factors. Returns true when it hit a boulder.
 */
export function stepRover(surface, rover, controls, hazard, dt, drag = { speed: 1, drain: 1 }) {
  const powered = rover.battery > 0;
  const top = ROVER.maxSpeed * (hazard ? hazard.slow : 1) * drag.speed;
  if (powered && controls.thrust) rover.speed += ROVER.accel * dt;
  else if (powered && controls.brake) rover.speed -= (rover.speed > 0 ? ROVER.accel * 1.4 : ROVER.reverse) * dt;
  else rover.speed *= Math.exp(-ROVER.drag * dt);
  rover.speed = Math.max(-top * 0.5, Math.min(top, rover.speed));
  // Steering bites with speed, with a slow pivot when nearly stopped.
  const grip = Math.max(0.35, Math.min(1, Math.abs(rover.speed) / 70)) * Math.sign(rover.speed || 1);
  if (powered) rover.angle += controls.turn * ROVER.steer * grip * dt;
  if (powered && (controls.thrust || controls.brake || controls.turn)) rover.battery = Math.max(0, rover.battery - ROVER.drainPerSecond * drag.drain * dt * (controls.thrust ? 1 : 0.4));

  rover.x += Math.cos(rover.angle) * rover.speed * dt;
  rover.y += Math.sin(rover.angle) * rover.speed * dt;
  rover.x = Math.max(30, Math.min(surface.width - 30, rover.x));
  rover.y = Math.max(30, Math.min(surface.height - 30, rover.y));

  let hit = false;
  for (const b of surface.boulders) {
    const dx = rover.x - b.x;
    const dy = rover.y - b.y;
    const d = Math.hypot(dx, dy);
    const min = b.r + ROVER.radius;
    if (d < min) {
      rover.x = b.x + (dx / (d || 1)) * min;
      rover.y = b.y + (dy / (d || 1)) * min;
      if (Math.abs(rover.speed) > 50) hit = true;
      rover.speed *= -0.25;
    }
  }
  rover.bump = Math.max(0, rover.bump - dt * 2);
  if (hit) rover.bump = 1;

  rover.trackTimer -= dt;
  if (rover.trackTimer <= 0 && Math.abs(rover.speed) > 8) {
    rover.trackTimer = 0.06;
    rover.tracks.push({ x: rover.x, y: rover.y, angle: rover.angle });
    if (rover.tracks.length > 420) rover.tracks.shift();
  }
  return hit;
}

/** The unsampled site the rover is parked close enough to sample, or null. */
export function siteInReach(surface, rover) {
  let best = null;
  let bestD = ROVER.sampleRange;
  for (const site of surface.sites) {
    if (site.sampled) continue;
    const d = Math.hypot(site.x - rover.x, site.y - rover.y);
    if (d < bestD) {
      best = site;
      bestD = d;
    }
  }
  return best;
}

/** The nearest unsampled site (for the guidance arrow), or null. */
export function nearestOpenSite(surface, rover) {
  let best = null;
  let bestD = Infinity;
  for (const site of surface.sites) {
    if (site.sampled) continue;
    const d = Math.hypot(site.x - rover.x, site.y - rover.y);
    if (d < bestD) {
      best = site;
      bestD = d;
    }
  }
  return best;
}

/**
 * Hold the sample key on `site` (or null): fills the drill; returns true on the step it finishes.
 * Moving off the site or letting go lets the progress drain.
 */
export function updateSampling(rover, site, holding, dt) {
  rover.sampling = Boolean(site && holding && Math.abs(rover.speed) < 40);
  if (rover.sampling) {
    if (rover.sampleId !== site.id) {
      rover.sampleId = site.id;
      rover.sampleProgress = 0;
    }
    rover.sampleProgress += dt / ROVER.sampleSeconds;
    if (rover.sampleProgress >= 1) {
      rover.sampleProgress = 0;
      rover.sampleId = -1;
      return true;
    }
  } else {
    rover.sampleProgress = Math.max(0, rover.sampleProgress - dt * 0.6);
    if (rover.sampleProgress === 0) rover.sampleId = -1;
  }
  return false;
}

export function atLander(surface, rover) {
  return Math.hypot(rover.x - surface.lander.x, rover.y - surface.lander.y) < ROVER.landerRange;
}
