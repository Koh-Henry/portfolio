import { chromium, expect, test, type Page } from '@playwright/test';

type Spot = { x: number; y: number };
type Part = { before?: string; after?: string; layer: string };
type Arrival = {
  path: string;
  hasTransition: boolean;
  types: string[];
  /** The names of the pictures that travel */
  pictures: string[];
  /** The project on the stage */
  current?: string;
  /** Whether the bar's script has placed the mark under the links. It can come later than the page. */
  isMarkPlaced: boolean;
  y: number;
  /** How the old and the new version of each named part move, or that they don't show. Nothing if there's no such version. */
  parts: Record<string, Part>;
  /** The middle of the circle, and of the knob that's here */
  circle: Spot;
  knob: Spot;
  /** How far each picture lands from its place, and by how much its size is off */
  misses: number[];
};
type Journey = { leftWith: { pictures: string[]; knob: Spot }; arrival: Arrival };

const control = (page: Page) => page.locator('.switch');
const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Notes how each page leaves and arrives. It has to outlive the pages, so it's kept in the browser's storage, which the site itself never uses. */
async function record(page: Page) {
  await page.addInitScript(() => {
    const named = () => [...document.querySelectorAll('*')].map((el) => ({ el, name: getComputedStyle(el).viewTransitionName })).filter(({ name }) => name !== 'none');
    const isPicture = ({ name }: { name: string }) => name.startsWith('pic');
    const knob = () => {
      const { x = 0, y = 0, width = 0, height = 0 } = document.querySelector('.knob')?.getBoundingClientRect() ?? {};
      return { x: x + width / 2, y: y + height / 2 };
    };
    // Chrome's tab crashes if it's asked about a version that isn't there
    const partOf = (name: string, isOld: boolean, isNew: boolean) => {
      const style = (kind: string) => getComputedStyle(document.documentElement, `::view-transition-${kind}(${name})`);
      const move = ({ display, animationName }: CSSStyleDeclaration) => (display === 'none' ? 'hidden' : animationName);
      return { ...(isOld && { before: move(style('old')) }), ...(isNew && { after: move(style('new')) }), layer: style('group').zIndex };
    };
    const missesOf = ({ el, name }: { el: Element; name: string }) => {
      const move = document.getAnimations().find(({ effect }) => (effect as KeyframeEffect).pseudoElement === `::view-transition-group(${name})`);
      if (!move) return [];
      move.currentTime = Number(move.effect!.getComputedTiming().endTime) - 0.001;
      const { transform, width, height } = getComputedStyle(document.documentElement, `::view-transition-group(${name})`);
      const { e: x, f: y } = new DOMMatrix(transform);
      const place = el.getBoundingClientRect();
      move.currentTime = 0;
      return [x - place.x, y - place.y, parseFloat(width) - place.width, parseFloat(height) - place.height].map((miss) => Number(Math.abs(miss).toFixed(2)));
    };

    // After the page's own listeners, which were there first
    addEventListener('DOMContentLoaded', () =>
      addEventListener('pageswap', () => sessionStorage.setItem('left with', JSON.stringify({ names: named().map(({ name }) => name), pictures: named().filter(isPicture).map(({ name }) => name), knob: knob() }))),
    );
    addEventListener('pagereveal', ({ viewTransition }) => {
      const note = () => {
        const [before, after] = [JSON.parse(sessionStorage.getItem('left with') ?? '{}').names ?? [], named().map(({ name }) => name)];
        const pictures = named().filter(isPicture);
        const middle = (axis: string) => parseFloat(document.documentElement.style.getPropertyValue(`--k${axis}`));
        const arrival = {
          path: location.pathname + location.hash,
          hasTransition: !!viewTransition,
          types: [...(viewTransition?.types ?? [])],
          pictures: pictures.map(({ name }) => name),
          current: document.querySelector<HTMLElement>('.view')?.dataset.current,
          isMarkPlaced: !!document.querySelector('.glide.on'),
          y: scrollY,
          parts: viewTransition ? Object.fromEntries([...new Set<string>([...before, ...after])].map((name) => [name, partOf(name, before.includes(name), after.includes(name))])) : {},
          circle: { x: middle('x'), y: middle('y') },
          knob: knob(),
          misses: viewTransition ? pictures.flatMap(missesOf) : [],
        };
        Object.assign(window, { arrival });
      };
      Object.assign(window, { ended: viewTransition?.finished });
      // The page's own listener comes after this one
      if (viewTransition) viewTransition.ready.catch(() => {}).then(note);
      else queueMicrotask(note);
    });
  });
}

