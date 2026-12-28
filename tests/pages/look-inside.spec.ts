import AxeBuilder from '@axe-core/playwright';
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';

const slab = (page: Page) => page.locator('.slab');
/** The project on screen, and its button, whatever that says now */
const project = (page: Page) => page.locator('.stage article').filter({ visible: true });
const button = (page: Page) => project(page).locator('[data-look]');
const openLink = (page: Page) => project(page).locator('a');

async function open(page: Page, index = 0) {
  await page.goto('about:blank');
  await page.goto('/creative/');
  await page.evaluate(() => document.fonts.ready);
  await goTo(page, index);
  await hasPicture(page);
}

const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Scrolls to a place among the projects: 1.5 is halfway from the second to the third */
async function goTo(page: Page, place: number) {
  await page.evaluate((place) => {
    const tops = [...document.querySelectorAll('.stop')].map((stop) => stop.getBoundingClientRect().top + scrollY);
    const [from, to] = [tops[Math.floor(place)]!, tops[Math.ceil(place)]!];
    scrollTo({ top: from + (to - from) * (place % 1), behavior: 'instant' });
  }, place);
  // Not by frames, because some tests take those away
  await expect.poll(() => page.evaluate(() => Number(document.querySelector<HTMLElement>('.view')!.dataset.current))).toBe(Math.round(place));
}

const hasPicture = (page: Page) =>
  page.waitForFunction(() => {
    const id = document.querySelectorAll('.stop')[Number(document.querySelector<HTMLElement>('.view')!.dataset.current)]!.id;
    const picture = document.querySelector<HTMLImageElement>(`[data-front="${id}"]`)!;
    return picture.complete && picture.naturalWidth > 0;
  });

/** What a visitor sees on the slab, and what the button of that project says */
const look = (page: Page) =>
  page.evaluate(() => {
    const isSeen = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const index = Number(document.querySelector<HTMLElement>('.view')!.dataset.current);
    const { id } = document.querySelectorAll('.stop')[index]!;
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(`.slab ${selector}`)].filter(isSeen);
    const project = document.querySelector(`article[data-project="${id}"]`)!;
    const word = project.querySelector('[data-look]')!;
    return {
      inside: document.querySelector<HTMLElement>('.slab')!.dataset.inside,
      picture: all('img').map((el) => el.dataset.front).join(),
      drawing: all('svg').map((el) => el.dataset.insideOf).join(),
      canvas: all('canvas').length,
      project: id,
      says: `${word.textContent!.trim()} | ${word.getAttribute('aria-label')!.replace(project.querySelector('h2')!.textContent!.trim(), 'it')}`,
      others: [...document.querySelectorAll('[data-look]')].filter((el) => el !== word && el !== document.documentElement).map((el) => el.textContent!.trim()),
    };
  });

/** The slab, the button and its name all agree, on the right project */
async function expectClosed(page: Page, when = 'closed') {
  await expect(slab(page), when).toHaveAttribute('data-inside', 'closed');
  const { project, others, ...now } = await look(page);
  expect(now, when).toEqual({ inside: 'closed', picture: project, drawing: '', canvas: 0, says: 'Look inside | Look inside it' });
  expect(new Set(others), when).toEqual(new Set(['Look inside']));
}
async function expectOpen(page: Page, when = 'open') {
  await expect(slab(page), when).toHaveAttribute('data-inside', 'open', { timeout: 1_200 });
  const { project, others, ...now } = await look(page);
  expect(now, when).toEqual({ inside: 'open', picture: '', drawing: project, canvas: 0, says: 'Close | Close it' });
  expect(new Set(others), when).toEqual(new Set(['Look inside']));
}

/** Notes every state the slab goes through from now on, and what shows in each */
const watch = (page: Page) =>
  page.evaluate(() => {
    const slab = document.querySelector<HTMLElement>('.slab')!;
    const states: string[] = [];
    new MutationObserver(() => {
      if (states.at(-1) !== slab.dataset.inside) states.push(slab.dataset.inside!);
    }).observe(slab, { attributeFilter: ['data-inside'] });
    Object.assign(window, { states });
  });
const statesOf = (page: Page) => page.evaluate(() => (window as unknown as { states: string[] }).states);

/** One event of a finger, a pen or a mouse, on whatever is at that place of the slab: 0.5, 0.5 is its middle */
const point = (page: Page, type: string, { x = 0.5, y = 0.5, pointerType = 'touch', pointerId = 5, isPrimary = true, by = 0 } = {}) =>
  page.evaluate(({ type, x, y, by, ...rest }) => {
    const box = document.querySelector('.slab')!.getBoundingClientRect();
    const [clientX, clientY] = [box.x + box.width * x, box.y + box.height * y + by];
    const target = document.elementFromPoint(clientX, clientY)!;
    return target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX, clientY, button: 0, ...rest }));
  }, { type, x, y, by, pointerType, pointerId, isPrimary });

