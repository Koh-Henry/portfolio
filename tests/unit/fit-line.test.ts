import { expect, test } from 'vitest';
import { fitLine } from '../../src/lib/fit-line';

const widthAt = (s: number) => 4 * s;

test('stretches a short name to fill the room', () =>
  expect(fitLine({ widthAt, room: 800, ideal: 150, max: 200, min: 50 }).stretch).toBeCloseTo(133.3, 0));

test('shrinks a long name that is already at its narrowest', () =>
  expect(fitLine({ widthAt, room: 100, ideal: 150, max: 200, min: 50 })).toEqual({ stretch: 50, size: 50 }));

test('grows once the letters are at their widest, but not past the limit', () =>
  expect(fitLine({ widthAt, room: 9_000, ideal: 150, max: 200, min: 50 })).toEqual({ stretch: 150, size: 200 }));

test('leaves room for the dot', () => {
  const tail = (size: number) => size * 0.2, { stretch, size } = fitLine({ widthAt, room: 800, ideal: 150, max: 200, min: 50, tail });
  expect((widthAt(stretch) * size) / 100 + tail(size)).toBeLessThanOrEqual(800);
});

test('never squeezes past the narrowest stretch', () => {
  for (const room of [0, 10, 100, 299, 300, 301])
    expect(fitLine({ widthAt, room, ideal: 150, max: 200, min: 100 }).stretch).toBeGreaterThanOrEqual(100);
});

test('fills the room beside a dot that has a smallest size, whether shrinking or growing', () => {
  const tail = (size: number) => 2 * Math.max(26, Math.min(size * 0.095, 46)) + size * 0.02;
  for (const room of [120, 260, 900, 1_100]) {
    const { stretch, size } = fitLine({ widthAt, room, ideal: 150, max: 300, min: 50, tail });
    const used = (widthAt(stretch) * size) / 100 + tail(size);
    expect(used).toBeLessThanOrEqual(room + 0.001);
    expect(used).toBeGreaterThan(room * 0.999);
  }
});
