import AxeBuilder from '@axe-core/playwright';
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';

const slab = (page: Page) => page.locator('.slab');
/** The project on screen, and its button, whatever that says now */
const project = (page: Page) => page.locator([0, 1, 2, 3].map((index) => `.view[data-current="${index}"] article:nth-of-type(${index + 1})`).join());
const button = (page: Page) => project(page).locator('[data-look]');
const openLink = (page: Page) => project(page).locator('a');

async function open(page: Page, index = 0) {
  await page.goto('about:blank');
  await page.goto('/creative/');
  await page.evaluate(() => document.fonts.ready);
  await goTo(page, index);
  await hasPicture(page);
}

/** Stops the page's clock. From then on only the test moves it, so a slow computer changes nothing. */
const stopClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000);
async function openStopped(page: Page, index = 0) {
  await page.clock.install();
  await open(page, index);
  await stopClock(page);
}
/** Runs the stopped clock until the slab gets there. Firefox has the picture ready in its own time, whatever the clock says. */
const runTo = (page: Page, state: 'open' | 'parting' | 'closed') =>
  expect.poll(async () => {
    await page.clock.runFor(16);
    return slab(page).getAttribute('data-inside');
  }, { intervals: [10] }).toBe(state);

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

/** The slab, the button and its name all agree, on the right project. All in one look, or a frame could come in between. */
async function expectState(page: Page, when: string, expected: { inside: string; picture: string; drawing: string; says: string }) {
  await expect.poll(async () => {
    const { project, others, ...now } = await look(page);
    const nameOf = (id: string) => (id === project ? 'its own' : id);
    return { ...now, picture: nameOf(now.picture), drawing: nameOf(now.drawing), others: [...new Set(others)] };
  }, { message: when, intervals: [50, 100, 250] }).toEqual({ ...expected, canvas: 0, others: ['Look inside'] });
}
const expectClosed = (page: Page, when = 'closed') => expectState(page, when, { inside: 'closed', picture: 'its own', drawing: '', says: 'Look inside | Look inside it' });
const expectOpen = (page: Page, when = 'open') => expectState(page, when, { inside: 'open', picture: '', drawing: 'its own', says: 'Close | Close it' });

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

/** The picture parts, however soon it closes over again */
async function expectToPart(page: Page, act: () => Promise<unknown>) {
  await watch(page);
  await act();
  await expect.poll(() => statesOf(page)).toContain('parting');
}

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
  await openStopped(page);
  await expectClosed(page);
  await watch(page);
  await button(page).click();
  await runTo(page, 'parting');
  await runTo(page, 'open');
  await expectOpen(page);
  await expect(page.getByRole('button', { name: 'Close PrecisionArena' })).toHaveText('Close');
  await expect(page.getByRole('button', { name: 'Look inside PrecisionArena' })).toHaveCount(0);
  await button(page).click();
  await runTo(page, 'parting');
  await runTo(page, 'closed');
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

  test('starts at once and runs back to the bottom, where the button opened it', async ({ page }) => {
    await openStopped(page);
    const press = () => button(page).evaluate((el: HTMLElement) => el.click());
    await press();
    await runTo(page, 'open');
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
    await openStopped(page);
    await point(page, 'pointerdown', { x: 0.8, y: 0.3 });
    await runTo(page, 'open');
    await point(page, 'pointerup', { x: 0.8, y: 0.3 });
    await page.clock.runFor(300);
    const { share, there } = await whole(page, 0.8, 0.3);
    expect(share).toBeGreaterThan(0.6);
    expect(there).toBe(0);
    await page.clock.runFor(350);
    await expectClosed(page);
  });
});

