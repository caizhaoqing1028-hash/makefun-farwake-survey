# Farwake Survey

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/caizhaoqing1028-hash/makefun-farwake-survey/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/caizhaoqing1028-hash/makefun-farwake-survey/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

A space exploration game for the desktop browser. You fly the survey ship **Kestrel-9** out of
Wake Station into the Farwake Cluster, a cluster no one has charted, where something deep inside
keeps repeating a signal. You have **40 days** and one tank.

- **Two views of one flight**: the pilot's 3D view behind the ship (the default) and the tactical
  map from above; V switches between them at any moment, the rules are the same in both. On the
  ground the rover drives a 3D landscape raised from the world's own height field.
- **Fly** with real momentum: thrust, turn, brake, boost. Stars and worlds pull on the ship; the
  dotted line ahead shows where you will coast, and warns of an impact.
- **Scan** worlds and sites by holding Space in scanner range: rings go out, four readings light
  up, and a discovery card shows what you found and what it is worth.
- **Discoveries change your next move**: ice to harvest for fuel, gas giants to skim (fuel in,
  hull out), wrecks to salvage, anomalies that upgrade the ship (choose one of three), relics that
  reveal a hidden system or a shortcut lane on the star map, and the Lattice, the signal's source.
- **Routes are decisions**: every jump lane costs fuel and days; deeper systems multiply the data
  each scan earns (x1 at home to x4 at the signal, x3.5 in the hidden system); surveying every body
  in a system pays a 25% bonus.
- **Land and drive**: worlds with solid ground (rock, dunes, ice, lava, crystal, jungle) can be
  landed on once scanned. A six-wheeled rover drives the generated surface, with its own battery,
  to mineral veins, ice lenses, ancient ruins, crashed probes and living colonies, and drills
  each for data, fuel or hull, past lava pools, radiation fields, crevasses and dust storms.
  Descent and climb cost fuel, and the clock keeps running on the ground.
- **Weather that comes and goes** (game/src/weather.js): every world's air turns between calm,
  gusts and storms (blizzards, dust storms, ash storms, shard storms, spore squalls) on a schedule
  drawn from its seed. A storm is called eight seconds out: a warning sign rises over the rover's
  cab with a countdown, the rover panel's gauge turns amber, and the alarm sounds. While it blows
  the rover is slowed by up to 42% and drains its battery more than twice as fast, so you drill
  through it, run for the next site before it lands, or wait it out.
- **The survey computer prices your next move**: from what the ship carries and knows, it puts the
  two best moves side by side (land and drill this world, survey the rest of the system, jump to a
  deeper or revealed system, run home to a relay, refuel), each with what it pays and what it
  costs in fuel and days; on the ground it weighs the next site against lifting off.
- **Survey contracts**: each expedition draws three side jobs (drill ancient ruins, skim the gas
  giants, reach the hidden system, fully survey a deep system...) that pay a data bonus, and pull the
  route one way or another.
- **The way home is always on the gauge**: the fuel gauge marks the fuel the cheapest route to a
  relay needs, and the ship panel names the nearest relay, its jumps, fuel and days.
- **Data is only safe once uploaded** at a relay station. Lose the hull, run dry or hit day 40 and
  whatever is still in the ship's memory is lost. Decode the signal and upload it to win.

How it looks, and where it comes from:

- **Worlds are painted per pixel on the GPU** (game/src/world-shaders.js): seeded 3D gradient
  noise and fBm, Worley cells for craters and crystal facets, bump-mapped relief, sun glints on
  seas, drifting cloud decks that shadow the ground, glowing lava channels, banded gas giants with
  a storm, rings of thousands of ringlets that shadow their planet and fall into its shadow, a
  boiling star and a warped-nebula sky. The same shaders render the worlds in the map view and on
  the discovery card, and the map view's ship is the 3D model seen from above.
- **The ship, Kestrel-9, was modelled in Blender by a script** (art/build_kestrel.py: lofted hull,
  ring antennas, foil tanks, radiators, engine bell) and exported as a small binary mesh
  (game/assets/kestrel.bin); in game its hull is plated, reflective and lit.
- **The ground in 3D** (game/src/surface-view-3d.js): the surface's height field as terrain,
  painted per pixel with each world's palette and its hazards (flowing lava pools, radiation
  rings, crevasses, dust, bogs), under a sky that suits the air with the system's star and a
  giant world hanging over the horizon. The terrain casts sun shadows (marched through a height
  texture), breaks into ridged bedrock with strata, runs with erosion gullies down every slope,
  holds mist in its valleys and is strewn with scree and frost-capped boulders. Snow, blowing sand,
  ash and embers, crystal motes or spores fill the air, thicker as the weather rises, under a
  cloud deck. The rover (rounded plated panels, lathe-turned tyres, fenders, a finned RTG, a
  parabolic dish, a jointed drill arm), the lander (crinkled foil, sprung legs, ladder, RCS quads)
  and every kind of site (six-sided crystal clusters, ruins, probes, colonies) are modelled.
