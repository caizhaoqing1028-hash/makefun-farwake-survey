// The ground in 3D: the surface's own height field raised into a terrain mesh and painted per
// pixel (each world's palette, bare rock on slopes, fine relief, lava channels, ice fractures,
// canopy and pools, crystal facets) with its hazards drawn into the ground (molten pools that
// flow, radiation rings, crevasses, dust, bogs), under a sky that suits the air (or the lack of
// it) with the system's star and, hanging over the horizon, the planet the moon circles or the
// system's largest world. The rover, the lander, the sites and the boulders are modelled here from
// primitives; a chase camera rides behind the rover. The rules are untouched: this is a camera.
import * as THREE from '../vendor/three.module.min.js';
import { NOISE_GLSL } from './world-shaders.js';
import { aimWorld, framePace, glowTexture, platedHull, worldMesh } from './pilot-view-3d.js';
import { BOULDER, PALETTES, ROCK, SKY_TINT } from './draw-surface.js';
import { SITE_KINDS } from './surface-gen.js';
import { VIEW } from './config.js';
import { createRng, hashSeed } from './rng.js';
import { weatherAt } from './weather.js';

const RELIEF = 170;
const STEP = 1;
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
uniform float uAir;
uniform float uStorm;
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
  float bandAA = 1.0 - smoothstep(0.25, 0.9, fwidth(vWorld.y) * 0.45);
  float strata = 1.0 - 0.16 * smoothstep(0.22, 0.5, slope) * bandAA * (0.5 + 0.5 * sin(vWorld.y * 0.45 + detail * 5.0));
  albedo = mix(albedo, uRock * strata * (0.9 + 0.35 * h0), rockAmt);
  float c0 = ridged(vec3(q / 16.0, 2.9), 3);
  float cx = ridged(vec3((q + vec2(1.5, 0.0)) / 16.0, 2.9), 3);
  float cz = ridged(vec3((q + vec2(0.0, 1.5)) / 16.0, 2.9), 3);
  bumpN = normalize(bumpN + vec3(cx - c0, 0.0, cz - c0) * rockAmt * 2.2 * (1.0 - smoothstep(0.3, 1.0, length(fwidth(q)) / 16.0)));
  // Hollows hold shade; grit sits in the low spots.
  albedo *= 0.8 + 0.2 * smoothstep(-0.45, 0.3, h0);
  // Erosion: gullies run down every slope. Noise stretched along the vertical, seen from the two sides
  // the face turns toward; the vertical, laid on a slope, is its fall line, and nothing here depends on
  // where the face points, so the pattern holds still as the ground curves.
  vec2 wxz = abs(N.xz) / max(abs(N.x) + abs(N.z), 1e-3);
  float gyy = vWorld.y / 30.0;
  float gA0 = ridged(vec3(q.y / 9.0, gyy, 5.5), 3);
  float gA1 = ridged(vec3((q.y + 1.2) / 9.0, gyy, 5.5), 3);
  float gB0 = ridged(vec3(q.x / 9.0, gyy, 7.5), 3);
  float gB1 = ridged(vec3((q.x + 1.2) / 9.0, gyy, 7.5), 3);
  float g0 = gA0 * wxz.x + gB0 * wxz.y;
  float gullyAmt = smoothstep(0.1, 0.35, slope) * (1.0 - smoothstep(0.25, 0.8, length(fwidth(q)) / 9.0));
  bumpN = normalize(bumpN + vec3((gB1 - gB0) * wxz.y, 0.0, (gA1 - gA0) * wxz.x) * 2.4 * gullyAmt);
  albedo *= 1.0 - gullyAmt * smoothstep(0.55, 0.2, g0) * 0.3;
  // Broad patches of lighter and darker ground, so the distance never reads as one even sheet.
  albedo *= 0.86 + 0.28 * smoothstep(-0.5, 0.5, fbm(vec3(q / 340.0, 8.8), 3));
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
    col += uSunColor * step(0.982, g.x) * pow(max(dot(R, V), 0.0), 24.0) * 5.0 * (1.0 - rockAmt) * shade * smoothstep(700.0, 150.0, dist) * smoothstep(25.0, 70.0, dist);
  }
  col += emit;
  float fog = 1.0 - exp(-pow(dist * uFogDensity * (1.0 + 1.3 * uStorm), 1.5));
  col = mix(col, uFog, fog);
  // Valley mist: haze pooled in the low ground, lit by the sky, thicker with distance and air.
  float mist = (1.0 - smoothstep(-10.0, uRelief * (0.42 + 0.4 * uStorm), vWorld.y)) * (1.0 - exp(-dist * 0.0022)) * (0.18 + 0.55 * uAir + 0.45 * uStorm);
  mist *= 0.75 + 0.25 * fbm(vec3(q / 160.0 + vec2(uTime * 0.6, 0.0), uTime * 0.02), 3);
  col = mix(col, uSky * (0.22 + 0.45 * uAir) * (0.6 + 0.4 * max(L.y, 0.0)), clamp(mist, 0.0, 1.0));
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
uniform float uTime;
uniform float uStorm;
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
  // Weather aloft: a deck of streaked cloud on a plane overhead, lit on the side toward the sun.
  if (up > 0.0) {
    vec2 cp = d.xz / (up + 0.06) * 0.9 + vec2(uTime * 0.004, 0.0);
    float cl = fbm(vec3(cp * vec2(1.0, 2.6), 3.1), 5);
    cl = smoothstep(0.02, 0.5, cl + 0.12 * uAir + 0.35 * uStorm) * smoothstep(0.0, 0.08, up) * smoothstep(0.75 + 0.25 * uStorm, 0.25, up);
    vec3 lit = mix(uSky * 0.35, uSunCol * 0.5 + uSky * 0.3, pow(s, 3.0)) * (1.0 - 0.35 * uStorm);
    c = mix(c, lit * (0.35 + 0.65 * uAir), cl * min(1.0, 0.15 + 0.6 * uAir + 0.4 * uStorm));
  }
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

