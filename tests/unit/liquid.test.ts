import { expect, test } from 'vitest';
import { close, COLS, createLiquid, flow, hole, open, pour, ROWS, type Liquid } from '../../src/lib/liquid';

/** When each liquid is, in ms, so the edge's waves carry on from one run to the next */
const clocks = new WeakMap<Liquid, number>();

/** Lets it flow for a while, and returns what the last frame said */
function run(l: Liquid, seconds: number, perSecond = 60) {
  let now = clocks.get(l) ?? 0;
  let last: ReturnType<typeof flow> = 'moving';
  for (let frame = 0; frame < Math.round(seconds * perSecond); frame++) last = flow(l, 1 / perSecond, (now += 1000 / perSecond));
  clocks.set(l, now);
  return last;
}
const frames = (count: number) => count / 60;

test('opens even if the first frame takes no time', () => {
  const l = createLiquid(); open(l);
  expect(flow(l, 0, 0)).toBe('moving'); expect(flow(l, -0.004, 1)).toBe('moving');
  expect(run(l, 1)).toBe('open');
  expect(hole(l, 0, 0)).toBe(1); expect(hole(l, COLS - 1, ROWS - 1)).toBe(1);
});

test('opens from a corner to the opposite corner', () => { const l = createLiquid(); open(l, [0, 0]); run(l, 1); expect(hole(l, COLS - 1, ROWS - 1)).toBe(1); });

test('a pass of the cursor closes over in about a second', () => {
  const l = createLiquid(); pour(l, 120, 70, 21);
  expect(hole(l, 120, 70)).toBe(1); run(l, 1.5); expect(hole(l, 120, 70)).toBe(0);
});

test('closes and goes dry', () => { const l = createLiquid(); open(l); run(l, 1); close(l); expect(run(l, 3)).toBe('dry'); });

test("a pass of the cursor heals by the mockup's own numbers", () => {
  // What the approved mockup's code gives for the same two pours, at once, after 12 frames and after 30
  const places = [[120, 70], [130, 75], [140, 95], [100, 70], [165, 80]] as const;
  const inMockup = [
    [1, 0.6725, 0.4895, 0.2809, 0.1375],
    [0.72, 0.5478, 0.3596, 0.2096, 0.1047],
    [0.4405, 0.36, 0.2263, 0.1348, 0.0693],
  ];
  const l = createLiquid();
  pour(l, 120, 70, 21);
  pour(l, 140, 80, 21);
  const now = () => places.map(([x, y]) => l.field[y * COLS + x]!);
  const seen = [now()];
  for (const wait of [12, 18]) {
    run(l, frames(wait));
    seen.push(now());
  }
  seen.forEach((values, index) => values.forEach((value, place) => expect(value, `${index}, ${places[place]}`).toBeCloseTo(inMockup[index]![place]!, 3)));
});

/** How far the hole reaches from the bottom center, in cells, in five directions */
const reach = (l: Liquid) =>
  [-2.8, -2.2, -1.57, -0.9, -0.3].map((angle) => {
    const [x, y] = [COLS * 0.5, ROWS * 0.95];
    let cells = 0;
    while (hole(l, Math.round(x + Math.cos(angle) * cells), Math.round(y + Math.sin(angle) * cells)) >= 0.5) cells += 0.25;
    return cells;
  });

test("floods as far and as fast as the mockup's", () => {
  const l = createLiquid(); open(l);
  const inMockup = { 4: [14.5, 15.25, 14.25, 15.5, 14.25], 6: [30.25, 32.5, 29.25, 32.25, 31], 10: [75.25, 80.75, 76.25, 81.25, 78.5], 13: [118.5, 124, 120.25, 126.5, 124.25] };
  let last = 0;
  for (const [frame, cells] of Object.entries(inMockup)) {
    run(l, frames(Number(frame) - last));
    last = Number(frame);
    reach(l).forEach((now, ray) => expect(Math.abs(now - cells[ray]!), `frame ${frame}, ray ${ray}: ${now}`).toBeLessThan(1.5));
  }
});

