import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { site } from '../../src/data/site';
import { contrast } from '../../src/lib/contrast';

const lines = site.greeting.slice(1);
/** The brief's four, which stand for every shape of screen */
const screens = [[1366, 650], [360, 740], [320, 568], [740, 360]] as const;
const moreScreens = [
  ...screens, [1366, 768], [1366, 540], [1920, 1080], [2560, 1300], [1024, 640], [768, 1024], [844, 390], [320, 454],
  [341, 162], [320, 256], [480, 322], [500, 360], [568, 232], [640, 300], [274, 720],
] as const;

const hero = (page: Page) => page.locator('#henry');
/** It starts a round, and in one it's the target */
const dot = (page: Page) => page.getByRole('button', { name: /^(Start the 15-second aim round|Target)$/ });
const play = (page: Page) => page.locator('[data-go]');
const letters = (page: Page) => page.locator('#henry b');
const result = (page: Page) => page.locator('[data-result]');
const status = (page: Page) => page.locator('#henry').getByRole('status');
const expectPhase = (page: Page, phase: 'ready' | 'playing' | 'over') => expect(hero(page)).toHaveAttribute('data-phase', phase);

async function open(page: Page, path = '/creative/') {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}

/** Opens the page with a clock the test controls */
async function openWithClock(page: Page) {
  await page.clock.install();
  await open(page);
}

const shoot = (el: Locator, init = {}) =>
  el.dispatchEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerType: 'mouse', ...init });

type Box = { name: string; left: number; right: number; top: number; bottom: number };

const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.locator(selector).evaluateAll((all) =>
    all.filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { name: el.ariaLabel || el.textContent!.trim().slice(0, 24) || el.tagName, left, right, top, bottom };
    }),
  );

/** Everything is inside the hero, and nothing touches anything else */
async function expectTidy(page: Page, selector: string, count: number, when: string) {
  const all = await boxes(page, selector);
  expect(all.length, `${when}: ${all.map(({ name }) => name)}`).toBe(count);
  const { width } = page.viewportSize()!;
  const [{ top, bottom } = { top: 0, bottom: 0 }] = await boxes(page, '#henry');
  for (const [index, a] of all.entries()) {
    const isIn = a.left >= -0.5 && a.right <= width + 0.5 && a.top >= top - 0.5 && a.bottom <= bottom + 0.5;
    expect(isIn, `${when}: ${a.name} is cut, ${JSON.stringify({ ...a, hero: { top, bottom }, width })}`).toBe(true);
    for (const b of all.slice(index + 1)) {
      // Letters stand edge to edge, and their boxes are rounded
      const apart = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      expect(apart, `${when}: ${a.name} touches ${b.name}`).toBe(true);
    }
  }
}

const places = async (page: Page) => (await boxes(page, '#henry b')).map(({ left, top }) => ({ left, top }));

/** A letter that turns gets a wider box, so its sides can stay put while it flies. Its middle can't. */
const middles = async (page: Page) =>
  (await boxes(page, '#henry b')).map(({ left, right, top, bottom }) => ({ x: (left + right) / 2, y: (top + bottom) / 2 }));

type Place = { left: number; top: number };

/** How far from home the furthest letter is */
async function furthest(page: Page, homes: Place[]) {
  const now = await places(page);
  if (now.length !== homes.length) return Infinity;
  return Math.max(...now.map(({ left, top }, index) => Math.hypot(left - homes[index]!.left, top - homes[index]!.top)));
}

async function expectAtHome(page: Page, homes: Place[]) {
  await expect.poll(() => furthest(page, homes), { timeout: 8_000 }).toBeLessThan(1);
  // Upright too: at rest nothing is moved at all
  for (const letter of await letters(page).all()) await expect(letter).toHaveCSS('transform', 'none');
}

/** HENRY, both lines and Play are all there to read and press */
async function expectReady(page: Page) {
  await expectPhase(page, 'ready');
  await expect(letters(page)).toHaveText(['H', 'E', 'N', 'R', 'Y']);
  for (const letter of await letters(page).all()) await expect(letter).toBeVisible();
  for (const line of lines) await expect(hero(page).getByText(line)).toBeVisible();
  await expect(dot(page)).toBeVisible();
  await expect(play(page)).toHaveAccessibleName('Play, 15 seconds');
  await expect(result(page)).toBeHidden();
}

/** Presses on a letter with the mouse, moves it, and lets go while still moving */
async function throwLetter(page: Page, index: number, byX: number, byY: number) {
  const { x, y, width, height } = (await letters(page).nth(index).boundingBox())!;
  // The Y is empty near its lower corners, so aim for the middle
  const [fromX, fromY] = [x + width / 2, y + height * 0.4];
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(fromX + (byX * i) / 6, fromY + (byY * i) / 6);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();
}

test.describe('at rest', () => {
  test('waits for the visitor', async ({ page }) => {
    await page.clock.install();
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      await open(page);
      const before = await places(page);
      await page.clock.runFor(3_000);
      await expectReady(page);
      expect(await places(page)).toEqual(before);
      await expectTidy(page, '#henry b, [data-dot], [data-line], [data-go]', 8, `${width} × ${height}`);
      for (const box of await boxes(page, '#henry b, [data-dot], [data-line], [data-go]')) expect(box.bottom).toBeLessThanOrEqual(height);
    }
  });

  test('the dot is big enough', async ({ page }) => {
    for (const [width, height] of moreScreens) {
      await page.setViewportSize({ width, height });
      await open(page);
      const box = (await dot(page).boundingBox())!;
      // Firefox gives 51.99998
      expect(Math.min(box.width, box.height), `${width} × ${height}`).toBeGreaterThan(51.99);
    }
  });

  test('nothing jumps when the script starts', async ({ page, context }) => {
    // The same page, but its own scripts never run. The one in the head does.
    const still = await context.newPage();
    await still.route('**/creative/', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('<script type="module"', '<script type="text/plain"');
      expect(body).toContain('text/plain');
      await route.fulfill({ response, body });
    });
    const pieces = '#henry b, [data-dot], [data-line], [data-hint], [data-go]';
    for (const [width, height] of [...moreScreens, [390, 844], [430, 932]]) {
      for (const each of [page, still]) {
        await each.setViewportSize({ width, height });
        await open(each);
      }
      const [now, before] = [await boxes(page, pieces), await boxes(still, pieces)];
      expect(now.length).toBe(before.length);
      now.forEach((box, index) => {
        for (const side of ['left', 'right', 'top', 'bottom'] as const)
          expect(Math.abs(box[side] - before[index]![side]), `${side} of ${box.name} at ${width} × ${height}`).toBeLessThan(0.1);
      });
    }
  });

  test('on phones the letters keep apart, and still fill the line', async ({ page }) => {
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [430, 932]] as const) {
      await page.setViewportSize({ width, height });
      await open(page);
      await expect(letters(page).first()).toHaveCSS('font-stretch', '60%');
      const all = await boxes(page, '#henry b, [data-dot]');
      expect(all[0]!.left, `${width}`).toBeCloseTo(16, 0);
      expect(all.at(-1)!.right, `${width}`).toBeCloseTo(width - 16, 0);
    }
  });

  test('HENRY is one heading', async ({ page }) => {
    await openWithClock(page);
    const heading = page.locator('#henry').getByRole('heading');
    await expect(heading).toHaveCount(1);
    await expect(heading).toHaveAccessibleName('Henry');
    await dot(page).click();
    await expect(heading).toHaveAccessibleName('Henry');
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect(heading).toHaveAccessibleName('Henry');
  });

  test('draws nothing while nothing moves', async ({ page, isMobile }) => {
    // The clock first, because it brings its own frames
    await page.clock.install();
    await page.addInitScript(() => {
      const count = { frames: 0 };
      const request = window.requestAnimationFrame;
      window.requestAnimationFrame = (callback) => (count.frames++, request.call(window, callback));
      Object.assign(window, { count });
    });
    const frames = () => page.evaluate(() => (window as unknown as { count: { frames: number } }).count.frames);
    const expectStill = async (when: string) => {
      const before = await frames();
      await page.waitForTimeout(500);
      expect(await frames(), when).toBe(before);
    };
    await open(page);
    expect(await frames()).toBe(0);
    if (!isMobile) {
      const homes = await places(page);
      await throwLetter(page, 1, 200, 60);
      await page.waitForTimeout(100);
      expect(await frames()).toBeGreaterThan(3);
      await expectAtHome(page, homes);
      await expectStill('after a throw');
    }
    await dot(page).dispatchEvent('click');
    await shoot(dot(page));
    const before = await frames();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await page.clock.runFor(5_000);
    expect(await frames() - before).toBeGreaterThan(100);
    await expectStill('on the result');
  });
});