// Weather: a box of flakes, grains, ash or motes that rides with the camera, each particle carried by
// the wind and wrapped round the box, so the air is always full without simulating any of it.
const WEATHER_VERTEX = `
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec3 uDrift;
uniform float uSize;
uniform float uFlutter;
uniform float uPx;
uniform float uLevel;
attribute vec4 seed;
varying float vFade;
varying float vSeed;
void main() {
  vec3 p = seed.xyz * uBox + uDrift * (0.7 + 0.6 * seed.w);
  p += vec3(sin(uTime * 1.3 + seed.w * 40.0), sin(uTime * 0.9 + seed.w * 17.0) * 0.4, cos(uTime * 1.1 + seed.w * 23.0)) * uFlutter * (0.6 + uLevel);
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 1.0);
  gl_PointSize = clamp(uSize * (0.5 + seed.w) * uPx / dist, 0.0, 48.0);
  vFade = smoothstep(uBox.x * 0.5, uBox.x * 0.22, length(p.xz - uCam.xz)) * smoothstep(3.0, 14.0, dist);
  // The weather's strength decides how many of the particles are out: a few in a lull, all in a storm.
  vFade *= step(fract(seed.w * 7.31), 0.22 + 0.78 * uLevel);
  vSeed = seed.w;
}`;

const WEATHER_FRAGMENT = `
uniform vec3 uColor;
uniform vec3 uGlow;
uniform float uSparkFrac;
uniform float uOpacity;
uniform float uTime;
varying float vFade;
varying float vSeed;
void main() {
  float a = smoothstep(0.5, 0.08, length(gl_PointCoord - 0.5));
  float spark = step(1.0 - uSparkFrac, vSeed);
  vec3 col = mix(uColor, uGlow * (0.55 + 0.45 * sin(uTime * 5.0 + vSeed * 90.0)), spark);
  gl_FragColor = vec4(col, a * vFade * mix(uOpacity, 1.0, spark));
}`;

/** What the air carries on each kind of world: count, colour, size, wind, flutter, box, sparks. */
const WEATHER = {
  ice: { n: 5200, color: [1.05, 1.1, 1.2], size: 1.0, wind: [16, -10, 6], flutter: 3, box: [760, 300, 760], opacity: 0.85 },
  iceMoon: { n: 1800, color: [1.0, 1.05, 1.15], size: 0.8, wind: [6, -4, 2], flutter: 1.5, box: [700, 260, 700], opacity: 0.7 },
  desert: { n: 4200, color: [0.85, 0.62, 0.4], size: 0.6, wind: [70, 3, 22], flutter: 2, box: [640, 160, 640], opacity: 0.55 },
  lava: { n: 3600, color: [0.2, 0.18, 0.17], size: 0.9, wind: [9, 6, 3], flutter: 2.5, box: [700, 280, 700], opacity: 0.8, glow: [4.2, 1.3, 0.25], sparks: 0.3 },
  crystal: { n: 2200, color: [0.45, 1.5, 1.35], size: 0.55, wind: [3, 1.5, 2], flutter: 4, box: [640, 240, 640], opacity: 0.7, glow: [1.2, 3.4, 3.0], sparks: 0.5 },
  jungle: { n: 2600, color: [0.6, 1.3, 0.5], size: 0.6, wind: [4, 1, 2], flutter: 3, box: [600, 220, 600], opacity: 0.6, glow: [1.4, 2.8, 0.8], sparks: 0.3 },
  rocky: { n: 1200, color: [0.5, 0.46, 0.42], size: 0.5, wind: [10, 0.5, 4], flutter: 1, box: [600, 160, 600], opacity: 0.35 },
};

