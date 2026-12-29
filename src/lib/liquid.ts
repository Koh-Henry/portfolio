/** The slab's face as a grid of cells. Each holds how much liquid is there, from 0 to 1, and where there's enough the picture parts. */
export const COLS = 240, ROWS = 147;
type Flood = {
  /** How far open it is, from 0 to 1, spreading out from one place */
  flood: number;
  from: [number, number];
};
export type Liquid = Flood & {
  /** What was poured in. It spreads and dries by itself, whatever the flood does. */
  field: Float32Array;
  /** How deep the flood is in each cell */
  depth: Float32Array;
  /** Whether it was last asked to open or to close */
  opened: boolean;
  /** Earlier floods from other places, still on their way back */
  ebbing: Flood[];
};

// The picture starts to part at the first amount, and at the second it has
const [shut, clear] = [0.3, 0.4];

/** How much a cell and its neighbors even out in a frame, and how many frames a second that was chosen for */
const [spreadPerFrame, usualRate] = [0.19, 60];
const dryingPerSecond = 1.5;
// After a pause, such as a hidden tab, it carries on from where it was
const longestFrame = 0.05;

const floodPerSecond = 1.9;
/** How long closing takes from fully open, in seconds */
const ebb = 0.45;
/** How far the flood goes, in cells. From any corner it's farther than the opposite one. */
const floodReach = COLS * 1.4;
/** How much the flood's edge waves in and out, as a share of its reach */
const [slowWave, quickWave] = [0.05, 0.03];
/** How fast the flood gets shallower at its edge, for each cell. It's as soft as the edge of a pour, or it would show the cells. */
const slope = 0.045;

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** The other way around: smooth(unsmooth(t)) is t */
const unsmooth = (t: number) => 0.5 - Math.sin(Math.asin(1 - 2 * t) / 3);
const bottom: [number, number] = [COLS * 0.5, ROWS * 0.95];

export function createLiquid(): Liquid {
  return { field: new Float32Array(COLS * ROWS), depth: new Float32Array(COLS * ROWS), opened: false, flood: 0, from: bottom, ebbing: [] };
}

/** Pours some in at a place, in cells. It never takes any away. */
export function pour({ field }: Liquid, x: number, y: number, radius: number): void {
  const [left, right] = [Math.max(0, Math.floor(x - radius * 2)), Math.min(COLS - 1, Math.floor(x + radius * 2))];
  const [top, low] = [Math.max(0, Math.floor(y - radius * 2)), Math.min(ROWS - 1, Math.floor(y + radius * 2))];
  for (let row = top; row <= low; row++) {
    for (let col = left; col <= right; col++) {
      const cell = row * COLS + col;
      field[cell] = Math.max(field[cell]!, Math.exp((-1.4 * ((col - x) ** 2 + (row - y) ** 2)) / radius ** 2));
    }
  }
}

/** Starts to open from a place, in cells. If it was closing back to that place, it turns around. */
export function open(l: Liquid, from: [number, number] = bottom): void {
  if (from[0] !== l.from[0] || from[1] !== l.from[1]) {
    if (l.flood) l.ebbing.push({ flood: l.flood, from: l.from });
    l.flood = 0;
  }
  l.from = from;
  l.opened = true;
}

export function close(l: Liquid): void {
  l.opened = false;
}

/** Goes straight to the end of what it was asked: open everywhere, or dry */
export function settle(l: Liquid): void {
  l.flood = l.opened ? 1 : 0;
  l.depth.fill(l.flood);
  l.field.fill(0);
  l.ebbing = [];
}

/** 0 where the picture is whole, 1 where the inside shows */
export function hole({ field, depth }: Liquid, x: number, y: number): number {
  const cell = y * COLS + x;
  return smooth(clamp((Math.max(field[cell]!, depth[cell]!) - shut) / (clear - shut), 0, 1));
}

const next = new Float32Array(COLS * ROWS);

