// GLSL for the pilot's view: every world, ring, star and the sky is painted per pixel on the GPU
// from seeded 3D noise, so a world that fills the screen stays sharp to the last crater. The
// pieces: gradient noise and fBm, a cell (Worley) pass for craters and crystal facets, per-type
// surfaces with bump-mapped relief, sun glints on water, drifting cloud decks with their own
// shadows, glowing lava channels, banded gas giants with a storm, rings with thousands of
// ringlets that shadow their planet and fall into its shadow, a boiling star, and a nebula sky.
// Everything renders in linear HDR; post-3d.js adds bloom, tone-maps and grades.
import * as THREE from '../vendor/three.module.min.js';

export const NOISE_GLSL = `
// Always 0. Loop bounds read it so the shader compiler cannot unroll them: on Windows, Chrome
// turns GLSL into Direct3D shaders, and fully unrolled noise makes a world shader take half a
// minute to compile. Rolled loops compile in a moment and run as fast.
uniform int uLoopBias;
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// Gradient noise with a quintic fade, about -1..1.
float gnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) dot(hash3(i + o) * 2.0 - 1.0, f - o)
  float n = mix(
    mix(mix(G(vec3(0.0, 0.0, 0.0)), G(vec3(1.0, 0.0, 0.0)), u.x), mix(G(vec3(0.0, 1.0, 0.0)), G(vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(G(vec3(0.0, 0.0, 1.0)), G(vec3(1.0, 0.0, 1.0)), u.x), mix(G(vec3(0.0, 1.0, 1.0)), G(vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
  #undef G
  return n * 1.45;
}
// Octaves are rotated against each other so the lattice never shows.
const mat3 OCT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float fbm(vec3 p, int octaves) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < octaves + uLoopBias; i++) {
    s += a * gnoise(p);
    p = OCT * p * 2.03;
    a *= 0.5;
  }
  return s;
}
// Sharp crests where the noise crosses zero: lava channels, ice cracks, mountain spines.
float ridged(vec3 p, int octaves) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < octaves + uLoopBias; i++) {
    float n = 1.0 - abs(gnoise(p));
    s += a * n * n;
    p = OCT * p * 2.03;
    a *= 0.5;
  }
  return s;
}
// The nearest seeded point in a grid of cells: distance, that cell's hash, and the offset to it.
float cells(vec3 p, out vec3 id, out vec3 offset) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float best = 9.0;
  for (int z = -1; z <= 1 + uLoopBias; z++)
  for (int y = -1; y <= 1 + uLoopBias; y++)
  for (int x = -1; x <= 1 + uLoopBias; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 d = o + hash3(i + o) - f;
    float dd = dot(d, d);
    if (dd < best) { best = dd; id = i + o; offset = d; }
  }
  return sqrt(best);
}
// The same cells with the second-nearest distance too: F2 - F1 is small along cell borders.
vec2 cellEdges(vec3 p, out vec3 id) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d1 = 9.0;
  float d2 = 9.0;
  for (int z = -1; z <= 1 + uLoopBias; z++)
  for (int y = -1; y <= 1 + uLoopBias; y++)
  for (int x = -1; x <= 1 + uLoopBias; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 d = o + hash3(i + o) - f;
    float dd = dot(d, d);
    if (dd < d1) { d2 = d1; d1 = dd; id = i + o; } else if (dd < d2) { d2 = dd; }
  }
  return vec2(sqrt(d1), sqrt(d2));
}
`;