/** Moves the mouse across the slab, and stops on it */
async function cross(page: Page) {
  const { x, y, width, height } = (await slab(page).boundingBox())!;
  await page.mouse.move(x + width * 0.2, y + height * 0.5);
  await page.mouse.move(x + width * 0.6, y + height * 0.4, { steps: 12 });
}

/** A phone in Chromium, the only browser that lets a test put real fingers on the screen */
async function phoneWith(browser: Browser, baseURL: string | undefined, options = {}) {
  const context = await browser.newContext({ baseURL, viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, ...options });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', ...touchPoints: { x: number; y: number; id?: number }[]) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  return { context, page, touch };
}

test('"Look inside" opens and closes', async ({ page }) => {
  await open(page);
  await expectClosed(page);
  await watch(page);
  await button(page).click();
  await page.waitForTimeout(1_200);
  await expectOpen(page);
  await expect(page.getByRole('button', { name: 'Close PrecisionArena' })).toHaveText('Close');
  await expect(page.getByRole('button', { name: 'Look inside PrecisionArena' })).toHaveCount(0);
  await button(page).click();
  await expectClosed(page);
  expect(await statesOf(page)).toEqual(['parting', 'open', 'parting', 'closed']);
  // Its name says what it does, so a pressed state would say the opposite
  await expect(page.locator('.cap [aria-pressed]')).toHaveCount(0);
});

test('works from the keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for laptops');
  await open(page, 1);
  await button(page).focus();
  for (const key of ['Enter', 'Space']) {
    await page.keyboard.press(key);
    await expectOpen(page, key);
    await expect(button(page)).toBeFocused();
    await page.keyboard.press(key);
    await expectClosed(page, key);
  }
});

test.describe('closing', () => {
  /** Where on the face the picture is whole: the share of all of it, and at one place */
  const whole = (page: Page, x: number, y: number) =>
    page.evaluate(([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let at = 3; at < data.length; at += 4) if (data[at] === 255) count++;
      return { share: count / (canvas.width * canvas.height), there: data[(Math.round(canvas.height * y!) * canvas.width + Math.round(canvas.width * x!)) * 4 + 3] };
    }, [x, y]);
  /** Runs the page's clock until it's open. Firefox gets the picture ready in its own time, whatever the clock says. */
  const runUntilOpen = (page: Page) =>
    expect.poll(async () => {
      await page.clock.runFor(100);
      return slab(page).getAttribute('data-inside');
    }, { intervals: [50] }).toBe('open');

  test('starts at once and runs back to the bottom, where the button opened it', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    const press = () => button(page).evaluate((el: HTMLElement) => el.click());
    await press();
    await runUntilOpen(page);
    await press();
    await page.clock.runFor(34);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    const first = await whole(page, 0.5, 0.94);
    expect(first.share).toBeGreaterThan(0);
    expect(first.share).toBeLessThan(0.2);
    expect(first.there).toBe(0);
    await page.clock.runFor(250);
    const later = await whole(page, 0.5, 0.94);
    expect(later.share).toBeGreaterThan(0.6);
    expect(later.there).toBe(0);
    await page.clock.runFor(350);
    await expectClosed(page);
  });

  test('runs back to under the finger that held it open', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    await point(page, 'pointerdown', { x: 0.8, y: 0.3 });
    await runUntilOpen(page);
    await point(page, 'pointerup', { x: 0.8, y: 0.3 });
    await page.clock.runFor(300);
    const { share, there } = await whole(page, 0.8, 0.3);
    expect(share).toBeGreaterThan(0.6);
    expect(there).toBe(0);
    await page.clock.runFor(350);
    await expectClosed(page);
  });
});

test.describe('it ends where it should even if animation stalls', () => {
  test('with the button', async ({ page }) => {
    await open(page);
    await page.evaluate(() => Object.assign(window, { requestAnimationFrame: () => 1 }));
    await button(page).click();
    await expectOpen(page);
    await button(page).click();
    await expectClosed(page);
  });

  test('halfway open, and halfway closed', async ({ page }) => {
    await open(page);
    // A few frames come, and then no more
    const stallAfter = (frames: number) =>
      page.evaluate((frames) => {
        const usual = Window.prototype.requestAnimationFrame ?? window.requestAnimationFrame;
        let left = frames;
        window.requestAnimationFrame = (callback) => (left-- > 0 ? usual.call(window, callback) : 1);
      }, frames);
    await page.evaluate(() => Object.assign(Window.prototype, { requestAnimationFrame: window.requestAnimationFrame }));
    await stallAfter(5);
    await button(page).click();
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await expectOpen(page);
    await stallAfter(5);
    await button(page).click();
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await expectClosed(page);
  });
});

