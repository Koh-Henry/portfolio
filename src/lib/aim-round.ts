export const ROUND_MS = 15_000;
export const TARGET_MS = 2_000;
export const RESTART_GUARD_MS = 500;

/** From 0 up to 1, like Math.random */
export type Random = () => number;
type Score = { hits: number; misses: number; hitMs: number };
export type Ready = { phase: 'ready' };
/** The target's place runs from 0 to 1 across the room the dot has, so the page can change size mid-round */
export type Playing = { phase: 'playing'; startedAt: number; spawnedAt: number; target: { x: number; y: number } } & Score;
export type Over = { phase: 'over'; endedAt: number } & Score;
export type AimState = Ready | Playing | Over;

const newTarget = (now: number, random: Random) => ({ spawnedAt: now, target: { x: random(), y: random() } });

export function start(now: number, random: Random): Playing {
  return { phase: 'playing', startedAt: now, ...newTarget(now, random), hits: 0, misses: 0, hitMs: 0 };
}

/** A round whose time is up becomes its result. Anything else stays as it is. */
function endIfTimeUp(state: AimState, now: number): AimState {
  if (state.phase !== 'playing' || now - state.startedAt < ROUND_MS) return state;
  const { hits, misses, hitMs } = state;
  return { phase: 'over', endedAt: now, hits, misses, hitMs };
}

export function tick(state: AimState, now: number, random: Random): AimState {
  const s = endIfTimeUp(state, now);
  if (s.phase !== 'playing' || now - s.spawnedAt < TARGET_MS) return s;
  return { ...s, ...newTarget(now, random) };
}

export function hit(state: AimState, now: number, random: Random): AimState {
  const s = endIfTimeUp(state, now);
  if (s.phase !== 'playing') return s;
  return { ...s, ...newTarget(now, random), hits: s.hits + 1, hitMs: s.hitMs + now - s.spawnedAt };
}

export function miss(state: AimState, now: number): AimState {
  const s = endIfTimeUp(state, now);
  return s.phase === 'playing' ? { ...s, misses: s.misses + 1 } : s;
}

/** The share of the round still to play, from 1 down to 0 */
export function timeLeft(state: Playing, now: number): number {
  return Math.max(0, Math.min(1, 1 - (now - state.startedAt) / ROUND_MS));
}

/** A shot aimed at the last target mustn't start the next round */
export function canRestart(state: Over, now: number): boolean {
  return now - state.endedAt >= RESTART_GUARD_MS;
}

export function accuracy({ hits, misses }: Score): number | null {
  return hits + misses ? Math.round((100 * hits) / (hits + misses)) : null;
}

export function secondsPerHit({ hits, hitMs }: Score): number | null {
  return hits ? hitMs / hits / 1000 : null;
}
