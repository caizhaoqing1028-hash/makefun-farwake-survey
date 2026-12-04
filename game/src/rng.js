// Seeded randomness and noise. Every generated thing (the cluster, each system, each planet's
// surface) draws from a generator made from the expedition seed and a label, so the same seed
// always builds the same cluster and ?shot= screenshots come out byte for byte the same.

/** A 32-bit hash of a seed and any number of labels (strings or numbers). */
export function hashSeed(...parts) {
  let h = 2166136261 >>> 0;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32: small, fast and good enough for games. */
export function createRng(seed) {
  let state = seed >>> 0;
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  return {
    next,
    range(min, max) {
      return min + (max - min) * next();
    },
    int(min, max) {
      return Math.floor(min + (max - min + 1) * next());
    },
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },
    chance(p) {
      return next() < p;
    },
    shuffle(list) {
      const copy = list.slice();
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

/** Smooth 3D value noise in [0, 1], seeded; sampled on a sphere it wraps a planet with no seam. */
export function createNoise3(seed) {
  const perm = new Uint8Array(512);
  const values = new Float32Array(256);
  const rng = createRng(seed);
  const order = rng.shuffle([...Array(256).keys()]);
  for (let i = 0; i < 256; i += 1) {
    perm[i] = order[i];
    perm[i + 256] = order[i];
    values[i] = rng.next();
  }
  const fade = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const corner = (x, y, z) => values[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];

  function noise(x, y, z) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const u = fade(x - xi);
    const v = fade(y - yi);
    const w = fade(z - zi);
    const x00 = lerp(corner(xi, yi, zi), corner(xi + 1, yi, zi), u);
    const x10 = lerp(corner(xi, yi + 1, zi), corner(xi + 1, yi + 1, zi), u);
    const x01 = lerp(corner(xi, yi, zi + 1), corner(xi + 1, yi, zi + 1), u);
    const x11 = lerp(corner(xi, yi + 1, zi + 1), corner(xi + 1, yi + 1, zi + 1), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  }

  /** Fractal sum of `octaves` layers, each twice as fine and half as strong. */
  function fbm(x, y, z, octaves = 4) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o += 1) {
      sum += amp * noise(x * f, y * f, z * f);
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  }

  return { noise, fbm };
}