test("the flood's edge is soft, so it looks smooth when it's drawn many times larger", () => {
  // The mockup's edge goes from 0 to 1 between two cells, and shows as steps
  const l = createLiquid(); open(l);
  for (let frame = 1; frame <= 18; frame++) {
    run(l, frames(1));
    for (let y = 0; y < ROWS; y += 7)
      for (let x = 1; x < COLS; x++) expect(Math.abs(hole(l, x, y) - hole(l, x - 1, y)), `frame ${frame} at ${x}, ${y}`).toBeLessThan(0.75);
  }
});

test('moves as fast on every screen, from 30 frames a second to 240', () => {
  const at = (perSecond: number) => {
    const poured = createLiquid(); pour(poured, 120, 70, 21); run(poured, 0.4, perSecond);
    const opened = createLiquid(); open(opened); run(opened, 0.2, perSecond);
    return { poured, opened };
  };
  const usual = at(60);
  for (const perSecond of [30, 120, 240]) {
    const { poured, opened } = at(perSecond);
    for (const [x, y] of [[120, 70], [130, 80], [140, 70]] as const)
      expect(Math.abs(poured.field[y * COLS + x]! - usual.poured.field[y * COLS + x]!), `${perSecond} a second`).toBeLessThan(0.01);
    reach(opened).forEach((cells, ray) => expect(Math.abs(cells - reach(usual.opened)[ray]!), `${perSecond} a second`).toBeLessThan(3));
  }
});

test('stays calm when frames come late or all at once', () => {
  const l = createLiquid();
  pour(l, 120, 70, 21);
  let now = 0;
  for (const wait of [16, 25, 21, 19, 50, 23, 4_000, 1, 24, 22]) {
    flow(l, wait / 1000, (now += wait));
    for (const value of l.field) expect(value >= 0 && value <= 1).toBe(true);
    // The middle of a pour is always its deepest place, unless the numbers have started to swing
    expect(l.field[70 * COLS + 120]!).toBeGreaterThanOrEqual(l.field[70 * COLS + 121]!);
  }
  // A long pause counts as one short frame, so it doesn't close at once
  expect(hole(l, 120, 70)).toBeGreaterThan(0);
});

test('a second thought never makes it jump', () => {
  // Opens from the left, lets go, and opens from the right while it's still closing
  const l = createLiquid();
  open(l, [30, 70]); run(l, 0.25);
  const wide = hole(l, 90, 70);
  expect(wide).toBe(1);
  close(l); run(l, 0.05);
  open(l, [210, 70]); run(l, frames(1));
  expect(hole(l, 90, 70)).toBe(1);
  expect(hole(l, 195, 70)).toBe(0);
  expect(run(l, 1)).toBe('open');

  // From the same place it carries on from where it had got to
  const same = createLiquid();
  open(same); run(same, 0.15); close(same); run(same, frames(2)); open(same);
  expect(same.flood).toBeGreaterThan(0.1);
});

test('closes from halfway open as well', () => {
  const l = createLiquid(); open(l); run(l, 0.2); close(l);
  expect(run(l, 1)).toBe('dry');
  expect(l.field.every((value) => value === 0)).toBe(true);
});

test("a pour at the edge or past it stays inside", () => {
  const l = createLiquid();
  for (const [x, y] of [[0, 0], [COLS, ROWS], [-8, 70], [COLS + 8, 70]] as const) pour(l, x, y, 21);
  expect(hole(l, 0, 0)).toBe(1);
  expect(hole(l, COLS - 1, ROWS - 1)).toBe(1);
  expect(hole(l, 120, 70)).toBe(0);
  // Not from one row's end into the next one's start
  expect(l.field[71 * COLS]).toBeLessThanOrEqual(l.field[70 * COLS]!);
});

test('a pour into a liquid at rest is all there is to it', () => {
  const l = createLiquid();
  expect(flow(l, 1 / 60, 0)).toBe('dry');
  pour(l, 120, 70, 21);
  expect(flow(l, 1 / 60, 16)).toBe('moving');
});
