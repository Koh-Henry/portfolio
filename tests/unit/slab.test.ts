import { expect, test } from 'vitest';
import { slabSize, turn } from '../../src/lib/slab';

test('rests on each project', () => {
  expect([0, 1, 2, 3].map((i) => turn(i / 3, 4))).toEqual([0, 1, 2, 3].map((index) => ({ index, degrees: 0 })));
  expect(turn(0.25 / 3, 4)).toEqual({ index: 0, degrees: 0 }); // the first quarter of the way is still at rest
});

test('changes project exactly edge-on', () => {
  const before = turn(0.4999 / 3, 4), after = turn(0.5001 / 3, 4);
  expect([before.index, after.index]).toEqual([0, 1]);
  expect(before.degrees).toBeCloseTo(90, 0);
  expect(after.degrees).toBeCloseTo(-90, 0);
});

test('scrolling past either end holds the end', () =>
  expect([turn(-1, 4), turn(2, 4), turn(0, 1)]).toEqual([{ index: 0, degrees: 0 }, { index: 3, degrees: 0 }, { index: 0, degrees: 0 }]));

test('rests on each project, however many there are', () => {
  for (let count = 1; count <= 12; count++)
    for (let index = 0; index < count; index++) expect(turn(index / Math.max(1, count - 1), count), `${index} of ${count}`).toEqual({ index, degrees: 0 });
});

test('turns one way only, and in step with the scroll', () => {
  const steps = Array.from({ length: 3001 }, (_, i) => turn(i / 3000, 4)).map(({ index, degrees }) => index * 180 + degrees);
  steps.slice(1).forEach((now, i) => {
    expect(now).toBeGreaterThanOrEqual(steps[i]!);
    // No leap anywhere: a thousandth of a project's scrolling never turns it a whole degree
    expect(now - steps[i]!).toBeLessThan(1);
  });
});

test.each([[1366, 650], [1920, 1080], [1024, 640], [360, 740], [320, 568], [740, 360]])('fits between the words at %i × %i', (width, height) => {
  const captionTop = height < 520 ? height : height - 130, s = slabSize({ nameBottom: height * 0.3, captionTop, width, height });
  expect(s.width / 1.633).toBeLessThanOrEqual(s.bottom - s.top);
  expect(s.top).toBeGreaterThan(height * 0.3);
  expect(s.width).toBeGreaterThan(100);
});