test.describe('the last thing the visitor asked for is what they get', () => {
  test('with a double click', async ({ page }) => {
    await open(page);
    await button(page).dblclick();
    await expectClosed(page);
    await button(page).click();
    await expectOpen(page);
    await button(page).dblclick();
    await expectOpen(page);
  });

  for (const wait of [30, 150, 300, 500, 700])
    test(`with a click ${wait} ms after the last`, async ({ page }) => {
      await open(page);
      for (let click = 1; click <= 5; click++) {
        await button(page).click();
        await page.waitForTimeout(wait);
        await expect(button(page)).toHaveText(click % 2 ? 'Close' : 'Look inside');
      }
      await expectOpen(page);
      await page.waitForTimeout(1_200);
      await expectOpen(page);
    });
});

test('nothing else on the page moves when it opens', async ({ page }) => {
  for (const [width, height] of [[1366, 650], [1024, 640], [360, 740], [320, 568], [740, 360]] as const) {
    await page.setViewportSize({ width, height });
    for (const project of [0, 3]) {
      await open(page, project);
      const places = () =>
        page.evaluate(() => ({
          page: document.documentElement.scrollHeight,
          scrollY,
          boxes: [...document.querySelectorAll('.stage h2 span, .cap, .cap p, .cap a, [data-look].pill, .slab')].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height].map((n) => Math.round(n * 10) / 10);
          }),
        }));
      const before = await places();
      await button(page).click();
      expect(await places(), `opening ${project} at ${width} × ${height}`).toEqual(before);
      await expectOpen(page);
      expect(await places(), `open ${project} at ${width} × ${height}`).toEqual(before);
    }
  }
});

test('the drawing can be read when open', async ({ page }) => {
  for (const [width, height] of [[1366, 650], [360, 740], [320, 568], [740, 360]] as const) {
    await page.setViewportSize({ width, height });
    for (const project of [0, 1, 2, 3]) {
      await open(page, project);
      await button(page).click();
      await expectOpen(page);
      const sizes = await page.locator('.slab svg text:not(.number)').evaluateAll((texts) =>
        (texts as SVGTextElement[]).filter((text) => text.checkVisibility({ visibilityProperty: true }) && getComputedStyle(text.closest('g')!).display !== 'none').map((text) => parseFloat(getComputedStyle(text).fontSize) * text.getScreenCTM()!.a),
      );
      expect(sizes.length).toBeGreaterThan(4);
      expect(Math.min(...sizes), `project ${project} at ${width} × ${height}`).toBeGreaterThanOrEqual(11);
    }
  }
});

test('nothing for axe to find when open', async ({ page }) => {
  await open(page, 2);
  await button(page).click();
  await expectOpen(page);
  const { violations } = await new AxeBuilder({ page }).include('.stage').analyze();
  expect(violations).toEqual([]);
});

