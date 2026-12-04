// Every tuning number and colour of Farwake Survey in one place. The game is drawn at a fixed
// logical size (VIEW) and scaled to the window, so every pixel figure below is a 1280x720 pixel.

export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const BEST_KEY = 'farwake-survey.best';
export const SHIP_NAME = 'KESTREL-9';
export const GAME_TITLE = 'FARWAKE SURVEY';

/** The expedition's clock and its hard limits. */
export const EXPEDITION = {
  maxDays: 40,
  secondsPerDay: 25,
  harvestDays: 1,
  dockDays: 1,
};

/** The ship's body, engine and tanks before any upgrade. */
export const SHIP = {
  maxFuel: 100,
  maxHull: 100,
  turnRate: 3.4,
  thrust: 115,
  boostThrust: 240,
  brakeThrust: 170,
  fuelPerSecond: 1.1,
  boostFuelPerSecond: 3.2,
  brakeFuelPerSecond: 1.0,
  radius: 14,
  lowFuel: 25,
};

/** Gravity and the integrator. GM values are in px^3/s^2. */
export const PHYSICS = {
  starGM: 5.2e6,
  planetGMPerRadius2: 110,
  softening: 30,
  trajectorySeconds: 7,
  trajectoryStep: 1 / 20,
  impactDamagePerSpeed: 0.12,
  safeImpactSpeed: 45,
  bounce: 0.45,
};

/** The scanner: reach, time on target and the rings it sends out. */
export const SCANNER = {
  range: 300,
  baseSeconds: 2.6,
  decayPerSecond: 0.35,
  waveEvery: 0.32,
  waveSpeed: 520,
};

/** Hazards that wear the hull while the ship is inside them (hull per second). */
export const HAZARD = {
  coronaFactor: 2.3,
  coronaDamage: 9,
  heatFactor: 2.1,
  heatDamage: 3.5,
  radiationRadius: 270,
  radiationDamage: 2.6,
};

/** What the context key E does near each kind of site. */
export const ACTIONS = {
  dockRange: 110,
  dockMaxSpeed: 90,
  harvestRange: 150,
  harvestFuel: 22,
  skimFuelPerSecond: 14,
  skimHullPerSecond: 5,
  skimLimit: 34,
  salvageHull: 28,
  relayFuel: 45,
  relayHull: 35,
  organicHull: 15,
  fullSurveyBonus: 0.25,
};

/** Data multiplier by depth in the cluster: the further out, the more a scan is worth. */
export const DEPTH_MULTIPLIER = [1, 1.5, 2, 3, 4];
export const HIDDEN_MULTIPLIER = 3.5;

/** Final ratings by data uploaded. */
export const RATINGS = [
  { min: 8000, grade: 'S', title: 'LEGENDARY SURVEY' },
  { min: 5000, grade: 'A', title: 'MASTER CARTOGRAPHER' },
  { min: 3000, grade: 'B', title: 'DEEP SURVEYOR' },
  { min: 1500, grade: 'C', title: 'FIELD SURVEYOR' },
  { min: 0, grade: 'D', title: 'CADET' },
];

/** The instrument palette: amber for warnings and finds, cyan for the scanner. */
export const COLORS = {
  space: '#04060d',
  panel: 'rgba(8, 14, 26, 0.78)',
  panelEdge: 'rgba(120, 190, 230, 0.35)',
  text: '#d9e8f5',
  dim: '#7f97ad',
  cyan: '#4fe3ff',
  cyanDim: 'rgba(79, 227, 255, 0.35)',
  amber: '#ffb347',
  amberDim: 'rgba(255, 179, 71, 0.35)',
  red: '#ff5a5a',
  green: '#6dff9e',
  violet: '#c48bff',
  fuel: '#ffb347',
  hull: '#6dff9e',
  day: '#4fe3ff',
  data: '#c48bff',
};

export const FONT = {
  ui: '"Bahnschrift", "DIN Alternate", "Segoe UI", "Helvetica Neue", Arial, sans-serif',
  mono: '"Consolas", "SF Mono", "Menlo", "DejaVu Sans Mono", monospace',
};

/** Star classes: core colour, glow colour, radius and how they light their worlds. */
export const STAR_TYPES = {
  yellow: { label: 'G-CLASS STAR', core: '#fff6d8', glow: '#ffcf6a', radius: 70 },
  orange: { label: 'K-CLASS STAR', core: '#ffe2c0', glow: '#ff8f3c', radius: 62 },
  red: { label: 'RED DWARF', core: '#ffd0c0', glow: '#ff4d3a', radius: 48 },
  blue: { label: 'BLUE GIANT', core: '#eef6ff', glow: '#5aa8ff', radius: 92 },
  white: { label: 'WHITE STAR', core: '#ffffff', glow: '#cfe4ff', radius: 58 },
  pulsar: { label: 'PULSAR', core: '#ffffff', glow: '#8af3ff', radius: 30 },
};

/** Planet types: name shown on scan, colour ramp (dark to light), atmosphere and data value. */
export const PLANET_TYPES = {
  ocean: { label: 'OCEAN WORLD', ramp: ['#06204a', '#0b4c8c', '#1b7fc4', '#e9f4ff'], atmosphere: '#6fc8ff', value: 140, clouds: true },
  ice: { label: 'ICE WORLD', ramp: ['#5d7f98', '#a7cbe0', '#dff3ff', '#ffffff'], atmosphere: '#bfefff', value: 70, clouds: false },
  lava: { label: 'MOLTEN WORLD', ramp: ['#1a0504', '#4a1208', '#ff4a12', '#ffd36b'], atmosphere: '#ff7a3a', value: 80, clouds: false },
  gas: { label: 'GAS GIANT', ramp: ['#6b3d1e', '#c47f45', '#ecc48d', '#fff0d4'], atmosphere: '#ffd59a', value: 90, clouds: false },
  violetGas: { label: 'GAS GIANT', ramp: ['#2a1650', '#5c3a9c', '#a982e0', '#efe2ff'], atmosphere: '#c9a6ff', value: 90, clouds: false },
  desert: { label: 'DUNE WORLD', ramp: ['#5a3418', '#a4652e', '#d9a05a', '#f6d9a3'], atmosphere: '#ffcf8f', value: 55, clouds: false },
  crystal: { label: 'CRYSTAL WORLD', ramp: ['#102a2a', '#1f7a72', '#5ff2d8', '#e6fffa'], atmosphere: '#7dffe6', value: 170, clouds: false },
  jungle: { label: 'VERDANT WORLD', ramp: ['#0b2a12', '#1d6b2a', '#58b04a', '#d9f7c4'], atmosphere: '#9effc4', value: 150, clouds: true },
  rocky: { label: 'BARREN ROCK', ramp: ['#2b2724', '#5d5650', '#8f877e', '#cfc8bf'], atmosphere: null, value: 40, clouds: false },
  iceMoon: { label: 'ICE MOON', ramp: ['#6b8fa6', '#b7d8ea', '#e8f8ff', '#ffffff'], atmosphere: null, value: 45, clouds: false },
};
