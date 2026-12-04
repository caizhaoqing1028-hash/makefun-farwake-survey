// The scanner: picks the target (the locked one, else the nearest unscanned world in range),
// fills while the scan key is held and the target stays in range, sends rings out from the
// ship, lights the four readings one by one, and finishes with a discovery.
import { SCANNER } from './config.js';
import { isScannable } from './system-gen.js';
import { applyDiscovery, scanReadings } from './discoveries.js';

export function createScanner() {
  return { targetId: -1, lockId: -1, progress: 0, holding: false, waves: [], waveTimer: 0, readings: [], flash: 0 };
}

/** Distance from the ship to the surface of `body`. */
export function surfaceDistance(ship, body) {
  return Math.max(0, Math.hypot(ship.x - body.x, ship.y - body.y) - body.radius);
}

/** The body the scanner would work on now, or null. */
export function findScanTarget(scanner, ship, system) {
  const locked = system.bodies[scanner.lockId];
  if (locked && isScannable(locked) && surfaceDistance(ship, locked) <= ship.scanRange) return locked;
  let best = null;
  let bestDistance = Infinity;
  for (const body of system.bodies) {
    if (!isScannable(body)) continue;
    const d = surfaceDistance(ship, body);
    if (d <= ship.scanRange && d < bestDistance) {
      best = body;
      bestDistance = d;
    }
  }
  return best;
}

/** Seconds a scan of `body` takes with this ship. */
export function scanSeconds(ship, body) {
  const size = body.kind === 'signal' ? 2.4 : body.radius > 60 ? 1.25 : 1;
  return (SCANNER.baseSeconds * size) / ship.scanSpeed;
}

/** Point the scanner at `body` (a click on it); null clears the lock. */
export function lockTarget(scanner, body) {
  scanner.lockId = body ? body.id : -1;
}

/** Start or keep scanning; the scan answers at once with its first ring. */
export function startScan(scanner, target) {
  if (scanner.targetId !== target.id) {
    scanner.targetId = target.id;
    scanner.progress = 0;
    scanner.readings = scanReadings(target);
    scanner.waveTimer = 0;
  }
}

/**
 * Advance the scanner by dt. `holding` is the scan key. Returns { card, ping, started } where
 * card is the finished discovery (or null) and ping is true on the frame a ring leaves the ship.
 */
export function updateScanner(game, holding, dt) {
  const { scanner, ship, system } = game;
  const target = findScanTarget(scanner, ship, system);
  scanner.holding = holding && target !== null;
  let ping = false;
  let card = null;
  for (const wave of scanner.waves) wave.r += SCANNER.waveSpeed * dt;
  scanner.waves = scanner.waves.filter((w) => w.r < w.max);
  scanner.flash = Math.max(0, scanner.flash - dt * 1.4);

  if (scanner.holding) {
    startScan(scanner, target);
    scanner.progress += dt / scanSeconds(ship, target);
    scanner.waveTimer -= dt;
    if (scanner.waveTimer <= 0) {
      scanner.waveTimer = SCANNER.waveEvery;
      scanner.waves.push({ r: 10, max: Math.hypot(ship.x - target.x, ship.y - target.y) + target.radius + 30, targetId: target.id });
      ping = true;
    }
    if (scanner.progress >= 1) {
      target.scanned = true;
      scanner.progress = 0;
      scanner.targetId = -1;
      scanner.flash = 1;
      if (scanner.lockId === target.id) scanner.lockId = -1;
      card = applyDiscovery(game, target);
    }
  } else if (scanner.progress > 0) {
    scanner.progress = Math.max(0, scanner.progress - SCANNER.decayPerSecond * dt);
    if (scanner.progress === 0) scanner.targetId = -1;
  }
  return { card, ping, target };
}

/** How many of the four readings have lit up. */
export function readingsShown(scanner) {
  return Math.min(4, Math.floor(scanner.progress * 4.4));
}
