import {
  accuracy, canRestart, hit, miss, ROUND_MS, secondsPerHit, start, TARGET_MS, tick,
  type AimState, type Over, type Playing,
} from '../lib/aim-round';
import { fitLine } from '../lib/fit-line';
import {
  brushLetters, carryLetter, releaseLetters, scatter, step, tapLetter, throwLetter, type Bounds, type Letter,
} from '../lib/letters';
import { resting, spring, type Spring } from '../lib/spring';
import { createDust } from './dust';
import { giveFocus } from './focus';
import { fitToFont } from './late-font';

// After a pause, dust and water carry on from where they were and don't leap
const longestFrame = 0.032;
/** When a frame is this late, the browser has stopped drawing */
const lateFrame = 1000;

/** How much of the first screen has to show for a round, or of the window if that's shorter */
const enoughToPlay = 0.35;
/** The least room between a target and the bar, the tally or an edge, in px */
const dotMargin = 14;

/** A pointer that hasn't moved for this many ms is still, whatever its last speed was */
const stillAfter = 80;
/** A press that never moves this many px is a tap */
const smallestDrag = 6;

/** HENRY, five letters to throw, and the dot that starts a 15-second aim round */
export function mountHenry(section: HTMLElement): void {
  const find = (selector: string) => section.querySelector<HTMLElement>(selector)!;
  const bar = document.querySelector<HTMLElement>('.bar')!;
  const [title, name, dot, foot, tally] = ['.title', '.name', '[data-dot]', '.foot', '[data-tally]'].map(find) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const glyphs = [...name.querySelectorAll('b')];
  const play = find('[data-go]');
  const [timeBar, label] = [play.querySelector('i')!, play.querySelector('span')!];
  const invitation = label.textContent;
  const dotInvitation = dot.getAttribute('aria-label')!;
  const cover = find('.cover');
  const [result, score, status] = [find('[data-result]'), find('[data-score]'), find('[role="status"]')];
  const glass = createGlass(section.querySelector('.glass')!);
  const dust = createDust(section.querySelector('[data-dust]')!);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let state: AimState = { phase: 'ready' };
  const letters: Letter[] = glyphs.map(() => ({
    x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, homeX: 0, homeY: 0, width: 0, height: 0, free: 0, squash: 0, squashAngle: 0, held: false,
  }));
  const bounds: Bounds = { width: 0, top: 0, bottom: 0 };
  /** The dot's middle, measured from the section's corner like everything else */
  let dotHome = { x: 0, y: 0 };
  let dotAt = dotHome;
  const shape = () => [section.offsetWidth, section.offsetHeight, foot.offsetTop].join();
  let laidOutFor = '';

  const pointer = { x: 0, y: 0, vx: 0, vy: 0, at: 0, movedAt: 0 };
  let hand: { letter: Letter; pointerId: number; gripX: number; gripY: number; fromX: number; fromY: number; hasMoved: boolean } | null = null;

  let frame = 0;
  let lastFrame = 0;
  let deadline = 0;
  let alarm = 0;
  let countdown: Animation | undefined;

  /* Drawing. The styles say where everything rests, and transforms only add how far it is from there. */

  const draw = () => {
    letters.forEach(({ x, y, homeX, homeY, angle, squash, squashAngle }, index) => {
      const isHome = x === homeX && y === homeY && !angle && !squash;
      glyphs[index]!.style.transform = isHome
        ? ''
        : `translate(${x - homeX}px, ${y - homeY}px) rotate(${squashAngle}rad) scale(${1 - squash}, ${1 + squash}) rotate(${angle - squashAngle}rad)`;
    });
  };
  const moveDot = (to: { x: number; y: number }) => {
    dotAt = to;
    dot.style.transform = to === dotHome ? '' : `translate(${to.x - dotHome.x}px, ${to.y - dotHome.y}px)`;
  };
  const sendHome = () => {
    hand = null;
    releaseLetters(letters);
    for (const letter of letters) Object.assign(letter, { x: letter.homeX, y: letter.homeY, angle: 0, squash: 0 });
  };

  const isGone = ({ x, y, width, height }: Letter) => {
    const size = Math.hypot(width, height);
    return x < -size || x > bounds.width + size || y < -size || y > section.clientHeight + size;
  };

  /** Puts everything where it would have ended up, without waiting for another frame */
  const settle = () => {
    cancelAnimationFrame(frame);
    clearTimeout(deadline);
    frame = 0;
    glass.settle();
    dust.draw(Infinity);
    if (state.phase !== 'playing' || calm.matches) sendHome();
    draw();
  };
  const wake = () => {
    if (!frame) {
      lastFrame = performance.now();
      frame = requestAnimationFrame(drawFrame);
    }
    clearTimeout(deadline);
    deadline = window.setTimeout(settle, lateFrame);
  };
  const drawFrame = (now: number) => {
    const dt = Math.min(longestFrame, Math.max(0, now - lastFrame) / 1000);
    frame = 0;
    if (hand) carry(hand, dt);
    const isPlaying = state.phase === 'playing';
    // Letters that have left the screen stay there until the round is over
    const areFlying = !(isPlaying && letters.every(isGone)) && step(letters, bounds, dt, isPlaying, Math.random);
    if (![areFlying, dust.draw(dt), glass.draw(dt)].includes(true)) return settle();
    draw();
    wake();
    lastFrame = now;
  };

  /* Where things are */

  const layout = () => {
    fitName(title, glyphs, dot, foot);
    // Letters stop where the cover under the bar gets its soft edge. Their ink reaches a little past their boxes.
    const top = parseFloat(getComputedStyle(cover, '::after').top) + glyphs[0]!.offsetHeight * 0.06;
    Object.assign(bounds, { width: section.clientWidth, top, bottom: foot.offsetTop - 6 });
    letters.forEach((letter, index) => {
      const { offsetLeft, offsetTop, offsetWidth: width, offsetHeight: height } = glyphs[index]!;
      Object.assign(letter, { homeX: offsetLeft + width / 2, homeY: offsetTop + height / 2, width, height });
    });
    dotHome = { x: dot.offsetLeft + dot.offsetWidth / 2, y: dot.offsetTop + dot.offsetHeight / 2 };
    laidOutFor = shape();
    if (state.phase === 'playing') {
      if (!hasRoom()) return stop();
      placeDot(state);
      // Letters that had left may be inside a bigger window
      return wake();
    }
    moveDot(dotHome);
    if (!frame) settle();
  };

  /** Where the middle of a target can go: the part of the first screen that shows, clear of the bar, the tally and the edges */
  const playArea = () => {
    const margin = dot.offsetWidth / 2 + dotMargin;
    return {
      margin,
      top: Math.max(0, bar.getBoundingClientRect().bottom) + margin,
      bottom: Math.min(innerHeight, foot.getBoundingClientRect().top) - margin,
    };
  };
  const hasRoom = () => {
    const { height, bottom: end } = section.getBoundingClientRect();
    const { top, bottom } = playArea();
    return bottom >= top && end >= enoughToPlay * Math.min(height, innerHeight);
  };
  const placeDot = ({ target }: Playing) => {
    const { margin, top, bottom } = playArea();
    const area = section.getBoundingClientRect();
    moveDot({ x: margin + target.x * (area.width - 2 * margin), y: top + target.y * (bottom - top) - area.top });
  };

  /* The letters */

  const grab = (event: PointerEvent) => {
    const letter = letters[glyphs.indexOf(event.target as HTMLElement)];
    // Ctrl and click is how a Mac opens a menu
    if (!letter || hand || calm.matches || state.phase !== 'ready' || event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    const { clientX: x, clientY: y, pointerId } = event;
    const area = section.getBoundingClientRect();
    hand = { letter, pointerId, gripX: letter.x - (x - area.left), gripY: letter.y - (y - area.top), fromX: x, fromY: y, hasMoved: false };
    Object.assign(pointer, { x, y, vx: 0, vy: 0, at: event.timeStamp, movedAt: performance.now() });
    letter.held = true;
    // So a pointer that leaves the window still says when it lets go. A script's own events have no pointer to follow.
    if (event.isTrusted) (event.target as HTMLElement).setPointerCapture(pointerId);
    wake();
  };

  const speed = () => (performance.now() - pointer.movedAt > stillAfter ? { vx: 0, vy: 0 } : { vx: pointer.vx, vy: pointer.vy });

  /** Runs on every frame, so the letter also stays in the hand while the page scrolls under it */
  const carry = ({ letter, gripX, gripY }: NonNullable<typeof hand>, dt: number) => {
    const area = section.getBoundingClientRect();
    carryLetter(letter, { x: pointer.x - area.left + gripX, y: pointer.y - area.top + gripY, ...speed() }, bounds, dt);
  };

  /** Thrown if the hand was moving, knocked away if it was only tapped. If the pointer was lost, it goes straight home. */
  const letGo = (isLost: boolean) => {
    if (!hand) return;
    const { letter, hasMoved } = hand;
    const area = section.getBoundingClientRect();
    hand = null;
    letter.held = false;
    if (isLost) releaseLetters([letter]);
    else if (hasMoved) throwLetter(letter, speed().vx, speed().vy);
    else tapLetter(letter, pointer.x - area.left, pointer.y - area.top, Math.random);
    wake();
  };

  const follow = ({ clientX: x, clientY: y, timeStamp: at, pointerId, pointerType, buttons }: PointerEvent) => {
    if (hand && pointerId !== hand.pointerId) return;
    // The release happened where nobody could see it, such as in another window
    if (hand && pointerType === 'mouse' && !(buttons & 1)) return letGo(true);
    const seconds = Math.max(4, at - pointer.at) / 1000;
    const [vx, vy] = [(x - pointer.x) / seconds, (y - pointer.y) / seconds];
    // Half old, half new at 60 readings a second, and just as smooth with a faster mouse
    const share = 1 - 0.5 ** (seconds * 60);
    Object.assign(pointer, { x, y, at, vx: pointer.vx + (vx - pointer.vx) * share, vy: pointer.vy + (vy - pointer.vy) * share, movedAt: performance.now() });
    if (hand) {
      hand.hasMoved ||= Math.hypot(x - hand.fromX, y - hand.fromY) >= smallestDrag;
      return;
    }
    if (calm.matches || state.phase !== 'ready' || pointerType !== 'mouse' || seconds > 0.1) return;
    const area = section.getBoundingClientRect();
    if (brushLetters(letters, { x: x - area.left, y: y - area.top, vx, vy })) wake();
  };

  /* The round */

  const show = (phase: AimState['phase']) => {
    section.dataset.phase = phase;
    result.hidden = phase !== 'over';
    label.textContent = phase === 'over' ? 'Play again' : invitation;
    // It starts a round, and in one it's what to hit
    dot.setAttribute('aria-label', phase === 'playing' ? 'Target' : dotInvitation);
    countdown?.cancel();
    // The browser moves this one by itself, so between hits there's nothing left to draw
    if (phase === 'playing') countdown = timeBar.animate({ transform: ['scaleX(1)', 'scaleX(0)'] }, { duration: ROUND_MS, fill: 'forwards' });
    if (phase === 'playing') play.setAttribute('aria-label', 'Round in progress');
    else play.removeAttribute('aria-label');
    play.setAttribute('aria-disabled', `${phase === 'playing'}`);
  };

  const change = (next: AimState) => {
    const before = state;
    state = next;
    clearTimeout(alarm);
    if (next.phase === 'playing') {
      const shots = next.hits + next.misses;
      tally.textContent = countHits(next) + (shots ? `, ${accuracy(next)}%` : '');
      const from = dotAt;
      if (before.phase !== 'playing') {
        show('playing');
        layout();
        // The window is too small for a round
        if (state !== next) return;
      } else if (before.target !== next.target) placeDot(next);
      const isHit = before.phase !== 'playing' || before.hits < next.hits;
      if (isHit && !calm.matches) dust.burst(from.x, from.y, dotAt.x, dotAt.y);
      // A timer and not a frame, so a round always ends. A rounded clock can be just short of the time, so it waits at least 1 ms.
      const due = Math.min(next.startedAt + ROUND_MS, next.spawnedAt + TARGET_MS) - performance.now();
      alarm = window.setTimeout(() => change(tick(next, performance.now(), Math.random)), Math.max(1, Math.ceil(due)));
      wake();
    } else if (next.phase === 'over' && before !== next) finish(next);
  };

  const clearScreen = () => scatter(letters, dotHome.x, dotHome.y, Math.random, bounds.width);
  /** A shot aimed at the last target mustn't press what the result has put there */
  const isTooSoon = (now: number) => state.phase === 'over' && !canRestart(state, now);

  const begin = () => {
    const now = performance.now();
    if (state.phase === 'playing' || isTooSoon(now)) return;
    // Someone who scrolled away and pressed Play wants to play. At once, so the round never waits for the scrolling.
    if (!hasRoom()) section.scrollIntoView({ behavior: 'instant' });
    hand = null;
    releaseLetters(letters);
    if (!calm.matches) clearScreen();
    status.textContent = 'Round in progress';
    change(start(now, Math.random));
  };

  /** After a round by mouse, Space has to scroll the page again, so the buttons give up the focus. Says if a keyboard has it. */
  const releaseFocus = () => {
    const focused = [dot, play].find((button) => button === document.activeElement);
    if (focused?.matches(':focus-visible')) return true;
    focused?.blur();
    return false;
  };

  const finish = (round: Over) => {
    const isByKeyboard = releaseFocus();
    const percent = accuracy(round);
    const seconds = secondsPerHit(round);
    const each = seconds === null ? [] : [`${seconds.toFixed(2)} s each`];
    show('over');
    moveDot(dotHome);
    sendHome();
    draw();
    score.textContent = percent === null ? 'No shots taken' : [countHits(round), ...each].join(', ');
    status.textContent = percent === null ? 'No shots taken' : [countHits(round), `${percent}%`, ...each].join(', ');
    glass.pour(percent ?? 0);
    if (calm.matches) glass.settle();
    // The dot is gone, so the keyboard needs somewhere to be
    if (isByKeyboard) giveFocus(play);
    wake();
  };

  /** Back to the name, both lines and Play, however far the round or the result had got */
  const stop = () => {
    if (state.phase === 'ready') return;
    releaseFocus();
    change({ phase: 'ready' });
    show('ready');
    status.textContent = '';
    releaseLetters(letters);
    // Before the layout, which puts letters that aren't moving straight home
    if (!calm.matches) wake();
    layout();
  };

  /* What starts it all */

  name.addEventListener('pointerdown', grab);
  // After Select all, the browser would drag the selection instead of the letter. The middle button still scrolls.
  name.addEventListener('mousedown', (event) => {
    if (event.button === 0) event.preventDefault();
  });
  section.addEventListener('pointermove', follow, { passive: true });
  section.addEventListener('pointerup', ({ pointerId }) => {
    if (pointerId === hand?.pointerId) letGo(false);
  });
  for (const type of ['pointercancel', 'lostpointercapture', 'blur']) addEventListener(type, () => letGo(true));
  addEventListener('contextmenu', (event) => {
    if (hand) event.preventDefault();
  });

  section.addEventListener('pointerdown', ({ button, isPrimary, target }) => {
    if (state.phase !== 'playing' || button !== 0 || !isPrimary) return;
    const now = performance.now();
    change(target === dot ? hit(state, now, Math.random) : miss(state, now));
  });
  // A click without a pointer comes from the keyboard. Any other has already counted, when it went down.
  dot.addEventListener('click', ({ detail }) => {
    if (state.phase !== 'playing') begin();
    else if (detail === 0) change(hit(state, performance.now(), Math.random));
  });
  play.addEventListener('click', ({ detail }) => {
    begin();
    if (detail === 0 && state.phase === 'playing') giveFocus(dot);
  });
  find('[data-result] a').addEventListener('click', (event) => {
    if (isTooSoon(performance.now())) event.preventDefault();
  });
  for (const button of [dot, play])
    button.addEventListener('keydown', (event) => {
      if (event.repeat && ['Enter', ' '].includes(event.key)) event.preventDefault();
    });

  // The target keeps to what still shows, and once it has no room there the round is over
  addEventListener('scroll', () => {
    if (state.phase !== 'playing') return;
    if (hasRoom()) placeDot(state);
    else stop();
  }, { passive: true });
  new IntersectionObserver((entries) => {
    if (entries.at(-1)!.isIntersecting) return;
    stop();
    settle();
  }).observe(section);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (state.phase === 'playing') stop();
    settle();
  });
  // Back can bring the page out of memory just as it was left
  addEventListener('pagehide', () => {
    stop();
    settle();
  });

  calm.addEventListener('change', () => {
    settle();
    // The styles show the letters again, in the middle of a round
    if (calm.matches || state.phase !== 'playing') return;
    clearScreen();
    wake();
  });
  addEventListener('resize', layout);
  // The event can come before the last change: a phone settles on its new height, and Play grows or shrinks
  const watcher = new ResizeObserver(() => {
    if (shape() !== laidOutFor) layout();
  });
  watcher.observe(section);
  watcher.observe(foot);
  fitToFont([title], layout);
}