/** Evens out every cell with its four neighbors, dries it a little, and returns the most there is anywhere */
function spread(field: Float32Array, amount: number, kept: number): number {
  let most = 0;
  for (let row = 0; row < ROWS; row++) {
    // At the sides a cell counts as its own neighbor, so nothing leaks out
    const above = row ? -COLS : 0;
    const below = row < ROWS - 1 ? COLS : 0;
    for (let col = 0; col < COLS; col++) {
      const cell = row * COLS + col;
      const here = field[cell]!;
      const around = field[col ? cell - 1 : cell]! + field[col < COLS - 1 ? cell + 1 : cell]! + field[cell + above]! + field[cell + below]!;
      const value = (here + (around - 4 * here) * amount) * kept;
      next[cell] = value;
      if (value > most) most = value;
    }
  }
  field.set(next);
  return most;
}

/** How far the edge is out in one direction, as a share of its reach */
const waveAt = (x: number, y: number, now: number) => {
  const angle = Math.atan2(y, x);
  return 1 + slowWave * Math.sin(angle * 5 + now / 200) + quickWave * Math.sin(angle * 9 - now / 160);
};

/** Fills the cells one flood has reached */
function fill(depth: Float32Array, { flood, from: [x, y] }: Flood, now: number): void {
  const reach = smooth(flood) * floodReach;
  const wave = slowWave + quickWave;
  // The last drop shrinks to nothing. Without this a cell would be left, and vanish.
  const drop = Math.max(0, 1 - reach);
  const [nearest, farthest] = [reach * (1 - wave) - 1 / slope, reach * (1 + wave) + 1 / slope];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const distance = Math.hypot(col - x, row - y);
      if (distance > farthest) continue;
      const cell = row * COLS + col;
      const edge = distance < nearest ? Infinity : reach * waveAt(col - x, row - y, now) - drop;
      depth[cell] = Math.max(depth[cell]!, clamp((shut + clear) / 2 + (edge - distance) * slope, 0, 1));
    }
  }
}

/** How far open a flood has to be to cover the whole face. Beyond that nobody sees it move. */
function brim({ from: [x, y] }: Flood, now: number): number {
  let most = 0;
  const look = (col: number, row: number) => {
    most = Math.max(most, (Math.hypot(col - x, row - y) + 2) / waveAt(col - x, row - y, now));
  };
  for (let col = 0; col < COLS; col++) for (const row of [0, ROWS - 1]) look(col, row);
  for (let row = 0; row < ROWS; row++) for (const col of [0, COLS - 1]) look(col, row);
  return unsmooth(Math.min(1, most / floodReach));
}

/** Runs back to where it came from. It starts at the brim, so the first corner shows at once. */
function recede(flood: Flood, time: number, now: number): void {
  const full = brim(flood, now);
  flood.flood = Math.max(0, Math.min(flood.flood, full) - (time / ebb) * full);
}

/** Moves it on by dt seconds. now, in ms, sets the waves in the flood's edge. */
export function flow(l: Liquid, dt: number, now: number): 'moving' | 'open' | 'dry' {
  const time = clamp(dt, 0, longestFrame);
  // After a long frame it evens out in several smaller steps. In one, the numbers would swing.
  const steps = Math.max(1, Math.ceil(time * usualRate - 0.2));
  const kept = Math.exp((-time * dryingPerSecond) / steps);
  let most = 0;
  for (let step = 0; step < steps; step++) most = spread(l.field, (spreadPerFrame * time * usualRate) / steps, kept);

  if (l.opened) l.flood = Math.min(1, l.flood + time * floodPerSecond);
  else recede(l, time, now);
  for (const flood of l.ebbing) recede(flood, time, now);
  l.ebbing = l.ebbing.filter(({ flood }) => flood);

  if (l.opened ? l.flood === 1 : !l.flood && !l.ebbing.length && most <= shut) {
    settle(l);
    return l.opened ? 'open' : 'dry';
  }
  l.depth.fill(0);
  for (const flood of [l, ...l.ebbing]) if (flood.flood) fill(l.depth, flood, now);
  return 'moving';
}