- **Smooth at 60 fps**: the simulation runs in fixed steps and motion is drawn between them, the
  cameras ease by time rather than by frame, and the render scale steps down on a slower GPU to
  hold the frame rate.
- **A camera pipeline** (game/src/post-3d.js): multisampled HDR, a five-level bloom, a filmic
  tone curve, a lens's colour fringe, film grain and a vignette, and frosted glass: under the
  instrument plates the view is blurred, as seen through a pane; in flight, dust streaks past,
  the exhaust is a flickering shader plume, the scan is a holographic dial and the star flares.
- **three.js r170** is vendored in game/vendor/ (MIT, licence beside it). Without WebGL2 the game
  falls back to its painted 2D look. Every sound is synthesised with WebAudio; there are no
  downloaded images, audio files or fonts.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Thrust |
| A D / ← → | Turn |
| S / ↓ | Brake |
| Shift | Boost (burns more fuel) |
| Space / right mouse | Hold to scan |
| Left click | Lock a scan target |
| E | Dock (upload, refuel, repair) · harvest ice · hold to skim a gas giant · salvage |
| L | Land on a scanned world (then W A S D drive, hold Space to drill, E at the lander lifts off, R winches a flat rover home) |
| V | Pilot's 3D view / tactical map view |
| M | Star map and jumps (the clock stops while you plan) |
| Mouse wheel | Zoom |
| H | Hide or show the instruments, for a clean view |
| P / Esc | Pause · N: sound on/off |

## Run it

```
node serve.ts            # serves game/ on http://localhost:8080
```

`?seed=N` fixes the cluster. `?shot=pilot|deep|flight|surface|starmap|discovery|report` stages a screenshot scene by
playing a real expedition forward with the game's own rules; `node tools/take-shots.mjs` renders
the four scenes in shots.json with headless Chrome into screenshots/.

## Layout

```
game/index.html, styles.css     the page: the 3D canvas under the 2D one
game/src/main.js                boot, loop, screens
game/src/pilot-view-3d.js       the pilot's 3D view (three.js) and the planet portraits for 2D
game/src/world-shaders.js       GLSL: worlds, rings, atmospheres, the star, the sky, point stars
game/src/post-3d.js             HDR buffer, bloom, tone curve, letterbox
game/src/surface-view-3d.js     the ground in 3D: terrain, sky, rover, lander, sites
game/src/hud-bar.js             the cockpit instruments over the 3D view
game/src/game.js                the expedition object and its rules (flight step, E actions, jumps)
game/src/cluster-gen.js         the cluster: systems by depth, lanes and their costs, the secrets
game/src/system-gen.js          one system: star, worlds, moons, sites; orbits over time
game/src/flight-physics.js      thrust, gravity, collisions, hazards, trajectory prediction
game/src/ship.js                fuel, hull, upgrades
game/src/scanner.js             targets, scan progress, rings, readings
game/src/discoveries.js         what each find is, is worth and changes
game/src/survey-log.js          the log of finds and events
game/src/expedition.js          days, data upload, endings, score and rating
game/src/starmap.js             the star map view and jump planning
game/src/contracts.js           survey contracts: drawn per expedition, tracked, paid
game/src/route-planner.js       cheapest known route to a relay
game/src/advisor.js             the survey computer: prices the moves open now, shows the best two
game/src/ui-kit.js              the instrument look: survey plates, gauges, scale bars, keycaps
game/src/surface-gen.js         a world's surface: height field, sites, hazards, boulders
game/src/rover.js               the rover: driving, battery, tracks, drilling
game/src/weather.js             surface weather: storm schedule, warnings, what a storm does
game/src/landing.js             descent, the surface step, lift-off, the winch
game/src/draw-surface.js,       drawing the ground, hazards, lander, sites and rover,
  surface-hud.js                  and the instruments on the surface
game/src/draw-*.js, hud.js,     drawing: sky, star, planets, sites, ship, flight scene,
  discovery-card.js, screens.js   instruments, discovery card, title, warp, report
game/src/sound.js               WebAudio synthesis
game/src/input.js, camera.js,   keyboard and mouse, the camera, sparks,
  particles.js, rng.js, names.js  seeded randomness and noise, invented names
game/src/shots.js               ?shot= screenshot scenes
game/assets/kestrel.bin         the ship's mesh, written by art/build_kestrel.py in Blender
game/vendor/                    three.js r170 (MIT)
main.ts                         hands the entry in (copies game/ and screenshots/, writes dossier.json)
```

MIT licensed.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards</sub>
