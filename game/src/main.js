// Boot, the one loop and the screens: title, flight, star map, discovery card, warp, pause and
// the expedition report. Flight advances in fixed 1/60 s steps; everything is drawn at 1280x720
// and scaled to fit the window. ?seed=N fixes the cluster; ?shot=NAME stages a screenshot scene
// (see shots.js), paints it and sets window.__shotReady.
import { createPortraits, createView3D, renderView3D, skySeed, warmView3D } from './pilot-view-3d.js';
import { createGame, beginJump, chooseUpgrade, dismissCard, getSystem, isStranded, jumpCheck, updateFlight, updateWarp, useContextAction, toast } from './game.js';
import { LANDING, atLander, landOn, liftOff, updateSurface, winchRover } from './landing.js';
import { nearestOpenSite } from './rover.js';
import { drawStarmap, jumpButtonRect, systemAt } from './starmap.js';
import { drawDiscoveryCard, choiceRect } from './discovery-card.js';
import { drawSiteLabel, drawSurfaceScene } from './draw-surface.js';
import { renderSurface3D } from './surface-view-3d.js';
import { drawGroundHud, drawSurfaceHud, drawWeatherWarning } from './surface-hud.js';
import { drawHud, drawToasts } from './hud.js';
import { drawFlightScene } from './draw-flight.js';
import { planTrajectory } from './flight-physics.js';
import { findScanTarget, lockTarget } from './scanner.js';
import { callTow, finalScore, rateExpedition } from './expedition.js';
import { drawPauseScreen, drawReportScreen, drawTitleScreen, drawWarp } from './screens.js';
import { createNebula, createStarfield, drawSky, hslToRgb } from './draw-space.js';
import { usePlanetPortraits } from './draw-planets.js';
import { useShipSprite } from './draw-ship.js';
import { createCamera, screenToWorld, snapCamera, updateCamera, zoomCamera } from './camera.js';
import { createInput } from './input.js';
import { createSound } from './sound.js';
import { loadBest, saveBest } from './save.js';
import { stageShot, stageTitleScene } from './shots.js';
import { LOG_BOX, MAP_BOX, drawCockpitHud } from './hud-bar.js';
import { glass } from './ui-kit.js';
import { drawAnomaly, drawRelic, drawSignalSource, drawStation, drawWreck } from './draw-sites.js';
import { createRng, hashSeed } from './rng.js';
import { COLORS, FONT, SHIP, STEP, VIEW } from './config.js';

const MAX_FRAME = 0.25;
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const ctx = canvas.getContext('2d');
let box = { x: 0, y: 0, w: VIEW.width, h: VIEW.height };
let dpr = 1;

/** Fit the 16:9 picture inside the window, letterboxed. */
function resize() {
  dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const scale = Math.min(w / VIEW.width, h / VIEW.height);
  box = { w: VIEW.width * scale, h: VIEW.height * scale, x: (w - VIEW.width * scale) / 2, y: (h - VIEW.height * scale) / 2 };
}

function beginPaint(clear = false) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (clear) ctx.clearRect(0, 0, canvas.width, canvas.height);
  else {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const s = (box.w / VIEW.width) * dpr;
  ctx.setTransform(s, 0, 0, s, box.x * dpr, box.y * dpr);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, VIEW.width, VIEW.height);
  ctx.clip();
}

const view = { starfield: null, nebula: null, nebulaFor: -1, view3d: null };
const canvas3d = document.getElementById('view3d');
// WebGL2 draws the pilot's view and the shader-painted worlds in the 2D views; without it the
// game keeps its painted 2D look.
const hasWebGL2 = (() => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
})();
const portraits = hasWebGL2 ? createPortraits() : null;
if (portraits) {
  usePlanetPortraits(portraits);
  useShipSprite(portraits.ship);
}

/** The pilot's 3D view, made on first use (it starts WebGL and loads the ship's model). */
function pilotView() {
  if (!view.view3d) view.view3d = createView3D(canvas3d, { hslToRgb, sites: { station: drawStation, relic: drawRelic, anomaly: drawAnomaly, wreck: drawWreck, signal: drawSignalSource } });
  return view.view3d;
}