test.describe('throwing letters', () => {
  test.skip(({ isMobile }) => isMobile, 'for laptops');

  test('a thrown letter comes back', async ({ page }) => {
    await open(page);
    const homes = await places(page);
    await throwLetter(page, 1, 260, 40);
    const thrown = (await places(page))[1]!;
    expect(Math.hypot(thrown.left - homes[1]!.left, thrown.top - homes[1]!.top)).toBeGreaterThan(100);
    await page.waitForTimeout(6_000);
    await expectAtHome(page, homes);
    await expectReady(page);
  });

  test('every letter can be thrown at every edge', async ({ page }) => {
    test.setTimeout(90_000);
    await openWithClock(page);
    const homes = await places(page);
    const bar = (await page.getByRole('banner').boundingBox())!;
    const [words] = await boxes(page, '[data-line]');
    for (const [byX, byY] of [[-700, 0], [700, 0], [0, -400], [0, 400], [500, 300]] as const) {
      for (const index of [0, 1, 2, 3, 4]) {
        await throwLetter(page, index, byX, byY);
        // Turned letters have empty corners, so this is about their middles
        for (const { left, right, top, bottom } of await boxes(page, '#henry b')) {
          expect((left + right) / 2).toBeGreaterThan(0);
          expect((left + right) / 2).toBeLessThan(1366);
          expect((top + bottom) / 2).toBeGreaterThan(bar.height);
          expect((top + bottom) / 2).toBeLessThan(words!.top);
        }
      }
    }
    // After this many throws the letters go on pushing each other for seconds. A busy computer draws them in slow motion,
    // so the page's clock counts the time.
    await page.clock.runFor(8_000);
    expect(await furthest(page, homes)).toBeLessThan(1);
    await expectAtHome(page, homes);
  });

  test('a letter in the hand stays inside the walls, and under the pointer', async ({ page }) => {
    await open(page);
    const { x, y, width, height } = (await letters(page).nth(2).boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 60, y + height / 2 + 20, { steps: 4 });
    await expect.poll(async () => Math.round((await letters(page).nth(2).boundingBox())!.x + (await letters(page).nth(2).boundingBox())!.width / 2))
      .toBeCloseTo(Math.round(x + width / 2 + 60), -1);
    // Out through the side of the window, and let go there
    await page.mouse.move(1_600, y, { steps: 5 });
    await page.waitForTimeout(60);
    const held = (await letters(page).nth(2).boundingBox())!;
    expect(held.x + held.width / 2).toBeLessThan(1_366);
    await page.mouse.up();
    await page.mouse.move(600, 600);
    const homes = await places(page);
    await page.waitForTimeout(250);
    expect(await places(page)).not.toEqual(homes); // it's flying, not stuck to the pointer
  });

  test('a letter that was carried and put down drifts home', async ({ page }) => {
    await open(page);
    const homes = await places(page);
    const { x, y, width, height } = (await letters(page).nth(1).boundingBox())!;
    await page.mouse.move(x + width / 3, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 3 + 20, y + height / 2 - 30, { steps: 5 });
    await page.waitForTimeout(200);
    const before = (await places(page))[1]!;
    await page.mouse.up();
    await page.waitForTimeout(100);
    const after = (await places(page))[1]!;
    expect(Math.hypot(after.left - before.left, after.top - before.top)).toBeLessThan(15);
    await expectAtHome(page, homes);
  });

  test('a tap knocks a letter', async ({ page }) => {
    await openWithClock(page);
    const homes = await places(page);
    const { x, y, height } = (await letters(page).nth(0).boundingBox())!;
    await page.mouse.click(x + 20, y + height / 2);
    // Away from the pointer, so into the next one, which takes most of the push
    await page.clock.runFor(200);
    expect((await places(page))[1]!.left - homes[1]!.left).toBeGreaterThan(20);
    await page.clock.runFor(8_000);
    await expectAtHome(page, homes);
  });

  test('selected text does not get in the way', async ({ page }) => {
    await open(page);
    await page.keyboard.press('ControlOrMeta+a');
    await throwLetter(page, 1, 260, 40);
    const [, thrown] = await places(page);
    await expect.poll(async () => (await places(page))[1]!.left).not.toBe(thrown!.left);
    expect(await page.evaluate(() => getSelection()!.toString())).not.toContain('HENRY');
  });

  test('only the main button is kept from the browser', async ({ page }) => {
    await open(page);
    // The middle one scrolls the page
    for (const [button, isAllowed] of [[0, false], [1, true], [2, true]] as const) {
      const wentThrough = await letters(page).nth(1).evaluate((letter, button) => letter.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button })), button);
      expect(wentThrough, `button ${button}`).toBe(isAllowed);
    }
  });

  test('a letter in the hand gets no menu', async ({ page }) => {
    await open(page);
    const isShown = () => letters(page).first().evaluate((letter) => letter.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
    expect(await isShown()).toBe(true);
    const { x, y, width, height } = (await letters(page).first().boundingBox())!;
    await page.mouse.move(x + width / 4, y + height / 2);
    await page.mouse.down();
    expect(await isShown()).toBe(false);
    await page.mouse.up();
    expect(await isShown()).toBe(true);
  });

  test('losing the pointer lets go', async ({ page }) => {
    await open(page);
    const homes = await places(page);
    for (const lose of ['blur', 'pointercancel']) {
      const { x, y, width, height } = (await letters(page).first().boundingBox())!;
      await page.mouse.move(x + width / 4, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width / 4 + 90, y + height / 2, { steps: 3 });
      await page.evaluate((type) => {
        const event = type === 'blur' ? new Event(type) : new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true });
        dispatchEvent(event);
      }, lose);
      // Still pressed, still moving, and the letter goes home without it
      await page.mouse.move(700, 400, { steps: 3 });
      await expectAtHome(page, homes);
      await page.mouse.up();
    }
  });

  test('the wheel scrolls the page over the letters, the dot and a round', async ({ page }) => {
    await open(page);
    const spots = [letters(page).nth(2), dot(page), play(page)];
    for (const isPlaying of [false, true]) {
      if (isPlaying) await dot(page).click();
      for (const spot of spots) {
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        const { x, y, width, height } = (await spot.boundingBox())!;
        if (x < 0 || y < 0 || x > 1_300) continue; // a letter that has left the screen
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.wheel(0, 100);
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
      }
    }
    await expectPhase(page, 'playing');
  });

  test('scrolling past still letters leaves them still', async ({ page }) => {
    await open(page);
    const { x, y, width, height } = (await letters(page).nth(2).boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, i % 2 ? -200 : 200);
      await page.waitForTimeout(80);
      for (const letter of await letters(page).all()) await expect(letter).toHaveCSS('transform', 'none');
    }
  });
});

