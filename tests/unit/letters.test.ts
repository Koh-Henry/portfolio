import { expect, test } from 'vitest';
import { brushLetters, carryLetter, reach, releaseLetters, scatter, step, tapLetter, throwLetter, type Letter } from '../../src/lib/letters';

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
 * What the approved mockup's own code gives for the same throws, tap, round and random numbers: x, y, angle and squash
 * for each letter. The port differs on purpose in two places, and this path meets neither: a hit in a corner, and a
 * push from a letter that has stopped flying.
 */
const inMockup = {
  colliding: [
    [252.014, 406.493, 0.128, 0.138], [530.267, 315.696, 0.174, 0.043], [791.473, 367.046, 0.668, 0.05],
    [992.957, 226.876, 0.33, 0.072], [1245.655, 323.917, 0.936, 0.087],
  ],
  comingHome: [
    [154.502, 294.349, 0.001, 0], [367.993, 293.094, -0.027, 0], [612.027, 298.157, -0.08, 0],
    [877.719, 309.414, -0.055, 0], [1122.707, 299.674, 0.03, 0],
  ],
  scattering: [
    [-153.305, 256.445, -0.435, 0], [0.587, 191.024, -0.209, 0], [289.309, 172.441, -0.87, 0],
    [495.673, 365.134, -0.409, 0], [744.032, 260.145, 0.476, 0],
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

  throwLetter(l[2]!, 2_100, 900);
  throwLetter(l[0]!, 1_500, -1_200);
  tapLetter(l[3]!, 850, 330, random);
  frames(20);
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

test('a carried letter follows the hand, but not over the bar, the words or the edges', () => {
  const x = henry()[1]!;
  carryLetter(x, { x: 700, y: 310, vx: 0, vy: 0 }, bounds, 1 / 60);
  expect(x).toMatchObject({ x: 700, y: 310, angle: 0 });
  for (const [toX, toY] of [[-500, -500], [5_000, 5_000]] as const) {
    carryLetter(x, { x: toX, y: toY, vx: 0, vy: 0 }, bounds, 1 / 60);
    expect(x.y - reach(x)).toBeGreaterThanOrEqual(bounds.top - 0.01);
    expect(x.y + reach(x)).toBeLessThanOrEqual(bounds.bottom + 0.01);
    const before = { ...x };
    throwLetter(x, 0, 0);
    step([x], bounds, 1 / 60, false, seeded());
    expect(Math.hypot(x.x - before.x, x.y - before.y)).toBeLessThan(1); // no jump when it's let go
  }
});

test('a carried letter leans with its speed, at any frame rate', () => {
  const [slow, quick] = [henry()[1]!, henry()[1]!];
  const hand = { x: 700, y: 310, vx: 2_000, vy: 0 };
  for (let i = 0; i < 6; i++) carryLetter(slow, hand, bounds, 1 / 60);
  for (let i = 0; i < 12; i++) carryLetter(quick, hand, bounds, 1 / 120);
  expect(slow.angle).toBeCloseTo(0.24);
  expect(quick.angle).toBeCloseTo(slow.angle, 6);
  expect(slow).toMatchObject({ vx: 2_000, vy: 0 }); // what it passes on to the letters it meets
});

test('a letter squashed in the hand gets its shape back there', () => {
  const l = henry(); l[1]!.held = true;
  const hand = { x: l[2]!.x - 60, y: 299, vx: 2_500, vy: 0 };
  carryLetter(l[1]!, hand, bounds, 1 / 60);
  step(l, bounds, 1 / 60, false, seeded());
  expect(l[1]!.squash).toBeGreaterThan(0.1);
  l[2]!.x += 400;
  for (let i = 0; i < 60; i++) carryLetter(l[1]!, { ...hand, vx: 0 }, bounds, 1 / 60);
  expect(l[1]!.squash).toBeLessThan(0.001);
});

test('only a fast cursor nudges letters, and only the one it crosses', () => {
  const l = henry();
  expect(brushLetters(l, { x: 390, y: 300, vx: 1_400, vy: 0 })).toBe(false);
  expect(brushLetters(l, { x: 390, y: 60, vx: 4_000, vy: 0 })).toBe(false);
  expect(l).toEqual(henry());
  expect(brushLetters(l, { x: 390, y: 300, vx: 9_000, vy: -2_000 })).toBe(true);
  expect(l[1]).toMatchObject({ vx: 190, vy: -100, spin: 1, free: 1 });
  expect([l[0], ...l.slice(2)]).toEqual(henry().filter((_, i) => i !== 1));
});

test('released letters stop flying and go straight home', () => {
  const l = henry(); scatter(l, 1293, 383, seeded()); run(l, 15, undefined, true);
  l[0]!.held = true;
  releaseLetters(l);
  for (const x of l) expect(x).toMatchObject({ vx: 0, vy: 0, spin: 0, free: 0, held: false });
  run(l, 3);
  expectHome(l);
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

test("a letter held against a wall can't push another one through it", () => {
  for (const wall of ['left', 'right'] as const) {
    const l = henry();
    // The narrower one is nearer the wall, so it's pushed that way
    const [held, other] = [l[3]!, l[1]!];
    const inside = (letter: Letter) => Math.min(letter.width * 0.47, letter.height * 0.5);
    held.held = true;
    held.x = wall === 'left' ? inside(held) : bounds.width - inside(held);
    other.x = wall === 'left' ? inside(other) : bounds.width - inside(other);
    other.free = 1;
    for (let frame = 0; frame < 30; frame++) {
      step(l, bounds, 1 / 60, false, seeded(frame));
      for (const letter of l) {
        expect(letter.x).toBeGreaterThanOrEqual(inside(letter) - 0.01);
        expect(letter.x).toBeLessThanOrEqual(bounds.width - inside(letter) + 0.01);
      }
    }
  }
});

/** Where the page puts the letters: x and width of each, then y, height and the dot */
const wide = [
  { size: [1366, 768], letters: [[166, 244], [386, 197], [626, 283], [885, 236], [1128, 251]], y: 353, height: 234, dot: [1291, 439] },
  { size: [1920, 1080], letters: [[219, 349], [535, 283], [879, 405], [1250, 338], [1598, 359]], y: 497, height: 336, dot: [1831, 620] },
  { size: [2560, 1300], letters: [[283, 477], [714, 386], [1183, 553], [1690, 461], [2166, 490]], y: 598, height: 458, dot: [2470, 781] },
  { size: [3440, 1300], letters: [[371, 653], [962, 528], [1605, 757], [2299, 631], [2950, 671]], y: 598, height: 627, dot: [3349, 866] },
];
test.each(wide)('a round clears the screen within two seconds at $size', ({ size, letters, y, height, dot }) => {
  const [width, tall] = size as [number, number];
  let lingering = 0;
  for (let seed = 0; seed < 300; seed++) {
    const random = seeded(seed);
    const l = letters.map(([x, w]) => ({ ...henry()[0]!, x: x!, homeX: x!, y, homeY: y, width: w!, height }));
    scatter(l, dot[0]!, dot[1]!, random, width);
    for (let frame = 0; frame < 120; frame++) step(l, { width, top: 55, bottom: tall - 100 }, 1 / 60, true, random);
    const across = (x: Letter) => (Math.abs(Math.cos(x.angle)) * x.width + Math.abs(Math.sin(x.angle)) * x.height) / 2;
    if (l.some((x) => x.x + across(x) > 0 && x.x - across(x) < width && x.y + reach(x) > 0 && x.y - reach(x) < tall)) lingering++;
  }
  expect(lingering, 'rounds with a letter still on screen, of 300').toBe(0);
});

test('letters thrown one after another never jam', () => {
  // On a sideways phone there's little room to pass, so letters that changed places block each other's way home
  const short = { width: 740, top: 39, bottom: 290 };
  const homes = [[128, 88], [98, 201], [154, 327], [126, 467], [133, 597]] as const;
  for (let seed = 0; seed < 150; seed++) {
    const r = seeded(seed);
    const l = henry().map((x, i) => ({ ...x, x: homes[i]![1], homeX: homes[i]![1], width: homes[i]![0], y: 158, homeY: 158, height: 165 }));
    for (let i = 0; i < 8; i++) {
      throwLetter(l[Math.floor(r() * 5)]!, (r() - 0.5) * 6_400, (r() - 0.5) * 6_400);
      for (let frame = 0; frame < 15; frame++) step(l, short, 1 / 60, false, r);
    }
    let frames = 0;
    while (step(l, short, 1 / 60, false, r) && frames < 900) frames++;
    expect(frames, `seconds x 60 to settle, seed ${seed}`).toBeLessThan(600);
    expectHome(l);
  }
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
