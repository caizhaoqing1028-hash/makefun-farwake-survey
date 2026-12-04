// Names for systems, worlds and sites, built from invented syllables so every cluster reads as a
// new, uncharted place. No name is borrowed from another game or setting.

const STARTS = ['Ves', 'Or', 'Thal', 'Cal', 'Ny', 'Brae', 'Ky', 'Sel', 'Mor', 'Ash', 'Iv', 'Quel', 'Tor', 'Ema', 'Hal', 'Zev', 'Lun', 'Pry', 'Deth', 'Aur'];
const MIDDLES = ['', '', 'a', 'e', 'i', 'o', 'ar', 'en', 'is', 'or'];
const ENDS = ['sa', 'rin', 'ix', 'mere', 'dra', 'vel', 'thos', 'na', 'lune', 'ket', 'ra', 'scar', 'wen', 'dun', 'phae', 'cyr'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
const RELAY_NAMES = ['Tern', 'Lantern', 'Waypost', 'Cairn', 'Halyard'];
const WRECK_NAMES = ['Survey Tender Orlo', 'Ore Barge Mesk-4', 'Courier Dawnsparrow', 'Probe Hull K-11', 'Hauler Quiet Ember'];
const RELIC_NAMES = ['Glyph Spire', 'Silent Obelisk', 'Choir Stone', 'Broken Orrery'];
const ANOMALY_NAMES = ['Fold Rift', 'Lensing Knot', 'Bright Absence', 'Echo Bloom'];

/** A pronounceable system name that is not already in `taken`. */
export function makeSystemName(rng, taken) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const name = rng.pick(STARTS) + rng.pick(MIDDLES) + rng.pick(ENDS);
    if (name.length <= 10 && !taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  const fallback = `Sector ${taken.size + 1}`;
  taken.add(fallback);
  return fallback;
}

/** "Vessa III": the planet's place counted out from the star. */
export function makePlanetName(systemName, index) {
  return `${systemName} ${ROMAN[index] ?? String(index + 1)}`;
}

/** "Vessa III-b": moons lettered from b. */
export function makeMoonName(planetName, index) {
  return `${planetName}-${String.fromCharCode(98 + index)}`;
}

export function makeRelayName(rng, index = -1) {
  if (index >= 0) return `Relay ${RELAY_NAMES[index % RELAY_NAMES.length]}`;
  return `Relay ${rng.pick(RELAY_NAMES)}`;
}

export function makeWreckName(rng, index = -1) {
  if (index >= 0) return WRECK_NAMES[index % WRECK_NAMES.length];
  return rng.pick(WRECK_NAMES);
}

export function makeRelicName(rng, index = -1) {
  if (index >= 0) return RELIC_NAMES[index % RELIC_NAMES.length];
  return rng.pick(RELIC_NAMES);
}

export function makeAnomalyName(rng, index = -1) {
  if (index >= 0) return ANOMALY_NAMES[index % ANOMALY_NAMES.length];
  return rng.pick(ANOMALY_NAMES);
}
