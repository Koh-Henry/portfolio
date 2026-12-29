import sharp from 'sharp';
import { expect, test, type Page } from '@playwright/test';

const sides = ['/', '/creative/'];

async function requestsFor(page: Page, path: string) {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  return urls;
}

const styleText = (page: Page) =>
  page.evaluate(() =>
    [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join('\n'),
  );

test('greets the visitor', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hi, I’m Henry.');
  await expect(page.getByText('Software developer', { exact: true })).toBeVisible();
  await expect(page.getByText('Data science and CS at U of T', { exact: true })).toBeVisible();
});

test('creative has one heading', async ({ page }) => {
  await page.goto('/creative/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Henry');
});

test('loads everything from its own address', async ({ page, baseURL }) => {
  for (const path of sides) {
    const urls = await requestsFor(page, path);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !url.startsWith(baseURL!) && !url.startsWith('data:'))).toEqual([]);
  }
});

test('each side loads only its own font', async ({ browser }) => {
  const fonts: string[][] = [];
  for (const path of sides) {
    // A fresh context, so nothing is already cached
    const context = await browser.newContext();
    const urls = await requestsFor(await context.newPage(), path);
    fonts.push(urls.filter((url) => url.endsWith('.woff2')));
    await context.close();
  }
  expect(fonts.map((list) => list.length)).toEqual([1, 1]);
  expect(fonts[0]![0]).not.toBe(fonts[1]![0]);
});

test('each side gets only its own stylesheet', async ({ page }) => {
  await page.goto('/');
  const formal = await styleText(page);
  expect(formal).toMatch(/--page:/);
  expect(formal).not.toMatch(/--g:/);

  await page.goto('/creative/');
  const creative = await styleText(page);
  expect(creative).toMatch(/--g:/);
  expect(creative).not.toMatch(/--page:/);
});

test('no page waits for a script file', async ({ page }) => {
  // A script imported by two pages becomes a file of its own, and then arrives too late to cover a late picture.
  // One that's too long does too, and HENRY has to be fitted before the first paint.
  // Vercel's own, which counts visits, is the only file. It's async, so nothing waits for it.
  for (const path of ['/', '/projects/wintrade/', '/creative/']) {
    const files = (await requestsFor(page, path)).filter((url) => url.endsWith('.js')).map((url) => new URL(url).pathname);
    expect(files, path).toEqual(['/_vercel/insights/script.js']);
    expect(await page.evaluate(() => [...document.scripts].filter(({ src }) => src).map(({ async }) => async)), path).toEqual([true]);
  }
});

test('only the formal side watches its pictures', async ({ page }) => {
  for (const [path, marks] of [['/', 'shown'], ['/creative/', '']] as const) {
    await page.goto(path);
    const picture = await page.evaluate(() => {
      const frame = document.createElement('div');
      frame.className = 'pic';
      const img = frame.appendChild(new Image());
      document.body.append(frame);
      img.dispatchEvent(new Event('load'));
      return img.className;
    });
    expect(picture, path).toBe(marks);
  }
});

// The formal side is for reading, so it can say how much there is. The creative one has its dots for that.
for (const [path, hasBar] of [['/', true], ['/projects/wintrade/', true], ['/creative/', false]] as const) {
  test(`${path} scrolls ${hasBar ? 'with' : 'without'} a scroll bar`, async ({ page, browserName }) => {
    await page.setViewportSize({ width: 800, height: 200 });
    await page.goto(path);
    const { width, style } = await page.evaluate(() => ({ width: innerWidth - document.documentElement.clientWidth, style: getComputedStyle(document.documentElement).scrollbarWidth }));
    // Playwright's Firefox hides it on every page
    if (browserName !== 'firefox' || !hasBar) expect(style).toBe(hasBar ? 'auto' : 'none');
    // The other two draw theirs over the page here
    if (browserName === 'chromium') expect(width > 0).toBe(hasBar);
    await page.evaluate(() => scrollTo({ top: 100, behavior: 'instant' }));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(20);
  });
}

