import { initialState, update, view, type DiagramAction } from '../lib/diagram';
import type { Diagram } from '../lib/schema';
import { resting, spring } from '../lib/spring';
import { giveFocus, onFocusMoved } from './focus';

const page = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function mountDiagram(root: HTMLElement): void {
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const diagram: Diagram = JSON.parse(find('[data-diagram-data]').textContent!);
  const parts = new Map([...root.querySelectorAll<HTMLElement>('.part')].map((part) => [part.dataset.part!, part]));
  const announced = find('[aria-live]');
  const run = find('.sheet:not(.room) .run');
  const progress = find('.progress');
  const [follow, back, next] = [find('.follow'), find('.step-back'), find('.step-on')];
  const dot = find('.you');
  const sendDot = mountDot(dot);
  const scroller = mountScroller(find('.sheet:not(.room)'));
  let state = initialState(diagram);

  const act = (action: DiagramAction) => {
    const before = state;
    state = update(diagram, before, action);
    const part = parts.get(state.part)!;
    // It may have been scrolled away since it was chosen
    if (state.part === before.part && state.step === before.step) return scroller.show(part);

    const now = view(diagram, state);
    for (const [id, { dataset, firstElementChild }] of parts) {
      firstElementChild!.setAttribute('aria-pressed', `${id === state.part}`);
      if (now.left[id]) dataset.passed = `${now.left[id]}`;
      else delete dataset.passed;
    }
    sendDot(part);
    dot.textContent = now.dot;

    // Swapped in one go, so a screen reader reads it once
    const words = announced.firstElementChild!.cloneNode(true) as HTMLElement;
    const [where, title, text] = words.children;
    where!.textContent = now.stepLabel && `${now.stepLabel}, ${part.firstElementChild!.textContent}.`;
    title!.textContent = now.title;
    text!.textContent = now.text;
    announced.replaceChildren(words);

    const { buttons } = now;
    run.classList.toggle('following', !!buttons);
    progress.hidden = back.hidden = next.hidden = !buttons;
    if (buttons) {
      run.style.setProperty('--done', `${now.progress}`);
      progress.setAttribute('aria-label', now.stepLabel!);
      progress.setAttribute('aria-valuenow', now.dot);
      back.textContent = buttons.back;
      next.textContent = buttons.next;
    }
    if (action.type === 'follow') giveFocus(next);
    else if (action.type !== 'select' && !buttons) giveFocus(follow);
    scroller.show(part);
  };

  for (const [id, part] of parts) {
    part.firstElementChild!.addEventListener('click', () => act({ type: 'select', part: id }));
    // The browser doesn't know the panel can be in front of what it just scrolled to
    onFocusMoved(part, (target) => {
      if (target.matches(':focus-visible')) scroller.show(part);
    });
  }
  const isMeant = ignoreStrayClicks();
  for (const [button, type] of [[follow, 'follow'], [back, 'back'], [next, 'next']] as const)
    button.addEventListener('click', (event) => {
      if (isMeant(event)) act({ type });
    });
  scroller.whenTurned(() => {
    if (state.step !== null) return parts.get(state.part);
  });
}

/**
 * The follow button and the steps take each other's place, so the second half of a double-click can land
 * on a button it wasn't aimed at. Quick clicks in one spot belong to the button the first one hit.
 */
function ignoreStrayClicks() {
  let aimedAt: EventTarget | null = null;
  let last = { time: 0, x: 0, y: 0 };
  return ({ currentTarget, timeStamp: time, clientX: x, clientY: y, detail }: MouseEvent): boolean => {
    const isKeyboard = detail === 0;
    const isQuick = !isKeyboard && time - last.time < 400 && Math.hypot(x - last.x, y - last.y) < 8;
    if (isQuick && currentTarget !== aimedAt) return false;
    // An ignored click doesn't count here, or steady clicking would never get anywhere
    last = { time, x, y };
    aimedAt = currentTarget;
    return true;
  };
}

/**
 * Sends the dot from part to part. It moves into its new part at once, so the styles alone put it in the right
 * place at any size, and the spring only works off the distance it still has to cover.
 */
