import { expect, test } from 'vitest';
import { placeAt, positionOf } from '../../src/lib/place';

const marks = [0, 650, 1400, 1400, 2000];

test('a place is counted along the marks', () => {
  expect([0, 65, 650, 1025, 1700].map((y) => placeAt(marks, y))).toEqual([0, 0.1, 1, 1.5, 3.5]);
});

test('just short of a mark counts as on it, because browsers round', () => {
  expect(placeAt(marks, 649.4)).toBe(1);
  expect(placeAt(marks, 648)).toBeCloseTo(0.997, 3);
});

test('past either end holds the end', () => {
  expect([placeAt(marks, -40), placeAt(marks, 5000)]).toEqual([0, 4]);
  expect([positionOf(marks, 0), positionOf(marks, 4)]).toEqual([0, 2000]);
});

test('when the marks stay, so does the place', () => {
  for (let y = 0; y <= 2000; y += 7) expect(Math.abs(positionOf(marks, placeAt(marks, y)) - y), `${y}`).toBeLessThan(1);
});

test('when the marks move, the place moves with them', () => {
  const others = [0, 360, 900, 1100, 1300];
  expect(positionOf(others, placeAt(marks, 1025))).toBe(630);
  expect(positionOf(others, placeAt(marks, 1400))).toBe(1100);
});