// The ring's density across its width (u = 0 inner edge .. 1 outer): broad belts, thousands of
// ringlets, a dark division and a fainter outer band. Shared by the ring and the planet it shades.
export const RING_GLSL = `
uniform float uRingSeed;
float ringDensity(float u) {
  if (u <= 0.0 || u >= 1.0) return 0.0;
  float belts = 0.55 + 0.45 * gnoise(vec3(u * 9.0, uRingSeed, 0.5));
  float lets = 0.7 + 0.3 * sin(u * 520.0 + gnoise(vec3(u * 40.0, uRingSeed, 2.0)) * 7.0);
  float grain = 0.75 + 0.25 * gnoise(vec3(u * 140.0, uRingSeed, 4.0));
  float division = 1.0 - 0.94 * (1.0 - smoothstep(0.0, 0.03, abs(u - 0.64)));
  float gap2 = 1.0 - 0.7 * (1.0 - smoothstep(0.0, 0.008, abs(u - 0.86)));
  float outer = u > 0.64 ? 0.62 : 1.0;
  float edge = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.94, u);
  return clamp(belts * lets * grain * division * gap2 * outer * edge * 1.35, 0.0, 1.0);
}
`;

const PLANET_VERTEX = `
varying vec3 vObj;
varying vec3 vWorld;
void main() {
  vObj = normalize(position);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const PLANET_FRAGMENT = `
${NOISE_GLSL}
${RING_GLSL}
uniform int uType;
uniform vec3 uRamp[4];
uniform vec3 uLand[4];
uniform vec3 uSea[4];
uniform vec3 uSeed;
uniform mat3 uRot;
uniform vec3 uLight;
uniform vec3 uSunColor;
uniform vec3 uAtmo;
uniform float uHasAtmo;
uniform float uClouds;
uniform float uBandFreq;
uniform vec3 uStorm;
uniform float uTime;
uniform float uHasRing;
uniform vec3 uCenter;
uniform vec3 uRingNormal;
uniform float uRingInner;
uniform float uRingOuter;
varying vec3 vObj;
varying vec3 vWorld;

vec3 ramp4(vec3 c[4], float t) {
  t = clamp(t, 0.0, 1.0) * 3.0;
  if (t < 1.0) return mix(c[0], c[1], t);
  if (t < 2.0) return mix(c[1], c[2], t - 1.0);
  return mix(c[2], c[3], t - 2.0);
}

// Craters from two sizes of cells: a bowl, a raised rim, and only in some cells.
float craters(vec3 p) {
  float h = 0.0;
  vec3 id; vec3 off;
  for (int k = 0; k < 2 + uLoopBias; k++) {
    float scale = k == 0 ? 4.0 : 10.0;
    float d = cells(p * scale + uSeed * (1.0 + float(k)), id, off);
    vec3 r = hash3(id * 1.37 + 7.1);
    if (r.x > 0.45) {
      float rad = mix(0.18, 0.42, r.y);
      float x = d / rad;
      float depth = (k == 0 ? 0.08 : 0.04) * mix(0.6, 1.0, r.z);
      h += x < 1.0 ? (x * x - 1.0) * depth : 0.0;
      h += exp(-pow((x - 1.0) * 5.0, 2.0)) * depth * 0.45;
    }
  }
  return h;
}

// Relief for the bump map, per kind of world (gas giants and seas stay smooth).
float heightAt(vec3 p) {
  vec3 q = p * 1.6 + uSeed;
  if (uType == 0 || uType == 1) {
    float h = fbm(q, 8) * 0.5 + 0.5;
    float thr = uType == 1 ? 0.47 : 0.55;
    return max(h, thr) * 0.55 + ridged(q * 2.0, 5) * 0.06 * step(thr, h);
  }
  if (uType == 3) return fbm(q * 1.3, 6) * 0.35 - ridged(p * 3.4 + uSeed.zxy, 5) * 0.22;
  if (uType == 5) {
    float base = fbm(q, 6);
    float dune = 1.0 - abs(sin(dot(p, vec3(9.0, 25.0, 6.0)) + fbm(q * 2.5, 4) * 5.0));
    return base * 0.35 + dune * dune * 0.07;
  }
  if (uType == 6) return fbm(q * 1.4, 7) * 0.22 - ridged(p * 4.0 + uSeed.yzx, 4) * 0.1 + craters(p) * 0.5;
  if (uType == 7) return fbm(q * 1.5, 8) * 0.4 + craters(p);
  return 0.0;
}