test.describe('the cursor', () => {
  test.skip(({ isMobile }) => isMobile, 'for laptops');

  test('parts the picture, and it closes over in about a second', async ({ page }) => {
    await open(page);
    await watch(page);
    await cross(page);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    // The picture shows where the holes aren't, so the button doesn't change
    expect(await look(page)).toMatchObject({ picture: '', canvas: 1, drawing: 'precision-arena', says: 'Look inside | Look inside it' });
    await page.waitForTimeout(2_000);
    await expectClosed(page);
    expect(await statesOf(page)).toEqual(['parting', 'closed']);
  });

  test('can come back while it closes over, and leave at any time', async ({ page }) => {
    await open(page, 1);
    for (const wait of [100, 400, 700]) {
      await cross(page);
      await page.waitForTimeout(wait);
      await cross(page);
      await page.mouse.move(4, 300);
    }
    await expectClosed(page);
  });

  test('leaves the picture alone while it rests and the page scrolls under it', async ({ page }) => {
    await open(page);
    await cross(page);
    await expectClosed(page);
    await watch(page);
    for (let turn = 0; turn < 12; turn++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(300);
    expect(await statesOf(page)).not.toContain('parting');
    // Some browsers say it moved, though it's still in the same place
    await point(page, 'pointermove', { pointerType: 'mouse', x: 0.3 });
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await expectClosed(page);
    await watch(page);
    await point(page, 'pointermove', { pointerType: 'mouse', x: 0.3 });
    await page.waitForTimeout(200);
    expect(await statesOf(page)).toEqual([]);
  });

  test('parts it all along the way, however fast it goes', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    // In, across and out again before the next frame
    await page.mouse.move(x + width * 0.1, y + height * 0.5);
    await page.mouse.move(x + width * 0.5, y + height * 0.5);
    await page.mouse.move(x + width * 0.9, y + height * 0.5);
    await page.mouse.move(x + width + 40, y + height * 0.5);
    await page.clock.runFor(40);
    const depths = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const context = canvas.getContext('2d')!;
      return [0.1, 0.3, 0.5, 0.7, 0.9].map((x) => context.getImageData(Math.round(canvas.width * x), Math.round(canvas.height / 2), 1, 1).data[3]);
    });
    expect(depths).toEqual([0, 0, 0, 0, 0]);
    await page.clock.runFor(2_000);
    await expectClosed(page);
  });

  test('comes in from the other side without a trail from where it left', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const alpha = (at: number) =>
      page.evaluate((at) => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
        return canvas.getContext('2d')!.getImageData(Math.round(canvas.width * at), Math.round(canvas.height / 2), 1, 1).data[3];
      }, at);
    // Rests there until it has closed over, so nothing is moving when it leaves
    await page.mouse.move(x + width * 0.1, y + height * 0.5);
    await page.clock.runFor(2_000);
    await expectClosed(page);
    await page.mouse.move(x - 30, y - 10);
    await page.mouse.move(x + width * 0.9, y - 10);
    await page.mouse.move(x + width * 0.9, y + height * 0.5);
    await page.clock.runFor(40);
    expect(await alpha(0.9)).toBe(0);
    expect(await alpha(0.5)).toBe(255);

    // The same after the button has opened and closed it under the cursor
    await page.clock.runFor(2_000);
    await button(page).evaluate((el: HTMLElement) => el.click());
    await page.clock.runFor(1_000);
    await page.mouse.move(x + width * 0.5, y + height * 0.5);
    await page.clock.runFor(1_000);
    await expectOpen(page, 'under the cursor');
    await button(page).evaluate((el: HTMLElement) => el.click());
    await page.clock.runFor(2_000);
    await expectClosed(page);
    await page.mouse.move(x + width * 0.1, y + height * 0.5);
    await page.clock.runFor(40);
    expect(await alpha(0.1)).toBe(0);
    expect(await alpha(0.8)).toBe(255);
  });

  test('a click opens the project, with the real picture back', async ({ page }) => {
    for (const isOpen of [false, true]) {
      await open(page, 2);
      if (isOpen) {
        await button(page).click();
        await expectOpen(page);
      }
      // As the link is followed, which is when the next page takes over the picture
      await page.evaluate(() =>
        document.querySelector('main')!.addEventListener('click', ({ target }) => {
          if (!(target as Element).closest('a')) return;
          const slab = document.querySelector<HTMLElement>('.slab')!;
          const pictures = [...slab.querySelectorAll<HTMLElement>('img')].filter((el) => el.checkVisibility({ visibilityProperty: true }));
          sessionStorage.setItem('at the click', `${slab.dataset.inside} ${pictures.map((el) => el.dataset.front)}`);
        }),
      );
      await cross(page);
      await page.mouse.down();
      await page.mouse.up();
      await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
      expect(await page.evaluate(() => sessionStorage.getItem('at the click'))).toBe('closed wintrade');
      await page.goBack();
      await expect(slab(page)).toBeVisible();
      await expectClosed(page, 'after Back');
    }
  });

  test("leaves the picture alone while the project's page is on its way", async ({ page }) => {
    await open(page, 2);
    // A page that never comes
    await page.evaluate(() => addEventListener('click', (event) => event.preventDefault()));
    await cross(page);
    await page.mouse.down();
    await page.mouse.up();
    await expectClosed(page);
    await watch(page);
    const { x, y } = (await slab(page).boundingBox())!;
    await page.mouse.move(x + 60, y + 60, { steps: 5 });
    await page.waitForTimeout(200);
    await expectClosed(page);
    expect(await statesOf(page)).toEqual([]);
    // If the visitor stays after all, it parts again the next time the cursor comes by
    await page.mouse.move(4, 300);
    await cross(page);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
  });

  test('with a key held, a click on the slab does nothing, and Open leaves this page as it is', async ({ page, context }) => {
    await open(page, 2);
    await button(page).click();
    await expectOpen(page);
    await slab(page).click({ modifiers: ['ControlOrMeta'] });
    await page.waitForTimeout(300);
    expect(context.pages()).toHaveLength(1);
    await expectOpen(page);
    const [other] = await Promise.all([context.waitForEvent('page'), openLink(page).click({ modifiers: ['ControlOrMeta'] })]);
    await expect(other).toHaveURL(/\/projects\/wintrade\/$/);
    await expectOpen(page);
    await expect(page).toHaveURL(/\/creative\/$/);
  });

  test('the right-click menu still works', async ({ page }) => {
    await open(page);
    expect(await point(page, 'contextmenu', { pointerType: 'mouse' })).toBe(true);
    await point(page, 'pointerdown');
    expect(await point(page, 'contextmenu')).toBe(false);
    await point(page, 'pointerup');
    await point(page, 'pointerdown', { pointerType: 'mouse' });
    expect(await point(page, 'contextmenu', { pointerType: 'mouse' })).toBe(true);
  });
});

