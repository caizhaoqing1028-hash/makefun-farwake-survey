// The survey log: one line per find, newest first, with the day, the system, what it was and
// what it was worth. The HUD shows the latest few; the expedition report lists the best.

export function createSurveyLog() {
  return { entries: [] };
}

/** Record a finished scan (a discovery card) on `day`. */
export function logDiscovery(log, card, day) {
  log.entries.unshift({
    day,
    kind: card.body.kind,
    type: card.body.type,
    name: card.title,
    label: card.label,
    system: card.systemName,
    value: card.value,
    note: card.rewards.length > 1 ? card.rewards[1].text : '',
    tone: card.rewards.length > 1 ? card.rewards[1].tone : 'data',
    uploaded: false,
    // Enough of the world to draw it again in the log: its seed, kind, size and rings.
    look: card.body.kind === 'planet' || card.body.kind === 'moon' ? { textureSeed: card.body.textureSeed, kind: card.body.kind, type: card.body.type, radius: card.body.radius, rings: card.body.rings } : null,
  });
}

/** Record an event that is not a scan: a jump, an upload, a harvest. */
export function logEvent(log, day, name, note, tone = 'event') {
  log.entries.unshift({ day, kind: 'event', type: 'event', name, label: '', system: '', value: 0, note, tone, uploaded: true });
}

/** Mark every find so far as uploaded (their data is safe from now on). */
export function markUploaded(log) {
  for (const entry of log.entries) entry.uploaded = true;
}

export function latestEntries(log, count) {
  return log.entries.slice(0, count);
}

/** The most valuable finds, best first. */
export function bestFinds(log, count) {
  return log.entries.filter((e) => e.kind !== 'event').sort((a, b) => b.value - a.value).slice(0, count);
}
