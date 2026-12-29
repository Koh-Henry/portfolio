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
  for (const path of ['/', '/projects/wintrade/', '/creative/'])
    expect((await requestsFor(page, path)).filter((url) => url.endsWith('.js'))).toEqual([]);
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

// The formal side is for reading, so it says how much there is. The creative one has its dots for that.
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