/** What the browser did to get here. Waits until the page is still. */
async function journey(page: Page): Promise<Journey> {
  await page.waitForFunction(() => 'arrival' in window);
  return page.evaluate(async () => {
    const { arrival, ended } = window as unknown as { arrival: Arrival; ended?: Promise<void> };
    await ended;
    return { leftWith: JSON.parse(sessionStorage.getItem('left with') ?? 'null') as Journey['leftWith'], arrival };
  });
}

/** A page that has never been drawn has nothing to change from */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await twoFrames(page);
}

/** Scrolls to a part of the page, and a bit past it */
async function goTo(page: Page, selector: string, past = 0) {
  await page.evaluate(([selector, past]) => scrollTo({ top: document.querySelector(selector)!.getBoundingClientRect().top + scrollY + past, behavior: 'instant' }), [selector, past] as const);
  await twoFrames(page);
}

const place = (page: Page) => page.evaluate(() => scrollY);
const card = (page: Page, id: string) => page.locator(`.card[href="/projects/${id}/"]`);
/** Within 5px, so on the knob. It may still be on its way across. */
const on = (knob: Spot) => ({ x: expect.closeTo(knob.x, -1), y: expect.closeTo(knob.y, -1) });

/** From now on no page finishes loading, as if a picture were still on its way, until the returned function lets it */
async function holdLoading(page: Page) {
  let release = () => {};
  const released = new Promise<void>((done) => (release = done));
  await page.route('**/held.png', async (route) => {
    await released;
    await route.fulfill({ status: 404 }).catch(() => {});
  });
  await page.addInitScript(() => void (new Image().src = '/held.png'));
  return release;
}

/** The page can be used, but is still loading */
const isUsable = async (page: Page) => {
  await page.waitForFunction(() => document.readyState === 'interactive' && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).domContentLoadedEventEnd > 0);
  await twoFrames(page);
};
const hasLoaded = (page: Page) => page.waitForFunction(() => document.readyState === 'complete').then(() => twoFrames(page));

/** Nothing is left over from a press of the switch */
async function expectAtRest(page: Page) {
  await expect(control(page)).not.toHaveClass(/flip/);
  await expect(page.locator('html')).not.toHaveClass(/leaving/);
}

/** Makes a browser say as little as Safari does before version 26.2. Runs in the page. */
function hideDestinations() {
  for (const name of ['NavigationActivation', 'navigation']) Reflect.deleteProperty(window, name);
  Object.defineProperty(PageSwapEvent.prototype, 'activation', { get: () => null });
}

test.beforeEach(({ page }) => record(page));