test.describe('press and hold', () => {
  for (const pointerType of ['touch', 'pen'])
    test(`opens it from under a ${pointerType}, and letting go closes it`, async ({ page }) => {
      await open(page);
      await watch(page);
      await point(page, 'pointerdown', { pointerType });
      await page.waitForTimeout(200);
      await expect(button(page)).toHaveText('Close');
      await expectOpen(page);
      await page.evaluate((pointerType) => window.dispatchEvent(new PointerEvent('pointerup', { pointerType, pointerId: 5, isPrimary: true })), pointerType);
      await expectClosed(page);
      expect(await statesOf(page)).toEqual(['parting', 'open', 'parting', 'closed']);
    });

  test('starts from under the finger', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    await point(page, 'pointerdown', { x: 0.85, y: 0.2 });
    await page.clock.runFor(159);
    await expectClosed(page);
    await page.clock.runFor(120);
    const [under, elsewhere] = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const alpha = (x: number, y: number) => canvas.getContext('2d')!.getImageData(Math.round(canvas.width * x), Math.round(canvas.height * y), 1, 1).data[3];
      return [alpha(0.85, 0.2), alpha(0.5, 0.95)];
    });
    expect([under, elsewhere]).toEqual([0, 255]);
  });

  test("a swipe doesn't open it", async ({ page }) => {
    await open(page);
    await watch(page);
    await point(page, 'pointerdown');
    await page.waitForTimeout(60);
    await point(page, 'pointercancel');
    await page.waitForTimeout(400);
    // Slower, or sideways: it moves, but the browser hasn't made anything of it yet
    await point(page, 'pointerdown');
    await page.waitForTimeout(60);
    await point(page, 'pointermove', { by: -12 });
    await page.waitForTimeout(400);
    await point(page, 'pointerup');
    // A tap
    await point(page, 'pointerdown');
    await point(page, 'pointerup');
    await point(page, 'click');
    await page.waitForTimeout(400);
    expect(await statesOf(page)).toEqual([]);
    await expectClosed(page);
    await expect(page).toHaveURL(/\/creative\/$/);
  });

  test('a finger that shakes a little still opens it', async ({ page }) => {
    await open(page);
    await point(page, 'pointerdown');
    await point(page, 'pointermove', { by: 3 });
    await expectOpen(page);
    await point(page, 'pointermove', { by: 14 });
    await expectOpen(page);
    await point(page, 'pointercancel');
    await expectClosed(page);
  });

  test('a second finger is a pinch', async ({ page }) => {
    await open(page);
    await watch(page);
    const land = () => page.evaluate(() => document.querySelector('.stage h2')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 6, isPrimary: false })));
    await point(page, 'pointerdown');
    await land();
    await page.waitForTimeout(400);
    expect(await statesOf(page)).toEqual([]);
    await point(page, 'pointerup');
    await point(page, 'pointerdown');
    await expectOpen(page);
    await land();
    await expectClosed(page);
  });

  test('lets go when the page is hidden', async ({ page }) => {
    await open(page);
    const setHidden = (isHidden: boolean) =>
      page.evaluate((isHidden) => {
        Object.defineProperty(document, 'visibilityState', { value: isHidden ? 'hidden' : 'visible', configurable: true });
        Object.defineProperty(document, 'hidden', { value: isHidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      }, isHidden);
    await point(page, 'pointerdown');
    await expectOpen(page);
    await setHidden(true);
    await setHidden(false);
    await expectClosed(page);
    // Opened with the button, it's as the visitor left it
    await button(page).click();
    await expectOpen(page);
    await setHidden(true);
    await setHidden(false);
    await page.waitForTimeout(300);
    await expectOpen(page);
  });

  test('leaves a slab alone that the button opened', async ({ page }) => {
    await open(page);
    await button(page).click();
    await expectOpen(page);
    await watch(page);
    await point(page, 'pointerdown');
    await page.waitForTimeout(250);
    await point(page, 'pointerup');
    await point(page, 'pointerdown');
    await point(page, 'pointercancel');
    await page.waitForTimeout(1_200);
    await expectOpen(page);
    expect(await statesOf(page)).toEqual([]);
  });

  test('a new press puts an end to one that never ended', async ({ page }) => {
    await open(page);
    await point(page, 'pointerdown', { pointerId: 5 });
    await expectOpen(page);
    await point(page, 'pointerdown', { pointerId: 9 });
    // It lets go of the first, and opens again for this one
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await expect(button(page)).toHaveText('Close');
    await expectOpen(page);
    await point(page, 'pointerup', { pointerId: 9 });
    await expectClosed(page);
  });

  test('brings up no selection, menu or picture', async ({ page }) => {
    await open(page);
    const style = await slab(page).evaluate((el) => {
      const style = getComputedStyle(el);
      return { select: style.userSelect || style.getPropertyValue('-webkit-user-select'), touchAction: style.touchAction, isDraggable: el.querySelector('img')!.draggable };
    });
    // Fingers scroll and zoom from the slab as from anywhere else
    expect(style).toEqual({ select: 'none', touchAction: 'auto', isDraggable: false });
    await point(page, 'pointerdown');
    expect(await point(page, 'contextmenu')).toBe(false);
    await point(page, 'pointerup');
  });
});