void main() {
  vec3 p = normalize(vObj);
  vec3 albedo;
  vec3 emit = vec3(0.0);
  float specPow = 18.0;
  float specAmt = 0.0;
  float bump = 0.0;
  float h = 0.0;
  vec3 nObj = p;

  if (uType == 2) {
    // Gas giant: bands bent by turbulence, fine streaks along them, one great storm.
    // Zonal jets shear each latitude a different way round, drawing the turbulence into festoons.
    float jet = sin(p.y * uBandFreq * 0.5 + 0.7) * 0.42;
    vec3 q = vec3(p.x * cos(jet) - p.z * sin(jet), p.y, p.x * sin(jet) + p.z * cos(jet)) + uSeed * 0.1;
    float w = fbm(vec3(q.x * 1.6, q.y * 5.5, q.z * 1.6) + uSeed, 6);
    float eddy = fbm(vec3(q.x * 6.0, q.y * 14.0, q.z * 6.0) + uSeed.zxy + w, 5);
    float lat = p.y + w * 0.06 + eddy * 0.018;
    float band = sin(lat * uBandFreq) * 0.5 + 0.5;
    band = smoothstep(0.15, 0.85, band);
    float belt = sin(lat * uBandFreq * 0.37 + 1.3) * 0.5 + 0.5;
    float streak = fbm(vec3(q.x * 7.0, lat * 70.0, q.z * 7.0) + uSeed * 1.3, 5);
    float t = band * 0.5 + belt * 0.22 + streak * 0.3 + eddy * 0.12 + 0.12;
    albedo = ramp4(uRamp, t);
    vec3 sd = p - normalize(uStorm);
    float storm = exp(-dot(sd * vec3(5.5, 13.0, 5.5), sd * vec3(5.5, 13.0, 5.5)));
    float swirl = sin(atan(sd.y * 2.4, length(sd.xz)) * 3.0 + length(sd) * 60.0) * 0.5 + 0.5;
    albedo = mix(albedo, mix(uRamp[2], vec3(0.75, 0.28, 0.16), 0.55) * (0.8 + swirl * 0.35), storm * 0.85);
    // Small white ovals strung along the belts, and darker, cooler poles.
    vec3 oid; vec3 ooff;
    float od = cells(vec3(q.x * 9.0, q.y * 24.0, q.z * 9.0) + uSeed.yzx, oid, ooff);
    float oval = (1.0 - smoothstep(0.05, 0.22, od)) * step(0.88, hash3(oid * 1.9).x);
    albedo = mix(albedo, mix(albedo, uRamp[3], 0.7), oval * 0.55);
    float pole = smoothstep(0.62, 0.97, abs(p.y));
    albedo = mix(albedo, albedo * vec3(0.62, 0.66, 0.78), pole);
    albedo *= 0.92 + 0.08 * gnoise(p * 90.0);
    specAmt = 0.04;
  } else if (uType == 4) {
    // Crystal: faceted plates, each tilted its own way, glinting in the sun.
    vec3 id;
    vec2 e = cellEdges(p * 4.5 + uSeed, id);
    vec3 r = hash3(id * 3.3);
    float border = e.y - e.x;
    nObj = normalize(p + (r - 0.5) * 0.7);
    float seam = 1.0 - smoothstep(0.0, 0.07, border);
    float glowSeam = 1.0 - smoothstep(0.0, 0.025, border);
    albedo = ramp4(uRamp, 0.12 + r.x * 0.55) * (0.7 + 0.4 * r.y) * (1.0 - seam * 0.6);
    albedo *= 0.85 + 0.15 * fbm(p * 30.0 + uSeed, 3);
    emit = mix(uRamp[2], uRamp[3], 0.3) * glowSeam * 1.4 + uRamp[2] * pow(r.z, 16.0) * 0.5;
    specPow = 120.0;
    specAmt = 2.2;
  } else {
    h = heightAt(p);
    if (uType == 0 || uType == 1) {
      float thr = uType == 1 ? 0.47 : 0.55;
      float hh = fbm(p * 1.6 + uSeed, 8) * 0.5 + 0.5;
      if (hh < thr) {
        albedo = ramp4(uSea, pow(hh / thr, 1.6) * 0.72);
        specAmt = 0.9;
        specPow = 70.0;
      } else {
        float t = (hh - thr) / (1.0 - thr);
        albedo = ramp4(uLand, t * 1.9 + fbm(p * 12.0 + uSeed, 4) * 0.15);
        bump = 0.9;
        specAmt = 0.05;
      }
      float pole = abs(p.y) + fbm(p * 6.0, 3) * 0.08;
      float ice = smoothstep(0.84, 0.9, pole);
      albedo = mix(albedo, vec3(0.92, 0.95, 1.0), ice);
    } else if (uType == 3) {
      // Molten: black crust split by glowing channels.
      float crack = ridged(p * 3.4 + uSeed.zxy, 5);
      albedo = ramp4(uRamp, 0.08 + fbm(p * 3.0 + uSeed, 5) * 0.12);
      float hot = smoothstep(0.52, 0.78, crack);
      emit = mix(uRamp[2], uRamp[3], smoothstep(0.7, 0.9, crack)) * hot * 2.6;
      bump = 1.2;
      specAmt = 0.15;
    } else if (uType == 5) {
      albedo = ramp4(uRamp, 0.35 + h * 1.3 + fbm(p * 20.0 + uSeed, 3) * 0.08);
      bump = 1.0;
      specAmt = 0.04;
    } else if (uType == 6) {
      float crack = smoothstep(0.62, 0.8, ridged(p * 4.0 + uSeed.yzx, 4));
      albedo = mix(ramp4(uRamp, 0.45 + fbm(p * 3.0 + uSeed, 5) * 0.6), vec3(0.18, 0.42, 0.62), crack * 0.7);
      bump = 0.8;
      specAmt = 0.35;
      specPow = 40.0;
    } else {
      albedo = ramp4(uRamp, 0.42 + h * 1.1 + fbm(p * 9.0 + uSeed, 4) * 0.12);
      bump = 1.3;
      specAmt = 0.03;
    }
    if (bump > 0.0) {
      vec3 t1 = normalize(cross(p, abs(p.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      vec3 t2 = cross(p, t1);
      float e = 0.0016;
      // The two neighbours for the slope, in one rolled loop (one copy of the relief code).
      vec2 hn = vec2(0.0);
      for (int k = 0; k < 2 + uLoopBias; k++) {
        float v = heightAt(normalize(p + (k == 0 ? t1 : t2) * e));
        if (k == 0) hn.x = v; else hn.y = v;
      }
      nObj = normalize(p - bump * ((hn.x - h) / e * t1 + (hn.y - h) / e * t2) * 0.9);
    }
  }

  vec3 N = normalize(uRot * nObj);
  vec3 Ng = normalize(uRot * p);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uLight);
  float ndlG = dot(Ng, L);
  float day = smoothstep(-0.12, 0.18, ndlG);

  // Cloud deck: drifts against the ground and drops its shadow on it.
  float cloud = 0.0;
  if (uClouds > 0.5) {
    float a = uTime * 0.012;
    mat3 spin = mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a));
    vec3 cp = spin * p * vec3(2.2, 3.6, 2.2) + uSeed.yzx;
    cloud = smoothstep(0.08, 0.5, fbm(cp + fbm(cp * 1.8, 3) * 0.6, 7));
    vec3 lo = transpose(uRot) * L;
    vec3 sp = spin * normalize(p + lo * 0.018) * vec3(2.2, 3.6, 2.2) + uSeed.yzx;
    float shade = smoothstep(0.08, 0.5, fbm(sp + fbm(sp * 1.8, 3) * 0.6, 7));
    albedo *= 1.0 - shade * 0.55 * (1.0 - cloud);
  }

  // The ring's shadow across the face.
  float ringShade = 1.0;
  if (uHasRing > 0.5) {
    float denom = dot(L, uRingNormal);
    if (abs(denom) > 1e-4) {
      float t = dot(uCenter - vWorld, uRingNormal) / denom;
      if (t > 0.0) {
        float r = length(vWorld + L * t - uCenter);
        ringShade = 1.0 - ringDensity((r - uRingInner) / (uRingOuter - uRingInner)) * 0.85;
      }
    }
  }

  float diff = max(dot(N, L), 0.0) * day;
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), specPow) * specAmt * day * (1.0 - cloud);
  vec3 surface = mix(albedo, vec3(0.95, 0.97, 1.0), cloud * 0.92);
  float cloudDiff = max(ndlG, 0.0) * day;
  float lit = mix(diff, cloudDiff, cloud);
  vec3 col = surface * (lit * ringShade * uSunColor + vec3(0.022, 0.026, 0.04) * (1.0 - day * 0.6));
  // Ringshine: on the night side a ringed world is faintly lit by sunlight off its own rings.
  col += surface * uHasRing * (1.0 - day) * vec3(0.03, 0.026, 0.021) * (0.6 + 0.4 * abs(dot(Ng, uRingNormal)));
  col += spec * ringShade * uSunColor;
  col += emit * (1.0 - cloud * 0.8) * (0.55 + 0.45 * (1.0 - day));

  // Inner limb: the atmosphere scatters sunlight round the rim and over the terminator.
  if (uHasAtmo > 0.5) {
    float rim = pow(1.0 - max(dot(Ng, V), 0.0), 3.0);
    float scatter = smoothstep(-0.3, 0.35, ndlG);
    col = mix(col, uAtmo * uSunColor * 0.55, rim * scatter * 0.75);
    col += uAtmo * smoothstep(-0.25, 0.05, ndlG) * smoothstep(0.3, 0.0, ndlG) * 0.05;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const TYPE_CODE = { ocean: 0, jungle: 1, gas: 2, violetGas: 2, lava: 3, crystal: 4, desert: 5, ice: 6, iceMoon: 6, rocky: 7 };
const LAND = ['#3b2f1e', '#6d5a35', '#8e8a4a', '#d8d2b0'];
const JUNGLE_LAND = ['#0d3014', '#1f6a24', '#5a8a34', '#b3a46a'];
// A verdant world's seas: deep teal, not its forests' green.
const JUNGLE_SEA = ['#021018', '#06303f', '#0d5a66', '#cfeff0'];

const colors = (hexes) => hexes.map((h) => new THREE.Color(h));

/** The per-pixel surface of a world. `info` is its PLANET_TYPES entry, `rng` a seeded generator. */
export function planetMaterial(body, info, rng) {
  const seed = new THREE.Vector3(rng.range(0, 40), rng.range(0, 40), rng.range(0, 40));
  const storm = new THREE.Vector3(rng.range(-1, 1), rng.range(-0.45, 0.45), rng.range(-1, 1));
  return new THREE.ShaderMaterial({
    uniforms: {
      uType: { value: TYPE_CODE[body.type] ?? 7 },
      uRamp: { value: colors(info.ramp) },
      uLand: { value: colors(body.type === 'jungle' ? JUNGLE_LAND : LAND) },
      uSea: { value: colors(body.type === 'jungle' ? JUNGLE_SEA : info.ramp) },
      uSeed: { value: seed },
      uRot: { value: new THREE.Matrix3() },
      uLight: { value: new THREE.Vector3(1, 0, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uAtmo: { value: new THREE.Color(info.atmosphere ?? '#000000') },
      uHasAtmo: { value: info.atmosphere ? 1 : 0 },
      uClouds: { value: info.clouds ? 1 : 0 },
      uBandFreq: { value: rng.range(13, 22) },
      uStorm: { value: storm },
      uTime: { value: 0 },
      uHasRing: { value: body.rings ? 1 : 0 },
      uCenter: { value: new THREE.Vector3() },
      uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uRingInner: { value: body.rings ? body.rings.inner : 1 },
      uRingOuter: { value: body.rings ? body.rings.outer : 2 },
      uRingSeed: { value: rng.range(0, 50) },
    },
    vertexShader: PLANET_VERTEX,
    fragmentShader: PLANET_FRAGMENT,
  });
}

const RING_VERTEX = `
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const RING_FRAGMENT = `
${NOISE_GLSL}
${RING_GLSL}
uniform float uInner;
uniform float uOuter;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uLight;
uniform vec3 uNormal;
uniform vec3 uSunColor;
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  float u = (length(vLocal) - uInner) / (uOuter - uInner);
  float d = ringDensity(u);
  if (d < 0.01) discard;
  vec3 col = mix(uColA, uColB, 0.5 + 0.5 * gnoise(vec3(u * 30.0, uRingSeed, 9.0)));
  // Some belts are dusty and brown, some icy and grey.
  float tone = gnoise(vec3(u * 7.0, uRingSeed, 13.0));
  col *= mix(vec3(1.0), tone > 0.0 ? vec3(0.78, 0.68, 0.56) : vec3(0.9, 0.95, 1.05), abs(tone) * 1.2);
  col *= 0.85 + 0.3 * gnoise(vec3(u * 220.0, uRingSeed, 3.0));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uLight);
  float nl = dot(uNormal, L);
  float nv = dot(uNormal, V);
  // Seen from the lit face the ring reflects; from the dark face only its thin parts let light through.
  float face = nl * nv >= 0.0 ? 0.5 + 0.6 * sqrt(abs(nl)) : (0.3 + 0.6 * (1.0 - d)) * (0.4 + 0.6 * sqrt(abs(nl)));
  float forward = pow(max(dot(-V, L), 0.0), 8.0) * 0.9 * (1.0 - d);
  // The planet's shadow falls across the ring behind it.
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, L);
  float shadow = 1.0;
  if (b < 0.0) shadow = smoothstep(uRadius * 0.97, uRadius * 1.04, length(oc - L * b));
  vec3 c = col * (face + forward) * shadow * uSunColor + col * 0.008;
  gl_FragColor = vec4(c, d * 0.94);
}`;

/** Rings as a shaded disc: the density function above, lit from either face, in the planet's shadow. */
export function ringMaterial(body, info, ringSeed) {
  const ramp = colors(info.ramp);
  return new THREE.ShaderMaterial({
    uniforms: {
      uInner: { value: body.rings.inner },
      uOuter: { value: body.rings.outer },
      uColA: { value: ramp[2].clone().lerp(new THREE.Color('#d8d0c4'), 0.35) },
      uColB: { value: ramp[3].clone() },
      uCenter: { value: new THREE.Vector3() },
      uRadius: { value: body.radius },
      uLight: { value: new THREE.Vector3(1, 0, 0) },
      uNormal: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uRingSeed: { value: ringSeed },
    },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

const SHELL_VERTEX = `
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const ATMOSPHERE_FRAGMENT = `
uniform vec3 uAtmo;
uniform vec3 uLight;
uniform float uInnerK;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  // Drawn on the shell's far side: brightest just off the limb, fading to nothing at its edge,
  // and only where the sun reaches.
  vec3 V = normalize(cameraPosition - vWorld);
  float k = clamp(-dot(vN, V), 0.0, 1.0);
  float halo = smoothstep(0.0, uInnerK, k) * (1.0 - smoothstep(uInnerK, uInnerK + 0.25, k) * 0.6);
  float sun = smoothstep(-0.35, 0.45, dot(vN, normalize(uLight)));
  gl_FragColor = vec4(uAtmo * halo * halo * sun * 1.6, 1.0);
}`;

