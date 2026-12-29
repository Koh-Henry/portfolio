import { expect, test } from 'vitest';
import { nameWidth } from '../../src/lib/name-width';

// Measured in a browser: each name in Anybody at its heaviest, in the narrowest cut and the widest, with the stylesheet's letter spacing
test.each([
  ['PrecisionArena', [5.062, 13.686]],
  ['Login System', [4.187, 11.537]],
  ['WinTrade', [3.061, 8.21]],
  ['Quercus Course Tracker', [7.907, 21.758]],
])('%s', (name, [narrow, wide]) => {
  expect(Math.abs(+nameWidth(name, 1) / narrow! - 1)).toBeLessThan(0.01);
  expect(Math.abs(+nameWidth(name, 2) / wide! - 1)).toBeLessThan(0.01);
});

test('letters move closer to a T beside them', () => {
  const apart = (name: string, cut: 1 | 2) => [...name].reduce((sum, letter) => sum + +nameWidth(letter, cut), 0);
  expect(apart('nTr', 1) - +nameWidth('nTr', 1)).toBeCloseTo(0.026, 2);
  expect(apart('nTr', 2) - +nameWidth('nTr', 2)).toBeCloseTo(0.25, 2);
  expect(apart('nEr', 2)).toBeCloseTo(+nameWidth('nEr', 2), 2);
});

test('a letter with no width of its own takes the usual one', () => {
  expect(nameWidth('é', 1)).toBe('0.387');
  expect(nameWidth('é', 2)).toBe('1.078');
});