test.describe('the round', () => {
  test('counts hits, misses and accuracy', async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await expectPhase(page, 'playing');
    await expect(hero(page).getByText('0 hits', { exact: true })).toBeVisible();
    await shoot(dot(page));
    await expect(hero(page).getByText('1 hit, 100%', { exact: true })).toBeVisible();
    await shoot(dot(page));
    await shoot(hero(page));
    await expect(hero(page).getByText('2 hits, 67%', { exact: true })).toBeVisible();
    for (const line of lines) await expect(hero(page).getByText(line)).toBeHidden();
    await expectPhase(page, 'playing');
  });

  test('a real press on the dot counts once', async ({ page }) => {
    // Every target lands in the same place, so the button is let go over the next one
    await page.addInitScript(() => (Math.random = () => 0.5));
    await openWithClock(page);
    const press = async () => {
      const { x, y, width, height } = (await dot(page).boundingBox())!;
      await page.mouse.click(x + width / 2, y + height / 2);
    };
    await press();
    await expect(page.locator('[data-tally]')).toHaveText('0 hits');
    for (const tally of ['1 hit, 100%', '2 hits, 100%', '3 hits, 100%']) {
      await press();
      await expect(page.locator('[data-tally]')).toHaveText(tally);
    }
    // And one beside it is one miss
    const { x, y, width } = (await dot(page).boundingBox())!;
    await page.mouse.click(x > page.viewportSize()!.width / 2 ? x - 30 : x + width + 30, y);
    await expect(page.locator('[data-tally]')).toHaveText('3 hits, 75%');
  });

  test('the dot says what a press does, before a round and in one', async ({ page }) => {
    await openWithClock(page);
    const button = page.locator('[data-dot]');
    await expect(button).toHaveAccessibleName('Start the 15-second aim round');
    await button.click();
    await expectPhase(page, 'playing');
    await expect(button).toHaveAccessibleName('Target');
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await expect(button).toHaveAccessibleName('Start the 15-second aim round');
  });

  test('starts from Play too', async ({ page }) => {
    await openWithClock(page);
    await play(page).click();
    await expectPhase(page, 'playing');
    await expect(hero(page).getByText('0 hits', { exact: true })).toBeVisible();
    await play(page).click({ force: true });
    await expectPhase(page, 'playing');
  });

  test('Play becomes the time bar, and shrinks to nothing', async ({ page }) => {
    await openWithClock(page);
    await play(page).click();
    await expect.poll(async () => Math.round((await play(page).boundingBox())!.height)).toBe(12);
    const left = () => page.evaluate(() => {
      const [track, bar] = [document.querySelector('[data-go]')!, document.querySelector('[data-go] i')!];
      return bar.getBoundingClientRect().width / track.getBoundingClientRect().width;
    });
    // The browser runs the bar by its own clock, not the test's
    const early = await left();
    await page.waitForTimeout(1_500);
    const late = await left();
    expect(early).toBeGreaterThan(0.75);
    expect(early - late).toBeGreaterThan(0.09);
    expect(early - late).toBeLessThan(0.2);
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect.poll(async () => (await play(page).boundingBox())!.height).toBeGreaterThanOrEqual(46);
    await expect(play(page)).toHaveText('Play again');
  });

  test('shows the result', async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await shoot(dot(page));
    await shoot(dot(page));
    await shoot(hero(page));
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await page.clock.runFor(5_000);
    await expect(page.locator('[data-accuracy]')).toHaveText('67%');
    await expect(page.locator('[data-accuracy]')).toHaveCSS('fill', 'rgb(20, 20, 20)');
    await expect(page.locator('[data-score]')).toHaveText(/^2 hits, \d\.\d\d s each$/);
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See the real game' })).toHaveAttribute('href', '/projects/precision-arena/');
    for (const line of lines) await expect(hero(page).getByText(line)).toBeVisible();
  });

  test('the result is exact', async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await shoot(dot(page));
    await page.clock.runFor(15_000);
    await page.clock.runFor(6_000);
    await expect(page.locator('[data-accuracy]')).toHaveText('100%');
    await expect(page.locator('[data-score]')).toHaveText(/^1 hit, \d\.\d\d s each$/);
  });

  test('the number in the glass only counts up to the result, while the water swings past it', async ({ page }) => {
    test.setTimeout(60_000); // the test clock is slow in WebKit
    await openWithClock(page);
    /** Finishes a round that starts on the first shot, and says what the glass showed from then on */
    const finish = async (misses: number) => {
      for (let i = 0; i < 2; i++) await shoot(dot(page));
      for (let i = 0; i < misses; i++) await shoot(hero(page));
      await page.evaluate(() => {
        const [number, water] = ['.glass text', '.glass path'].map((part) => document.querySelector(part)!);
        const seen: { number: number; water: number }[] = ((window as any).seen = []);
        (window as any).watcher?.disconnect();
        const watcher = ((window as any).watcher = new MutationObserver(() => {
          const heights = [...water!.getAttribute('d')!.matchAll(/L[\d.]+ (-?[\d.]+)/g)].map(([, y]) => +y!);
          seen.push({ number: parseInt(number!.textContent!), water: 100 - heights.reduce((sum, y) => sum + y, 0) / heights.length / 2 });
        }));
        watcher.observe(number!, { childList: true, characterData: true, subtree: true });
      });
      await page.clock.runFor(15_000);
      await page.clock.runFor(6_000);
      return page.evaluate(() => (window as any).seen as { number: number; water: number }[]);
    };

    await dot(page).click();
    await finish(0);
    await play(page).click();
    // After 100%, a lower one
    const seen = await finish(2);
    const numbers = seen.map(({ number }) => number);
    // The answer comes first, in case no frame is ever drawn
    const counted = numbers.slice(numbers.indexOf(Math.min(...numbers)));
    await expect(page.locator('[data-accuracy]')).toHaveText('50%');
    expect(Math.max(...numbers)).toBe(50);
    expect(counted[0]).toBeLessThan(10);
    expect(counted).toEqual(counted.toSorted((a, b) => a - b));
    expect(new Set(counted).size).toBeGreaterThan(10);
    expect(Math.max(...seen.map(({ water }) => water))).toBeGreaterThan(55);
  });

  test('says so when nobody shoots', async ({ page }) => {
    await openWithClock(page);
    await play(page).click();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect(result(page).getByText('No shots taken')).toBeVisible();
  });

  test("a late shot can't restart it", async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await page.clock.runFor(15_000);
    // The clock keeps running by itself, so the click has to come at once
    await play(page).dispatchEvent('click', { detail: 1 });
    await expectPhase(page, 'over');
    await page.clock.runFor(500);
    await play(page).click();
    await expectPhase(page, 'playing');
    await expect(hero(page).getByText('0 hits', { exact: true })).toBeVisible();
    await expect(result(page)).toBeHidden();
  });

  test("a late shot can't open the real game", async ({ page }) => {
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 3_600_000);
    await open(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    const { x, y, width, height } = (await page.getByRole('link', { name: 'See the real game' }).boundingBox())!;
    const press = () => page.mouse.click(x + width / 2, y + height / 2);
    await press();
    await page.clock.runFor(499);
    await press();
    await page.waitForTimeout(200);
    expect(new URL(page.url()).pathname).toBe('/creative/');
    await page.clock.runFor(1);
    await press();
    await page.waitForURL('**/projects/precision-arena/');
  });

  for (const from of ['the dot', 'Play'] as const)
    test(`after a round by mouse from ${from}, Space scrolls`, async ({ page, isMobile }) => {
      await openWithClock(page);
      const focused = () => page.evaluate(() => document.activeElement!.tagName);
      const press = async (el: Locator) => {
        const { x, y, width, height } = (await el.boundingBox())!;
        await page.mouse.click(x + width / 2, y + height / 2);
      };
      await press(from === 'Play' ? play(page) : dot(page));
      await expectPhase(page, 'playing');
      if (from === 'the dot') await press(dot(page));
      await page.clock.runFor(15_000);
      await expectPhase(page, 'over');
      expect(await focused()).toBe('BODY');
      await page.clock.runFor(600);
      await page.keyboard.press('Space');
      await expectPhase(page, 'over');
      if (!isMobile) await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
      await page.waitForTimeout(500); // until the page stops gliding

      // The same when the round is left by scrolling: Space goes on down, and doesn't bring the round back
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await press(play(page));
      await expectPhase(page, 'playing');
      await page.evaluate(() => scrollTo({ top: innerHeight, behavior: 'instant' }));
      await expectPhase(page, 'ready');
      expect(await focused()).toBe('BODY');
    });

  test('works by keyboard', async ({ page }) => {
    await openWithClock(page);
    await dot(page).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expectPhase(page, 'playing');
    await expect(hero(page).getByText('1 hit, 100%', { exact: true })).toBeVisible();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
  });

  test('started from Play by keyboard, the dot is ready to press', async ({ page }) => {
    await openWithClock(page);
    await play(page).focus();
    await page.keyboard.press('Enter');
    await expect(dot(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(hero(page).getByText('1 hit, 100%', { exact: true })).toBeVisible();
  });

  // Here the first screen is taller than the window, so Play can be below it
  for (const [width, height, text] of [[360, 740, '200%'], [320, 320, '100%']] as const)
    test(`a round by keyboard ends without moving the page, at ${width} × ${height} with text at ${text}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openWithClock(page);
      await page.addStyleTag({ content: `html { font-size: ${text}; }` });
      await page.evaluate(() => dispatchEvent(new Event('resize')));
      await page.keyboard.press('Tab');
      await play(page).focus();
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expectPhase(page, 'playing');
      await page.clock.runFor(15_000);
      await expectPhase(page, 'over');
      await page.clock.runFor(3_000);
      await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(0);
      const [glass, bar] = [(await page.locator('.glass').boundingBox())!, (await page.getByRole('banner').boundingBox())!];
      expect(glass.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    });

  test('holding Enter is one hit', async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await dot(page).focus();
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await expect(hero(page).getByText('1 hit, 100%', { exact: true })).toBeVisible();
    // Still held when the round ends: it doesn't press Play again
    await page.clock.runFor(15_000);
    await page.clock.runFor(600);
    for (let i = 0; i < 3; i++) await page.keyboard.down('Enter');
    await expectPhase(page, 'over');
    await page.keyboard.up('Enter');
  });

  test('holding an arrow key still scrolls, with the dot focused', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await dot(page).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.down('ArrowDown');
    await page.keyboard.up('ArrowDown');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  });

  test("other buttons and fingers don't count", async ({ page }) => {
    await openWithClock(page);
    await dot(page).click();
    await shoot(dot(page), { button: 2 });
    await shoot(dot(page), { isPrimary: false });
    await shoot(hero(page), { button: 2 });
    await shoot(hero(page), { isPrimary: false });
    await expect(hero(page).getByText('0 hits', { exact: true })).toBeVisible();
  });

  test('a target nobody hits moves on after two seconds', async ({ page }) => {
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 3_600_000);
    await open(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    const first = await dot(page).boundingBox();
    await page.clock.runFor(1_900);
    expect(await dot(page).boundingBox()).toEqual(first);
    await page.clock.runFor(200);
    expect(await dot(page).boundingBox()).not.toEqual(first);
    await expect(hero(page).getByText('0 hits', { exact: true })).toBeVisible();
  });

  /** The dot is on screen, clear of the bar, the tally and the edges, and a click in its middle would hit it */
  async function expectReachable(page: Page, when: string) {
    const { width, height } = page.viewportSize()!;
    const [target] = await boxes(page, '[data-dot]');
    const [tally] = await boxes(page, '[data-tally]');
    const bar = Math.max(0, ...(await boxes(page, '.bar')).map(({ bottom }) => bottom));
    const isIn = target!.left >= 0 && target!.right <= width && target!.top >= bar && target!.bottom <= Math.min(height, tally!.top);
    expect(isIn, `${when}: ${JSON.stringify({ target, tally, bar })}`).toBe(true);
    const isOnTop = await dot(page).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === el;
    });
    expect(isOnTop, when).toBe(true);
  }

  test('the dot always lands where it can be hit', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, { luck: 0.5 });
      Math.random = () => (window as unknown as { luck: number }).luck;
    });
    await page.clock.install();
    for (const [width, height] of [...screens, [1366, 768], [844, 390], [320, 454], [2560, 1300]] as const) {
      await page.setViewportSize({ width, height });
      await open(page);
      await dot(page).dispatchEvent('click', { detail: 1 });
      for (const luck of [0, 0.999999, 0.5]) {
        await page.evaluate((value) => Object.assign(window, { luck: value }), luck);
        await shoot(dot(page));
        await expectReachable(page, `${width} × ${height}, at ${luck}`);
      }
      await expect(page.locator('[data-tally]')).toHaveText('3 hits, 100%');
    }
  });

  test('scrolled part of the way, the next dot lands in what still shows', async ({ page, isMobile }) => {
    await page.addInitScript(() => (Math.random = () => 0));
    await openWithClock(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await page.evaluate(() => scrollTo({ top: 200, behavior: 'instant' }));
    await shoot(dot(page));
    await expectReachable(page, isMobile ? 'phone' : 'laptop');
    await expectPhase(page, 'playing');
  });

  for (const luck of [0, 0.999999]) {
    test(`Play always makes room for a round, at ${luck}`, async ({ page }) => {
      test.setTimeout(90_000); // the test clock is slow in WebKit
      await page.addInitScript((value) => (Math.random = () => value), luck);
      await page.clock.install();
      for (const [width, height] of [[1366, 768], [360, 740], [740, 360]] as const) {
        await page.setViewportSize({ width, height });
        for (const share of [0.1, 0.4, 0.6, 0.7, 0.78, 0.83, 0.88]) {
          const when = `${width} × ${height}, scrolled ${share}`;
          await open(page);
          await page.evaluate((share) => scrollTo({ top: innerHeight * share, behavior: 'instant' }), share);
          await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
          await play(page).evaluate((button: HTMLElement) => button.click());
          await expectPhase(page, 'playing');
          await expectReachable(page, when);
          const { x, y, width: size } = (await dot(page).boundingBox())!;
          await page.mouse.click(x + size / 2, y + size / 2);
          await expect(page.locator('[data-tally]'), when).toHaveText('1 hit, 100%');
          await expectReachable(page, when);
        }
        // With all of its 15 seconds
        await page.clock.runFor(13_000);
        await expectPhase(page, 'playing');
        await page.clock.runFor(2_000);
        await expectPhase(page, 'over');
      }
    });

    test(`the dot stays in reach until the round is scrolled away, at ${luck}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.addInitScript((value) => (Math.random = () => value), luck);
      for (const [width, height] of [[1366, 768], [360, 740], [740, 360]] as const) {
        await page.setViewportSize({ width, height });
        await openWithClock(page);
        await dot(page).dispatchEvent('click', { detail: 1 });
        let steps = 0;
        while ((await hero(page).getAttribute('data-phase')) === 'playing') {
          // The phase and the places from the same moment
          const seen = await page.evaluate(() => {
            const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
            const [target, tally, go, bar] = [box('[data-dot]'), box('[data-tally]'), box('[data-go]'), box('.bar')];
            return {
              phase: document.querySelector<HTMLElement>('#henry')!.dataset.phase, scrollY,
              isIn: target.top >= Math.max(0, bar.bottom) && target.bottom <= Math.min(innerHeight, tally.top, go.top) && target.left >= 0 && target.right <= innerWidth,
            };
          });
          expect(seen.phase !== 'playing' || seen.isIn, `${width} × ${height}, scrolled ${seen.scrollY}`).toBe(true);
          expect(seen.scrollY).toBeLessThan(height);
          await page.evaluate((by) => new Promise<void>((done) => {
            addEventListener('scroll', () => done(), { once: true });
            scrollBy({ top: by, behavior: 'instant' });
          }), height / 40);
          steps++;
        }
        await expectPhase(page, 'ready');
        expect(steps).toBeGreaterThan(10); // a little scrolling doesn't end it
        expect(await page.evaluate(() => scrollY)).toBeGreaterThan(height / 4); // and nothing pulls the page back
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await expectReady(page);
      }
    });
  }

  test('a window with no room for the dot has no round', async ({ page }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 341, height: 162 }); // the smallest that has
    await open(page);
    await play(page).evaluate((button: HTMLElement) => button.click());
    await expectReachable(page, '341 × 162');
    await expectPhase(page, 'playing');

    await page.setViewportSize({ width: 600, height: 110 });
    await expectPhase(page, 'ready');
    await open(page);
    const homes = await places(page);
    await play(page).evaluate((button: HTMLElement) => button.click());
    await expectPhase(page, 'ready');
    await page.clock.runFor(16_000);
    await expectReady(page);
    await expect(status(page)).toBeEmpty();
    expect(await places(page)).toEqual(homes);
  });

  test('the tally and the time bar fit, however many hits', async ({ page }) => {
    test.setTimeout(90_000); // the test clock is slow in WebKit
    await page.clock.install();
    for (const [width, height] of moreScreens) {
      await page.setViewportSize({ width, height });
      await open(page);
      await dot(page).dispatchEvent('click', { detail: 1 });
      await page.evaluate(() => {
        const fire = (selector: string) =>
          document.querySelector(selector)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true }));
        for (let i = 0; i < 28; i++) fire('[data-dot]');
      });
      await expect(page.locator('[data-tally]')).toHaveText('28 hits, 100%');
      await page.clock.runFor(700);
      await expect.poll(async () => Math.round((await play(page).boundingBox())!.height)).toBe(12);
      await expectTidy(page, '[data-tally], [data-go]', 2, `${width} × ${height}`);
    }
  });

  test('the dot survives a rotation', async ({ page }) => {
    await openWithClock(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await dot(page).dispatchEvent('click', { detail: 1 });
    await shoot(dot(page));
    for (const [width, height] of [[740, 360], [360, 740]] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await boxes(page, '#henry'))[0]!.right).toBe(width);
      // The window can still be changing while the first look is taken
      await expect(() => expectReachable(page, `${width} × ${height}`)).toPass({ timeout: 1_500 });
      await expectPhase(page, 'playing');
    }
  });

  test('the dot keeps clear when the screen changes shape without saying so', async ({ page }) => {
    // Phones can settle on a new height after the resize event
    await page.addInitScript(() => (Math.random = () => 0.999999));
    await openWithClock(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await hero(page).evaluate((section: HTMLElement) => Object.assign(section.style, { minHeight: '0', height: `${section.offsetHeight - 200}px` }));
    await page.waitForTimeout(100);
    await expectReachable(page, '200 px shorter');
  });

  test('letters that have left stay away when the window changes', async ({ page }) => {
    test.setTimeout(60_000); // the test clock is slow in WebKit
    await page.addInitScript(() => {
      Object.assign(window, { luck: 0.5 });
      Math.random = () => (window as unknown as { luck: number }).luck;
    });
    await page.clock.install();
    for (const luck of [0, 0.5, 0.999]) {
      await page.setViewportSize({ width: 360, height: 740 });
      await open(page);
      await page.evaluate((value) => Object.assign(window, { luck: value }), luck);
      await dot(page).dispatchEvent('click', { detail: 1 });
      // Just after the target has moved on, so nothing else is about to move
      await page.clock.runFor(2_100);
      await page.setViewportSize({ width: 1366, height: 650 });
      await expect.poll(async () => (await boxes(page, '#henry'))[0]!.right).toBe(1366);
      await page.waitForTimeout(100); // the page hears of its new size a moment later
      await page.clock.runFor(1_000);
      for (const { name, left, right, top, bottom } of await boxes(page, '#henry b'))
        expect(right < 0 || left > 1366 || bottom < 0 || top > 650, `${name}, luck ${luck}: ${[left, right, top, bottom].map(Math.round)}`).toBe(true);
      await expectPhase(page, 'playing');
    }
  });

  test('a screen reader hears the start and the result, and nothing in between', async ({ page }) => {
    await openWithClock(page);
    await page.evaluate(() => {
      const heard: string[] = [];
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const live = (target instanceof Element ? target : target.parentElement)!.closest('[aria-live], [role=status], [role=alert]');
          if (live?.textContent && live.checkVisibility() && heard.at(-1) !== live.textContent) heard.push(live.textContent);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
      Object.assign(window, { heard });
    });
    await dot(page).focus();
    await page.keyboard.press('Enter');
    await expect(status(page)).toHaveText('Round in progress');
    await expect(play(page)).toHaveAccessibleName('Round in progress');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    await shoot(hero(page));
    await page.clock.runFor(15_000);
    await page.clock.runFor(5_000);
    const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
    expect(heard).toHaveLength(2);
    expect(heard[0]).toBe('Round in progress');
    expect(heard[1]).toMatch(/^3 hits, 75%, \d\.\d\d s each$/);
    // The number in the glass can be found later too
    await expect(result(page).getByRole('img', { name: '75%' })).toBeVisible();
  });

  test('has no accessibility problems', async ({ page }) => {
    await openWithClock(page);
    const problems = async () => (await new AxeBuilder({ page }).include('#henry').analyze()).violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html)}`);
    expect(await problems()).toEqual([]);
    await dot(page).click();
    await shoot(dot(page));
    await page.clock.runFor(700);
    await expect(play(page).locator('span')).toBeHidden(); // its words fade first
    expect(await problems()).toEqual([]);
    await page.clock.runFor(15_000);
    await page.clock.runFor(5_000);
    await expectPhase(page, 'over');
    expect(await problems()).toEqual([]);
  });
});

test.describe('in a high contrast theme', () => {
  test.skip(({ browserName }) => browserName === 'webkit', 'Safari has none');

  /** What the screen shows at one place */
  const colorAt = async (page: Page, x: number, y: number) => {
    const { data } = await sharp(await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return `#${data.toString('hex')}`;
  };

  for (const colorScheme of ['light', 'dark'] as const)
    test(`a round can be played, in a ${colorScheme} one`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme });
      await openWithClock(page);
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
      await play(page).click();
      for (const shot of [1, 2, 3]) {
        // Long enough for the letters and the dust to go
        await page.clock.runFor(1_200);
        const target = (await dot(page).boundingBox())!;
        const middle = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
        const ground = await colorAt(page, middle.x, target.y - 8);
        expect(contrast(await colorAt(page, middle.x, middle.y), ground), `target ${shot}`).toBeGreaterThanOrEqual(3);
        const time = (await play(page).boundingBox())!;
        expect(contrast(await colorAt(page, time.x + 12, time.y + time.height / 2), ground), `time bar, target ${shot}`).toBeGreaterThanOrEqual(3);
        await page.mouse.click(middle.x, middle.y);
        await expect(page.locator('[data-tally]')).toHaveText(`${shot} ${shot === 1 ? 'hit' : 'hits'}, 100%`);
      }
    });
});

