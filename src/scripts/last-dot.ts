import { onFocusMoved } from './focus';

// The circle's radius at rest and full grown, in hundredths of the screen's longer side
const [small, full] = [4, 125];
/** How much of the scroll that holds it in place it takes to grow. Then it stays full for a moment. */
const growth = 5 / 6;
/** How much of the circle must show around the words, in pixels */
const room = 16;

/** The last dot grows with the scroll until it's the page. Its words show once it holds all of them, and the switch stands out from it. */
export function mountLastDot(section: HTMLElement): void {
  const page = section.firstElementChild as HTMLElement;
  const words = page.firstElementChild as HTMLElement;
  const bar = document.querySelector<HTMLElement>('.bar')!;
  const track = bar.querySelector<HTMLElement>('.track')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /** From the middle of the circle to the farthest corner of the words, in pixels */
  const reach = () => {
    const [circle, text] = [page.getBoundingClientRect(), words.getBoundingClientRect()];
    const [x, y] = [circle.x + circle.width / 2, circle.y + circle.height / 2];
    return Math.hypot(Math.max(x - text.left, text.right - x), Math.max(y - text.top, text.bottom - y));
  };

  /** Whether the switch is on a circle of this radius, in pixels */
  const holdsSwitch = (radius: number) => {
    const [circle, box] = [page.getBoundingClientRect(), track.getBoundingClientRect()];
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    return circle.top <= y && Math.hypot(x - circle.x - circle.width / 2, y - circle.y - circle.height / 2) <= radius;
  };

  const grow = () => {
    // Measured, because it's not held at all in a small window, on paper, or by a browser that doesn't know dvh
    const held = section.offsetHeight - page.offsetHeight;
    const grown = held > 0 ? Math.min(1, Math.max(0, -section.getBoundingClientRect().top / (held * growth))) : 1;
    const radius = small + (full - small) * grown ** 3;
    const isWhole = calm.matches || grown === 1;
    if (isWhole) page.style.removeProperty('--r');
    else page.style.setProperty('--r', `${radius}vmax`);
    const pixels = isWhole ? Infinity : (radius / 100) * Math.max(innerWidth, innerHeight);
    page.classList.toggle('small', pixels < reach() + room);
    bar.classList.toggle('on-dot', holdsSwitch(pixels));
  };

  // Its links can be reached with Tab before the circle has grown over them
  onFocusMoved(section, () => {
    if (page.classList.contains('small')) section.scrollIntoView({ block: 'end', behavior: 'instant' });
  });
  addEventListener('scroll', grow, { passive: true });
  addEventListener('resize', grow);
  calm.addEventListener('change', grow);
  document.fonts.ready.then(grow);
  grow();
}
