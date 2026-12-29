import { close, COLS, createLiquid, flow, open, pour, ROWS, settle } from '../lib/liquid';
import { isTurned, mountLiquidPicture } from './liquid-picture';
import type { Stage } from './stage';

type Spot = [x: number, y: number];

/** Opening and closing take about half a second each, and the cursor's trail heals in eight tenths. By now it's all over, whether or not the browser drew it. */
const longest = 1_000;
/** A press this long looks inside, and a shorter one is a tap. If the finger has moved farther than this meanwhile, in pixels, it's a swipe. */
const [hold, swipe] = [250, 8];
/** How wide the cursor parts the picture, and how much that swells, in cells */
const [width, swell] = [21, 1.6];
/** A slow hand moves the cursor a pixel at a time, this many ms apart. The liquid doesn't heal in between. */
const linger = 100;

/** The picture on the slab parts around the cursor, and opens all the way with the button or a finger held on it */
export function mountLookInside(slab: HTMLElement, stage: Stage): void {
  const projects = [...document.querySelectorAll('.stage article')].map((project) => ({
    title: project.querySelector('h2')!.textContent!.trim(),
    button: project.querySelector<HTMLElement>('[data-look]')!,
    link: project.querySelector<HTMLAnchorElement>('.cap a')!,
    picture: slab.querySelector<HTMLImageElement>(`[data-front="${(project as HTMLElement).dataset.project}"]`)!,
  }));
  const liquidPicture = mountLiquidPicture(slab.querySelector('canvas')!);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // Whether it was last asked to open is in the liquid, and the button and the slab both follow that
  const liquid = createLiquid();
  let frame = 0;
  let timer = 0;
  let last = 0;
  /** Where the cursor has been since the last frame, starting with where it was then. Null while it's not to part the picture. */
  let path: Spot[] | null = null;
  let movedAt = 0;
  let cursor = '';
  let press: { id: number; x: number; y: number; timer: number; isLooking: boolean } | null = null;
  let pointer = 'mouse';
  /** Whether the last press looked inside, so that letting go doesn't count as a tap too */
  let hasLooked = false;

  const picture = () => projects[stage.current()]!.picture;
  const canMove = () => !calm.matches && picture().complete && picture().naturalWidth > 0;

  /** Goes to the end of what was asked last, at once */
  const finish = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    settle(liquid);
    // Open, it stays ready for closing
    if (!liquid.opened) liquidPicture.clear();
    slab.dataset.inside = liquid.opened ? 'open' : 'closed';
  };

  /** Parts the picture all along the cursor's way, and says whether it did */
  const follow = (now: number) => {
    if (liquid.opened && path) path = [];
    if (!path?.length || (path.length === 1 && now - movedAt > linger)) return false;
    const radius = width + Math.sin(now / 210) * swell;
    let [x, y] = path[0]!;
    for (const [toX, toY] of path) {
      const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y) / 5));
      for (let step = 1; step <= steps; step++) pour(liquid, x + ((toX - x) * step) / steps, y + ((toY - y) * step) / steps, radius);
      [x, y] = [toX, toY];
    }
    path = [[x, y]];
    return true;
  };

  const move = (now: number) => {
    frame = 0;
    // There's no room for it if the slab has just left the page
    if (!liquidPicture.fit(picture())) return finish();
    // Until the picture is ready the slab stays as it is, and the liquid waits
    const isReady = liquidPicture.isReady();
    const state = flow(liquid, isReady ? (now - last) / 1000 : 0, now);
    last = now;
    const isMoving = follow(now) || state === 'moving';
    if (!isMoving) return finish();
    if (isReady) {
      liquidPicture.draw(liquid);
      slab.dataset.inside = 'parting';
    }
    frame = requestAnimationFrame(move);
  };

  const run = () => {
    if (!canMove()) return finish();
    clearTimeout(timer);
    timer = window.setTimeout(finish, longest);
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(move);
  };

  const label = () => {
    projects.forEach(({ title, button }, index) => {
      const word = liquid.opened && index === stage.current() ? 'Close' : button.dataset.look!;
      if (button.textContent === word) return;
      button.textContent = word;
      button.setAttribute('aria-label', `${word} ${title}`);
    });
  };

  const look = (isInside: boolean, from?: Spot) => {
    if (isInside) open(liquid, from);
    else close(liquid);
    label();
    run();
  };

  /** Lets go of a press. If it had opened the slab, that closes. */
  const letGo = () => {
    if (!press) return;
    clearTimeout(press.timer);
    if (press.isLooking && liquid.opened) look(false);
    press = null;
  };

  /** The real picture is back, at once */
  const shut = () => {
    letGo();
    if (path) path = [];
    close(liquid);
    label();
    finish();
  };

  /** Where an event is on the face, in cells. Nowhere if the sum goes wrong, because the liquid would never get there. */
  const spotOf = ({ clientX, clientY, offsetX, offsetY }: PointerEvent): Spot | undefined => {
    const { left, top, width, height } = slab.getBoundingClientRect();
    // On a turned slab only the browser knows. Over a line or a word of the drawing it counts from the corner of the whole drawing, which is the face's.
    const [x, y] = isTurned(slab) ? [offsetX / slab.clientWidth, offsetY / slab.clientHeight] : [(clientX - left) / width, (clientY - top) / height];
    return Number.isFinite(x + y) ? [x * COLS, y * ROWS] : undefined;
  };

  stage.onChange(shut);
  calm.addEventListener('change', () => {
    if (calm.matches) finish();
  });

  projects.forEach(({ button, link }, index) => {
    button.addEventListener('click', () => {
      // A screen reader can press the button of a project that isn't on screen
      if (index !== stage.current()) stage.seek(index, true);
      // The page can rest with the slab partway round, where nobody could read the drawing
      else if (!liquid.opened && isTurned(slab)) stage.seek(index);
      look(!liquid.opened);
    });
    // The next page takes over the real picture. Until it's there, the cursor doesn't part it again.
    link.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      shut();
      path = null;
    });
  });

  slab.addEventListener('pointerenter', () => (path = []));
  addEventListener('pageshow', () => (path = []));
  slab.addEventListener('pointermove', (event) => {
    // When the page scrolls under a cursor at rest, some browsers say it moved
    const isResting = cursor === `${event.clientX} ${event.clientY}`;
    if (event.pointerType !== 'mouse' || isResting || !path || liquid.opened || !canMove()) return;
    const spot = spotOf(event);
    if (!spot) return;
    path.push(spot);
    movedAt = performance.now();
    run();
  });
  slab.addEventListener('pointerleave', () => {
    if (frame) follow(performance.now());
    path = null;
  });

  slab.addEventListener('click', (event) => {
    if (hasLooked || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    projects[stage.current()]!.link.click();
  });

  slab.addEventListener('pointerdown', (event) => {
    pointer = event.pointerType;
    hasLooked = false;
    if (pointer === 'mouse' || !event.isPrimary) return;
    letGo();
    if (liquid.opened) return;
    const from = spotOf(event);
    const isHeld = () => {
      press!.isLooking = hasLooked = true;
      look(true, from);
    };
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: window.setTimeout(isHeld, hold), isLooking: false };
  });
  // A second finger is there to zoom
  addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) letGo();
  });
  addEventListener('pointermove', ({ pointerId, clientX, clientY }) => {
    cursor = `${clientX} ${clientY}`;
    if (press?.id === pointerId && !press.isLooking && Math.hypot(clientX - press.x, clientY - press.y) > swipe) letGo();
  }, { passive: true });
  for (const type of ['pointerup', 'pointercancel'] as const)
    addEventListener(type, ({ pointerId }) => {
      if (press?.id === pointerId) letGo();
    });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) letGo();
  });
  // A long press would bring up the browser's own menu
  slab.addEventListener('contextmenu', (event) => {
    if (pointer !== 'mouse') event.preventDefault();
  });
}