test.describe('it ends where it should within 1.2 seconds even if animation stalls', () => {
  /** From now on no frame comes, or they do again */
  const stall = (page: Page, isStalled = true) =>
    page.evaluate((isStalled) => {
      const own = window as unknown as { usual?: typeof requestAnimationFrame };
      own.usual ??= window.requestAnimationFrame;
      window.requestAnimationFrame = isStalled ? () => 1 : own.usual;
    }, isStalled);

  test('from the start', async ({ page }) => {
    await openStopped(page);
    await stall(page);
    await button(page).click();
    await page.clock.runFor(1_200);
    await expectOpen(page);
    await button(page).click();
    await page.clock.runFor(1_200);
    await expectClosed(page);
  });

  test('halfway open, and halfway closed', async ({ page }) => {
    await openStopped(page);
    for (const expectEnd of [expectOpen, expectClosed]) {
      await stall(page, false);
      await button(page).click();
      await runTo(page, 'parting');
      await page.clock.runFor(80);
      await stall(page);
      await page.clock.runFor(1_100);
      await expectEnd(page);
    }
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
    await openStopped(page);
    await watch(page);
    await cross(page);
    await runTo(page, 'parting');
    // The picture shows where the holes aren't, so the button doesn't change
    expect(await look(page)).toMatchObject({ picture: '', canvas: 1, drawing: 'precision-arena', says: 'Look inside | Look inside it' });
    await page.clock.runFor(2_000);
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
    await expectToPart(page, () => cross(page));
    await expectClosed(page);
    await watch(page);
    for (let turn = 0; turn < 12; turn++) {
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(300);
    expect(await statesOf(page)).not.toContain('parting');
    // Some browsers say it moved, though it's still in the same place
    await expectToPart(page, () => point(page, 'pointermove', { pointerType: 'mouse', x: 0.3 }));
    await expectClosed(page);
    await watch(page);
    await point(page, 'pointermove', { pointerType: 'mouse', x: 0.3 });
    await page.waitForTimeout(200);
    expect(await statesOf(page)).toEqual([]);
  });

  test('parts it all along the way, however fast it goes', async ({ page }) => {
    await openStopped(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    // In, across and out again before the next frame
    await page.mouse.move(x + width * 0.1, y + height * 0.5);
    await page.mouse.move(x + width * 0.5, y + height * 0.5);
    await page.mouse.move(x + width * 0.9, y + height * 0.5);
    await page.mouse.move(x + width + 40, y + height * 0.5);
    await runTo(page, 'parting');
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
    await openStopped(page);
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
    await runTo(page, 'parting');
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
    await runTo(page, 'parting');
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
    await expectToPart(page, () => cross(page));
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
      await openStopped(page);
      await watch(page);
      await point(page, 'pointerdown', { pointerType });
      await page.clock.runFor(300);
      await expect(button(page)).toHaveText('Close');
      await runTo(page, 'open');
      await expectOpen(page);
      await page.evaluate((pointerType) => window.dispatchEvent(new PointerEvent('pointerup', { pointerType, pointerId: 5, isPrimary: true })), pointerType);
      await runTo(page, 'closed');
      await expectClosed(page);
      expect(await statesOf(page)).toEqual(['parting', 'open', 'parting', 'closed']);
    });

  test('starts from under the finger', async ({ page }) => {
    await openStopped(page);
    await point(page, 'pointerdown', { x: 0.85, y: 0.2 });
    await page.clock.runFor(249);
    await expectClosed(page);
    await runTo(page, 'parting');
    await page.clock.runFor(100);
    const [under, elsewhere] = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const alpha = (x: number, y: number) => canvas.getContext('2d')!.getImageData(Math.round(canvas.width * x), Math.round(canvas.height * y), 1, 1).data[3];
      return [alpha(0.85, 0.2), alpha(0.5, 0.95)];
    });
    expect([under, elsewhere]).toEqual([0, 255]);
  });

  test("a swipe doesn't open it", async ({ page }) => {
    await openStopped(page);
    await watch(page);
    await point(page, 'pointerdown');
    await page.clock.runFor(60);
    await point(page, 'pointercancel');
    await page.clock.runFor(400);
    // Slower, or sideways: it moves, but the browser hasn't made anything of it yet
    await point(page, 'pointerdown');
    await page.clock.runFor(60);
    await point(page, 'pointermove', { by: -12 });
    await page.clock.runFor(400);
    await point(page, 'pointerup');
    await page.clock.runFor(400);
    expect(await statesOf(page)).toEqual([]);
    await expectClosed(page);
    await expect(page).toHaveURL(/\/creative\/$/);
  });

  for (const pointerType of ['touch', 'pen'])
    test(`a tap with a ${pointerType} opens the project, as a click does`, async ({ page }) => {
      await open(page, 2);
      await watch(page);
      for (const type of ['pointerdown', 'pointerup', 'click']) await point(page, type, { pointerType });
      await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    });

  test('letting go after a look opens nothing', async ({ page }) => {
    await open(page, 2);
    await point(page, 'pointerdown');
    await expectOpen(page);
    // Some browsers send a click after a long press too
    await point(page, 'pointerup');
    await point(page, 'click');
    await expectClosed(page);
    await page.waitForTimeout(300);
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
    await openStopped(page);
    await watch(page);
    const land = () => page.evaluate(() => document.querySelector('.stage h2')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 6, isPrimary: false })));
    await point(page, 'pointerdown');
    await land();
    await page.clock.runFor(400);
    expect(await statesOf(page)).toEqual([]);
    await point(page, 'pointerup');
    await point(page, 'pointerdown');
    await runTo(page, 'open');
    await land();
    await runTo(page, 'closed');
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
    await watch(page);
    await point(page, 'pointerdown', { pointerId: 9 });
    // It lets go of the first, and opens again for this one
    await expect.poll(() => statesOf(page)).toEqual(['parting', 'open']);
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
    // The clock says how long each touch lasts, or on a slow computer a swipe would be a hold
    await openStopped(page);
    await watch(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const from = { x: x + width / 2, y: y + height / 2 };
    for (const [pause, by] of [[16, -14], [16, 14], [40, -6]] as const) {
      let before = NaN;
      // The last swipe may still be rolling out
      await expect.poll(async () => {
        const last = before;
        before = await page.evaluate(() => scrollY);
        return before - last;
      }).toBe(0);
      await touch('touchStart', from);
      for (let step = 1; step <= 10; step++) {
        await touch('touchMove', { x: from.x, y: from.y + step * by });
        await page.clock.runFor(pause);
      }
      await touch('touchEnd');
      await expect.poll(async () => ((await page.evaluate(() => scrollY)) - before) * -Math.sign(by), { message: `${by} px every ${pause} ms` }).toBeGreaterThan(20);
    }
    await page.clock.runFor(300);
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
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 20);
    await context.close();
  });

  test('a tap opens the project', async ({ browser, baseURL }) => {
    const { context, page } = await phoneWith(browser, baseURL);
    await open(page, 2);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    await context.close();
  });

  test('two fingers zoom', async ({ browser, baseURL }) => {
    const { context, page, touch } = await phoneWith(browser, baseURL);
    await openStopped(page);
    await watch(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    const middle = { x: x + width / 2, y: y + height / 2 };
    const fingers = (apart: number) => [{ x: middle.x - apart, y: middle.y, id: 0 }, { x: middle.x + apart, y: middle.y, id: 1 }];
    await touch('touchStart', fingers(20)[0]!);
    await touch('touchStart', ...fingers(20));
    for (let apart = 24; apart <= 110; apart += 8) {
      await touch('touchMove', ...fingers(apart));
      await page.clock.runFor(16);
    }
    await touch('touchEnd');
    await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1.3);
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
    await expect(page).toHaveURL(/\/creative\/$/);
    await expectToPart(page, () => cross(page));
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
    await openStopped(page);
    await cross(page);
    await runTo(page, 'parting');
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

test.describe('"Look inside" turns a turned slab to face the visitor', () => {
  /** How far the slab is from facing the visitor, in degrees. Negative is the next project, on its way in. */
  const degrees = (page: Page) =>
    slab(page).evaluate((el) => {
      const { m11, m13 } = new DOMMatrix(getComputedStyle(el).transform);
      return Math.round((Math.atan2(m13, m11) * 180) / Math.PI) + 0;
    });
  /** All along the turn between the second project and the third, which are edge-on at 1.5 */
  const places = [1.3, 1.36, 1.42, 1.48, 1.52, 1.58, 1.64, 1.7];
  const titles = ['login-system', 'wintrade'];

  /** Comes to rest there from the project on either side, as a visitor who scrolls does */
  async function restAt(page: Page, place: number, from: number) {
    await goTo(page, from);
    await goTo(page, place);
    await twoFrames(page);
    expect(Math.abs(await degrees(page)), `turned at ${place}`).toBeGreaterThan(0);
  }
  const facesAt = async (page: Page, id: string, when: string) => {
    // The slab faces the visitor a little before the page gets there
    await expect.poll(() => page.locator(`#${id}`).evaluate((stop) => Math.abs(stop.getBoundingClientRect().top)), { message: when }).toBeLessThan(2);
    expect(await degrees(page), when).toBe(0);
    await expect(slab(page), when).not.toHaveClass(/turning/);
    expect((await look(page)).project, when).toBe(id);
  };

  for (const [direction, from] of [['down', 1], ['up', 2]] as const)
    test(`wherever it stopped on the way ${direction}`, async ({ page }) => {
      test.slow();
      await open(page, 1);
      for (const place of places) {
        await restAt(page, place, from);
        await button(page).click();
        await expect(button(page)).toHaveText('Close');
        await facesAt(page, titles[Math.round(place) - 1]!, `from ${place}`);
        await expectOpen(page, `from ${place}`);
        // It stays open once the page is still
        await page.waitForTimeout(300);
        await expectOpen(page, `still, from ${place}`);
        await button(page).click();
        await expectClosed(page, `closed, from ${place}`);
      }
    });

  test('and it can be closed and opened again on the way', async ({ page }) => {
    const press = () => button(page).evaluate((el: HTMLElement) => (el.click(), el.textContent));
    for (const place of [1.44, 1.56]) {
      const id = titles[Math.round(place) - 1]!;
      for (const wait of [0, 120]) {
        const when = `from ${place}, ${wait} ms apart`;
        await open(page, Math.round(place));
        await restAt(page, place, Math.round(place));
        for (const word of ['Close', 'Look inside']) {
          expect(await press(), when).toBe(word);
          await page.waitForTimeout(wait);
        }
        await facesAt(page, id, when);
        await expectClosed(page, when);

        await restAt(page, place, Math.round(place));
        for (const word of ['Close', 'Look inside', 'Close']) {
          expect(await press(), when).toBe(word);
          await page.waitForTimeout(wait);
        }
        await facesAt(page, id, when);
        await expectOpen(page, when);
      }
    }
  });

  test('but "Close" leaves the page where it is', async ({ page }) => {
    await open(page, 1);
    await button(page).click();
    await expectOpen(page);
    await goTo(page, 1.4);
    const before = await page.evaluate(() => scrollY);
    await button(page).click();
    await expectClosed(page);
    expect(await page.evaluate(() => scrollY)).toBe(before);
  });

  test('with reduced motion it always faces the visitor, and opens at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1);
    for (const place of places) {
      await goTo(page, place);
      expect(await degrees(page)).toBe(0);
      const inside = await button(page).evaluate((el: HTMLElement) => (el.click(), document.querySelector<HTMLElement>('.slab')!.dataset.inside));
      expect(inside, `from ${place}`).toBe('open');
      await expectOpen(page, `from ${place}`);
      expect((await look(page)).project).toBe(titles[Math.round(place) - 1]);
      expect(await degrees(page)).toBe(0);
      await button(page).click();
    }
  });
});

test.describe('on a turned slab', () => {
  // The same laptop in all three browsers
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1366, height: 768 } });

  /** Turns the first project by about 24 degrees, as scrolling on does */
  async function turnAway(page: Page) {
    await goTo(page, 0.38);
    await page.clock.runFor(100);
    await expect(slab(page)).toHaveClass(/turning/);
  }

  /** Opens it, turns it and presses "Close". The drawing stays on top until the next frame, and the clock is stopped. */
  async function startToClose(page: Page) {
    await goTo(page, 0);
    await button(page).focus();
    await page.keyboard.press('Enter');
    await runTo(page, 'open');
    await turnAway(page);
    await page.keyboard.press('Enter');
    await expect(button(page)).toHaveText('Look inside');
    await expect(slab(page)).toHaveAttribute('data-inside', 'open');
  }

  /** A place on the left of the face where such an element is on top: in cells, and on the screen, where the browser itself puts it */
  const placeOn = (page: Page, tag: string) =>
    page.evaluate((tag) => {
      const mark = document.createElement('i');
      document.querySelector('.face')!.append(mark);
      try {
        for (let row = 40; row < 100; row++)
          for (let col = 50; col < 120; col++) {
            mark.style.cssText = `inset: auto; left: ${(col / 240) * 100}%; top: ${(row / 147) * 100}%; width: 0; height: 0`;
            const { x, y } = mark.getBoundingClientRect();
            if (document.elementFromPoint(x, y)?.localName === tag) return { col, row, x, y };
          }
        throw new Error(`There's no ${tag} there`);
      } finally {
        mark.remove();
      }
    }, tag);

  /** The middle of the hole in the picture, in cells */
  const middleOfHole = (page: Page) =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const { data, width, height } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let [count, x, y] = [0, 0, 0];
      for (let at = 0; at < width * height; at++) if (data[at * 4 + 3]! < 128) [count, x, y] = [count + 1, x + (at % width), y + Math.floor(at / width)];
      return { col: (x / count / width) * 240, row: (y / count / height) * 147 };
    });

  /** Whether the tab draws its next frames. Frozen it never answers, and the test would wait with it. */
  const goesOn = (page: Page) =>
    Promise.race([page.clock.runFor(50).then(() => true, () => false), new Promise((done) => setTimeout(done, 5_000, false))]);

  test('the mouse can move over the drawing while it closes', async ({ page }) => {
    await openStopped(page);
    await startToClose(page);
    for (const tag of ['rect', 'path', 'circle', 'text']) {
      const { x, y } = await placeOn(page, tag);
      await page.mouse.move(x, y);
    }
    expect(await goesOn(page)).toBe(true);
    await runTo(page, 'closed');
    await expectClosed(page);
  });

  for (const [top, tags] of Object.entries({ picture: ['img'], drawing: ['text', 'rect'] }))
    test(`the cursor parts the picture right where it is, with the ${top} on top`, async ({ page }) => {
      await openStopped(page);
      for (const tag of tags) {
        await page.mouse.move(2, 200);
        await (top === 'drawing' ? startToClose : turnAway)(page);
        const { col, row, x, y } = await placeOn(page, tag);
        await page.mouse.move(x, y);
        expect(await goesOn(page), tag).toBe(true);
        await runTo(page, 'parting');
        // By now it has closed, except where the cursor was
        await page.clock.runFor(480);
        const middle = await middleOfHole(page);
        expect(Math.hypot(middle.col - col, middle.row - row), `${tag}: ${JSON.stringify(middle)} for ${col}, ${row}`).toBeLessThan(3);
        await runTo(page, 'closed');
      }
    });

  test('a new press on the drawing starts from under the finger', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'there an event made by a test has the wrong offsetY');
    await openStopped(page);
    await turnAway(page);
    await point(page, 'pointerdown', { x: 0.9, y: 0.9 });
    await runTo(page, 'open');
    // The first press never ended
    const { col, row, x, y } = await placeOn(page, 'rect');
    const box = (await slab(page).boundingBox())!;
    await point(page, 'pointerdown', { x: (x - box.x) / box.width, y: (y - box.y) / box.height, pointerId: 9 });
    await page.clock.runFor(330);
    const alphas = await page.evaluate((places) => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      return places.map(([x, y]) => canvas.getContext('2d')!.getImageData(Math.round(canvas.width * x!), Math.round(canvas.height * y!), 1, 1).data[3]);
    }, [[col / 240, row / 147], [0.95, 0.1]]);
    expect(alphas).toEqual([0, 255]);
    await runTo(page, 'open');
    await expectOpen(page);
  });

  test("a place that can't be worked out leaves the picture alone", async ({ page }) => {
    await openStopped(page);
    const { x, y, width, height } = (await slab(page).boundingBox())!;
    await page.mouse.move(x + width * 0.3, y + height * 0.5);
    await runTo(page, 'parting');
    await runTo(page, 'closed');
    // Any sum with this size goes wrong, and from the last place to nowhere there's no end
    await slab(page).evaluate((el) => (el.getBoundingClientRect = () => new DOMRect()));
    await watch(page);
    await page.mouse.move(x + width * 0.6, y + height * 0.4);
    expect(await goesOn(page)).toBe(true);
    expect(await statesOf(page)).toEqual([]);
    await expectClosed(page);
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
    // It reaches a little past the slab on each side, onto whole pixels
    const isSharp = () =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
        const box = document.querySelector('.slab')!.getBoundingClientRect();
        return (['width', 'height'] as const).map((side) => {
          const pixels = box[side] * devicePixelRatio;
          return canvas[side] >= Math.floor(pixels) && canvas[side] < pixels + 2;
        });
      });
    await expect.poll(isSharp).toEqual([true, true]);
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
        await stopClock(page);
        await page.clock.runFor(100);
        const before = await pixels();
        const { x, y, width, height } = (await slab(page).boundingBox())!;
        for (const time of ['the first time', 'the second time']) {
          // A hole in the corner. All the rest has to stay as it was.
          await page.mouse.move(x + 3, y + 3);
          await runTo(page, 'parting');
          const during = await pixels();
          const { info } = before;
          let changed = 0;
          for (let at = 0; at < before.data.length; at += 3) {
            const [col, row] = [((at / 3) % info.width) / scale, Math.floor(at / 3 / info.width) / scale];
            if (col > x - 1 && col < x + width * 0.35 && row > y - 1 && row < y + height * 0.45) continue;
            if ([0, 1, 2].some((part) => Math.abs(before.data[at + part]! - during.data[at + part]!) > 8)) changed++;
          }
          // Chromium rounds a few colors differently
          expect(changed, `project ${index}, ${time}`).toBeLessThan(80);
          await page.clock.runFor(2_000);
          await expectClosed(page);
          expect((await pixels()).data.equals(before.data), `project ${index}, ${time}: back as it was`).toBe(true);
          await page.mouse.move(2, 200);
        }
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