/** The atmosphere's halo: a shell a little larger than the world, drawn from inside, added on. */
export function atmosphereMaterial(color, shellScale) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtmo: { value: new THREE.Color(color) },
      uLight: { value: new THREE.Vector3(1, 0, 0) },
      uInnerK: { value: Math.sqrt(1 - 1 / (shellScale * shellScale)) },
    },
    vertexShader: SHELL_VERTEX,
    fragmentShader: ATMOSPHERE_FRAGMENT,
    side: THREE.BackSide,
    transparent: true,
    // Added light that leaves the alpha alone, so a cut-out portrait stays clear round the halo.
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    depthWrite: false,
  });
}

const STAR_FRAGMENT = `
${NOISE_GLSL}
uniform vec3 uCore;
uniform vec3 uGlow;
uniform float uTime;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 p = normalize(vN);
  float t = uTime * 0.04;
  float gran = fbm(p * 7.0 + vec3(t, -t, t * 0.6), 6);
  float spots = smoothstep(0.35, 0.6, fbm(p * 2.4 + vec3(-t * 0.3), 4));
  float mu = max(dot(p, V), 0.0);
  float limb = 0.35 + 0.65 * pow(mu, 0.45);
  vec3 c = mix(uGlow, uCore, limb) * (3.2 + gran * 1.6) * limb * (1.0 - spots * 0.35);
  gl_FragColor = vec4(c, 1.0);
}`;