test.describe('the switch', () => {
  test('opens the creative side, and closes it again', async ({ page }) => {
    await open(page, '/');
    await control(page).click();
    await expect(page).toHaveURL(/\/creative\/$/);
    const opened = await journey(page);
    expect(opened.arrival).toMatchObject({ path: '/creative/', hasTransition: true, types: ['open'], pictures: [], parts: { root: { before: 'none', after: 'open' } } });
    // The new side grows out of the knob that was pressed
    expect(opened.arrival.circle).toEqual(on(opened.leftWith.knob));

    await control(page).click();
    await expect(page).toHaveURL(/:\d+\/$/);
    const { arrival } = await journey(page);
    expect(arrival).toMatchObject({ path: '/', hasTransition: true, types: ['close'], pictures: [], parts: { root: { before: 'close', after: 'none' } } });
    expect(arrival.circle).toEqual(on(arrival.knob));
  });

  for (const safari of ['', ', in a Safari that does not say where a page is going'])
    test(`the link in the footer opens the creative side out of the switch too${safari}`, async ({ page }) => {
      if (safari) await page.addInitScript(hideDestinations);
      await open(page, '/');
      const link = page.getByRole('contentinfo').getByRole('link', { name: 'Creative side' });
      await link.scrollIntoViewIfNeeded();
      const y = await place(page);
      await link.click();
      await expect(page).toHaveURL(/\/creative\/$/);
      const { leftWith, arrival } = await journey(page);
      expect(arrival).toMatchObject({ path: '/creative/', hasTransition: true, types: ['open'], pictures: [], parts: { root: { before: 'none', after: 'open' }, knob: {} } });
      // The bar is part of the page it's on, so it stays in sight until the circle has covered it
      expect(arrival.parts).not.toHaveProperty('bar');
      expect(arrival.circle).toEqual(on(leftWith.knob));
      if (safari) return;

      await page.goBack();
      await expect(page).toHaveURL(/:\d+\/$/);
      const back = (await journey(page)).arrival;
      expect(back).toMatchObject({ types: ['close'], parts: { root: { before: 'close', after: 'none' } } });
      expect(back.circle).toEqual(on(back.knob));
      expect(Math.abs((await place(page)) - y)).toBeLessThan(2);
      await expectAtRest(page);
    });

  test('goes from a project page to that project', async ({ page }) => {
    await open(page, '/projects/wintrade/');
    await control(page).click();
    await expect(page).toHaveURL(/\/creative\/#wintrade$/);
    const { leftWith, arrival } = await journey(page);
    expect(arrival).toMatchObject({ path: '/creative/#wintrade', hasTransition: true, types: ['open'], current: '2', pictures: [] });
    expect(leftWith.pictures).toEqual([]);
  });

  test('works with Enter', async ({ page }) => {
    await open(page, '/');
    await control(page).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/creative\/$/);
    expect((await journey(page)).arrival.types).toEqual(['open']);
  });

  test('opens in a new tab like any other link', async ({ page, context, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page, '/');
    const [other] = await Promise.all([context.waitForEvent('page'), control(page).click({ modifiers: ['ControlOrMeta'] })]);
    await expect(other).toHaveURL(/\/creative\/$/);
    await expect(control(page)).not.toHaveClass(/flip/);
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  /** Whether a click is left to the browser. The test stops it after that, and calls the switch off, so the page stays. */
  const isLeftAlone = (page: Page, how: Record<string, boolean> = {}) =>
    control(page).evaluate((link, how) => {
      let isLeft = false;
      addEventListener('click', (event) => ((isLeft = !event.defaultPrevented), event.preventDefault()), { once: true });
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...how }));
      const isFlipped = link.classList.contains('flip');
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return isLeft && !isFlipped;
    }, how);

  test('leaves a click with a key held to the browser', async ({ page }) => {
    for (const path of ['/', '/creative/#wintrade']) {
      await open(page, path);
      const address = page.url();
      for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) expect(await isLeftAlone(page, { [key]: true }), key).toBe(true);
      expect(page.url()).toBe(address);
      expect(await isLeftAlone(page)).toBe(false);
    }
  });

  test('changes the page at once, without a transition, when motion is reduced', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, '/');
    expect(await isLeftAlone(page)).toBe(true);
    await control(page).click();
    await expect(page).toHaveURL(/\/creative\/$/);
    expect((await journey(page)).arrival).toMatchObject({ hasTransition: false, types: [] });
  });

  test('works in a browser without page transitions', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'CSSViewTransitionRule');
      for (const type of ['pagereveal', 'pageswap']) addEventListener(type, (event) => event.stopImmediatePropagation(), true);
    });
    await open(page, '/');
    await control(page).click();
    await expect(page).toHaveURL(/\/creative\/$/);
    await expect(page.locator('#henry')).toBeVisible();
    await control(page).click();
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  test('pressed twice, goes once', async ({ page }) => {
    await open(page, '/');
    const before = await page.evaluate(() => history.length);
    await control(page).evaluate((link: HTMLElement) => {
      link.click();
      link.click();
    });
    await expect(page).toHaveURL(/\/creative\/$/);
    expect((await journey(page)).arrival.types).toEqual(['open']);
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
  });

  test('still goes if the page finishes loading just after the press', async ({ page }) => {
    const letLoad = await holdLoading(page);
    await page.goto('/', { waitUntil: 'commit' });
    await isUsable(page);
    // The last moment before the page has loaded
    await control(page).evaluate((link: HTMLElement) => document.addEventListener('readystatechange', () => link.click()));
    letLoad();
    await expect(page).toHaveURL(/\/creative\/$/);
  });

  test('gives way to a card that is pressed after it', async ({ page }) => {
    await open(page, '/');
    // The card's page takes longer than the knob. The wait can only make the test miss a mistake, never fail without one.
    await page.route('**/projects/wintrade/', async (route) => {
      await new Promise((done) => setTimeout(done, 700));
      await route.continue();
    });
    const isFlipped = await control(page).evaluate((link: HTMLElement) => {
      link.click();
      document.querySelector<HTMLElement>('.card[href="/projects/wintrade/"]')!.click();
      return link.classList.contains('flip');
    });
    expect(isFlipped).toBe(false);
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
  });

  test('comes back if the other side never does', async ({ page }) => {
    await page.clock.install();
    await open(page, '/');
    // The browser stays on the page when the answer is empty
    let asked = 0;
    await page.route('**/creative/', (route) => (asked++, route.fulfill({ status: 204 })));
    await control(page).click();
    await expect(control(page)).toHaveClass(/flip/);
    await expect.poll(async () => (await page.clock.runFor(50), asked)).toBe(1);
    await page.clock.runFor(4_000);
    await expectAtRest(page);
    expect(new URL(page.url()).pathname).toBe('/');

    await page.unroute('**/creative/');
    await control(page).click();
    await expect.poll(async () => (await page.clock.runFor(50).catch(() => {}), new URL(page.url()).pathname)).toBe('/creative/');
  });

  test('is called off with Escape', async ({ page }) => {
    await page.clock.install();
    await open(page, '/');
    await control(page).evaluate((link: HTMLElement) => {
      link.click();
      link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expectAtRest(page);
    await page.clock.runFor(1_000);
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('ends a round that is being played', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', ({ message }) => errors.push(message));
    await open(page, '/creative/');
    await page.locator('[data-go]').click();
    await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'playing');
    await control(page).click();
    await expect(page).toHaveURL(/:\d+\/$/);
    expect((await journey(page)).arrival.types).toEqual(['close']);
    await page.goBack();
    await journey(page);
    await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'ready');
    expect(errors).toEqual([]);
  });
});

