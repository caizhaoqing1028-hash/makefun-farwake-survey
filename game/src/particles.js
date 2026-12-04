// Short-lived sparks: engine exhaust, brake puffs, impact debris, harvest motes and the burst
// when a discovery lands. Plain objects in one array, aged and dropped each step.

export function createParticles() {
  return [];
}

export function spawnParticle(particles, p) {
  if (particles.length > 900) particles.shift();
  particles.push({ life: p.life, max: p.life, size: 3, drag: 0.9, ...p });
}

/** Exhaust from the engine bell, hotter and longer under boost. */
export function spawnExhaust(particles, ship, rng, boost) {
  const back = ship.angle + Math.PI;
  const count = boost ? 4 : 2;
  for (let i = 0; i < count; i += 1) {
    const spread = rng.range(-0.22, 0.22);
    const speed = rng.range(160, 260) * (boost ? 1.4 : 1);
    spawnParticle(particles, {
      x: ship.x + Math.cos(back) * 22,
      y: ship.y + Math.sin(back) * 22,
      vx: ship.vx + Math.cos(back + spread) * speed,
      vy: ship.vy + Math.sin(back + spread) * speed,
      life: rng.range(0.35, 0.7) * (boost ? 1.3 : 1),
      size: rng.range(2.5, 5),
      color: boost ? 'boost' : 'exhaust',
      drag: 0.92,
    });
  }
}

/** Small side puffs that show which way the brake is pushing. */
export function spawnBrakePuff(particles, ship, rng) {
  const speed = Math.hypot(ship.vx, ship.vy) || 1;
  const fx = ship.vx / speed;
  const fy = ship.vy / speed;
  for (const side of [-1, 1]) {
    spawnParticle(particles, {
      x: ship.x + fx * 12 - fy * side * 10,
      y: ship.y + fy * 12 + fx * side * 10,
      vx: ship.vx + fx * rng.range(90, 150) - fy * side * 40,
      vy: ship.vy + fy * rng.range(90, 150) + fx * side * 40,
      life: rng.range(0.2, 0.35),
      size: rng.range(2, 3.5),
      color: 'puff',
    });
  }
}

/** A ring of bright motes: impact debris, harvest, or the discovery burst. */
export function spawnBurst(particles, x, y, rng, count, color, speed = 160) {
  for (let i = 0; i < count; i += 1) {
    const a = rng.range(0, Math.PI * 2);
    const s = rng.range(0.3, 1) * speed;
    spawnParticle(particles, { x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rng.range(0.5, 1.2), size: rng.range(1.5, 4), color, drag: 0.95 });
  }
}

export function updateParticles(particles, dt) {
  let write = 0;
  for (let i = 0; i < particles.length; i += 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) continue;
    const k = Math.pow(p.drag, dt * 10);
    p.vx *= k;
    p.vy *= k;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    particles[write] = p;
    write += 1;
  }
  particles.length = write;
}