test.describe('the scroll bar on the formal side', () => {
  const colors = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).scrollbarColor);
  const hidden = 'rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)';
  /** How many colors there are in the room it takes, in a picture of the page */
  const colorsInItsRoom = async (page: Page) => {
    const { left, height } = await page.evaluate(() => ({ left: document.documentElement.clientWidth, height: innerHeight }));
    const picture = await page.screenshot({ clip: { x: left, y: 0, width: 1366 - left, height } });
    const { data } = await sharp(picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return new Set(Array.from({ length: data.length / 3 }, (_, i) => data.readUIntBE(i * 3, 3))).size;
  };

  for (const path of ['/', '/projects/wintrade/'])
    for (const colorScheme of ['light', 'dark'] as const)
      test(`shows on ${path} once the cursor is near, in the ${colorScheme} theme`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'the only one with a scroll bar beside the page here');
        await page.emulateMedia({ colorScheme });
        await page.goto(path);
        const width = await page.evaluate(() => document.documentElement.clientWidth);
        expect(width).toBeLessThan(1366);

        await page.mouse.move(700, 300);
        await expect.poll(() => colors(page)).toBe(hidden);
        expect(await colorsInItsRoom(page)).toBe(1);

        // Near it, and on it
        for (const x of [1366 - 50, 1366 - 5]) {
          await page.mouse.move(x, 300);
          await expect.poll(() => colorsInItsRoom(page)).toBeGreaterThan(1);
          expect(await colors(page)).not.toBe(hidden);
          expect(await page.evaluate(() => document.documentElement.clientWidth), 'nothing moves').toBe(width);
        }

        await page.mouse.move(700, 300);
        await expect.poll(() => colors(page)).toBe(hidden);
      });

  test('stays while it is dragged, and goes when the cursor leaves the window', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the only one with a scroll bar beside the page here');
    await page.goto('/');
    await page.mouse.move(1366 - 8, 60);
    await page.mouse.down();
    await page.mouse.move(1366 - 8, 130, { steps: 5 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    await page.mouse.move(1366 - 110, 160, { steps: 5 });
    await page.waitForTimeout(400);
    expect(await colors(page)).not.toBe(hidden);
    await page.mouse.up();
    await page.mouse.move(700, 300);
    await expect.poll(() => colors(page)).toBe(hidden);

    await page.mouse.move(1366 - 5, 300);
    await expect.poll(() => colors(page)).not.toBe(hidden);
    await page.mouse.move(1366 + 40, 300);
    await expect.poll(() => colors(page)).toBe(hidden);
  });

  test("doesn't show up while one page turns into another", async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the only one with a scroll bar beside the page here');
    await page.addInitScript(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      const look = () => {
        seen.push(getComputedStyle(document.documentElement).scrollbarColor);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const seen = async () => {
      await page.waitForTimeout(1200);
      return page.evaluate(() => [...new Set((window as unknown as { seen: string[] }).seen)]);
    };
    await page.goto('/');
    await page.locator('.card').first().click();
    await expect(page).toHaveURL(/\/projects\//);
    expect(await seen()).toEqual([hidden]);
    await page.goto('/creative/');
    await page.locator('.switch').click();
    await expect(page).toHaveURL(/:\d+\/(#.*)?$/);
    expect(await seen()).toEqual([hidden]);
  });

  test('comes up from a strip that covers nothing to press', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for pointers');
    for (const path of ['/', '/projects/precision-arena/', '/nope/'])
      for (const width of [320, 480, 700, 900, 1180, 1366, 1900]) {
        await page.setViewportSize({ width, height: 650 });
        await page.goto(path);
        const covered = await page.evaluate(() => {
          const { left } = document.querySelector('.edge')!.getBoundingClientRect();
          return [...document.querySelectorAll<HTMLElement>('main :is(a, button), .bar :is(a, button), footer a')]
            .filter((el) => el.checkVisibility() && el.getBoundingClientRect().right > left + 0.5)
            // The bar is in front of it
            .filter((el) => !el.closest('.bar'))
            .map((el) => el.textContent!.trim());
        });
        expect(covered, `${path} at ${width}px`).toEqual([]);
      }
  });

  test('is left to the system where it lies over the page', async ({ page, browserName }) => {
    test.skip(browserName === 'chromium', 'its scroll bar is beside the page');
    await page.goto('/');
    test.skip(!(await page.evaluate(() => CSS.supports('scrollbar-color', 'auto'))), 'nothing to change');
    await expect.poll(() => colors(page)).toBe('auto');
  });

  test('always shows in a high contrast theme', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can imitate one');
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/');
    await page.mouse.move(700, 300);
    expect(await colorsInItsRoom(page)).toBeGreaterThan(1);
  });

  test("doesn't take the ones inside the page with it", async ({ page }) => {
    await page.goto('/projects/wintrade/');
    // Safari may not know of it
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('main')!).scrollbarColor ?? 'auto')).toBe('auto');
  });
});

for (const path of [...sides, '/projects/wintrade/', '/nope/'])
  test(`the first Tab on ${path} offers to skip the bar`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await page.goto(path);
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).not.toBeInViewport();
    await page.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement!.closest('main'))).toBe(true);
    await expect(skip).not.toBeInViewport();
  });

test('an unknown address gets a way back', async ({ page }) => {
  const response = await page.goto('/nope/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Missed.');
  await expect(page.getByRole('link', { name: 'Go to the main page' })).toHaveAttribute('href', '/');
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`the dots keep their colors in a high contrast theme, a ${colorScheme} one`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Safari has none');
    await page.emulateMedia({ forcedColors: 'active', colorScheme, reducedMotion: 'reduce' });
    const dots = {
      '/': { '.knob': [255, 181, 71], '.stop': [255, 181, 71] },
      '/creative/': { '.knob': [233, 20, 94], '.dot': [233, 20, 94] },
      '/projects/wintrade/': { '.knob': [255, 181, 71], '.band .last i': [255, 90, 54], '.next .last i': [255, 122, 26] },
    };
    // Twice, because a browser may draw a link that has been visited in another way
    for (const [path, colors] of [...Object.entries(dots), ...Object.entries(dots)]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      for (const [selector, color] of Object.entries(colors)) {
        const dot = page.locator(selector);
        await dot.scrollIntoViewIfNeeded();
        const { x, y, width, height } = (await dot.boundingBox())!;
        const clip = { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2), width: 1, height: 1 };
        const pixel = [...(await sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer())];
        expect(pixel, `${path} ${selector}`).toEqual(color.map((part) => expect.closeTo(part, -1)));
      }
    }
  });
