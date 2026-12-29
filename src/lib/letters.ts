import type { Random } from './aim-round';

/** x and y are the letter's middle. These functions change the letters they're given. */
export type Letter = { x: number; y: number; vx: number; vy: number; angle: number; spin: number;
  homeX: number; homeY: number; width: number; height: number;
  /** 1 when just knocked, down to 0. Home doesn't pull on a letter that's flying free. */
  free: number;
  squash: number; squashAngle: number; held: boolean };
/** top is under the bar, bottom is above the words */
export type Bounds = { width: number; top: number; bottom: number };
/** Where a hand or cursor is, and how fast it's moving in px/s */
export type Hand = { x: number; y: number; vx: number; vy: number };

// After a pause, such as a hidden tab, letters carry on from where they were and don't leap
const longestFrame = 0.032;
const slices = 2;

const freeLostPerSecond = 0.55;
const homeStiffness = 42;
/** How fast a letter loses speed, flying free and settling home */
const [freeDrag, homeDrag] = [0.5, 8.5];
const uprightStiffness = 46;
const [freeSpinDrag, homeSpinDrag] = [0.4, 8];

const wallBounce = 0.72;
const wallSpinJitter = 3;
/** Of the speed two letters close at, how much is passed from one to the other */
const knockShare = 0.92;
const spinPerKnock = 0.0012;
/** A letter pushed by another flies nearly as freely as a thrown one */
const pushedFree = 0.8;

/** The speed that would squash a letter flat, if squash had no limit */
const squashSpeed = 5200;
const mostSquash = 0.24;
const squashFade = 9;

const fastestThrow = 3200;
const spinPerThrowSpeed = 0.002;
const fastestSpin = 6;
const tapSpeed = 620;
const tapSpinJitter = 5;

/** The window the scatter's speeds were chosen for */
const laptopWidth = 1366;

const leanPerCarrySpeed = 0.0012;
const fastestLean = 3;

/** Only a cursor faster than this nudges the letters it crosses, so ordinary pointing leaves them alone */
const brushSpeed = 1500;
/** Of the cursor's speed, how much a letter picks up */
const brushShare = 0.05;
const strongestBrush = 190;
const spinPerBrushSpeed = 0.0004;

/** A letter is at rest when it's slower, closer to home and nearer upright than this */
const [restSpeed, restSpin, restDistance, restLean] = [4, 0.02, 0.4, 0.003];

const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v));
const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smooth = (t: number) => t * t * (3 - 2 * t);
/** How far an angle is from the nearest whole number of turns */
const lean = (angle: number) => Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));

/** Letters push each other as if they were circles this big */
const radius = (l: Letter) => Math.min(l.width * 0.47, l.height * 0.5);

/** How far it reaches up and down from its middle: half its height at its angle, squash included */
export function reach(letter: Letter): number {
  const { angle, width, height, squash } = letter;
  return ((Math.abs(Math.cos(angle)) * height) / 2 + (Math.abs(Math.sin(angle)) * width) / 2) * (1 + squash);
}

// Home always counts as inside, so a letter in a very short window can still get there
const highest = (l: Letter, { top }: Bounds) => Math.min(top + reach(l), l.homeY);
const lowest = (l: Letter, { bottom }: Bounds) => Math.max(bottom - reach(l), l.homeY);

/** Flattens it against whatever it hit, which lies in the direction (nx, ny) */
function squash(l: Letter, nx: number, ny: number, speed: number) {
  l.squash = Math.max(l.squash, clamp(speed / squashSpeed, 0, mostSquash));
  l.squashAngle = Math.atan2(ny, nx);
}

function knock(l: Letter, vx: number, vy: number, spin: number) {
  l.vx += vx;
  l.vy += vy;
  l.spin += spin;
  l.free = 1;
}

export function throwLetter(letter: Letter, vx: number, vy: number): void {
  letter.vx = clamp(vx, -fastestThrow, fastestThrow);
  letter.vy = clamp(vy, -fastestThrow, fastestThrow);
  letter.spin = clamp(vx * spinPerThrowSpeed, -fastestSpin, fastestSpin);
  letter.free = 1;
}

export function tapLetter(letter: Letter, fromX: number, fromY: number, random: Random): void {
  const away = Math.atan2(letter.y - fromY, letter.x - fromX);
  letter.vx = letter.vy = 0;
  knock(letter, Math.cos(away) * tapSpeed, Math.sin(away) * tapSpeed, (random() - 0.5) * tapSpinJitter);
}

/** Keeps a held letter under the hand and inside the walls. It leans with its speed, and a squash wears off as usual. */
export function carryLetter(letter: Letter, hand: Hand, bounds: Bounds, dt: number): void {
  const time = Math.min(longestFrame, Math.max(0, dt));
  letter.vx = hand.vx;
  letter.vy = hand.vy;
  letter.angle += clamp(hand.vx * leanPerCarrySpeed, -fastestLean, fastestLean) * time;
  letter.squash *= Math.exp(-time * squashFade);
  letter.x = clamp(hand.x, radius(letter), bounds.width - radius(letter));
  letter.y = clamp(hand.y, highest(letter, bounds), lowest(letter, bounds));
}

/** Nudges the letters a fast cursor crosses, and says whether there were any */
export function brushLetters(letters: Letter[], { x, y, vx, vy }: Hand): boolean {
  if (Math.hypot(vx, vy) <= brushSpeed) return false;
  const crossed = letters.filter((l) => Math.hypot(l.x - x, l.y - y) < radius(l));
  const push = (speed: number) => clamp(speed * brushShare, -strongestBrush, strongestBrush);
  for (const l of crossed) knock(l, push(vx), push(vy), clamp(vx * spinPerBrushSpeed, -1, 1));
  return crossed.length > 0;
}

