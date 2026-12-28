const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Between two projects the slab rests for this much of the way, turns for the next part, and rests again */
const [rest, turning] = [0.28, 0.44];

/** Which project shows, and how far the slab has turned from it. It changes project at 90 degrees, when it's edge-on. */
export function turn(progress: number, count: number): { index: number; degrees: number } {
  const place = clamp(progress, 0, 1) * (count - 1);
  const from = Math.floor(place);
  const turned = smooth(clamp((place - from - rest) / turning, 0, 1));
  return turned < 0.5 ? { index: from, degrees: turned * 180 } : { index: from + 1, degrees: turned * 180 - 180 };
}