const countHits = ({ hits }: { hits: number }) => `${hits} ${hits === 1 ? 'hit' : 'hits'}`;

/**
 * The stylesheet fits the name to its line, but it only knows how wide Anybody is. Another font, such as the one that
 * stands in until Anybody arrives, has to be measured.
 */
function fitName(title: HTMLElement, glyphs: HTMLElement[], dot: HTMLElement, foot: HTMLElement): void {
  title.style.fontSize = title.style.fontStretch = '';
  const room = foot.clientWidth - 2 * parseFloat(getComputedStyle(foot).paddingLeft);
  const line = dot.offsetLeft + dot.offsetWidth - glyphs[0]!.offsetLeft;
  // The stylesheet's own numbers: the letters are 72% of the type size, and take 56% of the height, or 46% of a short one
  const largest = (innerHeight * (innerHeight < 520 ? 0.46 : 0.56)) / 0.72;
  const isLargest = parseFloat(getComputedStyle(title).fontSize) > largest - 1;
  if (line <= room + 2 && (line >= room - 2 || isLargest)) return;

  const { stretch, size } = fitLine({
    widthAt: (stretch) => {
      Object.assign(title.style, { fontSize: '100px', fontStretch: `${stretch}%` });
      return glyphs.reduce((sum, glyph) => sum + parseFloat(getComputedStyle(glyph).width), 0);
    },
    room,
    ideal: largest,
    max: largest,
    min: innerWidth <= 760 ? 60 : 100,
    tail: (size) => 2 * Math.max(26, Math.min(size * 0.095, 46)) + size * 0.02,
  });
  Object.assign(title.style, { fontSize: `${size}px`, fontStretch: `${stretch}%` });
}

