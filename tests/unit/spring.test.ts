import { expect, test } from 'vitest';
import { resting, spring } from '../../src/lib/spring';

test('settles on its goal, and a dropped frame does no harm', () => {
  let s = { value: 0, velocity: 0 };
  s = spring(s, 100, 190, 21, 0); expect(s.value).toBe(0);
  s = spring(s, 100, 190, 21, 5); expect(Number.isFinite(s.value)).toBe(true);   // a 5 s gap counts as 32 ms
  for (let i = 0; i < 240; i++) s = spring(s, 100, 190, 21, 1 / 120);
  expect(resting(s, 100, 0.2)).toBe(true);
});

test('a long gap moves it no further than 32 ms would, and a clock that runs back not at all', () => {
  const start = { value: 0, velocity: 40 };
  expect(spring(start, 100, 190, 21, 5)).toEqual(spring(start, 100, 190, 21, 0.032));
  expect(spring(start, 100, 190, 21, -1)).toEqual(start);
});

test('passing over the goal at speed is not resting', () => {
  expect(resting({ value: 100, velocity: 500 }, 100, 0.2)).toBe(false);
  expect(resting({ value: 101, velocity: 0 }, 100, 0.2)).toBe(false);
});
