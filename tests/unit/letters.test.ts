import { expect, test } from 'vitest';
import { reach, scatter, step, tapLetter, throwLetter, type Letter } from '../../src/lib/letters';

/** Five letters at home, as the mockup lays them out at 1366 × 650 */
const henry = (): Letter[] =>
  [[245, 165], [199, 387], [283, 628], [236, 888], [251, 1131]].map(([width, homeX]) => ({
    x: homeX!, y: 299, vx: 0, vy: 0, angle: 0, spin: 0, homeX: homeX!, homeY: 299, width: width!, height: 228,
    free: 0, squash: 0, squashAngle: 0, held: false,
  }));
const bounds = { width: 1366, top: 55, bottom: 553 };

/** The same numbers from 0 up to 1 every run (mulberry32) */
const seeded = (seed = 1) => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function run(letters: Letter[], seconds: number, after?: () => void, playing = false, within = bounds) {
  const random = seeded(7);
  for (let i = 0; i < seconds * 120; i++) {
    step(letters, within, 1 / 120, playing, random);
    after?.();
  }
}

const expectHome = (letters: Letter[]) => {
  for (const x of letters) expect(Math.hypot(x.x - x.homeX, x.y - x.homeY)).toBeLessThan(0.5);
};

test('a thrown letter comes home and everything stops', () => {
  const l = henry(); throwLetter(l[1]!, 2_400, 1_800);
  run(l, 8);
  expectHome(l);
  expect(step(l, bounds, 1 / 120, false, seeded())).toBe(false);
});

/**
 * What the approved mockup's own code gives for the same throw, tap, round and random numbers: x, y, angle and squash
 * for each letter. No letter hits a corner here, the one place where this port differs on purpose.
 */
const inMockup = {
  colliding: [
    [158.781, 283.036, -0.078, 0.006], [453.908, 347.069, -0.079, 0.13], [637.312, 249.952, -0.059, 0.13],
    [906.042, 332.065, 0.029, 0.036], [1167.451, 265.349, 1.306, 0.036],
  ],
  comingHome: [
    [165.237, 298.986, -0.001, 0], [387.34, 294.276, 0.037, 0], [625.484, 305.289, 0.009, 0],
    [887.28, 295.262, -0.002, 0], [1126.898, 305.719, -0.137, 0],
  ],
  scattering: [
    [-186.318, 399.151, -0.078, 0], [80.038, 252.974, -0.399, 0], [257.613, 199.977, -0.173, 0],
    [573.395, 155.025, -0.791, 0], [771.455, 318.703, -0.492, 0],
  ],
};

test('letters move as they do in the mockup', () => {
  const l = henry(), random = seeded();
  const frames = (count: number, playing = false) => {
    for (let i = 0; i < count; i++) step(l, bounds, 1 / 60, playing, random);
  };
  const expectAsInMockup = (moment: keyof typeof inMockup) =>
    inMockup[moment].forEach((expected, i) => {
      const { x, y, angle, squash } = l[i]!;
      [x, y, angle, squash].forEach((value, k) =>
        expect(value, `${moment}: ${['x', 'y', 'angle', 'squash'][k]} of ${'HENRY'[i]}`).toBeCloseTo(expected[k]!, 2));
    });

  throwLetter(l[1]!, -1_900, 700);
  throwLetter(l[4]!, 900, -1_300);
  tapLetter(l[2]!, 600, 340, random);
  frames(30);
  expectAsInMockup('colliding');
  frames(60);
  expectAsInMockup('comingHome');
  scatter(l, 1293, 383, random);
  frames(12, true);
  expectAsInMockup('scattering');
});

test('letters at rest are still, and say so straight away', () => {
  const l = henry();
  expect(step(l, bounds, 1 / 60, false, seeded())).toBe(false);
  expect(l).toEqual(henry());
});

test('no throw ever covers the bar or the words', () => {
  for (let seed = 0; seed < 200; seed++) {
    const l = henry(), r = seeded(seed); throwLetter(l[seed % 5]!, (r() - 0.5) * 6_400, (r() - 0.5) * 6_400);
    run(l, 3, () => { for (const x of l) {
      expect(x.y - reach(x)).toBeGreaterThanOrEqual(bounds.top - 0.01);
      expect(x.y + reach(x)).toBeLessThanOrEqual(bounds.bottom + 0.01); } });
  }
});

test('how far a letter reaches depends on its angle and its squash', () => {
  const x = henry()[0]!;
  expect(reach(x)).toBeCloseTo(114);
  x.angle = Math.PI / 2; expect(reach(x)).toBeCloseTo(122.5);
  x.squash = 0.2; expect(reach(x)).toBeCloseTo(147);
});

test('a throw is capped at 3200 px/s in each direction', () => {
  const x = henry()[0]!;
  throwLetter(x, 9_000, -9_000);
  expect(x).toMatchObject({ vx: 3_200, vy: -3_200, spin: 6, free: 1 });
  throwLetter(x, -9_000, 9_000);
  expect(x).toMatchObject({ vx: -3_200, vy: 3_200, spin: -6 });
});

