// The ground in 3D: the surface's own height field raised into a terrain mesh and painted per
// pixel (each world's palette, bare rock on slopes, fine relief, lava channels, ice fractures,
// canopy and pools, crystal facets) with its hazards drawn into the ground (molten pools that
// flow, radiation rings, crevasses, dust, bogs), under a sky that suits the air (or the lack of
// it) with the system's star and, hanging over the horizon, the planet the moon circles or the
// system's largest world. The rover, the lander, the sites and the boulders are modelled here from
// primitives; a chase camera rides behind the rover. The rules are untouched: this is a camera.
import * as THREE from '../vendor/three.module.min.js';
import { NOISE_GLSL } from './world-shaders.js';
import { aimWorld, glowTexture, worldMesh } from './pilot-view-3d.js';
import { BOULDER, PALETTES, ROCK, SKY_TINT } from './draw-surface.js';
import { SITE_KINDS } from './surface-gen.js';
import { VIEW } from './config.js';
import { createRng, hashSeed } from './rng.js';

const RELIEF = 170;
const STEP = 2;
const TYPE_CODE = { rocky: 0, desert: 1, ice: 2, iceMoon: 2, lava: 3, crystal: 4, jungle: 5 };
const HAZARD_CODE = { lava: 0, radiation: 1, crevasse: 2, storm: 3, swamp: 4 };
const AIR = { rocky: 0.05, iceMoon: 0.05, ice: 0.35, desert: 0.8, lava: 0.7, crystal: 0.3, jungle: 1 };

const TERRAIN_VERTEX = `
attribute float height01;
varying vec3 vWorld;
varying vec3 vN;
varying float vH;
void main() {
  vH = height01;
  vN = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const TERRAIN_FRAGMENT = `
${NOISE_GLSL}
uniform vec3 uPal[5];
uniform vec3 uRock;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uFog;
uniform float uFogDensity;
uniform int uType;
uniform vec4 uHaz[6];
uniform int uHazCount;
uniform int uHazKind;
uniform float uTime;
uniform sampler2D uHeight;
uniform vec2 uGrid;
uniform float uSpacing;
uniform float uRelief;
varying vec3 vWorld;
varying vec3 vN;
varying float vH;

float groundAt(vec2 xz) {
  return texture2D(uHeight, (xz / uSpacing + 0.5) / uGrid).r * uRelief;
}
// Sun shadow: march toward the sun over the height field; a soft edge from the nearest miss.
float sunShadow(vec3 p, vec3 L) {
  float lit = 1.0;
  float t = 4.0;
  for (int i = 0; i < 28 + uLoopBias; i++) {
    vec3 s = p + L * t;
    float h = groundAt(s.xz);
    lit = min(lit, 10.0 * (s.y - h) / t + 0.5);
    if (lit < 0.0 || s.y > uRelief + 2.0) break;
    t += 3.0 + t * 0.16;
  }
  return smoothstep(0.0, 1.0, lit);
}

vec3 pal(float t) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  if (t < 1.0) return mix(uPal[0], uPal[1], t);
  if (t < 2.0) return mix(uPal[1], uPal[2], t - 1.0);
  if (t < 3.0) return mix(uPal[2], uPal[3], t - 2.0);
  return mix(uPal[3], uPal[4], t - 3.0);
}