test.describe('with a real finger', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium lets a test touch the screen');

  test('a swipe scrolls the page and never opens the slab', async ({ browser, baseURL }) => {
    const { context, page, touch } = await phoneWith(browser, baseURL);
    await open(page);
    await watch(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const from = { x: x + width / 2, y: y + height / 2 };
    for (const [pause, by] of [[16, -14], [16, 14], [40, -6]] as const) {
      const before = await page.evaluate(() => scrollY);
      await touch('touchStart', from);
      for (let step = 1; step <= 10; step++) {
        await touch('touchMove', { x: from.x, y: from.y + step * by });
        await page.waitForTimeout(pause);
      }
      await touch('touchEnd');
      const moved = (await page.evaluate(() => scrollY)) - before;
      expect(Math.sign(moved), `${by} px every ${pause} ms`).toBe(-Math.sign(by));
      expect(Math.abs(moved)).toBeGreaterThan(20);
    }
    await page.waitForTimeout(300);
    expect(await statesOf(page)).toEqual([]);
    await context.close();
  });

  test('press and hold opens it, and letting go closes it', async ({ browser, baseURL }) => {
    const { context, page, touch } = await phoneWith(browser, baseURL);
    await open(page, 2);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const under = { x: x + width / 2, y: y + height / 2 };
    await touch('touchStart', under);
    await expectOpen(page);
    // Long enough for the browser's own long press
    await page.waitForTimeout(900);
    await expectOpen(page, 'still held');
    expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
    await touch('touchEnd');
    await expectClosed(page);
    await expect(page).toHaveURL(/\/creative\/$/);

    // Held, and then the finger scrolls away
    const before = await page.evaluate(() => scrollY);
    await touch('touchStart', under);
    await expectOpen(page);
    for (let step = 1; step <= 8; step++) {
      await touch('touchMove', { x: under.x, y: under.y - step * 10 });
      await page.waitForTimeout(16);
    }
    await expectClosed(page, 'scrolled away');
    await touch('touchEnd');
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 20);
    await context.close();
  });

  test('two fingers zoom', async ({ browser, baseURL }) => {
    const { context, page, touch } = await phoneWith(browser, baseURL);
    await open(page);
    await watch(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const middle = { x: x + width / 2, y: y + height / 2 };
    const fingers = (apart: number) => [{ x: middle.x - apart, y: middle.y, id: 0 }, { x: middle.x + apart, y: middle.y, id: 1 }];
    await touch('touchStart', fingers(20)[0]!);
    await touch('touchStart', ...fingers(20));
    for (let apart = 24; apart <= 110; apart += 8) {
      await touch('touchMove', ...fingers(apart));
      await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    expect(await page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1.3);
    expect(await statesOf(page)).toEqual([]);
    await context.close();
  });

  test('a laptop with a touch screen has both', async ({ browser, baseURL }) => {
    const { context, page, touch } = await phoneWith(browser, baseURL, { viewport: { width: 1366, height: 650 }, isMobile: false });
    await open(page, 2);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    await touch('touchStart', { x: x + width / 2, y: y + height / 2 });
    await expectOpen(page);
    await touch('touchEnd');
    await expectClosed(page);
    // The browser's click after a touch isn't the mouse's
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/creative\/$/);
    await cross(page);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await page.mouse.down();
    await page.mouse.up();
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    await context.close();
  });
});

test.describe('turning to another project closes it', () => {
  const states = {
    open: async (page: Page) => {
      await button(page).click();
      await expectOpen(page);
    },
    opening: async (page: Page) => {
      await button(page).click();
      await page.waitForTimeout(120);
    },
    closing: async (page: Page) => {
      await button(page).click();
      await expectOpen(page);
      await button(page).click();
      await page.waitForTimeout(120);
    },
    'held down': async (page: Page) => {
      await point(page, 'pointerdown');
      await expectOpen(page);
    },
    'about to be held down': async (page: Page) => {
      await point(page, 'pointerdown');
    },
  };
  for (const [name, enter] of Object.entries(states))
    test(`when it's ${name}`, async ({ page }) => {
      await open(page);
      await enter(page);
      await goTo(page, 1);
      // At once: the very next look has to be right
      const { project, ...now } = await look(page);
      expect(project).toBe('login-system');
      expect(now).toMatchObject({ inside: 'closed', picture: 'login-system', drawing: '', canvas: 0, says: 'Look inside | Look inside it' });
      await page.waitForTimeout(1_200);
      await expectClosed(page, 'a second later');
      await point(page, 'pointerup');
      await goTo(page, 0);
      await expectClosed(page, 'back again');
      await button(page).click();
      await expectOpen(page);
    });

  test("when it's parted by the cursor", async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await cross(page);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await goTo(page, 1);
    const { others, ...now } = await look(page);
    expect(now).toEqual({ inside: 'closed', picture: 'login-system', drawing: '', canvas: 0, project: 'login-system', says: 'Look inside | Look inside it' });
  });

  test('but not before the slab is edge-on', async ({ page }) => {
    await open(page);
    await button(page).click();
    await expectOpen(page);
    await goTo(page, 0.45);
    await expectOpen(page);
    await goTo(page, 0);
    await expectOpen(page);
  });

  test("a press of another project's button, without the focus, goes there first", async ({ page }) => {
    await open(page);
    await page.locator('.cap [data-look]').nth(2).evaluate((el: HTMLElement) => el.click());
    await expectOpen(page);
    expect((await look(page)).project).toBe('wintrade');
  });
});

