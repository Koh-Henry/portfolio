/** Anybody's widest setting, in percent */
const widest = 150;
// Enough to find the stretch to a fifth of a percent. The type size takes up what's left.
const searches = 9;
// Odd, so that the last one can't overshoot
const sizings = 5;

/**
 * One line of Anybody that fills the room it has. The letters stretch or condense first,
 * and the type size changes only when they can't go any further.
 */
export function fitLine({ widthAt, room, ideal, max, min, tail = () => 0 }: {
  /** How wide the text is in px, at this stretch and 100 px type */
  widthAt: (stretch: number) => number;
  room: number;
  /** The type size to aim for */
  ideal: number;
  /** The largest type size */
  max: number;
  /** The narrowest stretch, in percent */
  min: number;
  /** What follows the text at a given type size, such as the dot. It mustn't shrink as the type grows. */
  tail?: (size: number) => number;
}): { stretch: number; size: number } {
  const fits = (stretch: number) => (widthAt(stretch) * ideal) / 100 + tail(ideal) <= room;

  let stretch = widest;
  if (!fits(widest)) {
    let [low, high] = [min, widest];
    for (let i = 0; i < searches; i++) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    stretch = low;
  }

  // The tail depends on the size, so the size is worked out a few times over until the two agree
  const width = widthAt(stretch);
  let size = max;
  for (let i = 0; i < sizings; i++) size = Math.max(0, Math.min(max, ((room - tail(size)) * 100) / width));
  return { stretch, size };
}
