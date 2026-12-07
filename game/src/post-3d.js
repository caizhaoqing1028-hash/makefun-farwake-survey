// The pilot view's camera body: the scene renders into a multisampled HDR buffer, the bright parts
// (the star, engine, lava, beacons, sun glints) are pulled out and blurred down a chain of five
// ever-smaller buffers for a wide soft bloom, then everything is tone-mapped with a filmic curve,
// lightly vignetted, dithered and written to the screen inside the game's letterbox.
import * as THREE from '../vendor/three.module.min.js';

const QUAD_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BRIGHT_FRAGMENT = `
uniform sampler2D tSrc;
uniform float uThreshold;
varying vec2 vUv;
// A pixel the scene left as NaN or infinity reads as black, so no blur can spread it.
vec3 safe(vec3 v) { return all(lessThan(abs(v), vec3(60000.0))) ? v : vec3(0.0); }
void main() {
  vec3 c = safe(texture2D(tSrc, vUv).rgb);
  float l = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.6;
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(min(c * w, vec3(40.0)), 1.0);
}`;

// A 9-tap Gaussian folded into 5 bilinear reads.
const BLUR_FRAGMENT = `
uniform sampler2D tSrc;
uniform vec2 uStep;
varying vec2 vUv;
// A pixel the scene left as NaN or infinity reads as black, so no blur can spread it.
vec3 safe(vec3 v) { return all(lessThan(abs(v), vec3(60000.0))) ? v : vec3(0.0); }
void main() {
  vec3 c = safe(texture2D(tSrc, vUv).rgb) * 0.2270270270;
  c += safe(texture2D(tSrc, vUv + uStep * 1.3846153846).rgb) * 0.3162162162;
  c += safe(texture2D(tSrc, vUv - uStep * 1.3846153846).rgb) * 0.3162162162;
  c += safe(texture2D(tSrc, vUv + uStep * 3.2307692308).rgb) * 0.0702702703;
  c += safe(texture2D(tSrc, vUv - uStep * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMPOSITE_FRAGMENT = `