function weatherSystem(type, rng) {
  const w = WEATHER[type] ?? WEATHER.rocky;
  const seeds = new Float32Array(w.n * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = rng.next();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(w.n * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const v3 = (a) => new THREE.Vector3(...a);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: v3(w.box) },
      uDrift: { value: new THREE.Vector3() },
      uLevel: { value: 0.3 },
      uSize: { value: w.size },
      uFlutter: { value: w.flutter },
      uPx: { value: 600 },
      uColor: { value: v3(w.color) },
      uGlow: { value: v3(w.glow ?? w.color) },
      uSparkFrac: { value: w.sparks ?? 0 },
      uOpacity: { value: w.opacity },
    },
    vertexShader: WEATHER_VERTEX,
    fragmentShader: WEATHER_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.userData.wind = v3(w.wind);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}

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

/**
 * A box with rounded edges and corners, its normals exact: each vertex is pushed out of an inner box
 * by `r`, along the direction it leaves that box. `q` segments turn each rounded edge.
 */
function roundedBox(w, h, d, r = 0.8, q = 3) {
  const n = 2 * q + 1;
  const geo = new THREE.BoxGeometry(2, 2, 2, n, n, n);
  const half = [w / 2, h / 2, d / 2];
  const rr = Math.min(r, ...half.map((x) => x * 0.95));
  const axis = (t, hh) => {
    const k = Math.round(((t + 1) / 2) * n);
    const i = k <= q ? k : n - k;
    const v = -hh + rr * (1 - Math.cos(((i / q) * Math.PI) / 2));
    return k <= q ? v : -v;
  };
  const p = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const clamp = (x, hh) => Math.max(-(hh - rr), Math.min(hh - rr, x));
  for (let i = 0; i < p.count; i += 1) {
    v.set(axis(p.getX(i), half[0]), axis(p.getY(i), half[1]), axis(p.getZ(i), half[2]));
    inner.set(clamp(v.x, half[0]), clamp(v.y, half[1]), clamp(v.z, half[2]));
    dir.subVectors(v, inner);
    if (dir.lengthSq() > 1e-12) {
      dir.normalize();
      v.copy(inner).addScaledVector(dir, rr);
      nrm.setXYZ(i, dir.x, dir.y, dir.z);
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/** The rover's side livery: its name, a hazard chevron band and a few service marks, on a transparent sheet. */
function liveryTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 160);
  ctx.fillStyle = '#1b2230';
  ctx.font = 'bold 64px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('MULE-6', 24, 62);
  ctx.font = 'bold 22px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillStyle = '#5a6578';
  ctx.fillText('FARWAKE SURVEY CORPS  ·  SURFACE UNIT 06', 26, 112);
  // Chevrons at the rear end.
  ctx.save();
  ctx.beginPath();
  ctx.rect(330, 30, 160, 52);
  ctx.clip();
  ctx.fillStyle = '#f29a2e';
  ctx.fillRect(330, 30, 160, 52);
  ctx.fillStyle = '#1b2230';
  for (let x = 300; x < 520; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 82);
    ctx.lineTo(x + 13, 82);
    ctx.lineTo(x + 39, 30);
    ctx.lineTo(x + 26, 30);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#c4362c';
  ctx.fillRect(330, 98, 18, 18);
  ctx.fillStyle = '#5a6578';
  ctx.fillText('NO STEP', 356, 108);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A tyre turned on a lathe: a rounded shoulder and a flat crown, axis along Y. */
function tyreGeometry(r, width) {
  const w = width / 2;
  const pts = [
    [r * 0.55, -w],
    [r * 0.86, -w],
    [r * 0.95, -w * 0.88],
    [r, -w * 0.6],
    [r, w * 0.6],
    [r * 0.95, w * 0.88],
    [r * 0.86, w],
    [r * 0.55, w],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 36);
}

/** A parabolic dish, open face up the Y axis. */
function dishGeometry(r, depth) {
  const pts = [];
  for (let i = 0; i <= 10; i += 1) {
    const x = (i / 10) * r;
    pts.push(new THREE.Vector2(Math.max(0.05, x), (x * x) / (r * r) * depth));
  }
  return new THREE.LatheGeometry(pts, 32);
}

/** The six-wheeled rover, MULE-6: rounded plated body and cab, rocker-bogie wheels, a deck of solar cells, mast camera, dish, RTG, arm and drill. Faces +X. */
function roverModel() {
  const g = new THREE.Group();
  const white = platedHull(new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.34, metalness: 0.2 }), '0.2, 0.28, 0.2');
  const grey = new THREE.MeshStandardMaterial({ color: 0x8e98a4, roughness: 0.42, metalness: 0.7 });
  const dark = platedHull(new THREE.MeshStandardMaterial({ color: 0x2a3039, roughness: 0.55, metalness: 0.45 }), '0.4, 0.6, 0.4');
  const black = new THREE.MeshStandardMaterial({ color: 0x121418, roughness: 0.7, metalness: 0.3 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff9230, roughness: 0.4, metalness: 0.1 });
  const foil = new THREE.MeshStandardMaterial({ color: 0xd8a446, roughness: 0.26, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x06121e, emissive: new THREE.Color(0.05, 0.22, 0.32), roughness: 0.04, metalness: 0.95 });
  const cells = new THREE.MeshStandardMaterial({ map: cellTexture(), roughness: 0.16, metalness: 0.8 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.92 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.1, 2.7) });
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 0.2) });
  const amber = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 0.2) });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  const rod = (a, b, r, mat, segs = 8) => {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), segs), mat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    g.add(m);
    return m;
  };

  // Chassis tub, the body with its stripe, the cab and its glazing, bumper and lamps.
  add(roundedBox(30, 4.5, 16, 1.4), dark, 0, 9.5, 0);
  add(roundedBox(22, 8, 14.5, 1.6), white, -2, 15.5, 0);
  add(roundedBox(22.4, 1.3, 14.9, 0.55), orange, -2, 12.4, 0);
  add(roundedBox(9.5, 7.5, 13.5, 2), white, 10.5, 15, 0, 0, 0, -0.22);
  add(roundedBox(0.7, 3.6, 11.2, 0.3), glass, 15, 16.6, 0, 0, 0, -0.5);
  for (const side of [-1, 1]) add(roundedBox(5.4, 2.8, 0.5, 0.2), glass, 10.4, 16.4, side * 6.76);
  add(roundedBox(2.4, 3, 15, 0.9), black, 15.6, 9.6, 0);
  for (const z of [-5.4, 5.4]) {
    add(new THREE.CylinderGeometry(1.15, 1.15, 0.6, 16), grey, 16.9, 10.2, z, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.85, 0.85, 0.7, 16), lamp, 17, 10.2, z, 0, 0, Math.PI / 2);
  }
  for (const z of [-2.2, 2.2]) add(new THREE.CylinderGeometry(0.55, 0.55, 0.6, 12), glass, 16.9, 8.6, z, 0, 0, Math.PI / 2);
  // Livery decals on both flanks.
  const livery = new THREE.MeshStandardMaterial({ map: liveryTexture(), transparent: true, roughness: 0.4, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const side of [-1, 1]) {
    const decal = add(new THREE.PlaneGeometry(16, 5), livery, -3, 16.4, side * 7.27, 0, side > 0 ? 0 : Math.PI, 0);
    decal.renderOrder = 1;
  }
  // Solar deck in its frame, standing a little proud of the body.
  add(roundedBox(21.6, 1, 17, 0.45), grey, -4, 19.8, 0);
  add(new THREE.BoxGeometry(20.6, 0.4, 16), cells, -4, 20.45, 0);
  // Side lockers with their handles; handrails along the deck.
  for (const side of [-1, 1]) {
    for (const [x, w] of [[-8, 7], [1, 5]]) {
      add(roundedBox(w, 4, 1.2, 0.4), grey, x, 15.2, side * 7.75);
      add(new THREE.BoxGeometry(w * 0.5, 0.35, 0.4), black, x, 16.6, side * 8.45);
    }
    rod([-13, 21, side * 8.4], [5, 21, side * 8.4], 0.28, grey, 6);
    for (const x of [-12, -3, 4.5]) rod([x, 20, side * 8.4], [x, 21, side * 8.4], 0.24, grey, 6);
  }
  // Rear: vent grille and the finned RTG on its cradle, warm foil on its core.
  for (let k = 0; k < 6; k += 1) add(new THREE.BoxGeometry(0.4, 0.5, 9), black, -13.1, 13.2 + k * 0.9, 0);
  const rtg = new THREE.Group();
  rtg.position.set(-16.5, 16, 0);
  rtg.rotation.z = 0.55;
  g.add(rtg);
  add(new THREE.CylinderGeometry(1.8, 1.8, 9, 18), foil, 0, 0, 0, 0, 0, 0, rtg);
  for (let k = 0; k < 8; k += 1) {
    const a = (k * Math.PI) / 4;
    add(new THREE.BoxGeometry(0.25, 8, 2.4), dark, Math.cos(a) * 2.6, 0, Math.sin(a) * 2.6, 0, -a, 0, rtg);
  }
  for (const y of [-4.6, 4.6]) add(new THREE.CylinderGeometry(2.2, 2.2, 0.6, 18), grey, 0, y, 0, 0, 0, 0, rtg);
  rod([-13.6, 12.5, 0], [-15.4, 14.4, 0], 0.5, grey);
  // Mast with its stereo camera head on a pan joint; cable run down to the body.
  add(new THREE.CylinderGeometry(0.75, 0.95, 10, 12), grey, 7, 24.8, 4);
  add(new THREE.CylinderGeometry(1.2, 1.2, 1.2, 14), dark, 7, 29.6, 4);
  add(roundedBox(3.4, 3.2, 7.6, 0.9), white, 7.3, 31.6, 4);
  for (const dz of [-2, 2]) {
    add(new THREE.CylinderGeometry(1.05, 1.05, 0.8, 16), black, 9.1, 31.8, 4 + dz, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.7, 0.7, 0.9, 16), glass, 9.2, 31.8, 4 + dz, 0, 0, Math.PI / 2);
  }
  const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(6.2, 29, 4.9), new THREE.Vector3(5.8, 24, 5.4), new THREE.Vector3(4.5, 20.6, 6.2)]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(cable, 12, 0.22, 6), black));
  // High-gain dish on a gimbal; whip antenna with its tip light; amber beacon on the cab.
  add(new THREE.CylinderGeometry(0.45, 0.45, 5, 8), grey, -11, 23, -4);
  add(new THREE.SphereGeometry(0.9, 12, 8), dark, -11, 25.6, -4);
  const dish = add(dishGeometry(5, 1.8), new THREE.MeshStandardMaterial({ color: 0xeef1f5, roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide }), -11, 25.8, -4, 0.45, 0, 0.5);
  add(new THREE.CylinderGeometry(0.08, 0.08, 3, 4), grey, 0, 1.6, 0, 0, 0, 0, dish);
  add(new THREE.SphereGeometry(0.35, 8, 6), dark, 0, 3.1, 0, 0, 0, 0, dish);
  add(new THREE.CylinderGeometry(0.12, 0.15, 14, 4), black, -13, 27, 6);
  add(new THREE.SphereGeometry(0.7, 8, 6), red, -13, 34, 6);
  add(new THREE.CylinderGeometry(0.7, 0.8, 0.9, 12), amber, 9.5, 19.3, -5);
  // Light bar over the cab.
  add(roundedBox(1.4, 1.3, 10.4, 0.5), black, 12, 19.6, 0);
  for (const z of [-3.6, -1.2, 1.2, 3.6]) add(new THREE.BoxGeometry(0.5, 0.75, 1.7), lamp, 12.75, 19.6, z);
  // Rocker-bogie suspension: tubes and pivots, a differential bar across the deck; six wheels with
  // lathe-turned tyres, chevron treads, spoked rims and hubs, under half-shell fenders.
  rod([0, 21.2, -9.6], [0, 21.2, 9.6], 0.45, grey);
  for (const side of [-1, 1]) {
    const z = side * 9.6;
    rod([0, 9.5, z], [11, 5.6, z], 0.75, grey);
    rod([0, 9.5, z], [-5.5, 7.6, z], 0.75, grey);
    rod([-5.5, 7.6, z], [-11, 5.6, z], 0.7, grey);
    rod([-5.5, 7.6, z], [0, 5.6, z], 0.7, grey);
    rod([0, 9.5, z], [0, 21.2, z], 0.35, grey);
    add(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 14), dark, 0, 9.5, z, Math.PI / 2);
    add(new THREE.CylinderGeometry(1.1, 1.1, 1.8, 12), dark, -5.5, 7.6, z, Math.PI / 2);
    for (const x of [-11, 0, 11]) {
      const wheel = new THREE.Group();
      wheel.position.set(x, 4.8, side * 11.2);
      g.add(wheel);
      add(tyreGeometry(4.8, 3.8), tire, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
      for (let k = 0; k < 16; k += 1) {
        const a = (k * Math.PI) / 8;
        add(new THREE.BoxGeometry(0.9, 0.55, 1.9), tire, Math.cos(a) * 4.92, Math.sin(a) * 4.92, 0.9, 0.5, 0, a, wheel);
        add(new THREE.BoxGeometry(0.9, 0.55, 1.9), tire, Math.cos(a + 0.2) * 4.92, Math.sin(a + 0.2) * 4.92, -0.9, -0.5, 0, a + 0.2, wheel);
      }
      add(new THREE.CylinderGeometry(2.7, 2.7, 3, 24), grey, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
      for (let k = 0; k < 6; k += 1) {
        const a = (k * Math.PI) / 3;
        add(new THREE.BoxGeometry(2.2, 0.5, 0.5), dark, Math.cos(a) * 1.3, Math.sin(a) * 1.3, side * 1.75, 0, 0, a, wheel);
      }
      add(new THREE.CylinderGeometry(0.9, 1.1, 4.2, 12), dark, 0, 0, 0, Math.PI / 2, 0, 0, wheel);
      add(new THREE.CylinderGeometry(5.6, 5.6, 4.2, 20, 1, true, Math.PI / 2 + 0.55, Math.PI - 1.1), new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide }), x, 4.8, side * 11.2, Math.PI / 2);
    }
  }
  // The arm, folded under the nose: shoulder, two links, turret, and the drill on its chuck.
  add(new THREE.CylinderGeometry(1.2, 1.2, 2.4, 12), dark, 16, 7.2, -4, Math.PI / 2);
  rod([16, 7.2, -4], [19.5, 5.2, -1.5], 0.65, grey);
  add(new THREE.SphereGeometry(0.95, 12, 8), dark, 19.5, 5.2, -1.5);
  rod([19.5, 5.2, -1.5], [17.8, 4.4, 1.5], 0.55, grey);
  add(roundedBox(2.4, 2.2, 2.4, 0.5), white, 17.8, 4.4, 1.5);
  const drill = add(new THREE.CylinderGeometry(0.75, 0.15, 5, 10), grey, 17.8, 1.4, 1.5);
  for (let k = 0; k < 4; k += 1) add(new THREE.TorusGeometry(0.62 - k * 0.12, 0.12, 4, 12), dark, 17.8, 2.6 - k * 0.9, 1.5, Math.PI / 2);
  g.userData.drill = drill;
  return g;
}

