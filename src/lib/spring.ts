export type Spring = { value: number; velocity: number };

// After a pause, such as a hidden tab, it carries on from where it was and doesn't leap
const longestFrame = 0.032;
const slices = 4;

/** Moves a spring on by dt seconds */
export function spring(s: Spring, goal: number, stiffness: number, damping: number, dt: number): Spring {
  const slice = Math.min(longestFrame, Math.max(0, dt)) / slices;
  let { value, velocity } = s;
  for (let i = 0; i < slices; i++) {
    velocity += ((goal - value) * stiffness - velocity * damping) * slice;
    value += velocity * slice;
  }
  return { value, velocity };
}

/** Whether it's within "near" of its goal and slow enough to stay there */
export function resting(s: Spring, goal: number, near: number): boolean {
  return Math.abs(goal - s.value) <= near && Math.abs(s.velocity) <= near * 10;
}
