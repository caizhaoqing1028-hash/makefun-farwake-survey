// The survey ship Kestrel-9: its tanks, hull and the upgrades anomalies grant. Flight physics
// moves it; this file decides what each burn costs and what each hit takes off.
import { SCANNER, SHIP } from './config.js';

/** Upgrades an anomaly can offer: three are drawn, one is kept. */
export const UPGRADES = [
  { id: 'array', name: 'LONG-BASELINE ARRAY', detail: 'Scanner range +50%', apply: (ship) => { ship.scanRange *= 1.5; } },
  { id: 'tanks', name: 'EXPANDED TANKS', detail: 'Max fuel +35, tanks topped up', apply: (ship) => { ship.maxFuel += 35; ship.fuel = Math.min(ship.maxFuel, ship.fuel + 35); } },
  { id: 'ion', name: 'ION INJECTORS', detail: 'Engines burn 35% less fuel', apply: (ship) => { ship.burnFactor *= 0.65; } },
  { id: 'plating', name: 'ABLATIVE PLATING', detail: 'Max hull +40, hull repaired', apply: (ship) => { ship.maxHull += 40; ship.hull = ship.maxHull; } },
  { id: 'sweep', name: 'FAST-SWEEP SCANNER', detail: 'Scans finish 60% faster', apply: (ship) => { ship.scanSpeed *= 1.6; } },
  { id: 'lanes', name: 'LANE CALCULATOR', detail: 'Jumps cost 30% less fuel', apply: (ship) => { ship.jumpFactor *= 0.7; } },
];

export function createShip() {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    fuel: SHIP.maxFuel,
    maxFuel: SHIP.maxFuel,
    hull: SHIP.maxHull,
    maxHull: SHIP.maxHull,
    scanRange: SCANNER.range,
    scanSpeed: 1,
    burnFactor: 1,
    jumpFactor: 1,
    upgrades: [],
    thrusting: false,
    boosting: false,
    braking: false,
    turning: 0,
    damageFlash: 0,
    hazardName: null,
  };
}

/** Fuel one second of the given burn takes. */
export function burnRate(ship, { thrust, boost, brake }) {
  let rate = 0;
  if (thrust) rate += boost ? SHIP.boostFuelPerSecond : SHIP.fuelPerSecond;
  if (brake) rate += SHIP.brakeFuelPerSecond;
  return rate * ship.burnFactor;
}

/** Spend fuel for a burn of `dt` seconds; returns false (and spends nothing) when the tanks are dry. */
export function spendBurnFuel(ship, controls, dt) {
  const cost = burnRate(ship, controls) * dt;
  if (cost <= 0) return true;
  if (ship.fuel <= 0) return false;
  ship.fuel = Math.max(0, ship.fuel - cost);
  return true;
}

export function jumpFuelCost(ship, lane) {
  return Math.round(lane.fuel * ship.jumpFactor);
}

export function addFuel(ship, amount) {
  const before = ship.fuel;
  ship.fuel = Math.min(ship.maxFuel, ship.fuel + amount);
  return ship.fuel - before;
}

export function repairHull(ship, amount) {
  const before = ship.hull;
  ship.hull = Math.min(ship.maxHull, ship.hull + amount);
  return ship.hull - before;
}

export function damageHull(ship, amount) {
  if (amount <= 0) return;
  ship.hull = Math.max(0, ship.hull - amount);
  ship.damageFlash = Math.min(1, ship.damageFlash + amount * 0.08);
}

export function installUpgrade(ship, upgrade) {
  upgrade.apply(ship);
  ship.upgrades.push(upgrade.id);
}

/** Three upgrades the ship does not have yet, drawn with `rng`. */
export function drawUpgradeChoices(ship, rng) {
  const open = UPGRADES.filter((u) => !ship.upgrades.includes(u.id));
  return rng.shuffle(open).slice(0, 3);
}