void main() {
  vec2 q = vWorld.xz;
  vec3 N = normalize(vN);
  float detail = fbm(vec3(q / 60.0, 1.3), 5);
  // Fine relief: pebbles and grit, from the slope of a small-scale noise.
  float h0 = fbm(vec3(q / 9.0, 4.1), 4);
  float hx = fbm(vec3((q + vec2(1.2, 0.0)) / 9.0, 4.1), 4);
  float hz = fbm(vec3((q + vec2(0.0, 1.2)) / 9.0, 4.1), 4);
  vec3 bumpN = normalize(N + vec3(h0 - hx, 0.0, h0 - hz) * 1.6);
  float slope = 1.0 - N.y;
  vec3 albedo = pal(vH * 0.85 + detail * 0.18);
  // Bedrock breaks through: on the steep faces, and as ridged crags across the mid slopes, banded in strata
  // and carrying a coarser relief of its own.
  float crag = ridged(vec3(q / 52.0, 7.7), 4);
  float rockAmt = clamp(smoothstep(0.12, 0.42, slope) + smoothstep(0.6, 0.78, crag) * smoothstep(0.03, 0.18, slope), 0.0, 1.0);
  float strata = 0.74 + 0.26 * sin(vWorld.y * 0.45 + detail * 5.0);
  albedo = mix(albedo, uRock * strata * (0.9 + 0.35 * h0), rockAmt);
  float c0 = ridged(vec3(q / 16.0, 2.9), 3);
  float cx = ridged(vec3((q + vec2(1.5, 0.0)) / 16.0, 2.9), 3);
  float cz = ridged(vec3((q + vec2(0.0, 1.5)) / 16.0, 2.9), 3);
  bumpN = normalize(bumpN + vec3(cx - c0, 0.0, cz - c0) * rockAmt * 2.2);
  // Hollows hold shade; grit sits in the low spots.
  albedo *= 0.8 + 0.2 * smoothstep(-0.45, 0.3, h0);
  vec3 emit = vec3(0.0);
  float spec = 0.04;
  float specPow = 24.0;

  if (uType == 3) {
    float crack = ridged(vec3(q / 95.0, 3.3), 4);
    float pool = smoothstep(0.28, 0.14, vH);
    float hot = max(pool, smoothstep(0.84, 0.96, crack));
    float flow = fbm(vec3(q / 30.0 + vec2(uTime * 0.15, 0.0), uTime * 0.1), 3) * 0.5 + 0.5;
    emit += mix(vec3(2.2, 0.4, 0.06), vec3(3.6, 2.0, 0.35), flow) * hot;
    albedo *= 1.0 - hot * 0.7;
  } else if (uType == 2) {
    float crack = ridged(vec3(q / 70.0, 5.1), 4);
    albedo = mix(albedo, vec3(0.03, 0.16, 0.34), smoothstep(0.86, 0.97, crack) * 0.8);
    spec = 0.45;
    specPow = 70.0;
  } else if (uType == 5) {
    float canopy = fbm(vec3(q / 38.0, 2.2), 5);
    albedo = mix(albedo, canopy > 0.0 ? vec3(0.02, 0.1, 0.03) : vec3(0.14, 0.32, 0.07), min(1.0, abs(canopy) * 1.6));
    bumpN = normalize(bumpN + vec3(0.0, 0.0, 0.0));
    if (vH < 0.26) {
      albedo = vec3(0.015, 0.06, 0.07);
      spec = 1.2;
      specPow = 120.0;
    }
  } else if (uType == 1) {
    float ripple = sin((q.x * 0.11 + q.y * 0.04) * 3.0 + detail * 7.0);
    albedo *= 0.86 + 0.14 * ripple;
    bumpN = normalize(bumpN + vec3(0.11, 0.0, 0.04) * cos((q.x * 0.11 + q.y * 0.04) * 3.0 + detail * 7.0) * 0.8);
  } else if (uType == 4) {
    vec3 id;
    vec2 ce = cellEdges(vec3(q / 45.0, 9.1), id);
    vec3 r = hash3(id);
    albedo = mix(albedo, pal(r.x), 0.4);
    emit += uPal[3] * (1.0 - smoothstep(0.0, 0.05, ce.y - ce.x)) * 0.7;
    bumpN = normalize(bumpN + (r - 0.5) * 0.45);
    spec = 1.0;
    specPow = 90.0;
  }

  for (int i = 0; i < 6 + uLoopBias; i++) {
    if (i >= uHazCount) break;
    vec4 hz = uHaz[i];
    float d = length(q - hz.xy) / hz.z;
    if (d > 1.3) continue;
    if (uHazKind == 0) {
      float pool = smoothstep(1.0, 0.82, d + fbm(vec3(q / 25.0, float(i)), 3) * 0.18);
      float flow = fbm(vec3(q / 16.0 + vec2(uTime * 0.25, -uTime * 0.1), float(i) + uTime * 0.08), 4) * 0.5 + 0.5;
      emit += mix(vec3(2.4, 0.4, 0.04), vec3(4.2, 2.6, 0.6), flow * flow) * pool;
      albedo *= 1.0 - pool;
      float crust = smoothstep(1.2, 1.0, d) * (1.0 - pool);
      albedo = mix(albedo, vec3(0.04, 0.02, 0.02), crust);
      emit += vec3(1.4, 0.25, 0.04) * crust * 0.35;
      spec = mix(spec, 0.6, pool);
    } else if (uHazKind == 1) {
      float zone = smoothstep(1.0, 0.92, d);
      float wave = exp(-pow((d - fract(uTime * 0.35 + hz.w)) * 7.0, 2.0)) * zone;
      float edge = exp(-pow((d - 1.0) * 28.0, 2.0));
      emit += vec3(0.35, 1.8, 0.7) * (wave * 0.7 + edge * 0.8 + zone * 0.05);
      albedo = mix(albedo, albedo * vec3(0.7, 1.2, 0.8), zone * 0.5);
    } else if (uHazKind == 2) {
      float zone = smoothstep(1.0, 0.65, d);
      float crev = smoothstep(0.86, 0.97, ridged(vec3(q / 24.0, float(i) * 3.0), 3)) * zone;
      albedo = mix(albedo, vec3(0.0, 0.015, 0.04), crev);
      emit += vec3(0.05, 0.25, 0.5) * crev * 0.2;
      bumpN = normalize(mix(bumpN, vec3(0.0, 1.0, 0.0), crev * 0.5));
    } else if (uHazKind == 3) {
      float zone = smoothstep(1.0, 0.4, d);
      albedo = mix(albedo, uSky * 0.9, zone * 0.45);
    } else {
      float zone = smoothstep(1.0, 0.75, d + fbm(vec3(q / 30.0, float(i)), 3) * 0.2);
      albedo = mix(albedo, vec3(0.02, 0.05, 0.03), zone * 0.85);
      spec = max(spec, zone * 1.3);
      specPow = mix(specPow, 110.0, zone);
    }
  }

  vec3 L = normalize(uSun);
  vec3 V = normalize(cameraPosition - vWorld);
  float shade = sunShadow(vWorld + N * 1.5, L);
  float diff = max(dot(bumpN, L), 0.0) * shade;
  float hemi = 0.5 + 0.5 * bumpN.y;
  vec3 col = albedo * (diff * uSunColor + uSky * 0.22 * hemi + vec3(0.01));
  col += pow(max(dot(bumpN, normalize(L + V)), 0.0), specPow) * spec * uSunColor * shade;
  float dist = length(cameraPosition - vWorld);
  if (uType == 2 || uType == 4) {
    // Frost and crystal glints: single grains catching the sun, only near the eye.
    vec3 g = hash3(floor(vWorld * 1.4));
    vec3 R = reflect(-L, normalize(N + (g - 0.5) * 1.1));
    col += uSunColor * step(0.982, g.x) * pow(max(dot(R, V), 0.0), 24.0) * 5.0 * (1.0 - rockAmt) * shade * smoothstep(700.0, 150.0, dist);
  }
  col += emit;
  float fog = 1.0 - exp(-pow(dist * uFogDensity, 1.5));
  col = mix(col, uFog, fog);
  gl_FragColor = vec4(col, 1.0);
}`;

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;
}`;