test.describe('the result', () => {
  const pieces = '.glass, [data-score], [data-result] a, [data-line], [data-go]';

  test('fits every screen', async ({ page }) => {
    test.setTimeout(120_000); // the test clock is slow in WebKit
    await page.clock.install();
    for (const [width, height] of moreScreens) {
      await page.setViewportSize({ width, height });
      await open(page);
      await dot(page).dispatchEvent('click', { detail: 1 });
      for (let i = 0; i < 12; i++) await shoot(dot(page));
      await page.clock.runFor(15_000);
      await expectPhase(page, 'over');
      await expect.poll(async () => (await play(page).boundingBox())!.height).toBeGreaterThanOrEqual(46);
      await expectTidy(page, pieces, 5, `${width} × ${height}`);
      const [glass] = await boxes(page, '.glass');
      const [bar] = await boxes(page, '.bar');
      expect(glass!.top, `${width} × ${height}`).toBeGreaterThanOrEqual(bar!.bottom);
      // Text on raspberry has to be large: 54 of the drawing's 200 units, at least 18.66px and bold
      expect(((glass!.bottom - glass!.top) * 54) / 200, `${width} × ${height}`).toBeGreaterThanOrEqual(18.66);
      await expect(letters(page).first()).toBeHidden();
      await result(page).getByRole('link').click({ trial: true });
    }
  });

  for (const [width, height, percent] of [[360, 740, 200], [320, 568, 200], [740, 360, 200], [1366, 650, 200], [360, 740, 150], [768, 1024, 200], [740, 360, 150], [844, 390, 175], [840, 640, 125]] as const) {
    test(`fits at ${percent}% text on ${width} × ${height}`, async ({ page, context, browserName }) => {
      test.skip(browserName !== 'chromium', 'only Chromium lets a test change the text size setting');
      const browser = await context.newCDPSession(page);
      await browser.send('Page.setFontSizes', { fontSizes: { standard: (16 * percent) / 100 } });
      await page.setViewportSize({ width, height });
      await openWithClock(page);
      await dot(page).dispatchEvent('click', { detail: 1 });
      for (let i = 0; i < 12; i++) await shoot(dot(page));
      await page.clock.runFor(700);
      await expect.poll(async () => Math.round((await play(page).boundingBox())!.height)).toBe(12);
      await expectTidy(page, '[data-tally], [data-go]', 2, 'during the round');
      await page.clock.runFor(15_000);
      await page.clock.runFor(5_000);
      await expect.poll(async () => (await play(page).boundingBox())!.height).toBeGreaterThanOrEqual(46);
      await expectTidy(page, pieces, 5, 'on the result');
    });
  }
});

