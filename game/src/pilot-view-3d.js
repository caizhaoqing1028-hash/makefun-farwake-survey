// The pilot's view: the system in 3D behind Kestrel-9, drawn with three.js (vendored). The game
// plane (x, y) is the 3D plane (x, 0, y). Worlds, rings, the star and the sky are painted per
// pixel on the GPU (world-shaders.js); the ship is the Blender-built model in
// game/assets/kestrel.bin with plated, reflective hull panels; everything renders in HDR through
// post-3d.js (bloom, filmic tone curve). The rules and the 2D map view are untouched: this is a camera.
import * as THREE from '../vendor/three.module.min.js';
import { PLANET_TYPES, VIEW } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { atmosphereMaterial, planetMaterial, plumeMaterial, ringMaterial, scanRingMaterial, skyMaterial, starMaterial, starPointsMaterial } from './world-shaders.js';
import { createPost } from './post-3d.js';

// The 2D painters this view borrows (site drawings, colour helpers), handed in by main.js.
let art = null;

const SHIP_SCALE = 9;
const SUN_POWER = 2.3;
const SKY_RADIUS = 45000;

function canvasTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round glow for sprites (star corona, engine bloom). */
export function glowTexture(color, falloff = 0.25) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, color);
  g.addColorStop(falloff, color.replace(/[\d.]+\)$/, '0.4)'));
  g.addColorStop(0.6, color.replace(/[\d.]+\)$/, '0.08)'));
  g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return canvasTexture(c);
}

/** Stars as soft points on a far sphere round the camera, a few bright enough to bloom. */
function starPoints(seed) {
  const rng = createRng(hashSeed(seed, 'sky-points'));
  const n = 4200;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const tints = [[1, 1, 1], [0.78, 0.87, 1], [1, 0.88, 0.72], [0.72, 0.9, 1], [1, 0.75, 0.6]];
  for (let i = 0; i < n; i += 1) {
    const u = rng.range(-1, 1);
    const a = rng.range(0, Math.PI * 2);
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * 30000, u * 30000, Math.sin(a) * s * 30000], i * 3);
    const roll = rng.next();
    const b = roll < 0.9 ? rng.range(0.25, 0.7) : roll < 0.985 ? rng.range(0.9, 1.6) : rng.range(2.5, 5);
    const tint = rng.pick(tints);
    col.set([tint[0] * b, tint[1] * b, tint[2] * b], i * 3);
    size[i] = roll < 0.9 ? rng.range(1.6, 2.4) : roll < 0.985 ? rng.range(2.6, 3.6) : rng.range(4, 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const points = new THREE.Points(geo, starPointsMaterial());
  points.frustumCulled = false;
  return points;
}

/** A world: its shader-painted sphere, an atmosphere halo, and rings if it has them. */
export function worldMesh(body) {
  const group = new THREE.Group();
  const info = PLANET_TYPES[body.type] ?? PLANET_TYPES.rocky;
  const rng = createRng(hashSeed(body.textureSeed, 'shader'));
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(body.radius, 96, 48), planetMaterial(body, info, rng));
  sphere.rotation.z = rng.range(-0.35, 0.35);
  group.add(sphere);
  const uniforms = [sphere.material.uniforms];
  if (info.atmosphere) {
    const shell = 1.09;
    const halo = new THREE.Mesh(new THREE.SphereGeometry(body.radius * shell, 64, 32), atmosphereMaterial(info.atmosphere, shell));
    group.add(halo);
    uniforms.push(halo.material.uniforms);
  }
  if (body.rings) {
    const ring = body.rings;
    const ringSeed = sphere.material.uniforms.uRingSeed.value;
    const mesh = new THREE.Mesh(new THREE.RingGeometry(ring.inner, ring.outer, 256, 1), ringMaterial(body, info, ringSeed));
    mesh.rotation.x = -Math.PI / 2 + (0.5 - ring.tilt) * 1.6;
    mesh.rotation.z = ring.angle * 0.6;
    mesh.updateMatrix();
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion).normalize();
    mesh.material.uniforms.uNormal.value.copy(normal);
    sphere.material.uniforms.uRingNormal.value.copy(normal);
    group.add(mesh);
    uniforms.push(mesh.material.uniforms);
  }
  group.userData.sphere = sphere;
  group.userData.uniforms = uniforms;
  return group;
}