uniform sampler2D tScene;
uniform sampler2D tB0;
uniform sampler2D tB1;
uniform sampler2D tB2;
uniform sampler2D tB3;
uniform sampler2D tB4;
uniform float uBloom;
uniform float uExposure;
uniform float uAlpha;
uniform float uVignette;
uniform float uTime;
uniform sampler2D tFrost;
uniform vec4 uGlass[8];
uniform int uGlassCount;
varying vec2 vUv;
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
// A pixel the scene left as NaN or infinity reads as black, so no blur can spread it.
vec3 safe(vec3 v) { return all(lessThan(abs(v), vec3(60000.0))) ? v : vec3(0.0); }
float dither(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
}
void main() {
  vec4 scene = texture2D(tScene, vUv);
  vec3 c = safe(scene.rgb);
  // A lens's slight colour fringe toward the frame's edges (the full view only).
  vec2 fringe = (vUv - 0.5) * 0.0022 * uVignette;
  c.r = safe(texture2D(tScene, vUv - fringe).rgb).r;
  c.b = safe(texture2D(tScene, vUv + fringe).rgb).b;
  vec3 b = texture2D(tB0, vUv).rgb * 0.9 + texture2D(tB1, vUv).rgb * 0.8 + texture2D(tB2, vUv).rgb * 0.7
         + texture2D(tB3, vUv).rgb * 0.6 + texture2D(tB4, vUv).rgb * 0.55;
  // Frosted glass: under the instrument plates the view is seen blurred, as through a pane.
  vec2 px = vec2(vUv.x * 1280.0, (1.0 - vUv.y) * 720.0);
  float pane = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uGlassCount) break;
    vec4 r = uGlass[i];
    vec2 halfSize = r.zw * 0.5;
    vec2 q = abs(px - r.xy - halfSize) - (halfSize - 6.0);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 6.0;
    pane = max(pane, 1.0 - smoothstep(-1.0, 1.0, d));
  }
  c = mix(c, texture2D(tFrost, vUv).rgb * 0.85, pane);
  c += b * uBloom;
  c = aces(c * uExposure);
  vec2 q = (vUv - 0.5) * vec2(1.0, 0.8);
  c *= 1.0 - uVignette * 0.32 * pow(clamp(length(q) * 1.45, 0.0, 1.0), 2.4);
  c = toSrgb(c);
  if (uAlpha > 0.5) {
    // A cut-out (a planet portrait): opaque where something solid was drawn, and as opaque as
    // its glow is bright elsewhere, with the colour already premultiplied.
    // Faint bloom left on empty background is cut, so small cut-outs carry no grey square.
    float g = max(c.r, max(c.g, c.b));
    float keep = scene.a > 0.01 ? 1.0 : smoothstep(0.04, 0.14, g);
    // Glow fades out before the frame's edge, so it never ends in a hard square.
    keep *= scene.a > 0.5 ? 1.0 : smoothstep(0.5, 0.36, length(vUv - 0.5));
    c *= keep;
    gl_FragColor = vec4(c, clamp(max(scene.a, g * keep), 0.0, 1.0));
  } else {
    float grain = dither(gl_FragCoord.xy + fract(uTime) * 97.0) * 0.022;
    gl_FragColor = vec4(c + grain + dither(gl_FragCoord.xy) / 255.0, 1.0);
  }
}`;

const LEVELS = 5;

/** `alpha`: keep a transparent background (for cut-outs drawn over the 2D views) and no vignette. */
export function createPost(renderer, { alpha = false } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const shader = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const bright = shader(BRIGHT_FRAGMENT, { tSrc: { value: null }, uThreshold: { value: 1.0 } });
  const blur = shader(BLUR_FRAGMENT, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } });
  const composite = shader(COMPOSITE_FRAGMENT, {
    tScene: { value: null },
    tB0: { value: null },
    tB1: { value: null },
    tB2: { value: null },
    tB3: { value: null },
    tB4: { value: null },
    uBloom: { value: 0.55 },
    uExposure: { value: 1.0 },
    uAlpha: { value: alpha ? 1 : 0 },
    uVignette: { value: alpha ? 0 : 1 },
    uTime: { value: 0 },
    tFrost: { value: null },
    uGlass: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
    uGlassCount: { value: 0 },
  });
  composite.toneMapped = false;
  const target = (w, h, samples = 0) =>
    new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthBuffer: samples > 0, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const post = { width: 0, height: 0, main: null, bright: null, levels: [], bloom: composite.uniforms.uBloom, exposure: composite.uniforms.uExposure, time: composite.uniforms.uTime };

  function resize(w, h) {
    if (post.width === w && post.height === h) return;
    post.main?.dispose();
    post.bright?.dispose();
    for (const l of post.levels) {
      l.a.dispose();
      l.b.dispose();
    }
    post.frostA?.dispose();
    post.frostB?.dispose();
    post.main = target(w, h, 4);
    post.frostA = target(Math.max(1, w >> 3), Math.max(1, h >> 3));
    post.frostB = target(Math.max(1, w >> 3), Math.max(1, h >> 3));
    post.bright = target(Math.max(1, w >> 1), Math.max(1, h >> 1));
    post.levels = [];
    for (let i = 0; i < LEVELS; i += 1) {
      const lw = Math.max(1, w >> (i + 1));
      const lh = Math.max(1, h >> (i + 1));
      post.levels.push({ a: target(lw, lh), b: target(lw, lh), w: lw, h: lh });
    }
    post.width = w;
    post.height = h;
  }

  function pass(material, out) {
    quad.material = material;
    renderer.setRenderTarget(out);
    renderer.render(scene, camera);
  }

  /** Mark up to 8 screen rects (1280x720 coords, {x, y, w, h}) to show frosted under the instruments. */
  post.glassCount = 0;
  post.setGlass = (rects) => {
    post.glassCount = Math.min(8, rects.length);
    rects.slice(0, 8).forEach((r, i) => composite.uniforms.uGlass.value[i].set(r.x, r.y, r.w, r.h));
  };

  /** Draw `world` from `eye` at `scale` x the letterbox `box` (CSS px), then grade it into the box. */
  post.render = (world, eye, box, scale) => {
    resize(Math.max(1, Math.round(box.w * scale)), Math.max(1, Math.round(box.h * scale)));
    renderer.setRenderTarget(post.main);
    renderer.setClearColor(0x000000, alpha ? 0 : 1);
    renderer.clear();
    renderer.render(world, eye);
    bright.uniforms.tSrc.value = post.main.texture;
    pass(bright, post.bright);
    let src = post.bright;
    for (const level of post.levels) {
      blur.uniforms.tSrc.value = src.texture;
      blur.uniforms.uStep.value.set(1 / src.width, 0);
      pass(blur, level.a);
      blur.uniforms.tSrc.value = level.a.texture;
      blur.uniforms.uStep.value.set(0, 1 / level.h);
      pass(blur, level.b);
      src = level.b;
    }
    // The frost: the whole view blurred twice at an eighth of its size.
    if (post.glassCount > 0) {
      let from = post.main;
      for (let k = 0; k < 2; k += 1) {
        blur.uniforms.tSrc.value = from.texture;
        blur.uniforms.uStep.value.set(1 / from.width, 0);
        pass(blur, post.frostA);
        blur.uniforms.tSrc.value = post.frostA.texture;
        blur.uniforms.uStep.value.set(0, 1 / post.frostA.height);
        pass(blur, post.frostB);
        from = post.frostB;
      }
    }
    const u = composite.uniforms;
    u.tFrost.value = post.frostB.texture;
    u.uGlassCount.value = post.glassCount;
    u.tScene.value = post.main.texture;
    post.levels.forEach((l, i) => (u[`tB${i}`].value = l.b.texture));
    renderer.setRenderTarget(null);
    const full = renderer.getSize(new THREE.Vector2());
    const fullW = full.x;
    const fullH = full.y;
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, fullW, fullH);
    renderer.setScissor(0, 0, fullW, fullH);
    renderer.setClearColor(0x000000, alpha ? 0 : 1);
    renderer.clear();
    renderer.setViewport(box.x, fullH - box.y - box.h, box.w, box.h);
    renderer.setScissor(box.x, fullH - box.y - box.h, box.w, box.h);
    quad.material = composite;
    renderer.render(scene, camera);
    renderer.setScissorTest(false);
  };
  return post;
}