function ensureNebula(game) {
  if (view.nebulaFor === game.system.id) return;
  const info = game.cluster.systems[game.system.id];
  view.nebula = portraits ? portraits.nebula(info.hue, skySeed(game, info.id), VIEW.width + 400, VIEW.height + 260) : createNebula(hashSeed(game.seed, 'nebula', info.id), info.hue);
  view.nebulaFor = game.system.id;
}

/** Paint one frame of `state` ({ mode, game, camera, time, ... }). */
// The instrument bar and the advice strip, frosted over the 3D views (see post-3d.js).
const TOP_PANE = { x: -10, y: -10, w: 1300, h: 75 };
const STRIP_PANE = { x: 250, y: 74, w: 780, h: 58 };

/** Names over the 3D ground: each site's plate, the lander, the drill's progress. */
function drawGroundLabels(ctx, game, placed, time) {
  for (const p of placed.sites) {
    if (!p.visible || p.y < 150 || p.y > VIEW.height - 110) continue;
    drawSiteLabel(ctx, p.site, { x: p.x, y: p.y - 70 }, game.system.multiplier);
  }
  const l = placed.lander;
  if (l.visible && l.y > 150) {
    ctx.textAlign = 'center';
    ctx.font = `700 14px ${FONT.ui}`;
    ctx.fillStyle = COLORS.amber;
    ctx.fillText('LANDER · LIFT OFF HERE', l.x, l.y);
  }
  if (placed.drill && game.rover.sampleProgress > 0) {
    ctx.textAlign = 'center';
    ctx.font = `800 16px ${FONT.mono}`;
    ctx.fillStyle = COLORS.cyan;
    ctx.fillText(`DRILLING ${Math.floor(game.rover.sampleProgress * 100)}%`, placed.drill.x, placed.drill.y - 76 + Math.sin(time * 6) * 2);
  }
  drawWeatherWarning(ctx, game, placed.rover, time);
}

/** With the instruments folded away: one quiet line saying how to bring them back. */
function drawHudHint(ctx, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'right';
  ctx.font = `700 13px ${FONT.ui}`;
  ctx.fillStyle = 'rgba(12, 14, 20, 0.55)';
  ctx.fillRect(VIEW.width - 196, VIEW.height - 40, 180, 24);
  ctx.fillStyle = COLORS.dim;
  ctx.fillText('[H] SHOW INSTRUMENTS', VIEW.width - 26, VIEW.height - 23);
  ctx.restore();
}