const SKY_FRAGMENT = `
${NOISE_GLSL}
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uSky;
uniform float uAir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  vec3 horizon = uSky * (0.08 + 0.6 * uAir);
  vec3 zenith = mix(vec3(0.001, 0.0015, 0.004), uSky * 0.16, uAir);
  vec3 c = mix(horizon, zenith, smoothstep(-0.02, 0.55, up));
  float s = max(dot(d, normalize(uSun)), 0.0);
  c += uSunCol * (smoothstep(0.9993, 0.9996, s) * 30.0 + pow(s, 90.0) * (0.4 + uAir) + pow(s, 7.0) * 0.18 * uAir);
  vec3 h = hash3(floor(d * 520.0));
  c += vec3(0.85, 0.9, 1.0) * smoothstep(0.9965, 1.0, h.x) * (1.0 - uAir * 0.85) * smoothstep(0.0, 0.15, up) * 1.4;
  gl_FragColor = vec4(c, 1.0);
}`;

const BEAM_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
void main() {
  float up = vUv.y;
  float pulse = 0.75 + 0.25 * sin(uTime * 3.0 - up * 12.0);
  float edge = pow(sin(vUv.x * 3.14159), 2.0);
  gl_FragColor = vec4(uColor * pow(1.0 - up, 2.6) * pulse * (0.3 + 0.7 * edge) * 0.75, 1.0);
}`;

const BEAM_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

const colorOf = (hex) => new THREE.Color(hex);
const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

/** A canvas texture of solar cells for the rover's deck. */
function cellTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d2350';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 8; i += 1) {
    for (let j = 0; j < 8; j += 1) {
      ctx.fillStyle = (i + j) % 2 ? '#183a80' : '#142f6c';
      ctx.fillRect(i * 16 + 1, j * 16 + 1, 14, 14);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The six-wheeled rover, MULE-6: rocker-bogie wheels, a cab with windows, a deck of solar cells, mast camera, dish, light bar, side lockers, drill. Faces +X. */
function roverModel() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xe6ebf1, roughness: 0.38, metalness: 0.25 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8e98a4, roughness: 0.5, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.6, metalness: 0.4 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff9a30, roughness: 0.45, metalness: 0.1 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: new THREE.Color(0.08, 0.35, 0.5), roughness: 0.05, metalness: 0.9 });
  const cells = new THREE.MeshStandardMaterial({ map: cellTexture(), roughness: 0.18, metalness: 0.75 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.95 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.1, 2.7) });
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 0.2) });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  // Chassis tub, body, stripe, cab with its windows.
  add(new THREE.BoxGeometry(30, 4.5, 16), dark, 0, 9.5, 0);
  add(new THREE.BoxGeometry(22, 8, 14.5), white, -2, 15.5, 0);
  add(new THREE.BoxGeometry(22.4, 1.4, 14.9), orange, -2, 12.6, 0);
  add(new THREE.BoxGeometry(9, 7.5, 13.5), white, 10.5, 15, 0, 0, 0, -0.22);
  add(new THREE.BoxGeometry(0.6, 3.2, 11), glass, 15, 16.6, 0, 0, 0, -0.5);
  for (const side of [-1, 1]) add(new THREE.BoxGeometry(5, 2.6, 0.4), glass, 10.5, 16.4, side * 6.8);
  // Solar deck, a little proud of the body, with a rim.
  add(new THREE.BoxGeometry(21, 0.6, 16.5), cells, -4, 20.2, 0);
  add(new THREE.BoxGeometry(21.6, 0.9, 17), grey, -4, 19.7, 0);
  // Side lockers and handrails.
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(7, 4, 1.2), grey, -8, 15, side * 7.8);
    add(new THREE.BoxGeometry(5, 3, 1.2), grey, 1, 15, side * 7.8);
    add(new THREE.CylinderGeometry(0.3, 0.3, 18, 6), grey, -3, 20.8, side * 8.4, 0, 0, Math.PI / 2);
  }
  // Mast with its stereo camera head; high-gain dish on its own post; whip antenna.
  add(new THREE.CylinderGeometry(0.7, 0.9, 11, 10), grey, 7, 25, 4);
  add(new THREE.BoxGeometry(3, 3.2, 7), white, 7, 31.5, 4);
  for (const dz of [-1.6, 1.6]) add(new THREE.CylinderGeometry(0.8, 0.8, 0.6, 12), glass, 8.6, 31.8, 4 + dz, 0, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.4, 0.4, 6, 6), grey, -11, 23, -4);
  add(new THREE.CylinderGeometry(5, 0.7, 2.2, 22), white, -11, 26.5, -4, 0.45, 0, 0.35);
  add(new THREE.CylinderGeometry(0.15, 0.15, 14, 4), dark, -13, 27, 6);
  add(new THREE.SphereGeometry(0.7, 8, 6), red, -13, 34, 6);
  // Light bar over the cab and headlamps in the bumper.
  add(new THREE.BoxGeometry(1.2, 1.2, 10), dark, 12, 19.6, 0);
  for (const z of [-3.6, -1.2, 1.2, 3.6]) add(new THREE.BoxGeometry(0.5, 0.8, 1.6), lamp, 12.7, 19.6, z);
  for (const z of [-5.5, 5.5]) add(new THREE.BoxGeometry(0.5, 1.8, 3), lamp, 15.3, 10.5, z);
  // Rocker-bogie suspension and six wheels with treads and hubs.
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(16, 1.5, 1.4), grey, 5, 8, side * 9.6, 0, 0, 0.18);
    add(new THREE.BoxGeometry(14, 1.5, 1.4), grey, -6, 8, side * 9.6, 0, 0, -0.2);
    add(new THREE.CylinderGeometry(1.4, 1.4, 2, 10), dark, 0, 9.5, side * 9.6, Math.PI / 2);
    for (const x of [-11, 0, 11]) {
      const wheel = new THREE.Group();
      wheel.position.set(x, 4.8, side * 11.2);
      g.add(wheel);
      add(new THREE.CylinderGeometry(4.8, 4.8, 3.6, 24), tire, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
      for (let k = 0; k < 12; k += 1) {
        const a = (k * Math.PI) / 6;
        add(new THREE.BoxGeometry(1, 0.7, 3.8), tire, Math.cos(a) * 4.9, Math.sin(a) * 4.9, 0, 0, 0, a, wheel);
      }
      add(new THREE.CylinderGeometry(2.6, 2.6, 4, 14), grey, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
      add(new THREE.CylinderGeometry(1, 1, 4.4, 8), dark, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
    }
  }
  // The drill on its arm under the nose.
  add(new THREE.BoxGeometry(6, 1.2, 1.2), grey, 15, 7, 0, 0, 0, -0.5);
  const drill = add(new THREE.CylinderGeometry(0.9, 0.2, 7, 8), dark, 17.5, 3.5, 0, 0, 0, 0.3);
  g.userData.drill = drill;
  return g;
}

/** The lander: legs and pads, a foil-wrapped descent stage, the cabin, its engine, mast and beacon. */
function landerModel() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.4, metalness: 0.2 });
  const foil = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.28, metalness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.6, metalness: 0.4 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };
  add(new THREE.CylinderGeometry(15, 17, 14, 8), foil, 0, 22, 0);
  add(new THREE.CylinderGeometry(11, 14, 12, 8), white, 0, 35, 0);
  add(new THREE.SphereGeometry(8, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, 41, 0);
  add(new THREE.CylinderGeometry(4, 8, 8, 16), dark, 0, 12, 0);
  add(new THREE.BoxGeometry(5, 3, 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.8, 2.4) }), 0, 37, 12.7);
  for (let k = 0; k < 4; k += 1) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const leg = add(new THREE.CylinderGeometry(0.9, 0.9, 26, 6), dark, cx * 19, 12, cz * 19);
    leg.lookAt(cx * 26, 0, cz * 26);
    leg.rotateX(Math.PI / 2);
    leg.position.set(cx * 20, 12, cz * 20);
    add(new THREE.CylinderGeometry(4.2, 4.6, 1.2, 14), dark, cx * 26, 0.6, cz * 26);
  }
  add(new THREE.CylinderGeometry(0.4, 0.4, 16, 6), dark, 5, 52, 0);
  add(new THREE.CylinderGeometry(5, 0.6, 1.8, 16), white, 5, 60, 0, 0.5, 0, 0);
  const beacon = add(new THREE.SphereGeometry(1.6, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.6, 0.3) }), -5, 46, 0);
  g.userData.beacon = beacon;
  return g;
}

/** What each kind of site looks like, built round the origin on the ground. */
function siteModel(kind, rng) {
  const g = new THREE.Group();
  const color = colorOf(SITE_KINDS[kind].color);
  const rock = new THREE.MeshStandardMaterial({ color: 0x3a342f, roughness: 0.9, flatShading: true });
  const glowing = (k) => new THREE.MeshStandardMaterial({ color, emissive: color.clone().multiplyScalar(k), roughness: 0.25, metalness: 0.1, flatShading: true });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };
  if (kind === 'vein' || kind === 'geode') {
    add(new THREE.DodecahedronGeometry(10, 0), rock, 0, 3, 0, 0.3, 0.5, 0.1);
    const n = kind === 'geode' ? 9 : 6;
    for (let i = 0; i < n; i += 1) {
      const a = rng.range(0, Math.PI * 2);
      const h = rng.range(8, kind === 'geode' ? 24 : 16);
      add(new THREE.ConeGeometry(rng.range(1.8, 3.4), h, 6), glowing(kind === 'geode' ? 1.3 : 0.9), Math.cos(a) * rng.range(2, 9), h / 2 + 2, Math.sin(a) * rng.range(2, 9), rng.range(-0.5, 0.5), 0, rng.range(-0.5, 0.5));
    }
  } else if (kind === 'ice') {
    const ice = new THREE.MeshStandardMaterial({ color: 0xbfeaff, emissive: new THREE.Color(0.1, 0.35, 0.5), roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85, flatShading: true });
    for (let i = 0; i < 6; i += 1) {
      const a = rng.range(0, Math.PI * 2);
      add(new THREE.OctahedronGeometry(rng.range(4, 9), 0), ice, Math.cos(a) * rng.range(0, 10), rng.range(2, 7), Math.sin(a) * rng.range(0, 10), rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    }
  } else if (kind === 'ruin') {
    const stone = new THREE.MeshStandardMaterial({ color: 0x9b8a6e, roughness: 0.85, flatShading: true });
    const glyph = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.2) });
    add(new THREE.BoxGeometry(5, 30, 5), stone, -9, 15, 0, 0, 0, 0.04);
    add(new THREE.BoxGeometry(5, 26, 5), stone, 9, 13, 0, 0, 0, -0.06);
    add(new THREE.BoxGeometry(26, 4, 6), stone, 0, 30, 0, 0, 0, 0.05);
    add(new THREE.BoxGeometry(6, 14, 5), stone, 3, 4, 12, 0.5, 0.4, 1.2);
    for (let i = 0; i < 4; i += 1) add(new THREE.BoxGeometry(0.4, 2.5, 3), glyph, -6.4, 8 + i * 5, 0);
    add(new THREE.TorusGeometry(5, 0.5, 6, 24), glyph, 0, 18, 0);
  } else if (kind === 'probe') {
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9d2dc, roughness: 0.35, metalness: 0.7 });
    const panel = new THREE.MeshStandardMaterial({ color: 0x1c3a7a, roughness: 0.3, metalness: 0.6 });
    add(new THREE.CylinderGeometry(5, 6, 14, 10), metal, 0, 5, 0, 0.9, 0.3, 0.4);
    add(new THREE.BoxGeometry(16, 0.6, 7), panel, 10, 3, -3, 0.2, 0.5, -0.4);
    add(new THREE.CylinderGeometry(6, 0.8, 2, 16), metal, -7, 9, 4, -0.6, 0, 0.8);
    add(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.4, 0.2) }), 2, 12, 2);
    add(new THREE.DodecahedronGeometry(5, 0), rock, -4, 1, -8);
  } else if (kind === 'colony') {
    const stalk = new THREE.MeshStandardMaterial({ color: 0x2c5a34, roughness: 0.7 });
    for (let i = 0; i < 8; i += 1) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(0, 12);
      const h = rng.range(6, 18);
      add(new THREE.CylinderGeometry(0.6, 1, h, 6), stalk, Math.cos(a) * r, h / 2, Math.sin(a) * r);
      add(new THREE.SphereGeometry(rng.range(2, 3.6), 12, 8), glowing(1.6), Math.cos(a) * r, h + 1.5, Math.sin(a) * r);
    }
  }
  return g;
}

/** A light column over a site still to sample, and a ring on the ground. */
function beaconColumn(color) {
  const mat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: color }, uTime: { value: 0 } }, vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, side: THREE.DoubleSide, ...additive });
  const column = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 260, 20, 1, true), mat);
  column.position.y = 130;
  return column;
}

/** A soft dark disc laid on the ground: the cheap shadow under a body standing on it. */
let shadowTex = null;
function blobShadow(radius) {
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.4)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Ground height (world units) at surface point (x, y), bilinear in the field. */
function heightAt(s3, x, y) {
  const { surface, min, span } = s3;
  const fx = Math.min(surface.w - 1.001, Math.max(0, x / surface.cell));
  const fy = Math.min(surface.h - 1.001, Math.max(0, y / surface.cell));
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const u = fx - i;
  const v = fy - j;
  const f = surface.field;
  const w = surface.w;
  const a = f[j * w + i] * (1 - u) + f[j * w + i + 1] * u;
  const b = f[(j + 1) * w + i] * (1 - u) + f[(j + 1) * w + i + 1] * u;
  return ((a * (1 - v) + b * v - min) / span) * RELIEF;
}

/** Build the 3D scene for `game.surface`. */
function buildSurface(view, game) {
  const surface = game.surface;
  const type = surface.type;
  const scene = new THREE.Scene();
  let min = Infinity;
  let max = -Infinity;
  for (const v of surface.field) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const s3 = { surface, scene, min, span: max - min || 1, sites: [], boulders: [] };

  // Terrain: a grid over the field, every STEP cells.
  const cols = Math.floor((surface.w - 1) / STEP) + 1;
  const rows = Math.floor((surface.h - 1) / STEP) + 1;
  const pos = new Float32Array(cols * rows * 3);
  const h01 = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const k = j * cols + i;
      const v = (surface.field[j * STEP * surface.w + i * STEP] - min) / s3.span;
      pos.set([i * STEP * surface.cell, v * RELIEF, j * STEP * surface.cell], k * 3);
      h01[k] = v;
    }
  }
  const index = [];
  for (let j = 0; j < rows - 1; j += 1) {
    for (let i = 0; i < cols - 1; i += 1) {
      const a = j * cols + i;
      index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('height01', new THREE.BufferAttribute(h01, 1));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // The same heights as a texture, for the terrain shader's sun shadows.
  const hbytes = new Uint8Array(cols * rows);
  for (let k = 0; k < h01.length; k += 1) hbytes[k] = Math.round(h01[k] * 255);
  const heightTex = new THREE.DataTexture(hbytes, cols, rows, THREE.RedFormat, THREE.UnsignedByteType);
  heightTex.minFilter = THREE.LinearFilter;
  heightTex.magFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;

  const sky = colorOf(SKY_TINT[type] ?? '#8a7a6a');
  const air = AIR[type] ?? 0.2;
  const sunDir = new THREE.Vector3(0.55, 0.42, -0.72).normalize();
  const star = game.system.star;
  const sunColor = colorOf(star.core).lerp(new THREE.Color(1, 1, 1), 0.6).multiplyScalar(2.1);
  const fog = sky.clone().multiplyScalar(0.03 + 0.22 * air);
  const hazards = surface.hazards.slice(0, 6);
  const terrain = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: {
        uPal: { value: (PALETTES[type] ?? PALETTES.rocky).map(colorOf) },
        uRock: { value: colorOf(ROCK[type] ?? '#6a625a') },
        uSun: { value: sunDir },
        uSunColor: { value: sunColor },
        uSky: { value: sky },
        uFog: { value: fog },
        uFogDensity: { value: 0.00045 + air * 0.0004 },
        uType: { value: TYPE_CODE[type] ?? 0 },
        uHaz: { value: [...hazards.map((h) => new THREE.Vector4(h.x, h.y, h.r, h.phase / 6.283)), ...Array.from({ length: 6 - hazards.length }, () => new THREE.Vector4(-1e5, -1e5, 1, 0))] },
        uHazCount: { value: hazards.length },
        uHazKind: { value: HAZARD_CODE[hazards[0]?.kind] ?? 2 },
        uTime: { value: 0 },
        uHeight: { value: heightTex },
        uGrid: { value: new THREE.Vector2(cols, rows) },
        uSpacing: { value: STEP * surface.cell },
        uRelief: { value: RELIEF },
      },
      vertexShader: TERRAIN_VERTEX,
      fragmentShader: TERRAIN_FRAGMENT,
    }),
  );
  scene.add(terrain);
  s3.terrain = terrain;

  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(40000, 48, 24),
    new THREE.ShaderMaterial({ uniforms: { uSun: { value: sunDir }, uSunCol: { value: sunColor.clone().multiplyScalar(0.6) }, uSky: { value: sky }, uAir: { value: air } }, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false }),
  );
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -2;
  scene.add(skyMesh);
  s3.sky = skyMesh;
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(skyMesh.geometry, skyMesh.material));
  s3.env = view.pmrem.fromScene(envScene, 0.04, 1, 80000).texture;
  scene.environment = s3.env;

  // The world overhead: the planet this moon circles, else the system's largest other world.
  const body = surface.body;
  const others = game.system.bodies.filter((b) => b !== body && b.kind === 'planet');
  const overhead = body.parent >= 0 ? game.system.bodies[body.parent] : others.sort((a, b) => b.radius - a.radius)[0];
  if (overhead) {
    const world = worldMesh(overhead);
    const holder = new THREE.Group();
    holder.add(world);
    const span = 0.32;
    world.scale.setScalar((Math.tan(span) * 1400) / ((overhead.rings ? overhead.rings.outer : overhead.radius) * 1.2));
    // Hung over the horizon ahead and to the left of where the rover first faces.
    const a = game.rover.angle + 0.32;
    world.position.copy(new THREE.Vector3(Math.cos(a), 0.27, Math.sin(a)).normalize().multiplyScalar(1400));
    // The shaders measure ring and shadow sizes in world units: scale those with the world.
    const k = world.scale.x;
    for (const u of world.userData.uniforms) {
      if (u.uRingInner) u.uRingInner.value *= k;
      if (u.uRingOuter) u.uRingOuter.value *= k;
      if (u.uRadius) u.uRadius.value *= k;
    }
    scene.add(holder);
    s3.overhead = { holder, world };
  }

  const sun = new THREE.DirectionalLight(sunColor, 1.6);
  sun.position.copy(sunDir).multiplyScalar(1000);
  scene.add(sun, sun.target, new THREE.HemisphereLight(sky.clone().multiplyScalar(0.5 + air), 0x1a1612, 0.5));

  const rng = createRng(hashSeed(surface.seed, 'models'));
  const boulderMat = new THREE.MeshStandardMaterial({ color: colorOf(BOULDER[type] ?? '#9a9088'), roughness: 0.92, flatShading: true });
  for (const b of surface.boulders) {
    const geoB = new THREE.IcosahedronGeometry(1, 1);
    const p = geoB.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      const k = 0.75 + rng.next() * 0.45;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
    }
    geoB.computeVertexNormals();
    const m = new THREE.Mesh(geoB, boulderMat);
    m.scale.setScalar(b.r);
    m.rotation.y = b.rot;
    m.position.set(b.x, heightAt(s3, b.x, b.y) + b.r * 0.35, b.y);
    scene.add(m);
    const sh = blobShadow(b.r * 1.5);
    sh.position.set(b.x - sunDir.x * b.r * 0.6, heightAt(s3, b.x, b.y) + 0.6, b.y - sunDir.z * b.r * 0.6);
    scene.add(sh);
  }

  // Scree: a few thousand small stones strewn over the ground, one instanced mesh, denser on the slopes.
  const stoneGeo = new THREE.IcosahedronGeometry(1, 0);
  const sp = stoneGeo.attributes.position;
  for (let i = 0; i < sp.count; i += 1) sp.setXYZ(i, sp.getX(i) * (0.8 + rng.next() * 0.5), sp.getY(i) * (0.5 + rng.next() * 0.3), sp.getZ(i) * (0.8 + rng.next() * 0.5));
  stoneGeo.computeVertexNormals();
  const stoneMat = new THREE.MeshStandardMaterial({ color: colorOf(ROCK[type] ?? '#6a625a').multiplyScalar(0.7), roughness: 0.95, flatShading: true, envMapIntensity: 0.35 });
  const STONES = 2600;
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, STONES);
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const scl = new THREE.Vector3();
  const at = new THREE.Vector3();
  const W = (cols - 1) * STEP * surface.cell;
  const H = (rows - 1) * STEP * surface.cell;
  let placed = 0;
  for (let tries = 0; placed < STONES && tries < STONES * 4; tries += 1) {
    const x = 10 + rng.next() * (W - 20);
    const z = 10 + rng.next() * (H - 20);
    const y = heightAt(s3, x, z);
    const slope = Math.abs(heightAt(s3, x + 6, z) - y) + Math.abs(heightAt(s3, x, z + 6) - y);
    if (rng.next() > 0.35 + slope * 0.12) continue;
    // Keep the pads clear: none on the lander's or a site's ground.
    if ([surface.lander, ...surface.sites].some((o) => Math.hypot(o.x - x, o.y - z) < 34)) continue;
    const r = 0.6 + Math.pow(rng.next(), 3) * 3.4;
    eul.set(rng.next() * 0.6, rng.next() * 6.283, rng.next() * 0.6);
    m4.compose(at.set(x, y - r * 0.1, z), quat.setFromEuler(eul), scl.set(r, r, r));
    stones.setMatrixAt(placed, m4);
    placed += 1;
  }
  stones.count = placed;
  stones.instanceMatrix.needsUpdate = true;
  scene.add(stones);

  for (const site of surface.sites) {
    const g = siteModel(site.kind, createRng(hashSeed(surface.seed, 'site', site.id)));
    g.scale.setScalar(0.75);
    const y = heightAt(s3, site.x, site.y);
    g.position.set(site.x, y, site.y);
    const color = colorOf(SITE_KINDS[site.kind].color);
    const column = beaconColumn(color.clone().multiplyScalar(0.9));
    g.add(column);
    const ring = new THREE.Mesh(new THREE.RingGeometry(20, 23, 48), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.5), side: THREE.DoubleSide, ...additive }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.5;
    g.add(ring);
    const light = new THREE.PointLight(color, 900, 90, 1.8);
    light.position.y = 14;
    g.add(light);
    scene.add(g);
    s3.sites.push({ site, group: g, column, ring, y });
  }

  const lander = landerModel();
  const ly = heightAt(s3, surface.lander.x, surface.lander.y);
  lander.position.set(surface.lander.x, ly, surface.lander.y);
  scene.add(lander);
  const lsh = blobShadow(40);
  lsh.position.set(surface.lander.x, ly + 0.8, surface.lander.y);
  scene.add(lsh);
  s3.lander = lander;
  s3.landerY = ly;

  const rover = roverModel();
  scene.add(rover);
  s3.rover = rover;
  s3.roverShadow = blobShadow(22);
  scene.add(s3.roverShadow);
  const head = new THREE.SpotLight(0xfff2dd, 30000, 420, 0.5, 0.5, 1.6);
  head.position.set(16, 12, 0);
  head.target.position.set(80, -10, 0);
  rover.add(head, head.target);

  // Tracks: two ribbons pressed into the ground behind the wheels.
  s3.tracks = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  s3.tracks.frustumCulled = false;
  scene.add(s3.tracks);

  // Sparks and dust from the drill.
  s3.fx = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 3, vertexColors: true, map: glowTexture('rgba(255, 255, 255, 1)'), ...additive }));
  s3.fx.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(600 * 3), 3));
  s3.fx.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(600 * 3), 3));
  s3.fx.frustumCulled = false;
  scene.add(s3.fx);
  s3.drillBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 2.2, 1, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 2.8), ...additive, side: THREE.DoubleSide }));
  scene.add(s3.drillBeam);

  // Dust hanging in a storm.
  if (hazards[0]?.kind === 'storm') {
    const dust = glowTexture('rgba(255, 220, 170, 1)', 0.4);
    for (const hz of hazards) {
      for (let i = 0; i < 7; i += 1) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dust, color: sky.clone().multiplyScalar(0.5), transparent: true, opacity: 0.35, depthWrite: false }));
        const a = rng.range(0, 6.28);
        const r = rng.range(0, hz.r * 0.7);
        sp.position.set(hz.x + Math.cos(a) * r, heightAt(s3, hz.x, hz.y) + rng.range(15, 50), hz.y + Math.sin(a) * r);
        sp.scale.setScalar(rng.range(90, 160));
        scene.add(sp);
      }
    }
  }

  s3.camera = new THREE.PerspectiveCamera(52, VIEW.width / VIEW.height, 1, 60000);
  s3.sunDir = sunDir;
  return s3;
}

const tmp = new THREE.Vector3();

/** The rover's pose on the ground: height from the field, pitch and roll from its slope. */
function placeRover(s3, rover, time) {
  const r = s3.rover;
  const y = heightAt(s3, rover.x, rover.y);
  const fx = Math.cos(rover.angle);
  const fz = Math.sin(rover.angle);
  const ahead = heightAt(s3, rover.x + fx * 14, rover.y + fz * 14) - heightAt(s3, rover.x - fx * 14, rover.y - fz * 14);
  const side = heightAt(s3, rover.x - fz * 10, rover.y + fx * 10) - heightAt(s3, rover.x + fz * 10, rover.y - fx * 10);
  r.position.set(rover.x, y + (rover.bump ? Math.sin(time * 40) * 0.6 : 0), rover.y);
  r.rotation.set(0, 0, 0);
  r.rotateY(-rover.angle);
  r.rotateZ(Math.atan2(ahead, 28));
  r.rotateX(Math.atan2(side, 20));
  s3.roverShadow.position.set(rover.x - s3.sunDir.x * 6, y + 0.7, rover.y - s3.sunDir.z * 6);
  return y;
}

function placeTracks(s3, tracks) {
  const n = tracks.length;
  if (n < 2) {
    s3.tracks.visible = false;
    return;
  }
  const verts = new Float32Array((n - 1) * 2 * 6 * 3);
  let o = 0;
  const quad = (ax, az, bx, bz, w) => {
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * w;
    const nz = (dx / l) * w;
    const ya = heightAt(s3, ax, az) + 0.4;
    const yb = heightAt(s3, bx, bz) + 0.4;
    verts.set([ax - nx, ya, az - nz, ax + nx, ya, az + nz, bx + nx, yb, bz + nz, ax - nx, ya, az - nz, bx + nx, yb, bz + nz, bx - nx, yb, bz - nz], o);
    o += 18;
  };
  for (let i = 0; i < n - 1; i += 1) {
    const a = tracks[i];
    const b = tracks[i + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 60) continue;
    for (const side of [-1, 1]) {
      const sx = -Math.sin(a.angle) * 11 * side;
      const sz = Math.cos(a.angle) * 11 * side;
      quad(a.x + sx, a.y + sz, b.x + sx, b.y + sz, 2.2);
    }
  }
  s3.tracks.geometry.dispose();
  s3.tracks.geometry = new THREE.BufferGeometry();
  s3.tracks.geometry.setAttribute('position', new THREE.BufferAttribute(verts.subarray(0, o), 3));
  s3.tracks.visible = true;
}

/** Where the chase camera sits on the surface: behind the rover, high enough to see ahead and the sky. */
function surfaceChase(s3, rover, roverY) {
  const fx = Math.cos(rover.angle);
  const fz = Math.sin(rover.angle);
  const px = rover.x - fx * 150 + fz * 55;
  const pz = rover.y - fz * 150 - fx * 55;
  let py = Math.max(heightAt(s3, px, pz) + 40, roverY + 80);
  // Keep a clear line of sight to the rover: rise over any ridge between them.
  const aimY = roverY + 14;
  for (let k = 1; k < 12; k += 1) {
    const t = k / 12;
    const ground = heightAt(s3, px + (rover.x - px) * t, pz + (rover.y - pz) * t) + 10;
    const line = py + (aimY - py) * t;
    if (ground > line) py += (ground - line) / (1 - t);
  }
  return { pos: [px, py, pz], target: [rover.x + fx * 150, roverY + 38, rover.y + fz * 150] };
}

/**
 * Draw the surface of `game` in 3D into the letterbox `box`, through the pilot view's renderer
 * and camera pipeline. Returns screen positions (1280x720) of the sites, lander and rover.
 */
export function renderSurface3D(view, game, time, box, still = false) {
  const { renderer } = view;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
  const size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
  if (!view.ground || view.ground.surface !== game.surface) view.ground = buildSurface(view, game);
  const s3 = view.ground;
  const { rover, surface } = game;

  s3.terrain.material.uniforms.uTime.value = time;
  const roverY = placeRover(s3, rover, time);
  placeTracks(s3, rover.tracks);
  s3.lander.userData.beacon.visible = Math.floor(time * 1.5) % 2 === 0;
  for (const entry of s3.sites) {
    entry.column.visible = !entry.site.sampled;
    entry.column.material.uniforms.uTime.value = time + entry.site.id;
    entry.ring.material.color.set(entry.site.sampled ? 0x2a8aa0 : SITE_KINDS[entry.site.kind].color).multiplyScalar(entry.site.sampled ? 0.6 : 1.5);
  }

  const fx = game.surfaceFx ?? [];
  const fp = s3.fx.geometry.attributes.position;
  const fc = s3.fx.geometry.attributes.color;
  const n = Math.min(600, fx.length);
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 1) {
    const p = fx[i];
    const t = p.life / p.max;
    fp.setXYZ(i, p.x, heightAt(s3, p.x, p.y) + 4 + (1 - t) * 14, p.y);
    c.set(p.spark ?? '#c8b496').multiplyScalar(p.spark ? 2 * t : 0.4 * t);
    fc.setXYZ(i, c.r, c.g, c.b);
  }
  fp.needsUpdate = true;
  fc.needsUpdate = true;
  s3.fx.geometry.setDrawRange(0, n);

  const drilling = rover.sampleProgress > 0 ? surface.sites[rover.sampleId] : null;
  s3.drillBeam.visible = !!drilling;
  if (drilling) {
    const site = s3.sites.find((e) => e.site === drilling);
    const from = new THREE.Vector3(rover.x + Math.cos(rover.angle) * 16, roverY + 6, rover.y + Math.sin(rover.angle) * 16);
    const to = new THREE.Vector3(drilling.x, site.y + 4, drilling.y);
    s3.drillBeam.position.copy(from).add(to).multiplyScalar(0.5);
    s3.drillBeam.scale.set(1, from.distanceTo(to), 1);
    s3.drillBeam.lookAt(to);
    s3.drillBeam.rotateX(Math.PI / 2);
  }

  const cam = surfaceChase(s3, rover, roverY);
  if (!still && s3.chase) {
    for (let i = 0; i < 3; i += 1) {
      s3.chase.pos[i] += (cam.pos[i] - s3.chase.pos[i]) * 0.1;
      s3.chase.target[i] += (cam.target[i] - s3.chase.target[i]) * 0.18;
    }
  } else s3.chase = { pos: cam.pos.slice(), target: cam.target.slice() };
  const camera = s3.camera;
  camera.position.set(...s3.chase.pos);
  camera.lookAt(...s3.chase.target);
  camera.aspect = VIEW.width / VIEW.height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  s3.sky.position.copy(camera.position);
  if (s3.overhead) {
    s3.overhead.holder.position.copy(camera.position);
    aimWorld(s3.overhead.world, s3.sunDir, time);
  }
  view.post.time.value = time;
  view.post.render(s3.scene, camera, box, still ? 2 : Math.min(2, dpr));

  const project = (x, y, z) => {
    tmp.set(x, y, z).project(camera);
    return { x: (tmp.x * 0.5 + 0.5) * VIEW.width, y: (-tmp.y * 0.5 + 0.5) * VIEW.height, visible: tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 };
  };
  return {
    sites: s3.sites.map((e) => ({ site: e.site, ...project(e.site.x, e.y + 34, e.site.y) })),
    lander: project(surface.lander.x, s3.landerY + 70, surface.lander.y),
    rover: project(rover.x, roverY + 20, rover.y),
    drill: drilling ? project(drilling.x, s3.sites.find((e) => e.site === drilling).y + 40, drilling.y) : null,
  };
}