test.describe('the name on the result', () => {
  const school = 'Data science and CS at U of T';
  const usual = `Software developer ${school}`;
  const named = `Henry Koh, software developer ${school}`;
  const words = (page: Page) => page.locator('[data-line]');
  const expectWords = (page: Page, text: string) => expect(words(page)).toHaveText(text, { useInnerText: true });
  const finish = async (page: Page) => {
    await dot(page).dispatchEvent('click', { detail: 1 });
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
  };
  const top = (page: Page) => page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

  test('shows while the letters are away, and only then', async ({ page }) => {
    test.setTimeout(60_000); // the test clock is slow in WebKit
    await openWithClock(page);
    await expectWords(page, usual);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await expectPhase(page, 'playing');
    await expect(words(page)).toBeHidden();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect(words(page)).toBeVisible();
    await expectWords(page, named);

    // Play again, and leave in the middle of it
    await page.clock.runFor(600);
    await play(page).click();
    await expectPhase(page, 'playing');
    await expect(words(page)).toBeHidden();
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await top(page);
    await expectReady(page);
    await expectWords(page, usual);
  });

  test('goes once the result has been left', async ({ page }) => {
    test.setTimeout(90_000); // the test clock is slow in WebKit
    await openWithClock(page);
    await finish(page);
    await expectWords(page, named);
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await top(page);
    await expectWords(page, usual);

    await finish(page);
    await expectWords(page, named);
    await page.goto('/projects/precision-arena/');
    await page.goBack();
    await expectReady(page);
    await expectWords(page, usual);
  });

  test('is still there after a look at another tab, until a new round', async ({ page }) => {
    test.setTimeout(60_000); // the test clock is slow in WebKit
    await openWithClock(page);
    await finish(page);
    const hide = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await hide(true);
    await hide(false);
    // Only a round stops when the tab is hidden, so the result is still up
    await expectPhase(page, 'over');
    await expectWords(page, named);
    await page.clock.runFor(600);
    await play(page).click();
    await expectPhase(page, 'playing');
    await hide(true);
    await expectReady(page);
    await expectWords(page, usual);
  });

  test('is not announced, and adds no heading', async ({ page }) => {
    await openWithClock(page);
    await finish(page);
    await expectWords(page, named);
    expect(await words(page).evaluate((el) => el.closest('[aria-live], [role=status], [role=alert], [role=log]'))).toBeNull();
    await expect(status(page)).toHaveText('No shots taken');
    await expect(hero(page).getByRole('heading')).toHaveCount(1);
    await expect(hero(page).getByRole('heading')).toHaveAccessibleName('Henry');
  });

  /** The words begin where they did, and the foot is as tall as it was, so the result has the same room */
  async function expectSameRoom(page: Page, when: string, lineCount?: number) {
    const measure = () => page.evaluate(() => {
      const [line, foot, go] = ['[data-line]', '.foot', '[data-go]'].map((selector) => document.querySelector<HTMLElement>(selector)!) as [HTMLElement, HTMLElement, HTMLElement];
      return { words: line.offsetTop, foot: foot.offsetHeight, play: go.offsetHeight, lines: Math.round(line.offsetHeight / parseFloat(getComputedStyle(line).lineHeight)) };
    });
    const { lines: _, ...before } = await measure();
    await finish(page);
    await expectWords(page, named);
    // Once Play has grown back
    await expect.poll(measure, when).toMatchObject(before);
    if (lineCount) expect((await measure()).lines, when).toBe(lineCount);
  }

  test('takes no more room', async ({ page }) => {
    test.setTimeout(120_000); // the test clock is slow in WebKit
    await page.clock.install();
    for (const [width, height] of [...screens, [1366, 768], [1024, 640], [768, 1024], [480, 322], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      await open(page);
      await expectSameRoom(page, `${width} × ${height}`, 2);
    }
  });

  for (const [width, height] of [[360, 740], [320, 568]] as const) {
    test(`takes no more room at 200% text on ${width} × ${height}`, async ({ page, context, browserName }) => {
      test.skip(browserName !== 'chromium', 'only Chromium lets a test change the text size setting');
      const browser = await context.newCDPSession(page);
      await browser.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
      await page.setViewportSize({ width, height });
      await openWithClock(page);
      await expectSameRoom(page, `${width} × ${height}`);
    });
  }

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the words are the usual ones', async ({ page }) => {
      await page.goto('/creative/');
      await expectWords(page, usual);
    });
  });
});

