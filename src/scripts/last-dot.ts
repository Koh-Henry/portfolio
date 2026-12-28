// The circle's radius at rest and full grown, in hundredths of the screen's longer side
const [small, full] = [4, 125];
/** How many screens of scrolling it takes to grow */
const growth = 0.75;
/** How much of the circle must show around the words, in pixels */
const room = 16;

/** The last dot grows with the scroll until it's the page. Its words show once it holds all of them. */
export function mountLastDot(section: HTMLElement): void {
  const page = section.firstElementChild as HTMLElement;
  const words = page.firstElementChild as HTMLElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /** From the middle of the circle to the farthest corner of the words, in pixels */
  const reach = () => {
    const [circle, text] = [page.getBoundingClientRect(), words.getBoundingClientRect()];
    const [x, y] = [circle.x + circle.width / 2, circle.y + circle.height / 2];
    return Math.hypot(Math.max(x - text.left, text.right - x), Math.max(y - text.top, text.bottom - y));
  };

  const grow = () => {
    const grown = Math.min(1, Math.max(0, -section.getBoundingClientRect().top / (innerHeight * growth)));
    const radius = small + (full - small) * grown ** 3;
    const isWhole = calm.matches || grown === 1;
    if (isWhole) page.style.removeProperty('--r');
    else page.style.setProperty('--r', `${radius}vmax`);
    page.classList.toggle('small', !isWhole && (radius / 100) * Math.max(innerWidth, innerHeight) < reach() + room);
  };

  // Its links can be reached with Tab before the circle has grown over them
  section.addEventListener('focusin', () => {
    if (page.classList.contains('small')) section.scrollIntoView({ block: 'end', behavior: 'instant' });
  });
  addEventListener('scroll', grow, { passive: true });
  addEventListener('resize', grow);
  calm.addEventListener('change', grow);
  document.fonts.ready.then(grow);
  grow();
}
