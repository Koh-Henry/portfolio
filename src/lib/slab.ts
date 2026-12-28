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

/** Width over height, a hair wider than the pictures' 1600 by 980 */
const shape = 1.633;

/** The slab takes the room between the longest name and the longest words. In a short window it has the right half to itself. */
export function slabSize({ nameBottom, captionTop, width, height }: { nameBottom: number; captionTop: number; width: number; height: number }): {
  top: number;
  bottom: number;
  width: number;
} {
  const isShort = height < 520;
  const top = nameBottom + 14;
  const bottom = isShort ? height - 16 : captionTop - 20;
  const share = isShort ? 0.42 : width < 760 ? 0.88 : 0.62;
  return { top, bottom, width: Math.min(width * share, (bottom - top) * shape) };
}
