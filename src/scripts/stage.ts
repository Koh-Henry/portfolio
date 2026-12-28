import { fitLine } from '../lib/fit-line';
import { turn } from '../lib/slab';

export type Stage = {
  /** The project on screen, counted from 0 */
  current(): number;
  /** Scrolls to a project */
  seek(index: number, instantly?: boolean): void;
  /** Calls back each time another project comes on, which is when the slab is edge-on */
  onChange(fn: (index: number) => void): void;
};

/** The project a visitor has reached, and how much of the way past it they are, from 0 to 1 */
type Place = { index: number; part: number };

const topOf = (element: HTMLElement) => element.getBoundingClientRect().top;

/** The projects share one screen, which stays in place while the page scrolls past it and the slab turns from one to the next */
export function mountStage(section: HTMLElement): Stage {
  const all = <T extends HTMLElement>(selector: string) => [...section.querySelectorAll<T>(selector)];
  const [stops, articles, names, dots] = [all('.stop'), all('article'), all('h2 span'), all<HTMLAnchorElement>('.pips a')];
  const [bar, ruler, view, slab] = ['.bar', '.ruler', '.view', '.slab'].map((selector) => document.querySelector(selector)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [calm, paper] = ['(prefers-reduced-motion: reduce)', 'print'].map((query) => matchMedia(query)) as [MediaQueryList, MediaQueryList];
  const listeners: ((index: number) => void)[] = [];

  let current = Number(view.dataset.current);
  // The page already shows the project in its address, and the browser is about to scroll there
  let isLanding = current > 0;

  /** The stylesheet pins the stage only where the window can hold a project. Elsewhere the projects follow each other down the page. */
  const measure = () => {
    const { top, bottom } = section.getBoundingClientRect();
    const isPinned = getComputedStyle(view).position === 'sticky';
    return { isPinned, top, bottom, start: top + scrollY, length: topOf(stops.at(-1)!) - top, window: `${innerWidth} ${innerHeight}` };
  };
  const turnAt = ({ top, length }: ReturnType<typeof measure>) => turn(length && -top / length, stops.length);
  let layout = measure();
  let wasOnPaper = false;
  /** Null when the visitor is elsewhere on the page */
  let place: Place | null = null;
  /** When the projects follow each other: the one at the top of the window, and where it starts */
  let first: { article: HTMLElement; at: number } | null = null;

  const findPlace = (): Place | null => {
    const { isPinned, top, bottom, length } = layout;
    const middle = innerHeight / 2;
    if (top > middle || bottom < middle) return null;
    if (isPinned) {
      const along = length && Math.max(0, Math.min(1, -top / length)) * (stops.length - 1);
      return { index: Math.floor(along), part: along % 1 };
    }
    // One below the other, it's the part of the project that is above the middle of the window
    const index = articles.findLastIndex((article) => topOf(article) <= middle);
    return { index, part: (middle - topOf(articles[index]!)) / articles[index]!.offsetHeight };
  };
  const findFirst = () => {
    const article = !layout.isPinned && layout.bottom > 0 && articles.findLast((article) => topOf(article) < 1);
    return article ? { article, at: topOf(article) } : null;
  };

  /** Another size of window, or the font arriving, puts the projects somewhere else. The page scrolls to where the visitor was among them. */
  const goBack = (before: typeof layout) => {
    const isStacked = !before.isPinned && !layout.isPinned;
    let by = 0;
    if (isStacked && before.window === layout.window) {
      // In the same window, what's at the top of it stays exactly where it was
      if (first) by = topOf(first.article) - first.at;
    } else if (place) {
      const { index, part } = place;
      const [stop, next] = [stops[index]!, stops[index + 1] ?? stops[index]!].map(topOf) as [number, number];
      if (isStacked) by = stop + part * articles[index]!.offsetHeight - innerHeight / 2;
      else if (before.isPinned && layout.isPinned) by = stop + part * (next - stop);
      else by = before.isPinned && part >= 0.5 ? next : stop;
    }
    if (by) scrollBy({ top: by, behavior: 'instant' });
  };

  const show = (index: number) => {
    // Enter mustn't open a project that has left. Tab still carries on from there.
    const focused = document.activeElement as HTMLElement;
    if (articles[current]!.contains(focused)) focused.blur();
    dots[current]!.removeAttribute('aria-current');
    dots[index]!.setAttribute('aria-current', 'true');
    current = index;
    view.dataset.current = `${index}`;
    for (const listener of listeners) listener(index);
  };

  /** Everything follows from where the page is scrolled to, and it all changes at once: name, picture, page and bar */
  const update = () => {
    if (scrollY) isLanding = false;
    // On paper the projects follow each other. The page on screen stays as it is, and afterwards the visitor is where they were.
    wasOnPaper ||= paper.matches;
    if (isLanding || paper.matches) return;

    const before = layout;
    layout = measure();
    const hasMoved = wasOnPaper || layout.isPinned !== before.isPinned || Math.abs(layout.start - before.start) + Math.abs(layout.length - before.length) > 1;
    wasOnPaper = false;
    if (hasMoved) {
      goBack(before);
      layout = measure();
    }
    place = findPlace();
    first = findFirst();

    const { index, degrees } = turnAt(layout);
    const middle = bar.offsetHeight / 2;
    const over = layout.isPinned && layout.top <= middle && layout.bottom > middle ? stops[index]!.id : '';
    if (over !== (bar.dataset.over ?? '')) {
      if (over) bar.dataset.over = over;
      else delete bar.dataset.over;
    }
    if (!layout.isPinned) return;

    if (index !== current) show(index);
    const isTurning = degrees !== 0 && !calm.matches;
    slab.classList.toggle('turning', isTurning);
    slab.style.transform = isTurning ? `rotateY(${-degrees}deg)` : '';
  };

  const fit = () => {
    fitNames(names, ruler.offsetHeight || innerHeight);
    update();
  };

  const seek = (index: number, instantly = false) => {
    const isInstant = instantly || calm.matches;
    stops[index]!.scrollIntoView({ behavior: isInstant ? 'instant' : 'smooth' });
    if (isInstant) update();
  };

  // While the focus is in the stage, the stylesheet lets it into every project's buttons. The project comes with it, at once.
  section.addEventListener('focusin', ({ target }) => {
    const index = articles.findIndex((article) => article.contains(target as Node));
    // Measured again, because the browser may have scrolled to the button already
    const now = measure();
    if (index < 0 || !now.isPinned) return;
    const { index: shown, degrees } = turnAt(now);
    const isWhole = shown === index && !degrees && now.top <= 0 && now.bottom >= innerHeight;
    // A press of the mouse mustn't move the button it's on
    if (index !== current || (!isWhole && (target as Element).matches(':focus-visible'))) seek(index, true);
  });
  dots.forEach((dot, index) =>
    dot.addEventListener('click', (event) => {
      // From a keyboard, the browser's own jump is better: once the dot lets go, Tab carries on with that project's buttons
      if (dot.matches(':focus-visible')) return dot.blur();
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.pushState(null, '', dot.hash);
      seek(index);
    }),
  );

  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', fit);
  addEventListener('load', () => {
    isLanding = false;
    update();
  });
  for (const query of [calm, paper]) query.addEventListener('change', update);
  // The event can come before the last change of size
  new ResizeObserver(update).observe(section);
  document.fonts.ready.then(fit);
  dots[current]!.setAttribute('aria-current', 'true');
  fit();

  return { current: () => current, seek, onChange: (fn) => void listeners.push(fn) };
}

/**
 * The stylesheet fits each name to its line, but it only knows how wide Anybody is. Another font, such as the one that
 * stands in until Anybody arrives, has to be measured. The height is the window's, with a phone's toolbar showing.
 */
function fitNames(names: HTMLElement[], height: number): void {
  for (const name of names) name.style.fontSize = name.style.fontStretch = '';
  const widthOf = (name: HTMLElement) => name.getBoundingClientRect().width;
  const lines = names.map((name) => {
    const line = name.parentElement!;
    const room = line.clientWidth - 2 * parseFloat(getComputedStyle(line).paddingLeft);
    const isLargest = parseFloat(getComputedStyle(name).fontSize) > height * 0.3 - 1;
    return { name, room, isFitted: widthOf(name) <= room * 1.01 && (isLargest || widthOf(name) >= room * 0.97) };
  });
  for (const { name, room, isFitted } of lines) {
    if (isFitted) continue;
    const { stretch, size } = fitLine({
      widthAt: (stretch) => {
        Object.assign(name.style, { fontSize: '100px', fontStretch: `${stretch}%` });
        return widthOf(name);
      },
      room,
      // The stylesheet's own numbers
      ideal: Math.min(170, height * 0.24),
      max: height * 0.3,
      min: 50,
    });
    Object.assign(name.style, { fontSize: `${size}px`, fontStretch: `${stretch}%` });
  }
}