/** The lander: crinkled-foil descent stage, a turned cabin with its window band, engine bell, sprung legs with dish pads, ladder, RCS quads, dish and beacon. */
function landerModel() {
  const g = new THREE.Group();
  const white = platedHull(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.36, metalness: 0.2 }), '0.18, 0.22, 0.18');
  const foil = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.22, metalness: 0.95, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.5, metalness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x9aa3ae, roughness: 0.4, metalness: 0.75 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x06121e, emissive: new THREE.Color(0.25, 0.8, 1.1), roughness: 0.05, metalness: 0.9 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  const rod = (a, b, r, mat, segs = 8) => {
    const from = new THREE.Vector3(...a);
    const to = new THREE.Vector3(...b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, from.distanceTo(to), segs), mat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    g.add(m);
    return m;
  };
  const lathe = (pts, segs = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs);
  // Descent stage: eight bays in crinkled foil, the crinkle a seeded jitter of a finely divided drum.
  const drum = new THREE.CylinderGeometry(15, 17, 14, 8, 6);
  const dp = drum.attributes.position;
  for (let i = 0; i < dp.count; i += 1) {
    const k = 1 + 0.035 * Math.sin(dp.getX(i) * 1.7 + dp.getY(i) * 2.3) * Math.cos(dp.getZ(i) * 1.9 - dp.getY(i));
    dp.setXYZ(i, dp.getX(i) * k, dp.getY(i), dp.getZ(i) * k);
  }
  drum.computeVertexNormals();
  add(drum, foil, 0, 22, 0);
  add(new THREE.CylinderGeometry(17.4, 17.4, 1, 8), grey, 0, 15.2, 0);
  add(new THREE.CylinderGeometry(15.4, 15.4, 1, 8), grey, 0, 28.8, 0);
  for (let k = 0; k < 8; k += 1) {
    const a = (k * Math.PI) / 4 + Math.PI / 8;
    rod([Math.cos(a) * 16.1, 15.4, Math.sin(a) * 16.1], [Math.cos(a) * 14.6, 28.6, Math.sin(a) * 14.6], 0.35, grey, 6);
  }
  // Cabin turned on a lathe: a waisted body, a band of windows, a domed roof with a docking ring.
  add(lathe([[0, 0], [12.5, 0], [14, 2.5], [13.6, 9], [12, 12.5], [9.5, 14.5], [5, 16], [3.2, 16.4], [3.2, 18], [0, 18]]), white, 0, 29, 0);
  for (let k = 0; k < 6; k += 1) {
    const a = (k * Math.PI) / 3 + 0.3;
    const win = add(roundedBox(4.2, 2.2, 0.6, 0.5), glass, Math.cos(a) * 13.55, 36.3, Math.sin(a) * 13.55);
    win.rotation.y = -a + Math.PI / 2;
  }
  add(new THREE.TorusGeometry(3.6, 0.5, 8, 24), grey, 0, 45.6, 0, Math.PI / 2);
  // Hatch on the ladder side, with its frame.
  add(roundedBox(1, 6.5, 5, 0.4), grey, 13.9, 33.5, 0, 0, 0, 0.12);
  add(roundedBox(1.2, 0.6, 2, 0.2), dark, 14.4, 33.5, 0);
  // RCS quads on four booms, each four nozzles.
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const cx = Math.cos(a) * 15.6;
    const cz = Math.sin(a) * 15.6;
    add(roundedBox(2.2, 2.2, 2.2, 0.4), white, cx, 40, cz, 0, -a, 0);
    for (const [dx, dy, dz] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, 1]]) {
      const v = new THREE.Vector3(dx, dy, dz);
      if (dx) v.set(Math.cos(a), 0, Math.sin(a));
      if (dz) v.set(-Math.sin(a), 0, Math.cos(a));
      const n = add(new THREE.CylinderGeometry(0.3, 0.6, 1.2, 10), dark, cx + v.x * 1.6, 40 + v.y * 1.6, cz + v.z * 1.6);
      n.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), v);
    }
  }
  // Engine bell under the stage, its throat faintly warm.
  add(lathe([[3.2, 0], [4.2, -1.5], [6, -5], [8.2, -8.5], [8.8, -9.2]]), new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide }), 0, 15, 0);
  add(new THREE.CircleGeometry(3.3, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.35, 0.12) }), 0, 14.4, 0, Math.PI / 2);
  // Four legs: main strut with its shock absorber, two side braces, a dish pad on a ball foot.
  for (let k = 0; k < 4; k += 1) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const sx = -cz;
    const sz = cx;
    const foot = [cx * 26, 2.4, cz * 26];
    rod([cx * 16, 26, cz * 16], [cx * 22, 12, cz * 22], 1.1, grey);
    rod([cx * 22, 12, cz * 22], foot, 0.8, white);
    add(new THREE.CylinderGeometry(1.6, 1.6, 3, 12), dark, cx * 22, 12, cz * 22);
    for (const s of [-1, 1]) rod([cx * 15.5 + sx * s * 7, 16, cz * 15.5 + sz * s * 7], [cx * 22, 12, cz * 22], 0.45, grey, 6);
    add(new THREE.SphereGeometry(1.2, 12, 8), dark, ...foot);
    add(lathe([[0, 0], [4.6, 0], [4.9, 0.6], [4.4, 1.4], [1.2, 2]], 24), grey, cx * 26, 0, cz * 26);
  }
  // Ladder down the leg under the hatch.
  {
    const a = Math.PI / 4;
    const top = [Math.cos(a) * 16.5, 28, Math.sin(a) * 16.5];
    const bot = [Math.cos(a) * 24, 3, Math.sin(a) * 24];
    const side = [-Math.sin(a) * 1.6, 0, Math.cos(a) * 1.6];
    for (const s of [-1, 1]) rod(top.map((v, i) => v + side[i] * s), bot.map((v, i) => v + side[i] * s), 0.22, grey, 6);
    for (let k = 1; k < 9; k += 1) {
      const t = k / 9;
      const p = top.map((v, i) => v + (bot[i] - v) * t);
      rod(p.map((v, i) => v - side[i]), p.map((v, i) => v + side[i]), 0.16, grey, 5);
    }
  }
  // Mast with a high-gain dish, and the beacon.
  add(new THREE.CylinderGeometry(0.4, 0.5, 14, 8), grey, 5, 52, 0);
  const dish = add(dishGeometry(5.2, 1.9), new THREE.MeshStandardMaterial({ color: 0xeef1f5, roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide }), 5, 59.5, 0, 0.5, 0, 0.3);
  add(new THREE.CylinderGeometry(0.08, 0.08, 3, 4), grey, 0, 1.6, 0, 0, 0, 0, dish);
  const beacon = add(new THREE.SphereGeometry(1.4, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.6, 0.3) }), -5, 47.6, 0);
  add(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 8), dark, -5, 46.2, 0);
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
  // A six-sided crystal: a prism with a pointed termination, standing from its base, leaning out.
  const crystal = (r, h, mat, x, z, lean, turn) => {
    const c = new THREE.Group();
    const prism = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 6), mat);
    prism.position.y = h / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(r, r * 1.9, 6), mat);
    tip.position.y = h + r * 0.95;
    c.add(prism, tip);
    c.position.set(x, -1, z);
    c.rotation.set(Math.cos(turn) * lean, turn, Math.sin(turn) * lean);
    g.add(c);
  };
  if (kind === 'vein' || kind === 'geode') {
    add(new THREE.DodecahedronGeometry(10, 1), rock, 0, 2, 0, 0.3, 0.5, 0.1).scale.set(1, 0.6, 1);
    const n = kind === 'geode' ? 11 : 7;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const d = i === 0 ? 0 : rng.range(2.5, 8);
      crystal(rng.range(1.2, 2.6), rng.range(5, kind === 'geode' ? 18 : 12), glowing(kind === 'geode' ? 1.3 : 0.9), Math.cos(a) * d, Math.sin(a) * d, i === 0 ? 0.05 : rng.range(0.25, 0.7), a);
    }
  } else if (kind === 'ice') {
    const ice = new THREE.MeshPhysicalMaterial({ color: 0xcdeeff, emissive: new THREE.Color(0.06, 0.24, 0.38), roughness: 0.06, metalness: 0, transmission: 0.35, thickness: 4, ior: 1.31, clearcoat: 1, flatShading: true, transparent: true, opacity: 0.92 });
    add(new THREE.DodecahedronGeometry(7, 1), new THREE.MeshStandardMaterial({ color: 0x8fb4cc, roughness: 0.5, flatShading: true }), 0, 0, 0).scale.set(1.3, 0.35, 1.1);
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const d = i === 0 ? 0 : rng.range(3, 10);
      crystal(rng.range(1.4, 3), rng.range(5, i === 0 ? 20 : 13), ice, Math.cos(a) * d, Math.sin(a) * d, i === 0 ? 0.08 : rng.range(0.3, 0.8), a);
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
        uAir: { value: air },
        uStorm: { value: 0 },
      },
      vertexShader: TERRAIN_VERTEX,
      fragmentShader: TERRAIN_FRAGMENT,
    }),
  );
  scene.add(terrain);
  s3.terrain = terrain;

  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(40000, 48, 24),
    new THREE.ShaderMaterial({ uniforms: { uSun: { value: sunDir }, uSunCol: { value: sunColor.clone().multiplyScalar(0.6) }, uSky: { value: sky }, uAir: { value: air }, uTime: { value: 0 }, uStorm: { value: 0 } }, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false }),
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
  // Boulders: lumpy rock from a few seeded waves over a sphere, the faces turned up to the sky in the
  // world's light tone (frost, dust, ash) and the flanks in its bare rock.
  const boulderMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, envMapIntensity: 0.4, flatShading: true });
  const capTone = colorOf(BOULDER[type] ?? '#9a9088').multiplyScalar(0.8);
  const flankTone = capTone.clone().lerp(colorOf(ROCK[type] ?? '#6a625a'), 0.92).multiplyScalar(0.8);
  for (const b of surface.boulders) {
    const geoB = new THREE.IcosahedronGeometry(1, 3);
    const p = geoB.attributes.position;
    const waves = Array.from({ length: 7 }, (_, k) => ({ d: new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize(), f: 1.8 + k * 2.1, a: 0.26 / (1 + k * 0.55), ph: rng.next() * 6.28 }));
    const v = new THREE.Vector3();
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i);
      let k = 1;
      for (const w of waves) k += w.a * Math.sin(v.dot(w.d) * w.f + w.ph);
      const y = Math.max(-0.35, v.y * 0.72);
      p.setXYZ(i, v.x * k, y * k, v.z * k);
      const c = flankTone.clone().lerp(capTone, Math.max(0, Math.min(1, (v.y + 0.12 * Math.sin(v.x * 9 + v.z * 7) - 0.45) * 3)));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geoB.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geoB.computeVertexNormals();
    const m = new THREE.Mesh(geoB, boulderMat);
    m.scale.setScalar(b.r);
    m.rotation.y = b.rot;
    m.position.set(b.x, heightAt(s3, b.x, b.y) + b.r * 0.12, b.y);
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
  s3.weather = weatherSystem(type, createRng(hashSeed(surface.seed, 'weather')));
  scene.add(s3.weather);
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
  // Pitch up the slope ahead; roll so the higher side rides higher (a turn about +X lowers the +Z flank,
  // so the angle is negated). Both held to what the suspension could take.
  const clampTilt = (v, m) => Math.max(-m, Math.min(m, v));
  r.rotateZ(clampTilt(Math.atan2(ahead, 28), 0.5));
  r.rotateX(clampTilt(-Math.atan2(side, 20), 0.42));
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
  s3.sky.material.uniforms.uTime.value = time;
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
  const { scale, ease } = framePace(view, time, still, dpr);
  if (!still && s3.chase) {
    for (let i = 0; i < 3; i += 1) {
      s3.chase.pos[i] += (cam.pos[i] - s3.chase.pos[i]) * ease(0.1);
      s3.chase.target[i] += (cam.target[i] - s3.chase.target[i]) * ease(0.18);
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
  const wu = s3.weather.material.uniforms;
  const weather = weatherAt(surface, surface.clock ?? 0);
  const step = Math.min(0.1, Math.max(0, time - (s3.weatherTime ?? time)));
  s3.weatherTime = time;
  wu.uDrift.value.addScaledVector(s3.weather.userData.wind, step * (0.45 + 1.4 * weather.level));
  wu.uLevel.value = weather.level;
  s3.terrain.material.uniforms.uStorm.value = weather.storm;
  s3.sky.material.uniforms.uStorm.value = weather.storm;
  wu.uTime.value = time;
  wu.uCam.value.copy(camera.position);
  wu.uPx.value = (box.h * scale * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  view.post.time.value = time;
  view.post.render(s3.scene, camera, box, scale);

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