test.describe('always comes back', () => {
  test('stops when it is out of sight', async ({ page }) => {
    await openWithClock(page);
    const homes = await places(page);
    await dot(page).click();
    await expectPhase(page, 'playing');
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expectReady(page);
    await expectAtHome(page, homes);

    await dot(page).click();
    await expectPhase(page, 'playing');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    // At home at once: a hidden page draws nothing
    await expectReady(page);
    expect(await places(page)).toEqual(homes);
  });

  test('scrolled most of the way, the round ends and the letters fly home', async ({ page }) => {
    await open(page);
    const homes = await places(page);
    await dot(page).click();
    await page.waitForTimeout(1_200);
    await page.evaluate(() => scrollTo({ top: innerHeight * 0.75, behavior: 'instant' }));
    await expectPhase(page, 'ready');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expectReady(page);
    await expectAtHome(page, homes);
  });

  test('the result gives way to the name once it has been scrolled past', async ({ page }) => {
    await openWithClock(page);
    const homes = await places(page);
    await dot(page).click();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expectReady(page);
    await expectAtHome(page, homes);
    await expect(status(page)).toBeEmpty();
  });

  test('going back finds the name, both lines and Play', async ({ page }) => {
    await open(page);
    const homes = await places(page);
    await dot(page).click();
    await expectPhase(page, 'playing');
    await page.waitForTimeout(300);
    await page.goto('/projects/precision-arena/');
    await page.goBack();
    await expectReady(page);
    await expectAtHome(page, homes);
  });

  test('a page kept in memory is put away tidy', async ({ page }) => {
    await openWithClock(page);
    const homes = await places(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await shoot(dot(page));
    await page.clock.runFor(400);
    await expect(letters(page).first()).not.toHaveCSS('transform', 'none');
    // Read at once: a page in memory gets no more frames or timers
    const after = await page.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      return {
        phase: document.querySelector<HTMLElement>('#henry')!.dataset.phase,
        places: [...document.querySelectorAll('#henry b')].map((letter) => (({ left, top }) => ({ left, top }))(letter.getBoundingClientRect())),
      };
    });
    expect(after).toEqual({ phase: 'ready', places: homes });
    await expectReady(page);
  });

  test('a browser that stops drawing still ends up in the right place', async ({ page }) => {
    // The clock first, because it brings its own frames
    await page.clock.install();
    await page.addInitScript(() => {
      const request = window.requestAnimationFrame;
      window.requestAnimationFrame = (callback) => ((window as unknown as { frozen?: boolean }).frozen ? 1 : request.call(window, callback));
    });
    const freeze = (frozen: boolean) => page.evaluate((value) => void Object.assign(window, { frozen: value }), frozen);
    await open(page);
    const homes = await places(page);
    await dot(page).dispatchEvent('click', { detail: 1 });
    await shoot(dot(page));
    await page.clock.runFor(1_500);
    await freeze(true);
    await page.clock.runFor(13_500);
    await expectPhase(page, 'over');
    await page.clock.runFor(1_100);
    await expect(page.locator('[data-accuracy]')).toHaveText('100%');
    await page.clock.runFor(500);
    await freeze(false);
    await play(page).dispatchEvent('click', { detail: 1 });
    await expectPhase(page, 'playing');
    await page.clock.runFor(1_500);
    await freeze(true);
    await page.evaluate(() => scrollTo({ top: innerHeight * 0.75, behavior: 'instant' }));
    await expectPhase(page, 'ready');
    await expect(letters(page).first()).not.toHaveCSS('transform', 'none'); // still out of place, with no frame to move it
    await page.clock.runFor(1_100);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expectReady(page);
    expect(await places(page)).toEqual(homes);
  });

  test('a new window size leaves every letter at home', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await throwLetter(page, 3, -300, 60);
    for (const [width, height] of [[740, 360], [360, 740], [1366, 650]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(80);
    }
    const fresh = await page.context().newPage();
    await fresh.setViewportSize({ width: 1366, height: 650 });
    await open(fresh);
    await expectAtHome(page, await places(fresh));
    await expectTidy(page, '#henry b, [data-dot], [data-line], [data-go]', 8, 'after resizing');
  });
});