test.describe('when the window changes', () => {
  test('a smaller window and back leave the button and the slab agreed', async ({ page }) => {
    const usual = page.viewportSize()!;
    await open(page, 2);
    for (const start of ['open', 'opening', 'closing', 'held'] as const) {
      if (start === 'held') await point(page, 'pointerdown');
      else await button(page).click();
      if (start !== 'opening') await expectOpen(page, start);
      if (start === 'closing') await button(page).click();
      await page.setViewportSize({ width: 300, height: 180 });
      await expect(slab(page)).toBeHidden();
      await page.waitForTimeout(100);
      if (start === 'held') await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, pointerType: 'touch' })));
      await page.setViewportSize(usual);
      await expect(slab(page)).toBeVisible();
      const isOpen = (await button(page).textContent()) === 'Close';
      expect(isOpen, start).toBe(start === 'open' || start === 'opening');
      if (!isOpen) await expectClosed(page, start);
      else {
        await expectOpen(page, start);
        await button(page).click();
        await expectClosed(page, start);
      }
    }
  });

  test('a new size while it moves keeps the canvas as sharp as the picture', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await cross(page);
    await page.setViewportSize({ width: 1100, height: 760 });
    await twoFrames(page);
    await cross(page);
    await twoFrames(page);
    const [canvas, box] = await page.evaluate(() => {
      const { width, height } = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const box = document.querySelector('.slab')!.getBoundingClientRect();
      return [{ width, height }, { width: box.width * devicePixelRatio, height: box.height * devicePixelRatio }] as const;
    });
    // It reaches a little past the slab on each side, onto whole pixels
    for (const side of ['width', 'height'] as const) {
      expect(canvas[side]).toBeGreaterThanOrEqual(Math.floor(box[side]));
      expect(canvas[side]).toBeLessThan(box[side] + 2);
    }
    await page.waitForTimeout(1_500);
    await expectClosed(page);
  });

  test('printing leaves it as it was', async ({ page, browserName }) => {
    await open(page, 2);
    await button(page).click();
    await expectOpen(page);
    await page.emulateMedia({ media: 'print' });
    await expect(slab(page)).toBeHidden();
    await twoFrames(page);
    await page.emulateMedia({ media: 'screen' });
    await twoFrames(page);
    await expectOpen(page);
    await button(page).click();
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(1_200);
    await page.emulateMedia({ media: 'screen' });
    await twoFrames(page);
    await expectClosed(page);
    if (browserName !== 'chromium') return;
    // The real thing, halfway open
    await page.emulateMedia({ media: null });
    await button(page).click();
    await page.pdf();
    await twoFrames(page);
    await expectOpen(page);
  });
});

