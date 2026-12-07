// Kestrel-9 and everything that shows how it moves: the long hull with its two ring antennas,
// the engine flame (white-blue, longer under boost), the wake of where it has been, the dotted
// path of where it will coast, and the exhaust and spark particles.
import { worldToScreen } from './camera.js';

const PARTICLE_COLORS = {
  exhaust: [120, 200, 255],
  boost: [190, 230, 255],
  puff: [200, 220, 235],
  spark: [255, 170, 80],
  ice: [190, 240, 255],
  discovery: [255, 200, 110],
};

// Where WebGL can, the hull is the Blender model rendered from above (createPortraits in
// pilot-view-3d.js); the painted hull below is the fallback.
let sprite = null;
export function useShipSprite(source) {
  sprite = source;
}

/** The ship's silhouette at screen (x, y), facing `angle`, `scale` times its 1:1 size. */
export function drawShipHull(ctx, x, y, angle, scale, ship, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  // Engine flame first so the hull sits over it.
  if (ship.thrusting) {
    const len = (ship.boosting ? 72 : 50) * (0.85 + 0.15 * Math.sin(time * 47) + 0.08 * Math.sin(time * 31));
    ctx.globalCompositeOperation = 'lighter';
    // The outer plume: a long, faint cone of hot gas around the core flame.
    const plume = ctx.createLinearGradient(-20, 0, -20 - len * 1.5, 0);
    plume.addColorStop(0, 'rgba(120, 190, 255, 0.45)');
    plume.addColorStop(1, 'rgba(60, 110, 255, 0)');
    ctx.fillStyle = plume;
    ctx.beginPath();
    ctx.moveTo(-20, -9);
    ctx.quadraticCurveTo(-22 - len * 0.7, -12, -20 - len * 1.5, 0);
    ctx.quadraticCurveTo(-22 - len * 0.7, 12, -20, 9);
    ctx.closePath();
    ctx.fill();
    const flame = ctx.createLinearGradient(-22, 0, -22 - len, 0);
    flame.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    flame.addColorStop(0.25, ship.boosting ? 'rgba(150, 215, 255, 0.9)' : 'rgba(90, 180, 255, 0.85)');
    flame.addColorStop(1, 'rgba(40, 90, 255, 0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-20, -6);
    ctx.quadraticCurveTo(-22 - len * 0.5, -7, -22 - len, 0);
    ctx.quadraticCurveTo(-22 - len * 0.5, 7, -20, 6);
    ctx.closePath();
    ctx.fill();
    const glow = ctx.createRadialGradient(-24, 0, 0, -24, 0, 36);
    glow.addColorStop(0, 'rgba(160, 220, 255, 0.75)');
    glow.addColorStop(1, 'rgba(140, 210, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(-24, 0, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  const rendered = sprite ? sprite() : null;
  if (rendered) {
    // The model's frame is 8 Blender units square; one unit is drawn 10 of the painted hull's pixels.
    const half = 4 * 10;
    ctx.drawImage(rendered, -half, -half, half * 2, half * 2);
    ctx.restore();
    return;
  }

  // Ring antennas on either side: the Kestrel's mark.
  ctx.lineWidth = 3;
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#8ea4b8';
    ctx.beginPath();
    ctx.ellipse(-4, side * 15, 9, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#4fe3ff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(-4, side * 15, 9, 5, 0, Math.PI * 0.1, Math.PI * 0.9);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#5d6f80';
    ctx.beginPath();
    ctx.moveTo(-4, side * 4);
    ctx.lineTo(-4, side * 10);
    ctx.stroke();
  }

  // The long narrow hull.
  const hull = ctx.createLinearGradient(0, -7, 0, 7);
  hull.addColorStop(0, '#e9f1f8');
  hull.addColorStop(0.5, '#b9c8d6');
  hull.addColorStop(1, '#6e7f90');
  ctx.fillStyle = hull;
  ctx.strokeStyle = '#2b3846';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.lineTo(18, -4.5);
  ctx.lineTo(-14, -6.5);
  ctx.lineTo(-21, -5);
  ctx.lineTo(-21, 5);
  ctx.lineTo(-14, 6.5);
  ctx.lineTo(18, 4.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = 'rgba(40, 60, 80, 0.6)';
  ctx.beginPath();
  ctx.moveTo(-10, -6);
  ctx.lineTo(-10, 6);
  ctx.moveTo(4, -5.5);
  ctx.lineTo(4, 5.5);
  ctx.stroke();
  ctx.fillStyle = '#ffb347';
  ctx.fillRect(-8, -1.5, 10, 3);
  // Cockpit.
  ctx.fillStyle = '#4fe3ff';
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(15, -2.6);
  ctx.lineTo(15, 2.6);
  ctx.closePath();
  ctx.fill();
  // Engine bell.
  ctx.fillStyle = '#3a4654';
  ctx.fillRect(-24, -4, 4, 8);
  // Nav lights.
  const blink = Math.sin(time * 5) > 0.3;
  ctx.fillStyle = blink ? '#ff4d4d' : '#552020';
  ctx.beginPath();
  ctx.arc(-4, -21, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = blink ? '#5dff8a' : '#1f4a2a';
  ctx.beginPath();
  ctx.arc(-4, 21, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The ship in the flight view, with a soft halo so it never gets lost against a world. */
export function drawShip(ctx, camera, ship, time) {
  const p = worldToScreen(camera, ship.x, ship.y);
  const scale = Math.max(1.15, Math.min(1.5, camera.zoom * 1.6));
  const halo = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 44 * scale);
  halo.addColorStop(0, 'rgba(79, 227, 255, 0.16)');
  halo.addColorStop(1, 'rgba(79, 227, 255, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 44 * scale, 0, Math.PI * 2);
  ctx.fill();
  drawShipHull(ctx, p.x, p.y, ship.angle, scale, ship, time);
  if (ship.damageFlash > 0) {
    ctx.strokeStyle = `rgba(255, 90, 90, ${ship.damageFlash})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 34 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Where the ship has been: a fading line. */
export function drawWake(ctx, camera, trail, ship) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i += 1) {
    const a = worldToScreen(camera, trail[i - 1].x, trail[i - 1].y);
    const b = worldToScreen(camera, trail[i].x, trail[i].y);
    const t = i / trail.length;
    ctx.strokeStyle = `rgba(79, 227, 255, ${0.05 + t * 0.4})`;
    ctx.lineWidth = 1 + t * 2.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  const last = worldToScreen(camera, trail[trail.length - 1].x, trail[trail.length - 1].y);
  const now = worldToScreen(camera, ship.x, ship.y);
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(now.x, now.y);
  ctx.stroke();
  ctx.restore();
}

/** Where the ship will coast: dots that fade with time, and a red mark where it would hit. */
export function drawTrajectory(ctx, camera, plan, time) {
  const pts = plan.points;
  ctx.save();
  const offset = Math.floor((time * 20) % 4);
  for (let i = 2 + offset; i < pts.length; i += 4) {
    const p = worldToScreen(camera, pts[i].x, pts[i].y);
    const t = 1 - i / pts.length;
    ctx.fillStyle = `rgba(255, 220, 150, ${0.25 + t * 0.6})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.5 + t * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  if (pts.length > 1 && !plan.impact) {
    const end = worldToScreen(camera, pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.strokeStyle = 'rgba(255, 220, 150, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (plan.impact) {
    const p = worldToScreen(camera, plan.impact.x, plan.impact.y);
    ctx.strokeStyle = '#ff5a5a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x - 9, p.y - 9);
    ctx.lineTo(p.x + 9, p.y + 9);
    ctx.moveTo(p.x + 9, p.y - 9);
    ctx.lineTo(p.x - 9, p.y + 9);
    ctx.stroke();
    ctx.font = 'bold 15px "Bahnschrift", "Segoe UI", sans-serif';
    ctx.fillStyle = '#ff5a5a';
    ctx.textAlign = 'center';
    ctx.fillText('IMPACT', p.x, p.y - 16);
  }
  ctx.restore();
}

export function drawParticles(ctx, camera, particles) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    const s = worldToScreen(camera, p.x, p.y);
    const c = PARTICLE_COLORS[p.color] ?? PARTICLE_COLORS.exhaust;
    const t = p.life / p.max;
    ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${t * 0.85})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, p.size * (0.4 + t * 0.8) * Math.max(0.6, camera.zoom), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
