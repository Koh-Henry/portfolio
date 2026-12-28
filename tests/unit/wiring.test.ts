import { expect, test } from 'vitest';
import type { Diagram } from '../../src/lib/schema';
import { wiring } from '../../src/lib/wiring';

/** rows is how many parts each layer has. Each step is [layer, part], counted from 0. */
function shape(rows: number[], steps: [number, number][]): Diagram {
  const id = (row: number, column: number) => `${row}.${column}`;
  return {
    intro: ['Follow one example.'], follow: 'Follow one example', example: 'One example', start: id(0, 0),
    layers: rows.map((count, row) => ({
      name: `Layer ${row}`,
      parts: Array.from({ length: count }, (_, column) => ({ id: id(row, column), label: `Part ${id(row, column)}`, text: 'About it.' })),
    })),
    steps: steps.map(([row, column]) => ({ part: id(row, column), title: 'A step', text: 'About it.' })),
  };
}

const precisionArena = shape([2, 2, 3, 1, 2], [[0, 0], [1, 1], [2, 1], [4, 0], [2, 2], [3, 0]]);
const loginSystem = shape([2, 2, 2, 2, 3], [[0, 1], [3, 1], [4, 0], [4, 1], [2, 1]]);
const winTrade = shape([2, 2, 2, 2, 2], [[0, 0], [1, 1], [2, 0], [3, 1], [4, 0], [0, 1]]);
const quercus = shape([3, 3, 4, 3, 3], [[0, 0], [1, 0], [2, 0], [3, 2], [1, 1], [0, 1]]);
const shapes: [string, Diagram][] = [
  ['PrecisionArena', precisionArena],
  ['Login System', loginSystem],
  ['WinTrade', winTrade],
  ['Quercus Course Tracker', quercus],
];

type Point = { x: number; y: number };

/** The straight lines between the corners, one list for each trip from a part to the next */
function trips(path: string): [Point, Point][][] {
  return path.split('M').filter(Boolean).map((trip) => {
    // A corner is drawn as a curve around one point, Q, which is where its two lines would meet
    const corners = [...trip.matchAll(/(^|[LQ])(-?[\d.]+) (-?[\d.]+)/g)]
      .filter(([, command], index, all) => command !== 'L' || index === all.length - 1)
      .map(([, , x, y]) => ({ x: Number(x), y: Number(y) }));
    return corners.slice(1).map((to, index) => [corners[index]!, to]);
  });
}
const rowsOf = (boxes: ReturnType<typeof wiring>['boxes']) => {
  const tops = [...new Set(boxes.map((box) => box.y))].sort((a, b) => a - b);
  return tops.map((top) => ({ top, bottom: top + boxes.find((box) => box.y === top)!.height }));
};

test.each(shapes)('%s: every box fits and none overlap', (_, d) => {
  const { boxes } = wiring(d);
  expect(boxes.map((box) => box.id)).toEqual(d.layers.flatMap((layer) => layer.parts.map((part) => part.id)));
  for (const box of boxes) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1600);
    expect(box.y + box.height).toBeLessThanOrEqual(980);
  }
  for (const [index, a] of boxes.entries())
    for (const b of boxes.slice(index + 1)) {
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${a.id} and ${b.id}`).toBe(true);
    }
});

test.each(shapes)('%s: the path never runs through a label', (_, d) => {
  const { boxes, path, badges } = wiring(d);
  const rows = rowsOf(boxes);
  const [left, right] = [Math.min(...boxes.map((box) => box.x)), Math.max(...boxes.map((box) => box.x + box.width))];
  const inGap = (y: number) => rows.slice(1).some((row, index) => y > rows[index]!.bottom && y < row.top);
  const lines = trips(path).flat();
  expect(lines.length).toBeGreaterThan(d.steps.length);

  for (const [from, to] of lines) {
    if (from.y === to.y) expect(inGap(from.y), `across at ${from.y}`).toBe(true);
    else {
      expect(from.x).toBe(to.x);
      const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
      const inMargin = from.x < left || from.x > right;
      // Otherwise it's a short way in or out of a number, and labels start to the right of those
      const touched = boxes.filter((box) => from.x > box.x && from.x < box.x + box.width && top < box.y + box.height && bottom > box.y);
      const hasNumber = (box: (typeof boxes)[number]) =>
        badges.some(({ x, y }) => Math.abs(x - from.x) <= 12 && y > box.y && y < box.y + box.height);
      expect(inMargin || touched.every(hasNumber), `down at ${from.x}, from ${top} to ${bottom}`).toBe(true);
    }
  }
});

test.each(shapes)('%s: no two lines run on top of each other', (_, d) => {
  const all = trips(wiring(d).path);
  const overlap = (a: number, b: number, c: number, e: number) =>
    Math.min(Math.max(a, b), Math.max(c, e)) - Math.max(Math.min(a, b), Math.min(c, e));
  for (const [index, trip] of all.entries())
    for (const [a, b] of trip)
      for (const [c, e] of all.slice(index + 1).flat()) {
        if (a.y === b.y && c.y === e.y && Math.abs(a.y - c.y) < 8) expect(overlap(a.x, b.x, c.x, e.x), `across at ${a.y}`).toBeLessThanOrEqual(0);
        if (a.x === b.x && c.x === e.x && Math.abs(a.x - c.x) < 8) expect(overlap(a.y, b.y, c.y, e.y), `down at ${a.x}`).toBeLessThanOrEqual(0);
      }
});

test('the numbers follow the steps', () =>
  expect(wiring(precisionArena).badges.map((b) => b.n)).toEqual([1, 2, 3, 4, 5, 6]));

test('a number sits inside its part', () => {
  const { boxes, badges } = wiring(quercus);
  for (const [index, { part }] of quercus.steps.entries()) {
    const box = boxes.find(({ id }) => id === part)!;
    expect(badges[index]!.x).toBeGreaterThan(box.x);
    expect(badges[index]!.x).toBeLessThan(box.x + box.width / 2);
    expect(badges[index]!.y).toBe(box.y + box.height / 2);
  }
});

test('a part visited twice shows its last number', () =>
  expect(wiring(shape([2, 1], [[0, 0], [1, 0], [0, 0], [0, 1]])).badges.map((b) => b.n)).toEqual([2, 3, 4]));

test('one step, and two steps on one part, need no line', () => {
  expect(wiring(shape([1], [[0, 0]]))).toMatchObject({ path: '', badges: [{ n: 1 }] });
  expect(wiring(shape([1, 1], [[0, 0], [0, 0]]))).toMatchObject({ path: '', badges: [{ n: 2 }] });
});