test.describe('a picture travels', () => {
  /** One of the two covers the other, both stay solid, and it lands where it stays */
  const expectTravels = ({ leftWith, arrival }: Journey, id: string) => {
    const name = `pic-${id}`;
    expect(leftWith.pictures).toEqual([name]);
    expect(arrival).toMatchObject({ hasTransition: true, types: [], pictures: [name] });
    // Safari puts it on whole pixels
    expect(Math.max(...arrival.misses)).toBeLessThan(1);
    expect(arrival.parts[name]).toMatchObject({ before: 'none', after: 'none' });
  };

  /** The bar stays put, over the picture. One version of it shows: the old one until the mark under the links is in its place. */
  const expectBarStays = ({ arrival: { parts, isMarkPlaced } }: Journey) =>
    expect(parts['bar']).toEqual({ before: isMarkPlaced ? 'hidden' : 'none', after: isMarkPlaced ? 'none' : 'hidden', layer: '1' });

  test('from the slab to its project page', async ({ page }) => {
    await open(page, '/creative/#wintrade');
    await page.getByRole('link', { name: 'Open WinTrade' }).click();
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    expectTravels(await journey(page), 'wintrade');
  });

  test('from the slab when it was opened to look inside', async ({ page }) => {
    await open(page, '/creative/#wintrade');
    await page.getByRole('button', { name: 'Look inside WinTrade' }).click();
    await expect(page.locator('.slab')).toHaveAttribute('data-inside', 'open');
    await page.getByRole('link', { name: 'Open WinTrade' }).click();
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    expectTravels(await journey(page), 'wintrade');
  });

  test('from a card to its project page, and back', async ({ page }) => {
    await open(page, '/');
    await goTo(page, '.card[href="/projects/wintrade/"]', 60);
    const y = await place(page);
    // The top of this card is under the bar
    await card(page, 'wintrade').click({ position: { x: 100, y: 200 } });
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    const there = await journey(page);
    expectTravels(there, 'wintrade');
    expectBarStays(there);

    await page.goBack();
    await expect(page).toHaveURL(/:\d+\/$/);
    expectTravels(await journey(page), 'wintrade');
    expect(Math.abs((await place(page)) - y)).toBeLessThanOrEqual(1);
  });

  test('under the old bar until the new one is ready', async ({ page }) => {
    await open(page, '/');
    // The next page's scripts wait for the test
    await page.route('**/projects/precision-arena/', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('<script type="module">', '<script type="module">await new Promise((go) => addEventListener("go", go));');
      await route.fulfill({ response, body });
    });
    await card(page, 'precision-arena').evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/\/projects\/precision-arena\/$/);
    const early = await journey(page);
    expect(early.arrival.isMarkPlaced).toBe(false);
    expectTravels(early, 'precision-arena');
    expectBarStays(early);
    await page.evaluate(() => dispatchEvent(new Event('go')));
    await expect(page.locator('.glide')).toHaveClass(/on/);
  });

  test('in a Safari that does not say where a page is going', async ({ page }) => {
    await page.addInitScript(hideDestinations);
    await open(page, '/');
    await card(page, 'precision-arena').click();
    await expect(page).toHaveURL(/\/projects\/precision-arena\/$/);
    expectTravels(await journey(page), 'precision-arena');
    await control(page).click();
    await expect(page).toHaveURL(/\/creative\/#precision-arena$/);
    expect((await journey(page)).arrival).toMatchObject({ types: ['open'], pictures: [] });
  });

  test('and shows on the way while the bigger one still loads', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a phone uses the same file for both');
    await open(page, '/');
    await goTo(page, '.card[href="/projects/wintrade/"]', -200);
    await expect(card(page, 'wintrade').locator('img')).toHaveClass(/shown/);
    const small = await card(page, 'wintrade').locator('img').evaluate((img: HTMLImageElement) => new URL(img.currentSrc).pathname);
    let release = () => {};
    const released = new Promise<void>((done) => (release = done));
    await page.route(({ pathname }) => /wintrade.*\.webp$/.test(pathname) && pathname !== small, async (route) => {
      await released;
      await route.continue();
    });
    await card(page, 'wintrade').click();
    await page.waitForURL(/\/projects\/wintrade\/$/, { waitUntil: 'commit' });
    expectTravels(await journey(page), 'wintrade');
    const frame = page.locator('.band .pic');
    await expect(frame).toHaveCSS('background-image', new RegExp(small.replaceAll('.', '\\.')));
    await expect(frame.locator('img')).not.toHaveClass(/shown/);
    // It takes the small one's place without a shimmer
    await page.evaluate(() => Object.assign(window, { classes: [document.querySelector('.band .pic')!.className] }));
    await frame.evaluate((el) => new MutationObserver(() => (window as unknown as { classes: string[] }).classes.push(el.className)).observe(el, { attributeFilter: ['class'] }));
    release();
    await expect(frame.locator('img')).toHaveClass(/shown/);
    await twoFrames(page);
    expect(await page.evaluate(() => (window as unknown as { classes: string[] }).classes.join())).not.toMatch(/wait|in/);
  });

  test('but one that the other page does not show leaves and arrives with its own', async ({ page }) => {
    // The next project's picture isn't on this page yet
    await open(page, '/projects/wintrade/');
    await page.locator('.next').click();
    await expect(page).toHaveURL(/\/projects\/quercus-tracker\/$/);
    let { leftWith, arrival } = await journey(page);
    expect([leftWith.pictures, arrival.pictures]).toEqual([[], []]);

    // Login System has a drawing instead
    await open(page, '/');
    await card(page, 'login-system').click();
    await expect(page).toHaveURL(/\/projects\/login-system\/$/);
    ({ leftWith, arrival } = await journey(page));
    expect([leftWith.pictures, arrival.pictures]).toEqual([[], []]);

    // Back from the end of a project page, where its picture is out of sight
    await open(page, '/');
    await goTo(page, '.card[href="/projects/wintrade/"]', -200);
    await card(page, 'wintrade').click();
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    await journey(page);
    await goTo(page, '.next', -200);
    await page.goBack();
    await expect(page).toHaveURL(/:\d+\/$/);
    ({ leftWith, arrival } = await journey(page));
    expect(leftWith.pictures).toEqual([]);
    expect(arrival.parts['pic-wintrade']).toMatchObject({ after: 'arrive' });
  });
});