test.describe('on a phone', () => {
  test('a swipe scrolls', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'for phones');
    await open(page);
    const homes = await places(page);
    for (const target of [letters(page).nth(1), dot(page)]) {
      const allowed = await target.evaluate((el) => getComputedStyle(el).touchAction);
      expect(allowed).toMatch(/pan-y|manipulation|auto/);
      await target.dispatchEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true, pointerType: 'touch' });
      await target.dispatchEvent('pointercancel', { bubbles: true, isPrimary: true, pointerType: 'touch' });
      await expectPhase(page, 'ready');
      await target.dispatchEvent('pointermove', { bubbles: true, isPrimary: true, pointerType: 'touch', clientX: 200, clientY: 600 });
      await expectAtHome(page, homes);
    }
  });

  test('a real swipe over a letter, the dot and a round moves the page', async ({ browser, browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', 'only Chromium lets a test swipe');
    const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const touch = await context.newCDPSession(page);
    const swipe = async (x: number, y: number) => {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 10; i++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 12 }] });
        await page.waitForTimeout(16);
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await open(page);
    const homes = await places(page);
    const letter = (await letters(page).nth(1).boundingBox())!;
    const target = (await dot(page).boundingBox())!;
    for (const [x, y] of [[letter.x + 20, letter.y + 40], [target.x + 26, target.y + 26]] as const) {
      await swipe(x, y);
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(60);
      await expectPhase(page, 'ready');
      // On a busy computer, the swipe's momentum can still move the page after a jump
      await expect(async () => {
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }).toPass({ timeout: 8_000 });
      await expectAtHome(page, homes);
    }
    await dot(page).tap();
    await expectPhase(page, 'playing');
    await swipe(180, 500);
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(60);
    await context.close();
  });

  test('a finger can throw a letter, and tap one', async ({ browser, browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', 'only Chromium lets a test swipe');
    const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const touch = await context.newCDPSession(page);
    await open(page);
    const homes = await places(page);
    const { x, y } = (await letters(page).nth(1).boundingBox())!;
    const from = { x: x + 15, y: y + 40 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (let i = 1; i <= 8; i++) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + i * 14, y: from.y - i * 8 }] });
      await page.waitForTimeout(16);
    }
    const carried = (await places(page))[1]!;
    expect(carried.left - homes[1]!.left).toBeGreaterThan(60);
    expect(homes[1]!.top - carried.top).toBeGreaterThan(30);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expectAtHome(page, homes);
    const rest = (await middles(page))[1]!;
    await page.touchscreen.tap(from.x, from.y);
    await expect.poll(async () => {
      const now = (await middles(page))[1]!;
      return Math.hypot(now.x - rest.x, now.y - rest.y);
    }).toBeGreaterThan(5);
    await expectAtHome(page, homes);
    await context.close();
  });
});

