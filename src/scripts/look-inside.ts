import { close, COLS, createLiquid, flow, hole, open, pour, ROWS, settle, type Liquid } from '../lib/liquid';
import type { Stage } from './stage';

type Spot = [x: number, y: number];

/** Opening and closing take about half a second each, and the cursor's trail heals in eight tenths. By now it's all over, whether or not the browser drew it. */
const longest = 1_000;
/** A press this long looks inside. If the finger has moved farther than this meanwhile, in pixels, it's a swipe. */
const [hold, swipe] = [160, 8];
/** How wide the cursor parts the picture, and how much that swells, in cells */
const [width, swell] = [21, 1.6];
/** A slow hand moves the cursor a pixel at a time, this many ms apart. The liquid doesn't heal in between. */
const linger = 100;

const isTurned = (slab: Element) => slab.classList.contains('turning');

/** The picture on the slab parts around the cursor, and opens all the way with the button or a finger held on it */
export function mountLookInside(slab: HTMLElement, stage: Stage): void {
  const projects = [...document.querySelectorAll('.stage article')].map((project) => ({
    title: project.querySelector('h2')!.textContent!.trim(),
    button: project.querySelector<HTMLElement>('[data-look]')!,
    link: project.querySelector<HTMLAnchorElement>('.cap a')!,
    picture: slab.querySelector<HTMLImageElement>(`[data-front="${(project as HTMLElement).dataset.project}"]`)!,
  }));
  const skin = mountSkin(slab.querySelector('canvas')!);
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

  const picture = () => projects[stage.current()]!.picture;
  const canMove = () => !calm.matches && picture().complete && picture().naturalWidth > 0;

  /** Goes to the end of what was asked last, at once */
  const finish = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    settle(liquid);
    // Open, it stays ready for closing
    if (!liquid.opened) skin.clear();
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
    if (!skin.fit(picture())) return finish();
    // Until the picture is ready the slab stays as it is, and the liquid waits
    const isReady = skin.isReady();
    const state = flow(liquid, isReady ? (now - last) / 1000 : 0, now);
    last = now;
    const isMoving = follow(now) || state === 'moving';
    if (!isMoving) return finish();
    if (isReady) {
      skin.draw(liquid);
      slab.dataset.inside = 'parting';
    }
    frame = requestAnimationFrame(move);
  };

  const run = () => {
    if (!canMove()) return finish();
    clearTimeout(timer);
    timer = setTimeout(finish, longest);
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

  /** Where an event is on the face, in cells */
  const spotOf = ({ clientX, clientY, offsetX, offsetY, target }: PointerEvent): Spot => {
    const { left, top, width, height } = slab.getBoundingClientRect();
    // On a turned slab only the browser knows. What it hits there covers the whole face.
    const { clientWidth, clientHeight } = target as HTMLElement;
    const [x, y] = isTurned(slab) ? [offsetX / clientWidth, offsetY / clientHeight] : [(clientX - left) / width, (clientY - top) / height];
    return [x * COLS, y * ROWS];
  };

  stage.onChange(shut);
  calm.addEventListener('change', () => {
    if (calm.matches) finish();
  });

  projects.forEach(({ button, link }, index) => {
    button.addEventListener('click', () => {
      // A screen reader can press the button of a project that isn't on screen
      if (index !== stage.current()) stage.seek(index, true);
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
    path.push(spotOf(event));
    movedAt = performance.now();
    run();
  });
  slab.addEventListener('pointerleave', () => {
    if (frame) follow(performance.now());
    path = null;
  });

  slab.addEventListener('click', (event) => {
    if (pointer !== 'mouse' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    projects[stage.current()]!.link.click();
  });

  slab.addEventListener('pointerdown', (event) => {
    pointer = event.pointerType;
    if (pointer === 'mouse' || !event.isPrimary) return;
    letGo();
    if (liquid.opened) return;
    const from = spotOf(event);
    const isHeld = () => {
      press!.isLooking = true;
      look(true, from);
    };
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(isHeld, hold), isLooking: false };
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

/**
 * Where a picture goes on a canvas that stands in for it, along one side. Browsers put a picture on the screen's whole pixels,
 * and Safari puts a canvas on the page's. So the canvas starts and ends on both, just outside the face, which cuts it.
 */
function layOut(from: number, to: number, size: number, density: number) {
  const unit = Number.isInteger(density) ? 1 : 1 / density;
  // The sums can be a hair off a whole number
  const [start, end] = [Math.floor(from / unit + 0.001) * unit, Math.ceil(to / unit - 0.001) * unit];
  const pixel = (place: number) => Math.round(place * density) - Math.round(start * density);
  const middle = (from + to) / 2;
  return { start: start - from, length: end - start, pixels: pixel(end), first: pixel(middle - size / 2), last: pixel(middle + size / 2) };
}

/** Draws a picture just as the page shows it, with the liquid's holes in it */
function mountSkin(canvas: HTMLCanvasElement) {
  const front = canvas.getContext('2d')!;
  const mask = document.createElement('canvas');
  [mask.width, mask.height] = [COLS, ROWS];
  const holes = mask.getContext('2d')!;
  const pixels = holes.createImageData(COLS, ROWS);

  let layout = '';
  let source: CanvasImageSource | null = null;
  let place: [x: number, y: number, width: number, height: number] = [0, 0, 0, 0];

  return {
    /** Gets the canvas ready for a picture, and says whether there's any room for it */
    fit(picture: HTMLImageElement): boolean {
      const face = canvas.parentElement!;
      // Turned, the face has another shape on the screen. Then a pixel more or less can't be seen.
      const { left, top, right, bottom, width, height } = isTurned(face.parentElement!) ? new DOMRect(0, 0, face.offsetWidth, face.offsetHeight) : face.getBoundingClientRect();
      if (!width || !height) return false;
      // Zoomed in with two fingers, the picture has more to show
      const density = devicePixelRatio * Math.min(3, Math.ceil((visualViewport?.scale ?? 1) - 0.01));
      // Its own width and height come rounded, but the page has them in full
      const [wide, tall] = ['width', 'height'].map((name) => Number(picture.getAttribute(name))) as [number, number];
      const scale = Math.max(width / wide, height / tall);
      const [x, y] = [layOut(left, right, wide * scale, density), layOut(top, bottom, tall * scale, density)];

      const now = JSON.stringify([picture.currentSrc, x, y]);
      if (now === layout) return true;
      layout = now;
      source = null;
      place = [x.first, y.first, x.last - x.first, y.last - y.first];
      const take = (from: CanvasImageSource) => {
        if (now !== layout) return;
        source = from;
        [canvas.width, canvas.height] = [x.pixels, y.pixels];
        Object.assign(canvas.style, { left: `${x.start}px`, top: `${y.start}px`, width: `${x.length}px`, height: `${y.length}px` });
        front.imageSmoothingQuality = 'medium';
      };
      const [resizeWidth, resizeHeight] = [place[2], place[3]];
      // Firefox makes a picture smaller with more care on a page than on a canvas, but as a bitmap it comes out the same
      if ('imageSmoothingQuality' in front) take(picture);
      else createImageBitmap(picture)
        .then((whole) => (whole.width > resizeWidth ? createImageBitmap(whole, { resizeWidth, resizeHeight, resizeQuality: 'high' }) : whole))
        .then(take, () => take(picture));
      return true;
    },
    /** In Firefox the picture takes a moment */
    isReady: () => source !== null,
    draw(liquid: Liquid): void {
      if (!source) return;
      for (let row = 0, at = 3; row < ROWS; row++) for (let col = 0; col < COLS; col++, at += 4) pixels.data[at] = hole(liquid, col, row) * 255;
      holes.putImageData(pixels, 0, 0);
      front.globalCompositeOperation = 'source-over';
      front.clearRect(0, 0, canvas.width, canvas.height);
      front.drawImage(source, ...place);
      front.globalCompositeOperation = 'destination-out';
      front.drawImage(mask, 0, 0, canvas.width, canvas.height);
    },
    clear() {
      layout = '';
      source = null;
    },
  };
}