function render(state) {
  const { mode, game, camera, time } = state;
  const flying = mode === 'flight' || mode === 'card' || mode === 'paused';
  const plan = flying && !state.hidePlan ? planTrajectory(game.ship, game.system) : null;
  if (state.pilot && game.surface && (mode === 'surface' || mode === 'paused')) {
    // On the ground in 3D: the rover's chase camera, labels and the surface instruments above.
    canvas3d.classList.add('on');
    const hud = state.hudAlpha ?? 1;
    pilotView().post.setGlass(hud > 0.5 ? [TOP_PANE, STRIP_PANE, LOG_BOX, MAP_BOX, { x: MAP_BOX.x, y: MAP_BOX.y - 98, w: MAP_BOX.w, h: 90 }] : []);
    const placed = renderSurface3D(pilotView(), game, time, box, !!state.still);
    beginPaint(true);
    drawGroundLabels(ctx, game, placed, time);
    if (hud > 0.01) {
      ctx.save();
      ctx.globalAlpha = hud;
      glass.on = hud > 0.5;
      drawGroundHud(ctx, game, time, state.logGlow ?? 0);
      glass.on = false;
      ctx.restore();
    } else drawToasts(ctx, game);
    drawHudHint(ctx, 1 - hud);
    if (mode === 'paused') drawPauseScreen(ctx);
    ctx.restore();
    return;
  }
  if (state.pilot && flying && !game.surface) {
    // The pilot's view: the 3D scene below, the cockpit instruments on the clear 2D canvas above.
    canvas3d.classList.add('on');
    const hud = mode === 'card' ? 1 : state.hudAlpha ?? 1;
    pilotView().post.setGlass(hud <= 0.5 ? [] : game.card ? [TOP_PANE, LOG_BOX, MAP_BOX] : [TOP_PANE, STRIP_PANE, LOG_BOX, MAP_BOX]);
    const placed = renderView3D(pilotView(), game, time, box, plan, state.shotCamera ?? null);
    beginPaint(true);
    if (hud > 0.01) {
      ctx.save();
      ctx.globalAlpha = hud;
      glass.on = hud > 0.5;
      drawCockpitHud(ctx, game, time, placed, state.logGlow ?? 0);
      glass.on = false;
      ctx.restore();
    } else drawToasts(ctx, game);
    drawHudHint(ctx, 1 - hud);
    if (mode === 'card' && game.card) drawDiscoveryCard(ctx, game.card, time, state.cardAge ?? 1, game.expedition.signalDecoded, LOG_BOX);
    if (mode === 'paused') drawPauseScreen(ctx);
    ctx.restore();
    return;
  }
  canvas3d.classList.remove('on');
  beginPaint();
  ensureNebula(game);
  const onSurface = game.surface && (mode === 'surface' || mode === 'paused');
  if (onSurface) {
    drawSurfaceScene(ctx, game, time, nearestOpenSite(game.surface, game.rover));
    drawSurfaceHud(ctx, game, time, state.logGlow ?? 0);
    if (mode === 'paused') drawPauseScreen(ctx);
  } else if (mode === 'starmap' || mode === 'report') drawSky(ctx, view.starfield, view.nebula, camera.x, camera.y);
  else drawFlightScene(ctx, game, camera, view, time, plan, mode === 'title');
  if (onSurface) {
    // The surface and its instruments are drawn above.
  } else if (mode === 'title') {
    drawTitleScreen(ctx, time, state.best);
  } else if (mode === 'starmap') {
    drawStarmap(ctx, game, time, state.selectedId, state.hoverId);
  } else if (mode === 'report') {
    drawReportScreen(ctx, game, time, state.best);
  } else {
    const target = findScanTarget(game.scanner, game.ship, game.system);
    const hud = mode === 'card' ? 1 : state.hudAlpha ?? 1;
    if (hud > 0.01) {
      ctx.save();
      ctx.globalAlpha = hud;
      drawHud(ctx, game, time, target, state.logGlow ?? 0);
      ctx.restore();
    } else drawToasts(ctx, game);
    drawHudHint(ctx, 1 - hud);
    if (mode === 'card' && game.card) drawDiscoveryCard(ctx, game.card, time, state.cardAge ?? 1, game.expedition.signalDecoded);
    if (mode === 'warp' && game.warp) drawWarp(ctx, game.warp, game.cluster.systems[game.warp.to].name, createRng(hashSeed('warp', Math.floor(time * 30))));
    if (mode === 'paused') drawPauseScreen(ctx);
  }
  if (state.fade > 0) {
    ctx.fillStyle = `rgba(230, 240, 255, ${Math.min(1, state.fade) * 0.85})`;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  }
  ctx.restore();
}