/** The dot as a glass. It fills to a percentage, sloshes, and settles. */
function createGlass(svg: SVGElement) {
  const [water, text] = [svg.querySelector('path')!, svg.querySelector('text')!];
  let level: Spring = { value: 0, velocity: 0 };
  let goal = 0;
  let counted = 0;
  let slosh = 0;
  let time = 0;
  let isPouring = false;

  const paint = () => {
    const top = 200 - level.value * 200;
    const height = level.value > 0.02 ? slosh * slosh * 13 : 0;
    const points = Array.from({ length: 21 }, (_, index) => {
      const x = index * 10;
      return `L${x} ${(top + Math.sin(x / 32 + time / 0.17) * height).toFixed(1)}`;
    });
    water.setAttribute('d', `M0 200${points.join('')}V200Z`);
    // The water swings past the result and back. The number only counts up to it.
    counted = Math.max(counted, Math.min(goal, level.value));
    text.textContent = `${Math.round(counted * 100)}%`;
  };
  const settle = () => {
    if (!isPouring) return;
    isPouring = false;
    level = { value: goal, velocity: 0 };
    counted = 0;
    slosh = 0;
    paint();
  };

  return {
    settle,
    pour(percent: number): void {
      svg.setAttribute('aria-label', `${percent}%`);
      goal = percent / 100;
      isPouring = true;
      // The answer first, in case no frame is ever drawn. The first one starts from empty.
      settle();
      isPouring = true;
      level = { value: 0, velocity: 0 };
      counted = 0;
      slosh = 1;
      time = 0;
    },
    /** Moves the water on by dt seconds, and says whether it's still moving */
    draw(dt: number): boolean {
      if (!isPouring) return false;
      level = spring(level, goal, 38, 6.5, dt);
      slosh = Math.max(0, slosh - dt * 0.42);
      time += dt;
      paint();
      if (!slosh && resting(level, goal, 0.002)) settle();
      return isPouring;
    },
  };
}