test('a link from another page lands in its place at once', async ({ page }) => {
  await open(page, '/projects/wintrade/');
  // On a phone the bar has no link this far down
  await page.locator('.bar nav a').nth(2).evaluate((link: HTMLElement) => link.click());
  await expect(page).toHaveURL(/\/#experience$/);
  const { arrival } = await journey(page);
  expect(arrival.y).toBeGreaterThan(300);
  expect(Math.abs((await place(page)) - arrival.y)).toBeLessThanOrEqual(1);
});

/** The page at this path shows, but isn't done until the function this returns is called: a script at its end takes its time */
async function holdBack(page: Page, path: string) {
  let finish = () => {};
  const isDone = new Promise<void>((done) => (finish = done));
  await page.route('**/late.js', async (route) => {
    await isDone;
    await route.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await page.route(({ pathname }) => pathname === path, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('<i id="ready">', '<script type="module" src="/late.js"></script>$&') });
  });
  return finish;
}

for (const [link, address, current] of [['.bar nav a[href$="#experience"]', '/#experience', undefined], ['.switch', '/creative/#wintrade', '2']] as const) {
  const [path, id] = address.split('#') as [string, string];

  test(`and a link to ${address} does so even when the page shows before its scripts have run`, async ({ page }) => {
    const finish = await holdBack(page, path);
    await open(page, '/projects/wintrade/');
    await page.locator(link).evaluate((link: HTMLElement) => link.click());
    await page.waitForURL(`**${address}`, { waitUntil: 'commit' });
    const { arrival } = await journey(page);
    expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    finish();
    await page.waitForLoadState();
    await twoFrames(page);
    expect(arrival).toMatchObject({ path: address, hasTransition: true, current });
    expect(arrival.y).toBeGreaterThan(300);
    expect(Math.abs((await place(page)) - arrival.y)).toBeLessThanOrEqual(1);
  });

  test.describe(() => {
    // Playwright's phones have no wheel
    test.use({ isMobile: false });

    test(`and a visitor who scrolls on from ${address} before that isn't taken back`, async ({ page }) => {
      const finish = await holdBack(page, path);
      await page.goto(address, { waitUntil: 'commit' });
      await expect.poll(() => place(page)).toBeGreaterThan(300);
      const landed = await place(page);
      await page.mouse.move(100, 300);
      await page.mouse.wheel(0, -200);
      await expect.poll(() => place(page)).toBe(landed - 200);
      expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
      finish();
      await page.waitForLoadState();
      await twoFrames(page);
      expect(await place(page)).toBe(landed - 200);
      // The address still says where they came in
      await expect(page).toHaveURL(new RegExp(`${path}#${id}$`));
    });
  });
}