/** Lets go of the letters and takes away their speed, so home pulls them straight back */
export function releaseLetters(letters: Letter[]): void {
  for (const l of letters) Object.assign(l, { vx: 0, vy: 0, spin: 0, free: 0, held: false });
}

/** Flings every letter away from a point, to clear the screen for a round. On a screen wider than a laptop's they fly faster. */
export function scatter(letters: Letter[], fromX: number, fromY: number, random: Random, width = laptopWidth): void {
  const scale = Math.max(1, width / laptopWidth);
  for (const l of letters) {
    const away = Math.atan2(l.y - fromY, l.x - fromX) + (random() - 0.5) * 0.5;
    l.vx = Math.cos(away) * (1500 + random() * 900) * scale;
    l.vy = (Math.sin(away) * 900 + (random() - 0.5) * 1400) * scale;
    l.spin = (random() - 0.5) * 9;
  }
}

/** Moves one letter on, and says whether it's still moving */
function move(l: Letter, bounds: Bounds, dt: number, playing: boolean, random: Random): boolean {
  l.free = Math.max(0, l.free - dt * freeLostPerSecond);
  const pull = playing ? 0 : smooth(1 - l.free);
  const stiffness = homeStiffness * pull;
  const drag = mix(freeDrag, homeDrag, pull);
  l.vx += ((l.homeX - l.x) * stiffness - l.vx * drag) * dt;
  l.vy += ((l.homeY - l.y) * stiffness - l.vy * drag) * dt;
  l.spin += (-Math.sin(l.angle) * uprightStiffness * pull - l.spin * mix(freeSpinDrag, homeSpinDrag, pull)) * dt;
  l.x += l.vx * dt;
  l.y += l.vy * dt;
  l.angle += l.spin * dt;
  l.squash *= Math.exp(-dt * squashFade);

  // During a round there are no walls, so the letters can leave the screen
  if (!playing) {
    const [left, right] = [radius(l), bounds.width - radius(l)];
    if ((l.x < left && l.vx < 0) || (l.x > right && l.vx > 0)) {
      squash(l, 1, 0, Math.abs(l.vx));
      l.vx *= -wallBounce;
      l.spin += (random() - 0.5) * wallSpinJitter;
    }
    l.x = clamp(l.x, left, right);
    const [high, low] = [highest(l, bounds), lowest(l, bounds)];
    if ((l.y < high && l.vy < 0) || (l.y > low && l.vy > 0)) {
      squash(l, 0, 1, Math.abs(l.vy));
      l.vy *= -wallBounce;
      l.spin += (random() - 0.5) * wallSpinJitter;
    }
    l.y = clamp(l.y, high, low);
  }

  // A swing stops turning for a moment at each end, so slow isn't enough: it has to be upright too
  return Math.hypot(l.vx, l.vy) > restSpeed || Math.abs(l.spin) > restSpin || l.free > 0 ||
    Math.hypot(l.x - l.homeX, l.y - l.homeY) > restDistance || lean(l.angle) > restLean;
}

/** Keeps two letters apart, and passes speed from one to the other. A held letter doesn't give way. */
function collide(a: Letter, b: Letter): boolean {
  const [nx, ny] = [b.x - a.x, b.y - a.y];
  const distance = Math.hypot(nx, ny) || 1;
  const overlap = radius(a) + radius(b) - distance;
  if (overlap <= 0) return false;
  const [ux, uy] = [nx / distance, ny / distance];
  const shareOfA = a.held ? 0 : b.held ? 1 : 0.5;
  a.x -= ux * overlap * shareOfA;
  a.y -= uy * overlap * shareOfA;
  b.x += ux * overlap * (1 - shareOfA);
  b.y += uy * overlap * (1 - shareOfA);

  const closing = (a.vx - b.vx) * ux + (a.vy - b.vy) * uy;
  if (closing <= 0) return false;
  const passed = closing * knockShare;
  if (!a.held) {
    a.vx -= ux * passed;
    a.vy -= uy * passed;
    a.spin -= passed * spinPerKnock;
  }
  if (!b.held) {
    b.vx += ux * passed;
    b.vy += uy * passed;
    b.spin += passed * spinPerKnock;
    // Only by a letter that's flying or held. On their way home, two that changed places would keep each other flying for good.
    if (a.free || a.held) b.free = Math.max(b.free, pushedFree);
  }
  squash(a, ux, uy, closing);
  squash(b, ux, uy, closing);
  return true;
}

function advance(letters: Letter[], bounds: Bounds, dt: number, playing: boolean, random: Random): boolean {
  let moving = false;
  for (const l of letters) if (!l.held && move(l, bounds, dt, playing, random)) moving = true;
  const holding = letters.some((l) => l.held);
  if (!playing) {
    letters.forEach((a, i) => {
      for (const b of letters.slice(i + 1)) if ((a.free || b.free || holding) && collide(a, b)) moving = true;
    });
    // Being pushed apart mustn't put a letter through a wall, over the bar or over the words
    for (const l of letters) {
      l.x = clamp(l.x, radius(l), bounds.width - radius(l));
      l.y = clamp(l.y, highest(l, bounds), lowest(l, bounds));
    }
  }
  return moving || holding;
}

/** Moves the letters on by dt seconds, and says whether they're still moving */
export function step(letters: Letter[], bounds: Bounds, dt: number, playing: boolean, random: Random): boolean {
  const slice = Math.min(longestFrame, Math.max(0, dt)) / slices;
  let moving = false;
  for (let i = 0; i < slices; i++) moving = advance(letters, bounds, slice, playing, random) || moving;
  return moving;
}