test.describe('the bitmaps Firefox draws the picture from', () => {
  test.skip(({ browserName }) => browserName !== 'firefox', 'the others draw the picture itself');
  // Here the picture is larger than the slab, so there's a whole one and a small one
  test.use({ viewport: { width: 1366, height: 768 } });

  type Bitmaps = { made: ImageBitmap[]; late: (() => void)[]; isLate: boolean };
  let errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    errors = [];
    // Drawing from a closed one is an error
    page.on('pageerror', ({ message }) => errors.push(message));
    await page.addInitScript(() => {
      const bitmaps: Bitmaps = { made: [], late: [], isLate: false };
      const make = window.createImageBitmap as (...given: unknown[]) => Promise<ImageBitmap>;
      const makeAndNote = async (...given: unknown[]) => {
        const bitmap = await make.apply(window, given);
        bitmaps.made.push(bitmap);
        if (bitmaps.isLate) await new Promise<void>((done) => bitmaps.late.push(done));
        return bitmap;
      };
      Object.assign(window, { bitmaps, createImageBitmap: makeAndNote });
    });
    await openStopped(page);
  });
  test.afterEach(() => expect(errors).toEqual([]));

  /** How many still take up memory. A closed one has no width. */
  const expectKept = (page: Page, count: number, when: string) =>
    expect.poll(() => page.evaluate(() => (window as unknown as { bitmaps: Bitmaps }).bitmaps.made.filter(({ width }) => width).length), { message: when }).toBe(count);
  /** From now on they come only when the test lets them */
  const holdBack = (page: Page) => page.evaluate(() => void ((window as unknown as { bitmaps: Bitmaps }).bitmaps.isLate = true));
  const isWaiting = (page: Page, count: number) => expect.poll(() => page.evaluate(() => (window as unknown as { bitmaps: Bitmaps }).bitmaps.late.length)).toBe(count);
  const letCome = (page: Page) =>
    page.evaluate(() => {
      const { bitmaps } = window as unknown as { bitmaps: Bitmaps };
      bitmaps.isLate = false;
      for (const come of bitmaps.late.splice(0)) come();
    });

  test('are closed when the slab is done with them', async ({ page }) => {
    for (const pass of [1, 2]) {
      await cross(page);
      await runTo(page, 'parting');
      expect(await page.evaluate(() => (window as unknown as { bitmaps: Bitmaps }).bitmaps.made.length)).toBe(pass * 2);
      await expectKept(page, 1, `parted, pass ${pass}`);
      await runTo(page, 'closed');
      await expectKept(page, 0, `closed, pass ${pass}`);
      await page.mouse.move(4, 300);
    }
    await button(page).click();
    await runTo(page, 'open');
    await expectKept(page, 1, 'open, ready for closing');
    // Another size needs another one
    await page.setViewportSize({ width: 1100, height: 760 });
    await button(page).click();
    await runTo(page, 'parting');
    await expectKept(page, 1, 'in another size');
    await runTo(page, 'closed');
    await expectKept(page, 0, 'closed again');
  });

  test('are closed too when they come late', async ({ page }) => {
    await holdBack(page);
    await cross(page);
    await page.clock.runFor(32);
    await isWaiting(page, 1);
    // A second later the slab gives up
    await page.clock.runFor(1_200);
    await expectClosed(page);
    await letCome(page);
    await expectKept(page, 0, 'after it gave up');

    await holdBack(page);
    await button(page).click();
    await page.clock.runFor(32);
    await isWaiting(page, 1);
    await page.setViewportSize({ width: 1100, height: 760 });
    await page.clock.runFor(32);
    await isWaiting(page, 2);
    await letCome(page);
    await runTo(page, 'open');
    await expectKept(page, 1, 'after the size changed');
  });

  test('come twice for the same size, and only the first counts', async ({ page }) => {
    await holdBack(page);
    await cross(page);
    await page.clock.runFor(32);
    await isWaiting(page, 1);
    await page.clock.runFor(1_200);
    await cross(page);
    await page.clock.runFor(32);
    await isWaiting(page, 2);
    // The second would empty the canvas while the picture parts
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-liquid]')!;
      const { set, get } = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')!;
      const own = window as unknown as { emptied: number };
      own.emptied = 0;
      Object.defineProperty(canvas, 'width', { get, set(value) { own.emptied++; set!.call(this, value); } });
    });
    await letCome(page);
    await expectKept(page, 1, 'one of the two');
    await runTo(page, 'parting');
    expect(await page.evaluate(() => (window as unknown as { emptied: number }).emptied)).toBe(1);
    await runTo(page, 'closed');
    await expectKept(page, 0, 'closed');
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
  const expectStill = (when: string) =>
    expect.poll(async () => {
      const before = await frames();
      await page.waitForTimeout(400);
      return (await frames()) - before;
    }, { message: when }).toBe(0);
  await expectStill('closed');
  await button(page).click();
  await expectOpen(page);
  await expectStill('open');
  await button(page).click();
  await expectClosed(page);
  await expectStill('closed again');
  if (isMobile) return;
  await cross(page);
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
    await openStopped(page);
    await button(page).click();
    await runTo(page, 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectOpen(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await button(page).click();
    await runTo(page, 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectClosed(page);
    if (isMobile) return;
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await cross(page);
    await runTo(page, 'parting');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectClosed(page);
  });
});