test.describe('when the font is late', () => {
  for (const [width, height] of screens) {
    test(`fits at ${width} × ${height}`, async ({ page }) => {
      let arrive = () => {};
      const held = new Promise<void>((done) => (arrive = done));
      await page.route('**/*.woff2', async (route) => {
        await held;
        await route.continue();
      });
      await page.setViewportSize({ width, height });
      await page.goto('/creative/', { waitUntil: 'commit' });
      await expect(play(page)).toBeVisible();
      await expectReady(page);
      await expectTidy(page, '#henry b, [data-dot], [data-line], [data-go]', 8, 'in the stand-in font');
      // Each letter has its full width: nothing is squeezed into the box meant for Anybody
      const squeezed = await letters(page).evaluateAll((all) =>
        all.filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.5;
        }).length);
      expect(squeezed).toBe(0);
      expect((await letters(page).first().boundingBox())!.height).toBeGreaterThan(30);

      await page.waitForTimeout(1_000);
      arrive();
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => page.evaluate(() => [...document.fonts].some(({ status }) => status === 'loaded'))).toBe(true);
      await page.waitForTimeout(100);
      await expectTidy(page, '#henry b, [data-dot], [data-line], [data-go]', 8, 'in Anybody');
      const [first] = await boxes(page, '#henry b');
      const [last] = await boxes(page, '[data-dot]');
      const gutter = await page.locator('.foot').evaluate((foot) => parseFloat(getComputedStyle(foot).paddingLeft));
      expect(first!.left).toBeCloseTo(gutter, 0);
      expect(last!.right).toBeCloseTo(width - gutter, 0);
    });
  }

  for (const [width, height] of [[1366, 650], [360, 740], [768, 1024], [1920, 1080]] as const)
    test(`the name keeps to its margins as the font arrives at ${width} × ${height}`, async ({ page }) => {
      let arrive = () => {};
      const held = new Promise<void>((done) => (arrive = done));
      await page.route('**/*.woff2', async (route) => {
        await held;
        await route.continue();
      });
      await page.setViewportSize({ width, height });
      await page.goto('/creative/', { waitUntil: 'commit' });
      // The script has fitted the name to its line in the stand-in font
      await page.waitForFunction(() => document.querySelector('.pips [aria-current]'));
      // Every size the name has from here on, both when a frame is about to be drawn and right after it
      await page.evaluate(() => {
        const [first, last, title] = ['#henry b', '[data-dot]', '#henry .title'].map((selector) => document.querySelector(selector)!);
        const seen: { left: number; right: number; font: string }[] = [];
        const look = () => {
          const [{ left }, { right }] = [first!.getBoundingClientRect(), last!.getBoundingClientRect()];
          seen.push({ left, right, font: getComputedStyle(title!).fontFamily });
        };
        const watch = () => {
          look();
          setTimeout(look);
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
        Object.assign(window, { seen });
      });
      type Seen = { left: number; right: number; font: string }[];
      const seen = () => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
      await expect.poll(async () => (await seen()).length).toBeGreaterThan(2);
      arrive();
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const count = (await seen()).length;
      await expect.poll(async () => (await seen()).length).toBeGreaterThan(count + 4);

      const gutter = await page.locator('.foot').evaluate((foot) => parseFloat(getComputedStyle(foot).paddingLeft));
      const all = await seen();
      const wrong = all.filter(({ left, right }) => Math.abs(left - gutter) > 2 || Math.abs(right - (width - gutter)) > 2);
      expect(wrong.map(({ left, right }) => `${left} to ${right}`)).toEqual([]);
      // It does end up in the page's own font, like the words around it
      expect(all.at(-1)!.font).toBe(await page.evaluate(() => getComputedStyle(document.body).fontFamily));
      expect(await page.evaluate(() => [...document.fonts].some(({ status }) => status === 'loaded'))).toBe(true);
    });

  test("fits in the stand-in font when Anybody can't be had", async ({ page }) => {
    await page.route('**/*.woff2', (route) => route.abort());
    // Where the width is what limits the name, in any font
    for (const [width, height] of [[1366, 650], [360, 740], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await open(page);
      expect(await page.evaluate(() => [...document.fonts].some(({ status }) => status === 'error'))).toBe(true);
      await expectTidy(page, '#henry b, [data-dot], [data-line], [data-go]', 8, `${width} × ${height}`);
      const [first] = await boxes(page, '#henry b');
      const [last] = await boxes(page, '[data-dot]');
      const gutter = await page.locator('.foot').evaluate((foot) => parseFloat(getComputedStyle(foot).paddingLeft));
      expect(Math.abs(first!.left - gutter), `${width} × ${height}`).toBeLessThan(2);
      expect(Math.abs(last!.right - (width - gutter)), `${width} × ${height}`).toBeLessThan(2);
    }
  });

  test('no frame shows a cut name on the smallest phone', async ({ page }) => {
    await page.route('**/*.woff2', async (route) => {
      await new Promise((done) => setTimeout(done, 1_000));
      await route.continue();
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(() => {
      const cut: string[] = [];
      let frames = 0;
      const look = () => {
        const last = document.querySelector('#henry [data-dot]')?.getBoundingClientRect();
        const first = document.querySelector('#henry b')?.getBoundingClientRect();
        if (first && last && document.querySelector('#ready')) {
          frames++;
          if (first.left < 0 || last.right > innerWidth) cut.push(`frame ${frames}: ${first.left} to ${last.right}`);
        }
        if (performance.now() < 2_500) requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      Object.assign(window, { cut });
    });
    await page.goto('/creative/');
    await page.waitForTimeout(2_600);
    expect(await page.evaluate(() => (window as unknown as { cut: string[] }).cut)).toEqual([]);
  });
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('letters stay still, and the round works without dust', async ({ page, isMobile }) => {
    await page.addInitScript(() => {
      const drawn = { arcs: 0 };
      const arc = CanvasRenderingContext2D.prototype.arc;
      CanvasRenderingContext2D.prototype.arc = function (...args) {
        drawn.arcs++;
        return arc.apply(this, args);
      };
      Object.assign(window, { drawn });
    });
    await openWithClock(page);
    const homes = await places(page);
    if (!isMobile) {
      await throwLetter(page, 1, 200, 60);
      expect(await places(page)).toEqual(homes);
      await expect(letters(page).first()).not.toHaveCSS('cursor', 'grab');
    }
    // Nobody can follow that half of the hint
    await expect(hero(page).getByText('Throw the letters.')).toBeHidden();
    if (await page.locator('[data-hint]').isVisible()) await expect(hero(page).getByText('Hit the dot.')).toBeVisible();

    await dot(page).click();
    await expectPhase(page, 'playing');
    await expect(letters(page).first()).toBeHidden();
    await shoot(dot(page));
    await expect(hero(page).getByText('1 hit, 100%', { exact: true })).toBeVisible();
    await page.clock.runFor(15_000);
    await expectPhase(page, 'over');
    await expect(page.locator('[data-accuracy]')).toHaveText('100%');
    expect(await page.evaluate(() => (window as unknown as { drawn: { arcs: number } }).drawn.arcs)).toBe(0);
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expectPhase(page, 'ready');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expectReady(page);
    expect(await places(page)).toEqual(homes);
  });
});

test('reduced motion switched on during a round stops the letters at once', async ({ page }) => {
  await openWithClock(page);
  const homes = await places(page);
  await dot(page).dispatchEvent('click', { detail: 1 });
  await page.clock.runFor(300);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(letters(page).first()).toBeHidden();
  for (const letter of await letters(page).all()) await expect(letter).toHaveCSS('transform', 'none');
  await expectPhase(page, 'playing');
  await page.evaluate(() => {
    const moved: string[] = [];
    new MutationObserver((changes) => changes.forEach(({ target }) => moved.push((target as HTMLElement).style.transform)))
      .observe(document.querySelector('#henry .name')!, { subtree: true, attributes: true, attributeFilter: ['style'] });
    Object.assign(window, { moved });
  });
  await page.evaluate(() => scrollTo({ top: innerHeight, behavior: 'instant' }));
  await expectPhase(page, 'ready');
  await page.clock.runFor(1_000);
  expect((await page.evaluate(() => (window as unknown as { moved: string[] }).moved)).filter(Boolean)).toEqual([]);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expectReady(page);
  expect(await places(page)).toEqual(homes);
});

test('reduced motion switched off during a round clears the letters away', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openWithClock(page);
  await dot(page).dispatchEvent('click', { detail: 1 });
  await page.clock.runFor(300);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForTimeout(100); // the page hears of it a moment later
  await page.clock.runFor(1_900);
  const { width, height } = page.viewportSize()!;
  for (const { name, left, right, top, bottom } of await boxes(page, '#henry b'))
    expect(right < 0 || left > width || bottom < 0 || top > height, `${name}: ${[left, right, top, bottom].map(Math.round)}`).toBe(true);
});

test('hitting the dot makes dust', async ({ page }) => {
  await openWithClock(page);
  await dot(page).click();
  await shoot(dot(page));
  await page.clock.runFor(150);
  const specks = () => page.locator('[data-dust]').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    let [red, green, blue] = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200) [count, red, green, blue] = [count + 1, data[i]!, data[i + 1]!, data[i + 2]!];
    return { count, color: `rgb(${red}, ${green}, ${blue})` };
  });
  await expect.poll(async () => (await specks()).count).toBeGreaterThan(100);
  expect((await specks()).color).toMatch(/^rgb\(23[234], (19|20|21), 9[345]\)$/); // the dot's raspberry, rounded by the canvas
  await page.clock.runFor(1_200);
  expect((await specks()).count).toBe(0);
});

test('keeps and sends nothing', async ({ page, context }) => {
  await openWithClock(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await dot(page).click();
  await shoot(dot(page));
  await shoot(hero(page));
  await page.clock.runFor(15_000);
  await expectPhase(page, 'over');
  expect(requests).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});