/** The star's face: boiling granulation, darker at the limb, bright enough to bloom. */
export function starMaterial(core, glow) {
  return new THREE.ShaderMaterial({
    uniforms: { uCore: { value: new THREE.Color(core) }, uGlow: { value: new THREE.Color(glow) }, uTime: { value: 0 } },
    vertexShader: SHELL_VERTEX,
    fragmentShader: STAR_FRAGMENT,
  });
}

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
  gl_Position.z = gl_Position.w * 0.99999;
}`;

const SKY_FRAGMENT = `
${NOISE_GLSL}
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uSeed;
uniform vec3 uBand;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float band = exp(-pow(dot(d, uBand) * 2.6, 2.0));
  vec3 q = d * 2.1 + uSeed;
  vec3 warp = vec3(fbm(q, 4), fbm(q + 5.2, 4), fbm(q + 9.7, 4));
  float n = fbm(q + warp * 0.9, 7) * 0.5 + 0.5;
  float neb = smoothstep(0.32, 0.8, n) * (0.35 + 0.65 * band);
  float m = fbm(d * 3.4 + uSeed * 1.7, 5) * 0.5 + 0.5;
  float dust = smoothstep(0.52, 0.72, fbm(d * 6.0 + warp + uSeed * 2.3, 6) * 0.5 + 0.5) * (0.4 + 0.6 * band);
  vec3 c = mix(uC1, uC2, m) * (neb * neb * 0.5 + neb * 0.06);
  c += vec3(0.5, 0.6, 1.0) * band * 0.01;
  c *= 1.0 - dust * 0.85;
  vec3 cell = floor(d * 700.0);
  vec3 h = hash3(cell);
  c += mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.7), h.y) * smoothstep(0.996, 1.0, h.x) * (0.15 + band) * 0.5;
  gl_FragColor = vec4(c + vec3(0.0012, 0.0016, 0.0032), 1.0);
}`;

/** The sky all round: a warped nebula in the system's hue, a galactic band, dust lanes, faint stars. */
export function skyMaterial(c1, c2, rng) {
  const band = new THREE.Vector3(rng.range(-0.4, 0.4), 1, rng.range(-0.4, 0.4)).normalize();
  return new THREE.ShaderMaterial({
    uniforms: {
      uC1: { value: c1 },
      uC2: { value: c2 },
      uSeed: { value: new THREE.Vector3(rng.range(0, 30), rng.range(0, 30), rng.range(0, 30)) },
      uBand: { value: band },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

const STARS_VERTEX = `
attribute float size;
attribute vec3 color;
uniform float uScale;
varying vec3 vColor;
void main() {
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99998;
  gl_PointSize = size * uScale;
}`;

const STARS_FRAGMENT = `
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c) * 4.0;
  float a = exp(-r * 5.0);
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

