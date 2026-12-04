// Keyboard and mouse. Held keys are read as flight controls each step; presses (and clicks) are
// queued so a quick tap between frames is never lost. Mouse positions are given in the game's
// 1280x720 coordinates whatever the window's size.
import { VIEW } from './config.js';

const FLIGHT_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE']);

export function createInput(canvas, layout) {
  const held = new Set();
  const presses = [];
  const clicks = [];
  const mouse = { x: 0, y: 0, right: false, wheel: 0 };

  function toGame(event) {
    const rect = canvas.getBoundingClientRect();
    const box = layout();
    return { x: ((event.clientX - rect.left - box.x) / box.w) * VIEW.width, y: ((event.clientY - rect.top - box.y) / box.h) * VIEW.height };
  }

  window.addEventListener('keydown', (event) => {
    if (FLIGHT_KEYS.has(event.code) || event.code.startsWith('Arrow')) event.preventDefault();
    if (!event.repeat) presses.push(event.code);
    held.add(event.code);
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => held.clear());
  canvas.addEventListener('mousemove', (event) => {
    const p = toGame(event);
    mouse.x = p.x;
    mouse.y = p.y;
  });
  canvas.addEventListener('mousedown', (event) => {
    const p = toGame(event);
    mouse.x = p.x;
    mouse.y = p.y;
    if (event.button === 2) mouse.right = true;
    else clicks.push({ x: p.x, y: p.y });
    presses.push('Mouse');
  });
  window.addEventListener('mouseup', (event) => {
    if (event.button === 2) mouse.right = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    mouse.wheel += Math.sign(event.deltaY);
  }, { passive: false });

  const down = (...codes) => codes.some((c) => held.has(c));

  return {
    mouse,
    /** The flight controls held right now. */
    controls() {
      return {
        turn: (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0),
        thrust: down('KeyW', 'ArrowUp'),
        brake: down('KeyS', 'ArrowDown'),
        boost: down('ShiftLeft', 'ShiftRight'),
        scan: down('Space') || mouse.right,
        action: down('KeyE'),
      };
    },
    takePresses() {
      return presses.splice(0, presses.length);
    },
    takeClicks() {
      return clicks.splice(0, clicks.length);
    },
    takeWheel() {
      const w = mouse.wheel;
      mouse.wheel = 0;
      return w;
    },
  };
}
