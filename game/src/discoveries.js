// What each kind of world or site turns out to be when scanned, the readings that light up during
// the scan, how much survey data it is worth, and what it changes: fuel to harvest, an upgrade
// to choose, a hidden system or a shortcut lane on the starmap, the fold lane home.
import { ACTIONS, PLANET_TYPES } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { revealLane } from './cluster-gen.js';
import { drawUpgradeChoices, repairHull } from './ship.js';

const SITE_INFO = {
  'relic:secret': { label: 'ANCIENT RELIC', value: 120 },
  'relic:shortcut': { label: 'ANCIENT RELIC', value: 120 },
  anomaly: { label: 'SPATIAL ANOMALY', value: 110 },
  wreck: { label: 'DERELICT WRECK', value: 70 },
  signal: { label: 'SIGNAL SOURCE', value: 900 },
};

const TRAITS = {
  ocean: ['Global ocean, 4 km deep', 'Biosignatures in surface water', 'Storm belts at both poles', 'Floating kelp-mats seen from orbit'],
  jungle: ['Canopy covers 70% of land', 'Oxygen-rich atmosphere', 'Bioluminescent night side', 'Migrating herds in the plains'],
  ice: ['Water-ice crust, 12 km thick', 'Subsurface ocean likely', 'Cryovolcanic plumes', 'Ice fields: fuel can be harvested'],
  iceMoon: ['Water-ice surface', 'Ice fields: fuel can be harvested', 'Tidal cracks along the equator'],
  lava: ['Surface above 1,100 K', 'Lava seas on the day side', 'Heat bloom: keep your distance', 'Rich in heavy metals'],
  gas: ['Hydrogen-helium envelope', 'Upper atmosphere can be skimmed for fuel', 'Storm wider than three worlds', 'Ring of ice and dust'],
  violetGas: ['Hydrogen envelope, violet hazes', 'Upper atmosphere can be skimmed for fuel', 'Lightning in the deep bands'],
  desert: ['Dune seas, dry riverbeds', 'Thin CO2 atmosphere', 'Wind-cut canyons', 'Ancient shoreline traced in rock'],
  crystal: ['Silicate crystal spires', 'Radiation belt: hull wears inside', 'Resonant hum on all bands', 'Rare lattice minerals'],
  rocky: ['Cratered, airless', 'Iron-nickel core', 'Old impact basins'],
  'relic:secret': ['Built, not formed', 'Glyphs encode a jump vector', 'Points to a system on no chart'],
  'relic:shortcut': ['Built, not formed', 'Glyphs encode a fold in a lane', 'Shows a shortcut deeper in'],
  anomaly: ['Space folds back on itself', 'Exotic particles on the hull', 'The ship\'s systems learn from it'],
  wreck: ['No crew aboard', 'Hull plating salvageable', 'Flight recorder intact'],
  signal: ['The repeating signal\'s source', 'A lattice older than the stars around it', 'It answers the scan'],
};

const READINGS = {
  default: ['MASS', 'ATMOSPHERE', 'SURFACE', 'COMPOSITION'],
  site: ['MASS', 'EMISSION', 'STRUCTURE', 'ORIGIN'],
};

/** Label, value before the depth multiplier, and the scan's four reading names. */
export function discoveryInfo(body) {
  const site = SITE_INFO[body.discovery];
  if (site) return { label: site.label, base: site.value, readings: READINGS.site };
  const planet = PLANET_TYPES[body.discovery] ?? PLANET_TYPES.rocky;
  return { label: planet.label, base: planet.value, readings: READINGS.default };
}

/** The readings a scan shows, each with the value it settles on. */
export function scanReadings(body) {
  const rng = createRng(hashSeed('readings', body.name));
  const planetLike = body.kind === 'planet' || body.kind === 'moon';
  const atmos = { ocean: 'N2-O2 1.2 bar', jungle: 'N2-O2 1.6 bar', gas: 'H2-He', violetGas: 'H2-CH4', desert: 'CO2 0.1 bar', lava: 'SO2 9 bar', crystal: 'Ar trace', ice: 'N2 trace' };
  if (planetLike) {
    return [
      { name: 'MASS', value: `${(body.radius / 40 * rng.range(0.7, 1.3)).toFixed(2)} Me` },
      { name: 'ATMOSPHERE', value: atmos[body.type] ?? 'NONE' },
      { name: 'SURFACE', value: `${Math.round({ lava: 1180, desert: 330, ocean: 290, jungle: 302, crystal: 240, ice: 120, iceMoon: 95, gas: 140, violetGas: 110 }[body.type] ?? 210 + rng.range(-20, 20))} K` },
      { name: 'COMPOSITION', value: { ocean: 'WATER 71%', jungle: 'BIOMASS', ice: 'H2O ICE', iceMoon: 'H2O ICE', lava: 'BASALT', gas: 'HYDROGEN', violetGas: 'HYDROGEN', desert: 'SILICA', crystal: 'LATTICE', rocky: 'IRON' }[body.type] ?? 'ROCK' },
    ];
  }
  return [
    { name: 'MASS', value: body.kind === 'signal' ? '??? Me' : `${rng.int(2, 90)} kt` },
    { name: 'EMISSION', value: body.kind === 'signal' ? '1.42 GHz PULSE' : body.kind === 'anomaly' ? 'GRAVITIC' : 'LOW' },
    { name: 'STRUCTURE', value: body.kind === 'wreck' ? 'BROKEN HULL' : 'ARTIFICIAL' },
    { name: 'ORIGIN', value: body.kind === 'wreck' ? 'FRONTIER FLEET' : 'UNKNOWN' },
  ];
}