test.describe('the picture', () => {
  test('is real when closed', async ({ page }) => {
    await open(page);
    await expect(page.locator('img[data-front="precision-arena"]')).toBeVisible();
    await expect(page.locator('[data-liquid]')).toBeHidden();
  });

  /**
   * A window on a screen with more pixels. Chromium only puts pictures on whole pixels the way it does on a real screen
   * if it's started for that screen.
   */
  async function onScreen(browser: Browser, baseURL: string | undefined, scale: number, { width, height }: { width: number; height: number }) {
    if (browser.browserType().name() !== 'chromium') return browser.newPage({ baseURL, viewport: { width, height }, deviceScaleFactor: scale });
    const own = await chromium.launch({ args: [`--force-device-scale-factor=${scale}`] });
    // The settings for this test run have a density of their own
    const page = await own.newPage({ baseURL, viewport: null, deviceScaleFactor: undefined, isMobile: undefined, hasTouch: undefined });
    const session = await page.context().newCDPSession(page);
    const { windowId } = await session.send('Browser.getWindowForTarget');
    await session.send('Browser.setWindowBounds', { windowId, bounds: { width, height } });
    page.on('close', () => own.close());
    return page;
  }

  for (const scale of [1, 1.25, 2, 3])
    test(`stays the same when the canvas takes over, and so does the page around it, at ${scale} times the pixels`, async ({ browser, browserName, baseURL, isMobile }) => {
      test.skip(browserName === 'webkit' && scale % 1 > 0, 'no Apple screen has it');
      const page = await onScreen(browser, baseURL, scale, isMobile || scale === 3 ? { width: 360, height: 740 } : { width: 1366, height: 650 });
      const pixels = async () => sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      await page.clock.install();
      for (const index of [0, 1, 2]) {
        await open(page, index);
        expect(await page.evaluate(() => devicePixelRatio)).toBe(scale);
        await page.mouse.move(2, 200);
        await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
        await page.clock.runFor(100);
        const before = await pixels();
        const { x, y, width, height } = (await slab(page).boundingBox())!;
        // A hole in the corner. All the rest has to stay as it was.
        await page.mouse.move(x + 3, y + 3);
        await expect.poll(async () => {
          await page.clock.runFor(16);
          return slab(page).getAttribute('data-inside');
        }).toBe('parting');
        const during = await pixels();
        const { info } = before;
        let changed = 0;
        for (let at = 0; at < before.data.length; at += 3) {
          const [col, row] = [((at / 3) % info.width) / scale, Math.floor(at / 3 / info.width) / scale];
          if (col > x - 1 && col < x + width * 0.35 && row > y - 1 && row < y + height * 0.45) continue;
          if ([0, 1, 2].some((part) => Math.abs(before.data[at + part]! - during.data[at + part]!) > 8)) changed++;
        }
        // Chromium rounds a few colors differently
        expect(changed, `project ${index}`).toBeLessThan(80);
        await page.clock.runFor(2_000);
        await expectClosed(page);
        expect((await pixels()).data.equals(before.data), `project ${index}: back as it was`).toBe(true);
        await page.clock.resume();
      }
      await page.close();
    });

  test("is one the slab can do without: the button opens the drawing at once, and the cursor doesn't part it", async ({ page, isMobile }) => {
    let load = () => {};
    const isLate = new Promise<void>((done) => (load = done));
    await page.route(/\.webp$/, async (route) => {
      await isLate;
      await route.continue();
    });
    await page.goto('/creative/', { waitUntil: 'domcontentloaded' });
    await goTo(page, 2);
    await watch(page);
    if (!isMobile) await cross(page);
    await twoFrames(page);
    expect(await statesOf(page)).toEqual([]);
    await button(page).click();
    await expectOpen(page);
    await button(page).click();
    await expectClosed(page);
    expect(await statesOf(page)).toEqual(['open', 'closed']);
    // It comes while the drawing shows
    await button(page).click();
    load();
    await hasPicture(page);
    await expectOpen(page);
    await button(page).click();
    await expectClosed(page);
    expect(await statesOf(page)).toEqual(['open', 'closed', 'open', 'parting', 'closed']);
  });

  test('may be missing for good', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', ({ message }) => errors.push(message));
    await page.route(/\.webp$/, (route) => route.abort());
    await page.goto('/creative/');
    await goTo(page, 1);
    await button(page).click();
    await expectOpen(page);
    await button(page).click();
    await expectClosed(page);
    expect(errors).toEqual([]);
  });
});

test('at rest it asks for no frames', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const count = { frames: 0 };
    const request = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => (count.frames++, request.call(window, callback));
    Object.assign(window, { count });
  });
  await open(page, 2);
  const frames = () => page.evaluate(() => (window as unknown as { count: { frames: number } }).count.frames);
  const expectStill = async (when: string) => {
    const before = await frames();
    await page.waitForTimeout(400);
    expect(await frames(), when).toBe(before);
  };
  await page.waitForTimeout(300);
  await expectStill('closed');
  await button(page).click();
  await expectOpen(page);
  await expectStill('open');
  await button(page).click();
  await expectClosed(page);
  await expectStill('closed again');
  if (isMobile) return;
  await cross(page);
  await page.waitForTimeout(1_500);
  await expectStill('with the cursor resting on it');
});

test.describe('with reduced motion', () => {
  test('it opens and closes at once, and the cursor leaves it alone', async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await watch(page);
    const press = () => button(page).evaluate((el: HTMLElement) => (el.click(), document.querySelector<HTMLElement>('.slab')!.dataset.inside));
    expect(await press()).toBe('open');
    await expectOpen(page);
    expect(await press()).toBe('closed');
    await expectClosed(page);
    await point(page, 'pointerdown');
    await page.waitForTimeout(200);
    await expectOpen(page);
    await point(page, 'pointerup');
    await expectClosed(page);
    if (!isMobile) await cross(page);
    await page.waitForTimeout(100);
    expect(await statesOf(page)).toEqual(['open', 'closed', 'open', 'closed']);
  });

  test('switched on halfway, it goes to the end at once', async ({ page, isMobile }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(Date.now() + 5_000);
    await button(page).click();
    await page.clock.runFor(100);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectOpen(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await button(page).click();
    await page.clock.runFor(100);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectClosed(page);
    if (isMobile) return;
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await cross(page);
    await page.clock.runFor(40);
    await expect(slab(page)).toHaveAttribute('data-inside', 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectClosed(page);
  });
});