test('a letter squashes where it hits a wall, and springs back into shape', () => {
  const l = henry(); throwLetter(l[4]!, 3_200, 0);
  let [most, direction] = [0, NaN];
  run(l, 8, () => { if (l[4]!.squash > most) [most, direction] = [l[4]!.squash, l[4]!.squashAngle]; });
  expect(direction).toBe(0); // flattened from the side
  expect(most).toBeGreaterThan(0.1);
  expect(most).toBeLessThanOrEqual(0.24);
  expect(l[4]!.squash).toBeLessThan(0.001);
});

test('one letter pushes the next', () => {
  const l = henry(); throwLetter(l[0]!, 3_000, 0); run(l, 0.4);
  expect(l[1]!.x).toBeGreaterThan(l[1]!.homeX + 5);
});

test('a tap knocks a letter away from the finger', () => {
  const l = henry(); tapLetter(l[2]!, l[2]!.homeX - 50, l[2]!.homeY, seeded()); run(l, 0.1);
  expect(l[2]!.x).toBeGreaterThan(l[2]!.homeX + 5);
});

test('a held letter stays in the hand', () => {
  const l = henry(); l[2]!.held = true; l[2]!.x += 200; run(l, 1);
  expect(l[2]!.x).toBe(l[2]!.homeX + 200);
});

test('a held letter shoves others aside without giving way, and keeps the page animating', () => {
  const l = henry(); l[2]!.held = true; l[2]!.x += 100;
  expect(step(l, bounds, 1 / 60, false, seeded())).toBe(true);
  expect(l[2]!.x).toBe(l[2]!.homeX + 100);
  expect(l[3]!.x).toBeGreaterThan(l[3]!.homeX + 5);
});

test.each([
  { window: '1366 × 650', homeY: 299, within: bounds },
  // Too short for the letters, so they're squeezed between the bar and the words
  { window: '1366 × 300', homeY: 138, within: { width: 1366, top: 55, bottom: 240 } },
])('every letter finishes upright at $window', ({ homeY, within }) => {
  let worstLean = 0;
  for (let seed = 0; seed < 300; seed++) {
    const l = henry().map((x) => ({ ...x, y: homeY, homeY })), r = seeded(seed);
    throwLetter(l[seed % 5]!, (r() - 0.5) * 6_400, (r() - 0.5) * 6_400);
    let moving = true;
    for (let i = 0; moving && i < 30 * 120; i++) moving = step(l, within, 1 / 120, false, r);
    expect(moving).toBe(false);
    for (const { angle } of l) worstLean = Math.max(worstLean, Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))));
  }
  expect((worstLean * 180) / Math.PI).toBeLessThanOrEqual(0.2);
});

test('a letter upside down is still moving, and turns upright', () => {
  const l = henry(); l[2]!.angle = Math.PI - 0.001;
  expect(step(l, bounds, 1 / 60, false, seeded())).toBe(true);
  run(l, 20);
  expect(Math.cos(l[2]!.angle)).toBeCloseTo(1, 4);
});

test('a round clears the screen', () => {
  const l = henry(); scatter(l, 1293, 383, seeded()); run(l, 2.5, undefined, true);
  for (const x of l) expect(x.x < -x.width / 2 || x.x > 1366 + x.width / 2 || x.y < -x.height || x.y > 650 + x.height).toBe(true);
});

test('after a round, every letter comes back', () => {
  const l = henry(); scatter(l, 1293, 383, seeded()); run(l, 15, undefined, true);
  run(l, 8);
  expectHome(l);
});

test('a window that shrinks under moving letters brings them inside at once, then home', () => {
  const l = henry(); throwLetter(l[4]!, 3_200, 3_200); run(l, 0.3);
  // The phone is turned: the window is narrower and taller, and the page gives each letter a new home
  const turned = { width: 650, top: 55, bottom: 1_200 };
  l.forEach((x, i) => Object.assign(x, { width: 100, height: 110, homeX: 125 + i * 100, homeY: 560 }));
  run(l, 8, () => { for (const x of l) {
    expect(x.x).toBeGreaterThanOrEqual(0);
    expect(x.x).toBeLessThanOrEqual(turned.width);
    expect(x.y - reach(x)).toBeGreaterThanOrEqual(turned.top - 0.01);
    expect(x.y + reach(x)).toBeLessThanOrEqual(turned.bottom + 0.01); } }, false, turned);
  expectHome(l);
  expect(step(l, turned, 1 / 120, false, seeded())).toBe(false);
});

test('empty and very long frames are harmless', () => {
  const l = henry(); throwLetter(l[1]!, 2_000, 0);
  step(l, bounds, 0, false, seeded()); step(l, bounds, 30, false, seeded());
  expect(l.every((x) => Number.isFinite(x.x) && Number.isFinite(x.angle))).toBe(true);
});

test('a long gap moves letters no further than 32 ms would', () => {
  const [late, prompt] = [henry(), henry()];
  throwLetter(late[1]!, 2_000, 500); throwLetter(prompt[1]!, 2_000, 500);
  step(late, bounds, 30, false, seeded()); step(prompt, bounds, 0.032, false, seeded());
  expect(late).toEqual(prompt);
});