/** Survey data the scan earns: the base value times the system's depth multiplier. */
export function discoveryValue(body, system) {
  return Math.round(discoveryInfo(body).base * system.multiplier);
}

function pickTraits(body) {
  const rng = createRng(hashSeed('traits', body.name));
  const pool = TRAITS[body.discovery] ?? TRAITS.rocky;
  return rng.shuffle(pool).slice(0, Math.min(3, pool.length));
}

/**
 * Apply what scanning `body` reveals to the expedition `game`, and return the discovery card:
 * { body, title, label, traits, value, rewards: [{ text, tone }], choices }.
 */
export function applyDiscovery(game, body) {
  const { cluster, ship, system } = game;
  const info = discoveryInfo(body);
  const value = discoveryValue(body, system);
  const rewards = [{ text: `+${value} SURVEY DATA`, tone: 'data' }];
  let choices = null;
  const traits = pickTraits(body);

  switch (body.discovery) {
    case 'ice':
    case 'iceMoon':
      body.harvestable = true;
      rewards.push({ text: `+${22} FUEL TO HARVEST  [E]`, tone: 'fuel' });
      break;
    case 'gas':
    case 'violetGas':
      body.skimmable = true;
      rewards.push({ text: 'SKIM FUEL IN UPPER ATMOSPHERE  [HOLD E]', tone: 'fuel' });
      break;
    case 'ocean':
    case 'jungle': {
      const hull = repairHull(ship, ACTIONS.organicHull);
      rewards.push({ text: hull > 0 ? `ORGANICS FOR REPAIRS: +${Math.round(hull)} HULL` : 'LIFE: ORGANICS LOGGED FOR HOME', tone: 'hull' });
      break;
    }
    case 'lava':
      rewards.push({ text: 'HEAT BLOOM: HULL WEARS NEARBY', tone: 'warn' });
      break;
    case 'crystal':
      rewards.push({ text: 'RADIATION BELT: HULL WEARS INSIDE', tone: 'warn' });
      break;
    case 'relic:secret': {
      const lanes = cluster.lanes.filter((l) => l.kind === 'secret');
      lanes.forEach((l) => revealLane(cluster, l));
      const hidden = cluster.systems[cluster.hiddenId];
      hidden.revealedBy = body.name;
      rewards.push({ text: `HIDDEN SYSTEM REVEALED: ${hidden.name.toUpperCase()}`, tone: 'reveal' });
      rewards.push({ text: `DATA x${hidden.multiplier} THERE`, tone: 'reveal' });
      game.pendingStarmapPing = hidden.id;
      break;
    }
    case 'relic:shortcut': {
      const lane = cluster.lanes.find((l) => l.kind === 'shortcut');
      revealLane(cluster, lane);
      lane.revealedBy = body.name;
      const a = cluster.systems[lane.a].name.toUpperCase();
      const b = cluster.systems[lane.b].name.toUpperCase();
      rewards.push({ text: `SHORTCUT LANE REVEALED: ${a} > ${b}`, tone: 'reveal' });
      game.pendingStarmapPing = lane.b;
      break;
    }
    case 'anomaly':
      choices = drawUpgradeChoices(ship, createRng(hashSeed(cluster.seed, 'upgrade', body.name)));
      rewards.push({ text: 'CHOOSE ONE SHIP UPGRADE', tone: 'reveal' });
      break;
    case 'wreck': {
      body.salvageable = true;
      rewards.push({ text: '+28 HULL TO SALVAGE  [E]', tone: 'hull' });
      const target = cluster.systems.find((s) => !s.visited && !s.charted && !s.hidden && !s.isSignal) ?? null;
      if (target) {
        target.charted = true;
        rewards.push({ text: `FLIGHT LOG CHARTS ${target.name.toUpperCase()}`, tone: 'reveal' });
      }
      break;
    }
    case 'signal': {
      game.expedition.signalDecoded = true;
      const fold = cluster.lanes.find((l) => l.kind === 'fold');
      revealLane(cluster, fold);
      rewards.push({ text: 'SIGNAL DECODED', tone: 'reveal' });
      rewards.push({ text: 'FOLD LANE HOME OPENED: UPLOAD AT A RELAY TO WIN', tone: 'reveal' });
      game.pendingStarmapPing = cluster.homeId;
      break;
    }
    default:
      break;
  }
  return { body, title: body.name, label: info.label, traits, value, base: info.base, multiplier: system.multiplier, readings: scanReadings(body), rewards, choices, systemName: system.name };
}