/** A made site (relay, relic, anomaly, wreck, the Lattice): its 2D drawing on a camera-facing sprite. */
function siteSprite(body) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const draw = art.sites[body.kind];
  if (draw) draw(ctx, 128, 128, 64, 1.3, false);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(c), transparent: true, depthWrite: false }));
  sprite.scale.setScalar(body.radius * 4.2);
  return sprite;
}

/**
 * The hull's plating: a grid of panels in the model's own space, each panel a touch lighter or
 * darker and rougher or smoother, with fine dark seams between them (anti-aliased by fwidth).
 */
export function platedHull(material, scale = '2.4, 4.2, 4.2') {
  // The panel scale is baked into the shader text, so each scale needs its own program.
  material.customProgramCacheKey = () => `plated ${scale}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vShipPos;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vShipPos = position;');
    shader.fragmentShader = `varying vec3 vShipPos;\nfloat panelHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }\n${shader.fragmentShader}`
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec3 sp = vShipPos * vec3(${scale});
  vec3 g = abs(fract(sp - 0.5) - 0.5) / max(fwidth(sp), vec3(1e-4));
  float seam = 1.0 - clamp(min(g.x, min(g.y, g.z)) * 0.7, 0.0, 1.0);
  float panel = panelHash(floor(sp));
  diffuseColor.rgb *= (1.0 - seam * 0.5) * (0.88 + 0.22 * panel);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * (0.75 + 0.5 * panel) + seam * 0.3, 0.05, 1.0);');
  };
  return material;
}

/** Turn the bytes of kestrel.bin into the ship: a plated, lit hull and its glowing parts. */
function shipFromBytes(buffer) {
  const view = new DataView(buffer);
  const tris = view.getUint32(4, true);
  const lit = { p: [], n: [], c: [] };
  const glow = { p: [], c: [] };
  for (let t = 0; t < tris; t += 1) {
    const verts = [];
    for (let v = 0; v < 3; v += 1) {
      const o = 8 + (t * 3 + v) * 28;
      const f = (k) => view.getFloat32(o + k * 4, true);
      // Blender is Z-up; the 3D view is Y-up: (x, y, z) -> (x, z, y), a mirror, so the winding flips.
      verts.push({ p: [f(0), f(2), f(1)], n: [f(3), f(5), f(4)], c: [view.getUint8(o + 24), view.getUint8(o + 25), view.getUint8(o + 26), view.getUint8(o + 27)] });
    }
    for (const v of [verts[0], verts[2], verts[1]]) {
      const target = v.c[3] > 0 ? glow : lit;
      target.p.push(...v.p);
      if (target === lit) target.n.push(...v.n);
      // Glowing parts are pushed past white so the bloom picks them up.
      const k = target === glow ? 2.6 : 1;
      target.c.push(((v.c[0] / 255) ** 2.2) * k, ((v.c[1] / 255) ** 2.2) * k, ((v.c[2] / 255) ** 2.2) * k);
    }
  }
  const group = new THREE.Group();
  const litGeo = new THREE.BufferGeometry();
  litGeo.setAttribute('position', new THREE.Float32BufferAttribute(lit.p, 3));
  litGeo.setAttribute('normal', new THREE.Float32BufferAttribute(lit.n, 3));
  litGeo.setAttribute('color', new THREE.Float32BufferAttribute(lit.c, 3));
  const hull = new THREE.Mesh(litGeo, platedHull(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.3, envMapIntensity: 1.4 })));
  group.add(hull);
  const glowGeo = new THREE.BufferGeometry();
  glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(glow.p, 3));
  glowGeo.setAttribute('color', new THREE.Float32BufferAttribute(glow.c, 3));
  group.add(new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ vertexColors: true })));
  return group;
}

/**
 * Make the pilot's view on `canvas` (it sits under the 2D canvas, which draws the instruments).
 * `painters` is { hslToRgb, sites: { station, relic, anomaly, wreck, signal } }.
 */
export function createView3D(canvas, painters) {
  art = painters;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, VIEW.width / VIEW.height, 2, 60000);
  const ambient = new THREE.AmbientLight(0x8fa6c8, 0.12);
  const sun = new THREE.DirectionalLight(0xffffff, 3.4);
  scene.add(ambient, sun, sun.target);
  const view = { renderer, scene, camera, sun, post: createPost(renderer), pmrem: new THREE.PMREMGenerator(renderer), systemId: -1, bodies: new Map(), world: new THREE.Group(), ship: null, ready: null, chase: null };
  scene.add(view.world);

  // The exhaust: a long shader-lit cone (its base at the nozzle), with a short hot core inside.
  view.flame = new THREE.Mesh(new THREE.ConeGeometry(0.21, 2.4, 32, 12, true), plumeMaterial(1.2));
  view.flame.rotation.z = Math.PI / 2;
  view.flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.9, 24, 6, true), plumeMaterial(0.45));
  view.flameCore.rotation.z = Math.PI / 2;
  view.engineGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('rgba(150, 215, 255, 1)'), color: new THREE.Color(0.9, 1.2, 1.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  view.particles = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: new THREE.Color(0x9fd0ff).multiplyScalar(1.6), size: 2.4, map: glowTexture('rgba(160, 215, 255, 1)'), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  view.particles.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * 1024), 3));
  view.particles.frustumCulled = false;
  scene.add(view.particles);
  view.path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: new THREE.Color(0xffd08a).multiplyScalar(1.3), dashSize: 14, gapSize: 10, transparent: true, opacity: 0.9 }));
  view.wake = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color(0x4fe3ff).multiplyScalar(1.2), transparent: true, opacity: 0.6 }));
  view.scanRing = new THREE.Mesh(new THREE.BufferGeometry(), scanRingMaterial());
  view.scanRing.userData.forId = -1;
  view.beam = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: new THREE.Color(0x4fe3ff).multiplyScalar(1.4), dashSize: 8, gapSize: 6 }));
  scene.add(view.path, view.wake, view.scanRing, view.beam);

  // Dust drifting past the camera, drawn as short streaks along the ship's motion: the sense of speed.
  const DUST = 520;
  view.dustSeeds = new Float32Array(DUST * 3);
  const dustRng = createRng(hashSeed('dust'));
  for (let i = 0; i < DUST * 3; i += 1) view.dustSeeds[i] = dustRng.range(0, 1);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(DUST * 6), 3));
  const dustCol = new Float32Array(DUST * 6);
  for (let i = 0; i < DUST; i += 1) {
    const b = 0.15 + 0.35 * view.dustSeeds[i * 3];
    dustCol.set([b, b * 1.05, b * 1.2, 0, 0, 0], i * 6);
  }
  dustGeo.setAttribute('color', new THREE.Float32BufferAttribute(dustCol, 3));
  view.dust = new THREE.LineSegments(dustGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  view.dust.frustumCulled = false;
  scene.add(view.dust);

  // Lens flare: a streak on the star and ghosts down the line through the frame's centre.
  view.flare = [];
  const ghostTex = glowTexture('rgba(255, 255, 255, 1)', 0.5);
  const ghosts = [
    [0, 1.0, [1.6, 1.5, 1.3]],
    [0.55, 0.07, [0.4, 0.7, 1.2]],
    [0.2, 0.05, [0.9, 0.5, 1.2]],
    [-0.35, 0.12, [0.3, 1.0, 0.8]],
    [-0.8, 0.06, [1.2, 0.7, 0.3]],
    [-1.2, 0.18, [0.25, 0.45, 1.0]],
  ];
  for (const [k, size, rgb] of ghosts) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, color: new THREE.Color(...rgb), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, opacity: k === 0 ? 0.9 : 0.35 }));
    sprite.userData = { k, size };
    sprite.renderOrder = 10;
    view.flare.push(sprite);
    scene.add(sprite);
  }
  const streak = new THREE.Sprite(new THREE.SpriteMaterial({ map: ghostTex, color: new THREE.Color(0.7, 0.9, 1.6), blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, opacity: 0.6 }));
  streak.userData = { k: 0, size: 0.9, streak: true };
  streak.renderOrder = 10;
  view.flare.push(streak);
  scene.add(streak);

  view.ready = fetch(new URL('../assets/kestrel.bin', import.meta.url))
    .then((r) => r.arrayBuffer())
    .then((buffer) => {
      const model = shipFromBytes(buffer);
      model.scale.setScalar(SHIP_SCALE);
      const bank = new THREE.Group();
      bank.add(model);
      view.flame.position.set(-4.4, 0, 0);
      view.flameCore.position.set(-3.6, 0, 0);
      view.engineGlow.position.set(-3.1, 0, 0);
      view.engineGlow.scale.setScalar(0.9);
      model.add(view.flame, view.flameCore, view.engineGlow);
      view.ship = new THREE.Group();
      view.ship.add(bank);
      // The ship's own floodlight, so its hull reads whichever way the star lies.
      const flood = new THREE.PointLight(0xdde8ff, 7000, 420, 1.6);
      flood.position.set(30, 110, 60);
      view.ship.add(flood);
      view.ship.userData.bank = bank;
      scene.add(view.ship);
    })
    .catch(() => {
      view.ship = null;
    });
  return view;
}

/** One system's sky: its hue and the hue beside it, from its seed. */
function systemSkyMaterial(hue, seed) {
  const hsl = (h, s, l) => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);
  return skyMaterial(hsl(hue / 360, 0.65, 0.5), hsl(((hue + 55) % 360) / 360, 0.6, 0.4), createRng(seed));
}

/** The sky seed of a system, shared by the pilot's view and the map view's backdrop. */
export const skySeed = (game, systemId) => hashSeed(game.seed, 'sky3d', systemId);

/** Build the 3D system the ship is in: sky, star, worlds, moons and sites. */
function buildSystem(view, game) {
  const { system } = game;
  view.world.clear();
  view.bodies.clear();
  const info = game.cluster.systems[system.id];
  const seed = skySeed(game, system.id);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 64, 32), systemSkyMaterial(info.hue, seed));
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  view.sky = sky;
  view.world.add(sky);
  view.stars = starPoints(seed);
  view.stars.renderOrder = -1;
  view.world.add(view.stars);
  // The hull reflects this system's sky.
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(sky.geometry, sky.material));
  view.scene.environment?.dispose();
  view.scene.environment = view.pmrem.fromScene(envScene, 0.02, 1, SKY_RADIUS * 2).texture;

  view.starMesh = new THREE.Mesh(new THREE.SphereGeometry(system.starRadius, 64, 32), starMaterial(system.star.core, system.star.glow));
  view.world.add(view.starMesh);
  const glowHex = system.star.glow;
  const glowRgba = `rgba(${parseInt(glowHex.slice(1, 3), 16)}, ${parseInt(glowHex.slice(3, 5), 16)}, ${parseInt(glowHex.slice(5, 7), 16)}, 1)`;
  const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(glowRgba, 0.12), color: new THREE.Color(1.8, 1.8, 1.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  corona.scale.setScalar(system.starRadius * 10);
  view.world.add(corona);
  for (const body of system.bodies) {
    const obj = body.kind === 'planet' || body.kind === 'moon' ? worldMesh(body) : siteSprite(body);
    view.world.add(obj);
    view.bodies.set(body.id, obj);
  }
  view.systemId = system.id;
}

function setLine(line, points, y = 0) {
  const arr = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    arr[i * 3] = p.x;
    arr[i * 3 + 1] = y;
    arr[i * 3 + 2] = p.y;
  });
  line.geometry.dispose();
  line.geometry = new THREE.BufferGeometry();
  line.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  if (line.material.isLineDashedMaterial) line.computeLineDistances();
  line.visible = points.length > 1;
}

/**
 * Build the system the ship starts in and compile every shader it needs in the background
 * (compileAsync), so the first frame of the pilot's view does not stall while the title shows.
 */
export function warmView3D(view, game) {
  if (view.systemId !== game.system.id) buildSystem(view, game);
  const ship = game.ship;
  const cam = chaseCamera(ship);
  view.camera.position.set(...cam.pos);
  view.camera.lookAt(...cam.target);
  view.camera.updateMatrixWorld();
  return view.renderer.compileAsync(view.scene, view.camera).catch(() => {});
}

/** Where the chase camera sits: behind and above the ship, looking past it the way it flies. */
export function chaseCamera(ship) {
  const fx = Math.cos(ship.angle);
  const fz = Math.sin(ship.angle);
  return { pos: [ship.x - fx * 190, 82, ship.y - fz * 190], target: [ship.x + fx * 140, 0, ship.y + fz * 140] };
}

const lightDir = new THREE.Vector3();
const worldQuat = new THREE.Quaternion();
const rotMat = new THREE.Matrix4();

/** Sunlight on one world: from the star at the origin, raised a little so terminators curve. */
function lightWorld(obj, body, time) {
  const d = Math.hypot(body.x, body.y) || 1;
  lightDir.set(-body.x / d, 0.14, -body.y / d).normalize();
  const sphere = obj.userData.sphere;
  sphere.getWorldQuaternion(worldQuat);
  rotMat.makeRotationFromQuaternion(worldQuat);
  for (const u of obj.userData.uniforms) {
    u.uLight.value.copy(lightDir);
    if (u.uSunColor) u.uSunColor.value.setScalar(SUN_POWER);
    if (u.uCenter) u.uCenter.value.set(body.x, 0, body.y);
    if (u.uRot) u.uRot.value.setFromMatrix4(rotMat);
    if (u.uTime) u.uTime.value = time;
  }
}

const DUST_BOX = 260;

/** Wrap the dust round the camera and stretch each mote along the ship's velocity. */
function placeDust(view, ship) {
  const pos = view.dust.geometry.attributes.position;
  const c = view.camera.position;
  const seeds = view.dustSeeds;
  const span = DUST_BOX * 2;
  const k = 0.07;
  // Each mote keeps a fixed place in a lattice of boxes, so it stays put as the camera flies by.
  const offset = (seed, at) => ((((seed * span - at) % span) + span) % span) - DUST_BOX;
  for (let i = 0; i < seeds.length / 3; i += 1) {
    const x = c.x + offset(seeds[i * 3], c.x);
    const y = c.y + offset(seeds[i * 3 + 1], c.y) * 0.5;
    const z = c.z + offset(seeds[i * 3 + 2], c.z);
    pos.setXYZ(i * 2, x, y, z);
    pos.setXYZ(i * 2 + 1, x - ship.vx * k, y + 0.4, z - ship.vy * k);
  }
  pos.needsUpdate = true;
}

const flareAt = new THREE.Vector3();

/** The lens flare, when the star is in frame and no world stands between it and the lens. */
function placeFlare(view, system, camera) {
  const star = new THREE.Vector3(0, 0, 0);
  const ndc = star.clone().project(camera);
  let strength = ndc.z < 1 && Math.abs(ndc.x) < 1.15 && Math.abs(ndc.y) < 1.15 ? 1 : 0;
  if (strength > 0) {
    const eye = camera.position;
    const dir = star.clone().sub(eye);
    const length = dir.length();
    dir.divideScalar(length);
    for (const body of system.bodies) {
      if (body.kind !== 'planet' && body.kind !== 'moon') continue;
      const to = new THREE.Vector3(body.x - eye.x, -eye.y, body.y - eye.z);
      const t = to.dot(dir);
      if (t > 0 && t < length && to.lengthSq() - t * t < body.radius * body.radius) strength = 0;
    }
    strength *= 1 - Math.min(1, Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) ** 4);
  }
  for (const sprite of view.flare) {
    sprite.visible = strength > 0.01;
    if (!sprite.visible) continue;
    const { k, size, streak } = sprite.userData;
    flareAt.set(ndc.x * k, ndc.y * k, 0.2).unproject(camera);
    const d = flareAt.distanceTo(camera.position);
    const s = d * size * 0.3;
    sprite.position.copy(flareAt);
    sprite.scale.set(streak ? s * 14 : s, streak ? s * 0.35 : s, 1);
    sprite.material.opacity = strength * (k === 0 ? 0.9 : 0.35) * (streak ? 0.7 : 1);
  }
}

/**
 * Draw the pilot's view of `game` into the letterboxed `box` of the window, from `shot` (a fixed
 * camera { pos, target } for screenshots, drawn at twice the resolution) or the chase camera.
 * Returns where each body appears on the 1280x720 screen ({ id, x, y, r, visible }) for the
 * instruments to label.
 */
/**
 * The render scale for this frame, and the camera's easing for the time since the last one. The scale
 * starts at the display's pixel ratio (at most 2) and steps down, a tenth at a time to half, while frames
 * keep missing a 60 Hz beat, so a slower GPU holds a smooth 60 fps at a little less sharpness. It climbs
 * back only when frames come with room to spare (a faster display), so it never pumps on a 60 Hz one.
 */
export function framePace(view, time, still, dpr) {
  const now = performance.now();
  const pace = (view.pace ??= { last: now, ema: 16.7, q: 1, since: now, start: now });
  const gap = now - pace.last;
  pace.last = now;
  if (gap > 0 && gap < 120) pace.ema += (gap - pace.ema) * 0.08;
  if (now - pace.start > 2500 && now - pace.since > 600) {
    if (pace.ema > 19 && pace.q > 0.5) {
      pace.q = Math.max(0.5, pace.q - 0.1);
      pace.since = now;
    } else if (pace.ema < 12 && pace.q < 1) {
      pace.q = Math.min(1, pace.q + 0.1);
      pace.since = now;
    }
  }
  const dt = Math.min(0.1, Math.max(0, time - (view.paceTime ?? time)));
  view.paceTime = time;
  return { scale: still ? 2 : Math.min(2, dpr) * pace.q, ease: (k) => 1 - Math.pow(1 - k, dt * 60) };
}

export function renderView3D(view, game, time, box, plan, shot = null) {
  const { renderer, scene, camera } = view;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
  const size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
  if (view.systemId !== game.system.id) buildSystem(view, game);
  const { system, ship } = game;
  const { scale, ease } = framePace(view, time, !!shot, dpr);

  for (const body of system.bodies) {
    const obj = view.bodies.get(body.id);
    obj.position.set(body.x, 0, body.y);
    if (obj.userData.sphere) {
      obj.userData.sphere.rotation.y = time * 0.04 + body.id;
      obj.updateMatrixWorld(true);
      lightWorld(obj, body, time);
    }
  }
  view.starMesh.material.uniforms.uTime.value = time;
  view.stars.material.uniforms.uScale.value = scale;

  // The ship is lit from the star's side.
  const sl = Math.hypot(ship.x, ship.y) || 1;
  view.sun.position.set(ship.x - (ship.x / sl) * 900, 140, ship.y - (ship.y / sl) * 900);
  view.sun.target.position.set(ship.x, 0, ship.y);

  if (view.ship) {
    view.ship.position.set(ship.x, 0, ship.y);
    view.ship.rotation.y = -ship.angle;
    const bank = view.ship.userData.bank;
    bank.rotation.x += ((ship.turning || 0) * 0.45 - bank.rotation.x) * 0.15;
    const burn = ship.thrusting ? (ship.boosting ? 1.6 : 1.1) : ship.braking ? 0.35 : 0;
    const flicker = 0.9 + 0.1 * Math.sin(time * 40);
    view.flame.visible = burn > 0;
    view.flameCore.visible = burn > 0;
    const len = burn * flicker;
    view.flame.scale.set(1, Math.max(0.05, len), 1);
    view.flame.position.x = -3.2 - 1.2 * len;
    view.flameCore.scale.set(1, Math.max(0.05, len), 1);
    view.flameCore.position.x = -3.2 - 0.45 * len;
    for (const m of [view.flame.material, view.flameCore.material]) {
      m.uniforms.uTime.value = time;
      m.uniforms.uBurn.value = Math.min(1.2, burn);
    }
    view.engineGlow.material.opacity = burn > 0 ? 0.7 : 0.3;
  }

  const parts = view.particles.geometry.attributes.position;
  const count = Math.min(1024, game.particles.length);
  for (let i = 0; i < count; i += 1) parts.setXYZ(i, game.particles[i].x, 0, game.particles[i].y);
  parts.needsUpdate = true;
  view.particles.geometry.setDrawRange(0, count);

  setLine(view.path, plan ? plan.points : []);
  setLine(view.wake, game.trail.concat([{ x: ship.x, y: ship.y }]));
  const target = system.bodies[game.scanner.targetId];
  if (target && game.scanner.progress > 0) {
    const ring = view.scanRing;
    if (ring.userData.forId !== target.id || ring.userData.forSystem !== system.id) {
      ring.geometry.dispose();
      const inner = target.radius + 12;
      const outer = target.radius + 12 + Math.max(16, target.radius * 0.22);
      ring.geometry = new THREE.RingGeometry(inner, outer, 256, 1);
      ring.material.uniforms.uInner.value = inner;
      ring.material.uniforms.uOuter.value = outer;
      ring.userData.forId = target.id;
      ring.userData.forSystem = system.id;
    }
    ring.material.uniforms.uProgress.value = game.scanner.progress;
    ring.material.uniforms.uTime.value = time;
    view.scanRing.rotation.x = -Math.PI / 2;
    view.scanRing.position.set(target.x, 0, target.y);
    view.scanRing.visible = true;
    setLine(view.beam, [{ x: ship.x, y: ship.y }, { x: target.x, y: target.y }], 4);
  } else {
    view.scanRing.visible = false;
    view.beam.visible = false;
  }

  const cam = shot ?? chaseCamera(ship);
  if (!shot && view.chase) {
    for (let i = 0; i < 3; i += 1) {
      view.chase.pos[i] += (cam.pos[i] - view.chase.pos[i]) * ease(0.12);
      view.chase.target[i] += (cam.target[i] - view.chase.target[i]) * ease(0.2);
    }
  } else view.chase = { pos: cam.pos.slice(), target: cam.target.slice() };
  camera.position.set(...view.chase.pos);
  view.stars.position.copy(camera.position);
  view.sky.position.copy(camera.position);
  camera.lookAt(...view.chase.target);
  camera.aspect = VIEW.width / VIEW.height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  placeDust(view, ship);
  placeFlare(view, system, camera);
  view.post.time.value = time;

  view.post.render(scene, camera, box, scale);

  const out = [];
  const v = new THREE.Vector3();
  for (const body of system.bodies) {
    v.set(body.x, 0, body.y).project(camera);
    const visible = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    const edge = new THREE.Vector3(body.x, body.radius, body.y).project(camera);
    const sx = (v.x * 0.5 + 0.5) * VIEW.width;
    const sy = (-v.y * 0.5 + 0.5) * VIEW.height;
    const r = Math.abs((-edge.y * 0.5 + 0.5) * VIEW.height - sy);
    out.push({ id: body.id, x: sx, y: sy, r, visible });
  }
  const s = new THREE.Vector3(ship.x, 0, ship.y).project(camera);
  return { bodies: out, ship: { x: (s.x * 0.5 + 0.5) * VIEW.width, y: (-s.y * 0.5 + 0.5) * VIEW.height } };
}

/** Light a world made by worldMesh from direction `light`, centred where its group stands. */
export function aimWorld(group, light, time = 0) {
  group.updateMatrixWorld(true);
  group.userData.sphere.getWorldQuaternion(worldQuat);
  rotMat.makeRotationFromQuaternion(worldQuat);
  for (const u of group.userData.uniforms) {
    u.uLight.value.copy(light);
    if (u.uSunColor) u.uSunColor.value.setScalar(SUN_POWER);
    if (u.uCenter) u.uCenter.value.setFromMatrixPosition(group.matrixWorld);
    if (u.uRot) u.uRot.value.setFromMatrix4(rotMat);
    if (u.uTime) u.uTime.value = time;
  }
}

/**
 * Planet portraits for the 2D views (the map view and the discovery card): each world rendered by
 * the same shaders on a small offscreen WebGL canvas, seen from above and a little to the south,
 * lit from `lightAngle` (screen radians), and kept as a transparent cut-out. Returns a function
 * (body, r, lightAngle) -> { canvas, half } where `half` is the cut-out's half-size in radii.
 */
export function createPortraits() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  const post = createPost(renderer, { alpha: true });
  post.bloom.value = 0.3;
  post.exposure.value = 0.9;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(10, 1, 1, 1e6);
  const groups = new Map();
  const shots = new Map();
  // The ship from above, for the 2D views: rendered once the model has loaded.
  let shipCanvas = null;
  const shipReady = fetch(new URL('../assets/kestrel.bin', import.meta.url))
    .then((r) => r.arrayBuffer())
    .then((buffer) => {
      const shipScene = new THREE.Scene();
      shipScene.add(shipFromBytes(buffer));
      const key = new THREE.DirectionalLight(0xffffff, 3.2);
      key.position.set(-2, 6, -3);
      const rim = new THREE.DirectionalLight(0x9fd0ff, 1.2);
      rim.position.set(3, 2, 4);
      shipScene.add(key, rim, new THREE.AmbientLight(0x8fa6c8, 0.5));
      const top = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 50);
      top.position.set(0, 20, 0);
      top.up.set(0, 0, -1);
      top.lookAt(0, 0, 0);
      renderer.setSize(256, 256, false);
      post.render(shipScene, top, { x: 0, y: 0, w: 256, h: 256 }, 1);
      shipCanvas = document.createElement('canvas');
      shipCanvas.width = 256;
      shipCanvas.height = 256;
      shipCanvas.getContext('2d').drawImage(canvas, 0, 0);
    })
    .catch(() => {});
  // Seen from low over the ring plane, as the painted views show ringed worlds.
  const elevation = 0.32;
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const toward = new THREE.Vector3();
  const portrait = (body, r, lightAngle) => {
    const extent = body.rings ? (body.rings.outer / body.radius) * 1.04 : 1.22;
    const want = Math.max(64, Math.min(1024, 2 ** Math.ceil(Math.log2(r * 2 * extent * 1.5))));
    const turn = Math.round(lightAngle / 0.05);
    const key = `${body.textureSeed}:${want}:${turn}`;
    const hit = shots.get(key);
    if (hit) return hit;
    if (shots.size > 160) shots.clear();
    let group = groups.get(body.textureSeed);
    if (!group) {
      if (groups.size > 40) {
        for (const g of groups.values()) scene.remove(g);
        groups.clear();
      }
      group = worldMesh(body);
      groups.set(body.textureSeed, group);
      scene.add(group);
    }
    for (const g of groups.values()) g.visible = g === group;
    const dist = (body.radius * extent) / Math.tan(THREE.MathUtils.degToRad(5));
    camera.position.set(0, Math.sin(elevation) * dist, Math.cos(elevation) * dist);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(right, up, toward);
    // Light from the screen direction `lightAngle` (y down), tipped a little toward the viewer.
    const a = turn * 0.05;
    const light = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, -Math.sin(a)).addScaledVector(toward, 0.45).normalize();
    aimWorld(group, light);
    camera.updateProjectionMatrix();
    renderer.setSize(want, want, false);
    post.render(scene, camera, { x: 0, y: 0, w: want, h: want }, 1);
    const out = document.createElement('canvas');
    out.width = want;
    out.height = want;
    out.getContext('2d').drawImage(canvas, 0, 0);
    const shot = { canvas: out, half: extent };
    shots.set(key, shot);
    return shot;
  };
  portrait.ship = () => shipCanvas;
  // The map view's backdrop: the same shader sky, one wide frame of it per system.
  const skyPost = createPost(renderer);
  skyPost.bloom.value = 0.35;
  portrait.nebula = (hue, seed, w, h) => {
    const skyScene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 32), systemSkyMaterial(hue, seed));
    skyScene.add(dome);
    const eye = new THREE.PerspectiveCamera(78, w / h, 1, 5000);
    // Along the galactic band, where the nebula is richest.
    eye.lookAt(1, 0.08, 0.35);
    eye.updateMatrixWorld();
    renderer.setSize(w, h, false);
    skyPost.render(skyScene, eye, { x: 0, y: 0, w, h }, 1);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d').drawImage(canvas, 0, 0);
    dome.geometry.dispose();
    dome.material.dispose();
    return out;
  };
  portrait.shipReady = shipReady;
  return portrait;
}