test('and Tab goes on from there', async ({ page }) => {
  const finish = await holdBack(page, '/creative/');
  await page.goto('/creative/#wintrade', { waitUntil: 'commit' });
  await expect.poll(() => place(page)).toBeGreaterThan(300);
  finish();
  await page.waitForLoadState();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Look inside WinTrade' })).toBeFocused();
});

test.describe('the address', () => {
  test('has the project once its stage is on screen, so Back returns to the same place each time', async ({ page }) => {
    await open(page, '/creative/');
    await goTo(page, '#wintrade', 90);
    const y = await place(page);
    const ways = [() => page.getByRole('link', { name: 'Open WinTrade' }).click(), () => control(page).click()];
    for (const leave of ways) {
      await leave();
      await expect(page).not.toHaveURL(/\/creative\//);
      await journey(page);
      await page.goBack();
      await expect(page).toHaveURL(/\/creative\/#wintrade$/);
      expect((await journey(page)).arrival).toMatchObject({ hasTransition: true, current: '2' });
      expect(Math.abs((await place(page)) - y)).toBeLessThanOrEqual(1);
      await expectAtRest(page);
      await expect(page.locator('.face')).toHaveCSS('view-transition-name', 'none');
      await twoFrames(page);
    }
  });

  test('stays as it is above and below the stage', async ({ page }) => {
    for (const part of ['#henry', '#contact']) {
      await open(page, '/creative/');
      await goTo(page, part);
      const y = await place(page);
      await control(page).click();
      await expect(page).toHaveURL(/:\d+\/$/);
      await journey(page);
      await page.goBack();
      await expect(page).toHaveURL(/\/creative\/$/);
      await journey(page);
      expect(Math.abs((await place(page)) - y), part).toBeLessThanOrEqual(1);
    }
  });

  for (const [path, top, way] of [['/#experience', 0, '.switch'], ['/#experience', 300, '.card'], ['/creative/#wintrade', 0, '.switch']] as const) {
    test(`never takes a visitor who comes back to ${path} away from ${top}px`, async ({ page }) => {
      await open(page, path);
      await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
      await twoFrames(page);
      const y = await place(page);
      const { pathname } = new URL(page.url());
      // Playwright's own click can scroll the page first, because the bar is sticky
      await page.locator(way).first().evaluate((link: HTMLElement) => link.click());
      await expect.poll(() => new URL(page.url()).pathname).not.toBe(pathname);
      await journey(page);
      await page.goBack();
      await journey(page);
      await twoFrames(page);
      expect(Math.abs((await place(page)) - y)).toBeLessThanOrEqual(1);
    });
  }
});

test.describe('before a page has loaded, the visitor comes back to it', () => {
  test('and goes back once more: each address stays with its own place', async ({ page }) => {
    await open(page, '/');
    await page.locator('.bar nav a[href$="#experience"]').evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/:\d+\/#experience$/);
    await control(page).evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/\/creative\/$/);
    await journey(page);

    const letLoad = await holdLoading(page);
    await page.goBack({ waitUntil: 'commit' });
    await isUsable(page);
    await expect(page).toHaveURL(/:\d+\/#experience$/);
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(/:\d+\/$/);
    letLoad();
    await hasLoaded(page);
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.evaluate(() => history.forward());
    await expect(page).toHaveURL(/:\d+\/#experience$/);
  });

  test('and reloads it: the address keeps its project', async ({ page }) => {
    await open(page, '/creative/#wintrade');
    await control(page).evaluate((link: HTMLElement) => link.click());
    await expect(page).toHaveURL(/:\d+\/$/);
    await journey(page);

    const letLoad = await holdLoading(page);
    await page.goBack({ waitUntil: 'commit' });
    await isUsable(page);
    await page.reload({ waitUntil: 'commit' });
    await isUsable(page);
    letLoad();
    await hasLoaded(page);
    await expect(page).toHaveURL(/\/creative\/#wintrade$/);
    await expect(page.locator('.view')).toHaveAttribute('data-current', '2');
  });
});

test('a page opened from itself just opens', async ({ page }) => {
  await open(page, '/creative/');
  await page.goto('/creative/');
  // Firefox would fade it into itself, and until then nothing on it can be pressed
  const isFading = await page.evaluate(() => document.getAnimations().some(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition')));
  expect(isFading).toBe(false);
});

test('Back finds a page the browser kept just as it was', async ({ browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'only here can a test keep pages');
  const browser = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
  const page = await browser.newPage({ baseURL });
  // On the first frame that shows
  await page.addInitScript(() =>
    addEventListener('pageshow', ({ persisted }) =>
      requestAnimationFrame(() => {
        const [root, link] = [document.documentElement, document.querySelector('.switch')!];
        const isAtRest = !root.classList.contains('leaving') && !link.classList.contains('flip') && !link.getAnimations({ subtree: true }).length;
        Object.assign(window, { return: { wasKept: persisted, isAtRest } });
      }),
    ),
  );
  const back = async (path: RegExp) => {
    // `page.goBack()` waits for a page that loads, and a kept one doesn't
    await page.evaluate(() => void setTimeout(() => history.back()));
    await expect(page).toHaveURL(path);
    await expect.poll(() => page.evaluate(() => (window as unknown as { return: object }).return)).toEqual({ wasKept: true, isAtRest: true });
    await expect.poll(() => page.evaluate(() => document.getAnimations().some(({ effect }) => (effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition')))).toBe(false);
  };

  await open(page, '/creative/');
  await goTo(page, '#wintrade', 90);
  const y = await place(page);
  for (const link of [page.getByRole('link', { name: 'Open WinTrade' }), control(page)]) {
    // Without the mouse, because the knob moves when it's under one
    await link.evaluate((el: HTMLElement) => el.click());
    await expect(page).not.toHaveURL(/\/creative\//);
    await twoFrames(page);
    await back(/\/creative\/#wintrade$/);
    expect(Math.abs((await place(page)) - y)).toBeLessThanOrEqual(1);
    await expectAtRest(page);
    await expect(page.locator('.face')).toHaveCSS('view-transition-name', 'none');
    await expect(page.locator('.view')).toHaveAttribute('data-current', '2');
  }
  await browser.close();
});
