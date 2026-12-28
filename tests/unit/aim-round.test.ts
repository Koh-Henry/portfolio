import { expect, test } from 'vitest';
import {
  accuracy, canRestart, hit, miss, secondsPerHit, start, tick, timeLeft, type Over,
} from '../../src/lib/aim-round';

const at = (n: number) => () => n;
const round = () => start(1_000, at(0.5));

test('a hit scores and brings the next target at once', () =>
  expect(hit(round(), 1_400, at(0.1))).toMatchObject({ hits: 1, hitMs: 400, spawnedAt: 1_400, target: { x: 0.1, y: 0.1 } }));

test('a miss counts and leaves the target alone', () =>
  expect(miss(round(), 1_400)).toMatchObject({ misses: 1, hits: 0, spawnedAt: 1_000, target: { x: 0.5, y: 0.5 } }));

test('a target lasts two seconds, and losing it is not a miss', () => {
  expect(tick(round(), 2_999, at(0.9))).toEqual(round());
  expect(tick(round(), 3_000, at(0.9))).toMatchObject({ spawnedAt: 3_000, target: { x: 0.9, y: 0.9 }, hits: 0, misses: 0 });
});

test('the round ends at 15 seconds, and later shots do not count', () => {
  expect(tick(round(), 15_999, at(0)).phase).toBe('playing');
  expect(tick(round(), 16_000, at(0))).toEqual({ phase: 'over', endedAt: 16_000, hits: 0, misses: 0, hitMs: 0 });
  expect(hit(round(), 16_000, at(0))).toMatchObject({ phase: 'over', hits: 0 });
  expect(miss(round(), 16_000)).toMatchObject({ phase: 'over', misses: 0 });
});

test('a computer that slept ends the round cleanly', () => {
  expect(timeLeft(round(), 3_600_000)).toBe(0);
  expect(tick(round(), 3_600_000, at(0)).phase).toBe('over');
});

test('the time left runs from 1 down to 0', () => {
  expect([1_000, 8_500, 16_000].map((now) => timeLeft(round(), now))).toEqual([1, 0.5, 0]);
  expect(timeLeft(round(), 900)).toBe(1);
});

test('shots outside a round change nothing', () => {
  const ready = { phase: 'ready' } as const;
  expect([hit(ready, 5, at(0)), miss(ready, 5)]).toEqual([ready, ready]);
  const over = tick(round(), 16_000, at(0));
  expect([hit(over, 17_000, at(0)), miss(over, 17_000), tick(over, 17_000, at(0))]).toEqual([over, over, over]);
});

test('a late shot cannot restart the round', () => {
  const over = tick(round(), 16_000, at(0)) as Over;
  expect([canRestart(over, 16_499), canRestart(over, 16_500)]).toEqual([false, true]);
});

test('works out accuracy and speed', () => {
  expect([accuracy({ hits: 3, misses: 1, hitMs: 1_200 }), secondsPerHit({ hits: 3, misses: 1, hitMs: 1_200 })]).toEqual([75, 0.4]);
  expect([accuracy({ hits: 0, misses: 2, hitMs: 0 }), secondsPerHit({ hits: 0, misses: 2, hitMs: 0 })]).toEqual([0, null]);
  expect(accuracy({ hits: 0, misses: 0, hitMs: 0 })).toBeNull();
});
