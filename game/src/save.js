// The best survey kept between visits in localStorage (and only for this visit when storage is off).
import { BEST_KEY } from './config.js';

export function loadBest() {
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    if (!raw) return { score: 0, grade: '' };
    const parsed = JSON.parse(raw);
    return { score: Number(parsed.score) || 0, grade: String(parsed.grade ?? '') };
  } catch {
    return { score: 0, grade: '' };
  }
}

/** Keep `score` if it beats `best`; returns the best that stands. */
export function saveBest(best, score, grade) {
  if (score <= best.score) return best;
  const next = { score, grade };
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify(next));
  } catch {
    // Storage can be off (private windows): the best lasts this visit only.
  }
  return next;
}