async function runShot(name) {
  const state = stageShot(name, Number.isInteger(seedParam) ? seedParam : 7);
  state.pilot = (state.pilot ?? true) && hasWebGL2;
  state.still = true;
  if (state.pilot) await pilotView().ready;
  if (portraits) await portraits.shipReady;
  let painted = 0;
  function paint() {
    render(state);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas, () => box);
  const sound = createSound();
  let seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 1e9);
  let game = createGame(seed);
  const camera = createCamera();
  const state = { mode: 'title', game, camera, time: 0, best: loadBest(), selectedId: -1, hoverId: -1, cardAge: 0, logGlow: 0, pilot: hasWebGL2 };
  // While the title shows, make the pilot's view and compile its shaders in the background.
  if (hasWebGL2) {
    const v = pilotView();
    v.ready.then(() => warmView3D(v, game));
  }
  let accumulator = 0;
  let last = performance.now();
  let lowFuelWarned = false;
  const fx = createRng(hashSeed(seed, 'fx'));

  function announce(message) {
    status.textContent = message;
  }

  function placeTitleShip() {
    stageTitleScene(game, camera);
  }

  function newExpedition() {
    seed = Math.floor(Math.random() * 1e9);
    game = createGame(seed);
    state.game = game;
    state.selectedId = -1;
    lowFuelWarned = false;
    camera.targetZoom = 0.8;
    snapCamera(camera, game.ship);
  }

  function endExpedition() {
    state.mode = 'report';
    const score = finalScore(game.expedition);
    state.best = saveBest(state.best, score, rateExpedition(score).grade);
    announce(`Expedition over. Score ${score}.`);
  }

  function launch() {
    state.mode = 'flight';
    camera.zoom = 0.8;
    camera.targetZoom = 0.8;
    snapCamera(camera, game.ship);
    // The title flew the ship around for show; start the real run fresh.
    game = createGame(seed);
    state.game = game;
    snapCamera(camera, game.ship);
    announce('Launched from Wake Station.');
  }

  function tryJump(id) {
    if (beginJump(game, id)) {
      state.mode = 'warp';
      state.selectedId = -1;
      sound.play('jump');
      announce(`Jumping to ${game.cluster.systems[id].name}.`);
    } else {
      sound.play('deny');
    }
  }

  function handlePresses() {
    const presses = input.takePresses();
    const clicks = input.takeClicks();
    if (presses.length > 0) sound.unlock();
    for (const code of presses) {
      if (code === 'KeyN') toast(game, sound.toggleMute() ? 'SOUND OFF' : 'SOUND ON');
      // H folds the instruments away for a clean view of the world, and brings them back.
      if (code === 'KeyH' && (state.mode === 'flight' || state.mode === 'surface')) {
        state.hudHidden = !state.hudHidden;
        sound.play('click');
        announce(state.hudHidden ? 'Instruments hidden. Press H to show them.' : 'Instruments shown.');
      }
    }
    switch (state.mode) {
      case 'title':
        if (presses.some((c) => c === 'Space' || c === 'Enter' || c === 'Mouse')) launch();
        break;
      case 'flight':
        for (const code of presses) {
          if (code === 'KeyM') {
            state.mode = 'starmap';
            state.selectedId = game.starmapPing >= 0 ? game.starmapPing : -1;
            game.tutorial.mapped = true;
            sound.play('click');
          } else if (code === 'KeyP' || code === 'Escape') pause();
          else if (code === 'KeyV') {
            state.pilot = !state.pilot;
            toast(game, state.pilot ? 'PILOT VIEW · [V] FOR THE MAP' : 'MAP VIEW · [V] FOR THE PILOT VIEW');
          } else if (code === 'KeyL' && game.landing && game.landing.ready) {
            landOn(game, game.landing.body);
            state.mode = 'surface';
            state.fade = 1;
            announce(`Landed on ${game.surface.body.name}. Drive to a site and hold Space to drill.`);
          } else if (code === 'KeyE') {
            if (useContextAction(game)) announce('Action done.');
          } else if (code === 'KeyR' && isStranded(game)) {
            callTow(game.expedition);
            endExpedition();
          }
        }
        for (const click of clicks) {
          const w = screenToWorld(camera, click.x, click.y);
          const hit = game.system.bodies.find((b) => Math.hypot(b.x - w.x, b.y - w.y) < b.radius + 24 / camera.zoom);
          lockTarget(game.scanner, hit && hit.kind !== 'station' && !hit.scanned ? hit : null);
          if (hit) sound.play('click');
        }
        break;
      case 'card': {
        const card = game.card;
        for (const code of presses) {
          const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[code];
          if (n !== undefined && card.choices && card.chosen === undefined && chooseUpgrade(game, n)) sound.play('upload');
          else if ((code === 'Space' || code === 'Enter') && state.cardAge > 0.4 && dismissCard(game)) state.mode = 'flight';
        }
        for (const click of clicks) {
          if (card && card.choices && card.chosen === undefined) {
            card.choices.forEach((_, i) => {
              const r = choiceRect(i);
              if (click.x > r.x && click.x < r.x + r.w && click.y > r.y && click.y < r.y + r.h && chooseUpgrade(game, i)) sound.play('upload');
            });
          } else if (state.cardAge > 0.4 && dismissCard(game)) state.mode = 'flight';
        }
        break;
      }
      case 'starmap':
        for (const code of presses) {
          if (code === 'KeyM' || code === 'Escape') {
            state.mode = 'flight';
            game.starmapPing = -1;
          } else if (code === 'Enter' && state.selectedId >= 0) tryJump(state.selectedId);
        }
        for (const click of clicks) {
          const b = jumpButtonRect();
          if (state.selectedId >= 0 && click.x > b.x && click.x < b.x + b.w && click.y > b.y && click.y < b.y + b.h) {
            tryJump(state.selectedId);
            continue;
          }
          const s = systemAt(game.cluster, click.x, click.y);
          if (s && s.id === state.selectedId && jumpCheck(game, s.id).ok) tryJump(s.id);
          else {
            state.selectedId = s ? s.id : -1;
            sound.play('click');
          }
        }
        break;
      case 'surface':
        for (const code of presses) {
          if (code === 'KeyP' || code === 'Escape') pause();
          else if (code === 'KeyE' && atLander(game.surface, game.rover) && game.ship.fuel >= LANDING.ascentFuel) {
            liftOff(game);
            state.mode = 'flight';
            state.fade = 1;
            snapCamera(camera, game.ship);
            announce('Back in orbit.');
          } else if (code === 'KeyR' && game.rover.battery <= 0) winchRover(game);
          else if (code === 'KeyR' && atLander(game.surface, game.rover) && game.ship.fuel < LANDING.ascentFuel) {
            callTow(game.expedition);
            endExpedition();
          }
        }
        break;
      case 'paused':
        if (presses.some((c) => c === 'KeyP' || c === 'Escape' || c === 'Space')) state.mode = state.pausedFrom ?? 'flight';
        break;
      case 'report':
        if (presses.some((c) => c === 'Space' || c === 'Enter') && state.reportAge > 1) {
          newExpedition();
          state.mode = 'flight';
        }
        break;
      default:
        break;
    }
  }

  function pause() {
    state.pausedFrom = state.mode;
    state.mode = 'paused';
  }

  function stepSurface() {
    const find = updateSurface(game, input.controls(), STEP);
    if (find) {
      state.logGlow = 1;
      toast(game, `${find.label}: +${find.value} DATA`, 'data');
      announce(`Sampled ${find.title}. Plus ${find.value} data.`);
    }
    if (game.expedition.outcome) endExpedition();
  }

  function stepFlight() {
    const controls = input.controls();
    const card = updateFlight(game, controls, STEP);
    if (card) {
      state.mode = 'card';
      state.cardAge = 0;
      state.logGlow = 1;
      announce(`Discovery: ${card.title}, ${card.label}. Plus ${card.value} data.`);
    }
    if (game.ship.fuel < SHIP.lowFuel && !lowFuelWarned) {
      lowFuelWarned = true;
      toast(game, 'LOW FUEL', 'warn');
      sound.play('alarm');
    }
    if (game.ship.fuel >= SHIP.lowFuel + 5) lowFuelWarned = false;
    if (game.expedition.outcome) endExpedition();
  }

  // The simulation runs in fixed 1/60 s steps; the screen refreshes when it likes (60, 75, 120, 144 Hz,
  // or with a late frame). Drawing the ship and rover where they were a fraction of a step ago, between
  // their last two steps, keeps motion even on every display instead of jumping a whole step at a time.
  let before = [];
  const remember = () => {
    const movers = state.mode === 'flight' ? [game.ship] : state.mode === 'surface' ? [game.rover] : [];
    before = movers.map((obj) => ({ obj, x: obj.x, y: obj.y, angle: obj.angle }));
  };
  function blendBetweenSteps(alpha) {
    const held = [];
    for (const b of before) {
      const o = b.obj;
      if ((o !== game.ship && o !== game.rover) || Math.hypot(o.x - b.x, o.y - b.y) > 400) continue;
      held.push({ o, x: o.x, y: o.y, angle: o.angle });
      const turn = Math.atan2(Math.sin(o.angle - b.angle), Math.cos(o.angle - b.angle));
      o.x = b.x + (o.x - b.x) * alpha;
      o.y = b.y + (o.y - b.y) * alpha;
      o.angle = b.angle + turn * alpha;
    }
    return () => {
      for (const h of held) Object.assign(h.o, { x: h.x, y: h.y, angle: h.angle });
    };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    state.time += dt;
    handlePresses();
    const wheel = input.takeWheel();
    if (wheel && state.mode === 'flight') zoomCamera(camera, wheel);

    if (state.mode === 'flight' || state.mode === 'surface') {
      accumulator += dt;
      while (accumulator >= STEP && (state.mode === 'flight' || state.mode === 'surface')) {
        remember();
        if (state.mode === 'flight') stepFlight();
        else stepSurface();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
      before = [];
    }
    state.fade = Math.max(0, (state.fade ?? 0) - dt * 1.6);
    state.hudAlpha = (state.hudAlpha ?? 1) + ((state.hudHidden ? 0 : 1) - (state.hudAlpha ?? 1)) * Math.min(1, dt * 9);

    if (state.mode === 'title') {
      game.system.time += dt;
      placeTitleShip();
      game.ship.thrusting = true;
    }
    if (state.mode === 'warp') {
      if (updateWarp(game, dt)) {
        state.mode = 'flight';
        snapCamera(camera, game.ship);
        if (game.expedition.outcome) endExpedition();
      } else if (game.warp && game.warp.arrived) snapCamera(camera, game.ship);
    }
    if (state.mode === 'card') state.cardAge += dt;
    if (state.mode === 'report') state.reportAge = (state.reportAge ?? 0) + dt;
    else state.reportAge = 0;
    state.logGlow = Math.max(0, state.logGlow - dt * 0.4);
    if (state.mode === 'starmap') {
      const hover = systemAt(game.cluster, input.mouse.x, input.mouse.y);
      state.hoverId = hover ? hover.id : -1;
    }
    const restore = state.mode === 'flight' || state.mode === 'surface' ? blendBetweenSteps(accumulator / STEP) : () => {};
    if (state.mode !== 'title') updateCamera(camera, game.ship, dt, game.shake, fx);

    for (const name of game.sfx.splice(0, game.sfx.length)) sound.play(name);
    sound.update(dt, {
      thrust: (state.mode === 'flight' && game.ship.thrusting) || (state.mode === 'surface' && Math.abs(game.rover.speed) > 20),
      boost: game.ship.boosting,
      skim: state.mode === 'flight' && game.skimming,
      scanning: (state.mode === 'flight' && game.scanner.holding) || (state.mode === 'surface' && game.rover.sampling),
      scanProgress: state.mode === 'surface' ? game.rover.sampleProgress : game.scanner.progress,
    });
    state.game = game;
    render(state);
    restore();
  }

  if (params.has('debug')) window.__farwake = state;
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (state.mode === 'flight' || state.mode === 'surface')) pause();
  });
  getSystem(game, game.system.id);
  placeTitleShip();
  announce('Farwake Survey. Press Space to launch.');
  requestAnimationFrame(frame);
}

resize();
view.starfield = createStarfield(Number.isInteger(seedParam) ? seedParam : 1);
if (shotName) runShot(shotName);
else runGame();