function mountDot(dot: HTMLElement): (part: HTMLElement) => void {
  const still = { value: 0, velocity: 0 };
  let [x, y, lean] = [still, still, 0];
  let frame = 0;
  let deadline = 0;
  let last = 0;

  const draw = () => (dot.style.transform = `translate(${x.value}px, ${y.value}px) rotate(${lean}deg)`);
  const arrive = () => {
    cancelAnimationFrame(frame);
    clearTimeout(deadline);
    [x, y, lean, frame] = [still, still, 0, 0];
    dot.style.transform = '';
  };
  const travel = (now: number) => {
    const passed = Math.max(0, now - last) / 1000;
    last = now;
    x = spring(x, 0, 190, 21, passed);
    y = spring(y, 0, 190, 21, passed);
    // It leans with its speed, and settles upright
    const wanted = Math.max(-38, Math.min(38, x.velocity * 0.034 + y.velocity * 0.012));
    lean += (wanted - lean) * Math.min(1, passed * 18);
    if (resting(x, 0, 0.2) && resting(y, 0, 0.2) && Math.abs(lean) < 0.2) return arrive();
    draw();
    frame = requestAnimationFrame(travel);
  };

  return (part) => {
    const from = dot.parentElement!.getBoundingClientRect();
    const to = part.getBoundingClientRect();
    part.append(dot);
    if (calm.matches) return arrive();
    x = { ...x, value: x.value + from.left - to.left };
    y = { ...y, value: y.value + from.top - to.top };
    draw();
    // Browsers draw nothing in a hidden tab, and it still has to get there
    clearTimeout(deadline);
    deadline = window.setTimeout(arrive, 1200);
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(travel);
  };
}

/**
 * Scrolls a part to the middle of the free space, but only when the bar, the panel or the window's edge covers it.
 * The page also stays where all of the panel shows.
 */
function mountScroller(sheet: HTMLElement) {
  const panel = sheet.parentElement!;
  const diagram = panel.parentElement!;
  let goal = scrollY;
  let sentAt = -Infinity;
  let isWatched = false;
  let width = page.clientWidth;
  let windowWidth = innerWidth;

  const isScrolling = () => Math.abs(scrollY - goal) > 2 && performance.now() - sentAt < 1000;
  const isUnderDiagram = () => sheet.getBoundingClientRect().left < diagram.firstElementChild!.getBoundingClientRect().right;
  const freeSpace = () => ({
    // The dot reaches a little above its part
    top: parseFloat(getComputedStyle(page).scrollPaddingTop) + 8,
    // The panel stops 10px above the edge, and the diagram fades out over the 20px above it
    bottom: innerHeight - (isUnderDiagram() ? sheet.offsetHeight + 30 : 16),
  });
  const isClear = (part: HTMLElement) => {
    const box = part.getBoundingClientRect();
    const free = freeSpace();
    return box.top >= free.top && box.bottom <= free.bottom;
  };
  /** The panel sticks to the window, but it can't leave the diagram. Outside these two places, part of it is out of view. */
  const panelShows = () => {
    const { top, bottom } = diagram.getBoundingClientRect();
    const space = panel.offsetHeight;
    if (isUnderDiagram()) return { from: scrollY + top + space + 30 - innerHeight, to: scrollY + bottom + 10 - innerHeight };
    const stuckAt = parseFloat(getComputedStyle(panel).top);
    return { from: scrollY + top - Math.max(stuckAt, innerHeight - space), to: scrollY + bottom - space - stuckAt };
  };
  const show = (part: HTMLElement, behavior: ScrollBehavior = 'auto') => {
    isWatched = true;
    // While the page is still moving, a part that's clear now may not be when it stops
    const canStay = isClear(part) && !isScrolling();
    const box = part.getBoundingClientRect();
    const free = freeSpace();
    const wanted = canStay ? scrollY : scrollY + (box.top + box.bottom - free.top - free.bottom) / 2;
    const { from, to } = panelShows();
    const place = Math.max(0, Math.min(Math.max(wanted, from), to, page.scrollHeight - innerHeight));
    if (canStay && Math.abs(place - scrollY) < 1) return;
    goal = place;
    sentAt = performance.now();
    scrollTo({ top: goal, behavior });
  };

  return {
    show,
    /** Turning a phone moves everything. A part the visitor was looking at comes back into view. */
    whenTurned(current: () => HTMLElement | undefined) {
      addEventListener('scroll', () => {
        // Turning the phone can scroll the page too, when only the window or only the page has its new width.
        // The visitor hasn't left the part then.
        if (page.clientWidth !== width || innerWidth !== windowWidth) return;
        const part = current();
        if (part && !isScrolling()) isWatched = isClear(part);
      }, { passive: true });
      // A resize event can come while the page still has its old width, and no other follows. This waits for the new one.
      new ResizeObserver(() => {
        if (page.clientWidth === width) return;
        width = page.clientWidth;
        windowWidth = innerWidth;
        const part = current();
        if (part && isWatched) show(part, 'instant');
      }).observe(page);
    },
  };
}
