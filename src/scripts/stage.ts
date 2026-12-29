import { fitLine } from '../lib/fit-line';
import { placeAt, positionOf } from '../lib/place';
import { turn } from '../lib/slab';
import { onFocusMoved } from './focus';
import { fitToFont } from './late-font';

export type Stage = {
  /** The project on screen, counted from 0 */
  current(): number;
  /** Scrolls to a project */
  seek(index: number, instantly?: boolean): void;
  /** Calls back each time another project comes on, which is when the slab is edge-on */
  onChange(fn: (index: number) => void): void;
};

const topOf = (element: HTMLElement) => element.getBoundingClientRect().top;

/** The projects share one screen, which stays in place while the page scrolls past it and the slab turns from one to the next */
export function mountStage(section: HTMLElement): Stage {
  const all = <T extends HTMLElement>(selector: string) => [...section.querySelectorAll<T>(selector)];
  const [stops, articles, names, dots] = [all('.stop'), all('article'), all('h2 span'), all<HTMLAnchorElement>('.pips a')];
  const covers = [...document.querySelectorAll<HTMLElement>('.cover')];
  const [bar, ruler, view, slab, jobs, closing] = ['.bar', '.ruler', '.view', '.slab', '.work', '.last'].map((selector) => document.querySelector(selector)) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const [calm, paper] = ['(prefers-reduced-motion: reduce)', 'print'].map((query) => matchMedia(query)) as [MediaQueryList, MediaQueryList];
  const listeners: ((index: number) => void)[] = [];

  let current = Number(view.dataset.current);
  // The page already shows the project in its address, and the browser is about to scroll there
  let isLanding = current > 0;

  /** The stylesheet pins the stage only where the window can hold a project. Elsewhere the projects follow each other down the page. */
  const measure = () => {
    const isPinned = getComputedStyle(view).position === 'sticky';
    const { bottom } = closing.getBoundingClientRect();
    // Where each part of the page starts. The closing has two marks: where it starts, and where its circle is full grown.
    const marks = [-scrollY, ...[...stops, jobs, closing].map(topOf), bottom - (closing.firstElementChild as HTMLElement).offsetHeight, bottom].map((top) => top + scrollY);
    const [start, rest, end] = [marks[1]!, marks[stops.length]!, marks[stops.length + 1]!];
    return { isPinned, marks, start, length: rest - start, end };
  };
  const turnAt = ({ start, length }: ReturnType<typeof measure>) => turn(length && (scrollY - start) / length, stops.length);

  /** Where the visitor is along the marks, in which layout, and how far down the page that is now */
  let place = { at: 0, isPinned: true, y: 0 };
  let last = { scrollY: 0, size: '' };
  let wasOnPaper = false;

  /**
   * Another size of window, a late font or paper can move the whole page. The visitor stays at the same place on it.
   * Only their own scrolling changes that place, so small changes don't add up, and changing back brings back the same view.
   * A new window can come before the page's new layout, and then the browser may scroll. Only from the top it never does.
   */
  const stay = ({ isPinned, marks }: ReturnType<typeof measure>) => {
    const { at } = place;
    const now = { scrollY, size: `${innerWidth} ${innerHeight}` };
    // Pinned, partway past a project is a turn. One below the other, it's farther down the page. So from one to the other it's the nearest project.
    const isRounded = isPinned !== place.isPinned && at >= 1 && at < stops.length + 1;
    const y = positionOf(marks, isRounded ? Math.round(at) : at);
    // The top of the page never moves
    if (at && (wasOnPaper || Math.abs(y - place.y) > 1)) {
      scrollTo({ top: y, behavior: 'instant' });
      place.y = y;
    } else if (now.scrollY !== last.scrollY && (now.size === last.size || !at)) {
      const at = placeAt(marks, scrollY);
      place = { at, isPinned, y: positionOf(marks, at) };
    }
    last = { ...now, scrollY };
    wasOnPaper = false;
  };

  /**
   * Every project is there for a screen reader. Tab stops only at the buttons of the one on screen, until the focus is among them.
   * Then it can go on to the next project's, and back to the last one's. Each brings its project with it.
   */
  let hasFocus = false;
  let isShared = false;
  const setTabStops = () =>
    articles.forEach((article, index) => {
      const isStop = !isShared || hasFocus || index === current;
      for (const button of article.querySelectorAll<HTMLElement>('.pill')) button.tabIndex = isStop ? 0 : -1;
    });
  view.addEventListener('focusin', () => {
    hasFocus = true;
    setTabStops();
  });
  view.addEventListener('focusout', ({ relatedTarget }) => {
    hasFocus = view.contains(relatedTarget as Node | null);
    setTabStops();
  });

  const show = (index: number) => {
    // Enter mustn't open a project that has left. Tab still carries on from there.
    const focused = document.activeElement as HTMLElement;
    if (articles[current]!.contains(focused)) focused.blur();
    dots[current]!.removeAttribute('aria-current');
    dots[index]!.setAttribute('aria-current', 'true');
    current = index;
    view.dataset.current = `${index}`;
    setTabStops();
    for (const listener of listeners) listener(index);
  };

  /** Everything follows from where the page is scrolled to, and it all changes at once: name, picture, page and bar */
  const update = () => {
    if (scrollY) isLanding = false;
    // On paper the projects follow each other. The page on screen stays as it is, and afterwards the visitor is where they were.
    wasOnPaper ||= paper.matches;
    if (isLanding || paper.matches) return;

    const layout = measure();
    stay(layout);

    const { isPinned, start, end } = layout;
    if (isPinned !== isShared) {
      isShared = isPinned;
      setTabStops();
    }
    const { index, degrees } = turnAt(layout);
    const height = bar.offsetHeight;
    const middle = scrollY + height / 2;
    const over = isPinned && start <= middle && end > middle ? stops[index]!.id : '';
    // How far each scene has moved up. The bar's height is more than it takes to fade the text out.
    const ups = covers.map((cover) => Math.max(0, Math.min(height, -topOf(cover))));
    if (over !== (bar.dataset.over ?? '')) {
      if (over) bar.dataset.over = over;
      else delete bar.dataset.over;
    }
    if (!isPinned) return;

    covers.forEach((cover, index) => cover.style.setProperty('--up', `${ups[index]}px`));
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

  // The focus can reach a project that isn't on screen. The project comes with it, at once.
  onFocusMoved(section, (target) => {
    const index = articles.findIndex((article) => article.contains(target));
    // Measured again, because the browser may have scrolled to the button already
    const now = measure();
    if (index < 0 || !now.isPinned) return;
    const { index: shown, degrees } = turnAt(now);
    const isWhole = shown === index && !degrees && now.start <= scrollY && now.end >= scrollY + innerHeight;
    // A press of the mouse mustn't move the button it's on
    if (index !== current || (!isWhole && target.matches(':focus-visible'))) seek(index, true);
    else update();
  });
  // Firefox is content when any part of a button is in the window, even if the rest is under the bar
  onFocusMoved(document.querySelector('main')!, (target) => {
    if (target.matches(':focus-visible')) target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  });
  dots.forEach((dot, index) =>
    dot.addEventListener('click', (event) => {
      // From a keyboard, the browser's own jump is better: once the dot lets go, Tab carries on with that project's buttons
      if (dot.matches(':focus-visible')) return dot.blur();
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // Pressed again, it would only make Back do nothing.
      // It gets the whole address, because Vercel's script takes a bare #name for another page and counts a visit.
      if (dot.hash !== location.hash) history.pushState(null, '', dot.href);
      seek(index);
    }),
  );

  // A browser that loads this page again on Back draws the project in the address first
  const links = [...all<HTMLAnchorElement>('.cap a'), document.querySelector<HTMLAnchorElement>('.switch')!];
  for (const link of links)
    link.addEventListener('click', (event) => {
      if (!bar.dataset.over || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      history.replaceState(null, '', `#${bar.dataset.over}`);
    });

  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', fit);
  const land = () => {
    isLanding = false;
    update();
  };
  // Chrome can finish loading before it has scrolled to the project, but by the next frame it has
  addEventListener('load', () => (isLanding ? requestAnimationFrame(land) : update()));
  for (const query of [calm, paper]) query.addEventListener('change', update);
  // The event can come before the last change of size
  new ResizeObserver(update).observe(document.body);
  dots[current]!.setAttribute('aria-current', 'true');
  fitToFont(names, fit);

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
