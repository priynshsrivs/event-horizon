export const FLARE_DURATION_MS = 5000;
export const FLARE_COOLDOWN_MS = 6500;

export function flareEnvelope(ageMs) {
  if (ageMs <= 0 || ageMs >= FLARE_DURATION_MS) return 0;
  const attack = Math.min(1, ageMs / 600);
  const release = 1 - ageMs / FLARE_DURATION_MS;
  return attack * attack * (3 - 2 * attack) * release * release;
}

// Simulation years may advance in milliseconds. Keep presentation effects on
// wall-clock time so flares cannot continually replace visible ones.
export function appendVisualEffect(effects, effect) {
  if (effect.type === 'solarFlare') {
    const previous = effects.findLast(
      (item) => item.type === 'solarFlare' && item.bodyId === effect.bodyId,
    );
    if (previous && effect.at - previous.at < FLARE_COOLDOWN_MS) return effects;
  }
  return [...effects.slice(-15), effect];
}

// Supernova: the surface breaks up, the shock reaches it ("breakout"), then the
// cloud expands and fades. The camera holds a wide view until the hold ends.
export const SUPERNOVA_BREAKOUT_MS = 1100;
export const SUPERNOVA_HOLD_MS = 11000;
export const SUPERNOVA_DURATION_MS = 14000;
const DEFAULT_EFFECT_MS = 7500;

export const effectLifetime = (type) =>
  type === 'supernova' ? SUPERNOVA_DURATION_MS : DEFAULT_EFFECT_MS;

// One rise and one decay, never a strobe.
export function supernovaFlash(ageMs) {
  const since = ageMs - SUPERNOVA_BREAKOUT_MS;
  if (since <= -250 || ageMs >= SUPERNOVA_DURATION_MS) return 0;
  if (since < 0) return (1 + since / 250) ** 3;
  return 0.8 * Math.exp(-since / 420) + 0.2 * Math.exp(-since / 2400);
}

// Cloud radius in star radii. Blast waves slow as they sweep up gas (r ~ t^0.4).
export function supernovaRadius(ageMs) {
  const since = Math.max(0, ageMs - SUPERNOVA_BREAKOUT_MS);
  return 0.9 + 3.7 * (since / (SUPERNOVA_DURATION_MS - SUPERNOVA_BREAKOUT_MS)) ** 0.45;
}