/** Point stars: soft round dots with their own sizes, the brightest bright enough to bloom. */
export function starPointsMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 } },
    vertexShader: STARS_VERTEX,
    fragmentShader: STARS_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const LOCAL_VERTEX = `
varying vec2 vLocal;
varying vec3 vWorld;
varying vec3 vN;
varying float vAlong;
uniform float uHalf;
void main() {
  vLocal = position.xy;
  vAlong = uHalf > 0.0 ? (position.y + uHalf) / (2.0 * uHalf) : 0.0;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SCAN_RING_FRAGMENT = `
uniform float uProgress;
uniform float uTime;
uniform float uInner;
uniform float uOuter;
uniform vec3 uColor;
varying vec2 vLocal;
float line(float u, float c, float w) {
  return 1.0 - smoothstep(0.0, w, abs(u - c));
}
void main() {
  float u = (length(vLocal) - uInner) / (uOuter - uInner);
  float a = fract((atan(vLocal.y, vLocal.x) - 1.5707963) / 6.2831853);
  float aa = fwidth(u) * 1.4;
  float done = step(a, uProgress);
  float frame = line(u, 0.06, aa) * 0.7 + line(u, 0.94, aa) * 0.45;
  float tickA = fract(a * 144.0);
  float tickW = fwidth(a * 144.0) * 1.2;
  float minor = (1.0 - smoothstep(0.0, tickW, abs(tickA - 0.5) - 0.08)) * step(0.62, u) * step(u, 0.8);
  float majorA = fract(a * 24.0);
  float major = (1.0 - smoothstep(0.0, fwidth(a * 24.0) * 1.2, abs(majorA - 0.5) - 0.02)) * step(0.55, u) * step(u, 0.9);
  float band = step(0.2, u) * step(u, 0.4) * done;
  float head = exp(-pow((a - uProgress) * 90.0, 2.0)) * step(0.1, u) * step(u, 0.9);
  float sweep = 0.75 + 0.25 * sin(a * 40.0 - uTime * 6.0);
  float glow = frame + (minor * 0.5 + major) * (0.3 + 0.7 * done) + band * 0.8 * sweep + head * 2.5;
  gl_FragColor = vec4(uColor * glow, 1.0);
}`;

/** The scan's progress as a holographic dial round the target: thin rails, ticks, a filling arc. */
export function scanRingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uProgress: { value: 0 }, uTime: { value: 0 }, uInner: { value: 1 }, uOuter: { value: 2 }, uColor: { value: new THREE.Color(0.3, 0.9, 1.0) }, uHalf: { value: 0 } },
    vertexShader: LOCAL_VERTEX,
    fragmentShader: SCAN_RING_FRAGMENT,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

const PLUME_FRAGMENT = `
${NOISE_GLSL}
uniform float uTime;
uniform float uBurn;
varying vec3 vWorld;
varying vec3 vN;
varying float vAlong;
varying vec2 vLocal;
void main() {
  // vAlong runs 0 at the nozzle (the cone's base) to 1 at its tip.
  float s = vAlong;
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = pow(abs(dot(normalize(vN), V)), 1.3);
  float flicker = 0.7 + 0.3 * gnoise(vec3(s * 7.0 - uTime * 26.0, vLocal.x * 4.0, uTime * 3.0));
  float shock = 0.85 + 0.15 * sin(s * 38.0 - uTime * 50.0);
  float body = pow(1.0 - s, 1.6) * facing * flicker * shock;
  vec3 col = mix(vec3(3.2, 3.6, 4.0), vec3(0.6, 1.4, 3.2), smoothstep(0.0, 0.45, s));
  col = mix(col, vec3(0.5, 0.25, 1.6), smoothstep(0.55, 1.0, s));
  gl_FragColor = vec4(col * body * uBurn, 1.0);
}`;

/** The engine's exhaust: white-hot at the nozzle, blue then violet down the plume, flickering, with shock bands. */
export function plumeMaterial(halfLength) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uBurn: { value: 0 }, uHalf: { value: halfLength } },
    vertexShader: LOCAL_VERTEX,
    fragmentShader: PLUME_FRAGMENT,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}
