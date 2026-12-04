// The flight camera: follows the ship a little ahead of where it is going, keeps the view left of
// the survey log, zooms with the mouse wheel, and shakes on impacts.
import { VIEW } from './config.js';

export const FOCUS = { x: 560, y: 372 };

export function createCamera() {
  return { x: 0, y: 0, zoom: 0.8, targetZoom: 0.8, shakeX: 0, shakeY: 0 };
}

/** Snap the camera onto the ship (after a jump or for a screenshot). */
export function snapCamera(camera, ship) {
  camera.x = ship.x + ship.vx * 0.6;
  camera.y = ship.y + ship.vy * 0.6;
}

export function updateCamera(camera, ship, dt, shake, rng) {
  const lookX = ship.x + ship.vx * 0.6;
  const lookY = ship.y + ship.vy * 0.6;
  const k = 1 - Math.pow(0.02, dt);
  camera.x += (lookX - camera.x) * k;
  camera.y += (lookY - camera.y) * k;
  // Pull back as the ship speeds up, so there is room to see what is coming.
  const speed = Math.hypot(ship.vx, ship.vy);
  const want = camera.targetZoom / (1 + Math.max(0, speed - 120) / 700);
  camera.zoom += (want - camera.zoom) * (1 - Math.pow(0.05, dt));
  camera.shakeX = shake > 0 ? rng.range(-1, 1) * shake * 14 : 0;
  camera.shakeY = shake > 0 ? rng.range(-1, 1) * shake * 14 : 0;
}

export function zoomCamera(camera, steps) {
  camera.targetZoom = Math.min(1.4, Math.max(0.35, camera.targetZoom * Math.pow(0.88, steps)));
}

export function worldToScreen(camera, x, y) {
  return {
    x: FOCUS.x + (x - camera.x) * camera.zoom + camera.shakeX,
    y: FOCUS.y + (y - camera.y) * camera.zoom + camera.shakeY,
  };
}

export function screenToWorld(camera, sx, sy) {
  return { x: camera.x + (sx - FOCUS.x - camera.shakeX) / camera.zoom, y: camera.y + (sy - FOCUS.y - camera.shakeY) / camera.zoom };
}

/** Is a circle at screen (x, y) of screen radius r at least partly on the screen? */
export function onScreen(x, y, r) {
  return x + r > 0 && x - r < VIEW.width && y + r > 0 && y - r < VIEW.height;
}
