import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { contrast } from '../../src/lib/contrast';
import { turn } from '../../src/lib/slab';
import { imitateTabs, openRealTabs } from './real-tabs';

/** The brief's six, and the most of the width the slab may take on each */
const screens = [[1366, 650, 0.62], [1920, 1080, 0.62], [1024, 640, 0.62], [360, 740, 0.88], [320, 568, 0.88], [740, 360, 0.42]] as const;
const ink = 'rgb(20, 20, 20)';
const pistachio = 'rgb(189, 218, 159)';
const raspberry = 'rgb(233, 20, 94)';

const view = (page: Page) => page.locator('.view');
const bar = (page: Page) => page.locator('.bar');
const dots = (page: Page) => page.locator('.pips a');
const article = (page: Page, id: string) => page.locator(`article[data-project="${id}"]`);

async function open(page: Page, path = '/creative/') {
  // From the same page, a new address would only scroll it
  await page.goto('about:blank');
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}

/** Every project on the page, in order. Nothing here may assume how many there are. */
const projectsOn = (page: Page) =>
  page.locator('.stop').evaluateAll((stops) =>
    stops.map(({ id }, index) => {
      const project = document.querySelector(`article[data-project="${id}"]`)!;
      const { backgroundColor: ground, color: ink } = getComputedStyle(project);
      return { id, index, title: project.querySelector('h2')!.textContent!.trim(), ground, ink };
    }),
  );

const twoFrames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Scrolls to a place among the projects: 1.5 is halfway from the second to the third */
async function goTo(page: Page, place: number) {
  await page.evaluate((place) => {
    const tops = [...document.querySelectorAll('.stop')].map((stop) => stop.getBoundingClientRect().top + scrollY);
    const [from, to] = [tops[Math.floor(place)]!, tops[Math.ceil(place)]!];
    scrollTo({ top: from + (to - from) * (place % 1), behavior: 'instant' });
  }, place);
  await twoFrames(page);
}

/**
 * Where a visitor is on the whole page, counted along its parts: the name, every project, the jobs, the closing, and the
 * closing once its circle is full grown. 0.5 is halfway from the name to the first project.
 */
const whereabouts = (page: Page) =>
  page.evaluate(() => {
    const parts = [...document.querySelectorAll('.hero, .stop, #work, #contact')].map((part) => part.getBoundingClientRect().top);
    const last = document.querySelector('#contact')!;
    parts.push(last.getBoundingClientRect().bottom - (last.firstElementChild as HTMLElement).offsetHeight);
    const index = parts.findLastIndex((top) => top < 1);
    const next = parts[index + 1];
    return { place: index + (next === undefined ? 0 : Math.max(0, -parts[index]!) / (next - parts[index]!)), parts: parts.map((top) => top + scrollY), scrollY };
  });

/** What a visitor sees now */
const look = (page: Page) =>
  page.evaluate(() => {
    const seen = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    const [view, bar, slab] = ['.view', '.bar', '.slab'].map((selector) => document.querySelector<HTMLElement>(selector)!) as [HTMLElement, HTMLElement, HTMLElement];
    const tops = [...document.querySelectorAll('.stop')].map((stop) => stop.getBoundingClientRect().top);
    const { transform } = getComputedStyle(slab);
    const { m11, m13 } = new DOMMatrix(transform === 'none' ? undefined : transform);
    const style = (el: HTMLElement) => {
      const { color, backgroundColor } = getComputedStyle(el);
      return { color, backgroundColor };
    };
    return {
      current: Number(view.dataset.current),
      articles: seen('.stage article').map((el) => el.dataset.project),
      pictures: seen('.slab img').map((el) => el.dataset.front),
      dots: [...document.querySelectorAll('.pips a')].map((dot) => dot.getAttribute('aria-current')),
      view: style(view),
      bar: style(bar),
      track: style(document.querySelector<HTMLElement>('.track')!),
      knob: style(document.querySelector<HTMLElement>('.knob')!),
      ring: getComputedStyle(document.querySelector('.knob')!).boxShadow.match(/rgb\(.*?\)/)![0],
      odd: getComputedStyle(view).getPropertyValue('--o').trim(),
      transform,
      degrees: (Math.atan2(-m13, m11) * 180) / Math.PI,
      place: (tops.length - 1) * Math.max(0, Math.min(1, -tops[0]! / (tops.at(-1)! - tops[0]!))),
      scrollY,
    };
  });

/** One project shows, with its own name, picture and dot, and the page and the bar wear its colors */
async function expectShows(page: Page, project: { id: string; index: number; ground: string; ink: string }, when = project.id) {
  const now = await look(page);
  expect(now.current, when).toBe(project.index);
  expect(now.articles, when).toEqual([project.id]);
  expect(now.pictures, when).toEqual([project.id]);
  expect(now.dots, when).toEqual(now.dots.map((_, index) => (index === project.index ? 'true' : null)));
  expect(now.view, when).toEqual({ color: project.ink, backgroundColor: project.ground });
  expect(now.bar.color, when).toBe(project.ink);
  expect(now.track.backgroundColor, when).toBe(project.ink);
}

type Box = { name: string; left: number; right: number; top: number; bottom: number };

const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.locator(selector).evaluateAll((all) =>
    all.filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { name: el.textContent!.trim().slice(0, 24) || el.className, left, right, top, bottom };
    }),
  );

/** Name, slab, words and buttons are all on screen, and none touches another */
async function expectClear(page: Page, when: string, selector = '.stage h2 span, .slab, .cap p, .cap .pill') {
  const all = await boxes(page, selector);
  const { width, height } = page.viewportSize()!;
  expect(all.length, when).toBe(selector.includes('.slab') ? 5 : 4);
  for (const [index, a] of all.entries()) {
    const isIn = a.left >= -0.5 && a.right <= width + 0.5 && a.top >= -0.5 && a.bottom <= height + 0.5;
    expect(isIn, `${when}: ${a.name} is cut, ${JSON.stringify(a)}`).toBe(true);
    for (const b of [...all.slice(index + 1), ...(await boxes(page, '.bar nav, .switch, .pips'))]) {
      const isApart = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      expect(isApart, `${when}: ${a.name} touches ${b.name}`).toBe(true);
    }
  }
}

/** Notes on every frame whether the page agrees with itself, and with where it's scrolled to */
const watch = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    let frames = 0;
    let isOn = true;
    const [view, bar, stage] = ['.view', '.bar', '.stage'].map((selector) => document.querySelector<HTMLElement>(selector)!) as [HTMLElement, HTMLElement, HTMLElement];
    const stops = [...document.querySelectorAll('.stop')];
    const usual = getComputedStyle(document.body).color;
    const check = () => {
      if (!isOn) return;
      frames++;
      const tops = stops.map((stop) => stop.getBoundingClientRect().top);
      const place = (tops.length - 1) * Math.max(0, Math.min(1, -tops[0]! / (tops.at(-1)! - tops[0]!)));
      const { top, bottom } = stage.getBoundingClientRect();
      const middle = bar.offsetHeight / 2;
      const shown = [...document.querySelectorAll<HTMLElement>('.stage article')].filter((el) => getComputedStyle(el).opacity === '1').map((el) => el.dataset.project);
      const where = `at ${place.toFixed(4)}, ${Math.round(scrollY)}px`;
      // Exactly halfway, either is right
      if (Math.abs((place % 1) - 0.5) > 0.001 && Number(view.dataset.current) !== Math.round(place)) problems.push(`${view.dataset.current} shows ${where}`);
      if (shown.join() !== stops[Number(view.dataset.current)]!.id) problems.push(`${shown} are visible ${where}`);
      const under = top <= middle && bottom > middle ? getComputedStyle(view).color : usual;
      if (getComputedStyle(bar).color !== under) problems.push(`the bar is ${getComputedStyle(bar).color} over ${under} ${where}`);
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
    Object.assign(window, { stopWatching: () => ((isOn = false), { problems: problems.slice(0, 10), frames }) });
  });
const stopWatching = (page: Page) => page.evaluate(() => (window as unknown as { stopWatching(): { problems: string[]; frames: number } }).stopWatching());

/** Waits for scrolling to end, and returns where it did */
async function settle(page: Page) {
  let last = -1;
  await expect.poll(async () => {
    const before = last;
    last = await page.evaluate(() => scrollY);
    return last === before;
  }, { intervals: [100] }).toBe(true);
  return last;
}

test('each project gets its turn', async ({ page }) => {
  await open(page);
  const projects = await projectsOn(page);
  expect(projects.length).toBeGreaterThan(1);
  for (const project of [...projects, ...projects.toReversed()]) {
    await goTo(page, project.index);
    await expectShows(page, project);
    await expect(article(page, project.id).getByRole('link')).toBeInViewport({ ratio: 1 });
  }
});

test.describe('a link lands on its project', () => {
  type Frame = { current: string; bar: string; view: string; isUnder: boolean; scrollY: number };

  /** From the first frame on: what shows, and what the bar wears over it */
  const recordFrames = (page: Page) =>
    page.addInitScript(() => {
      const frames: unknown[] = [];
      Object.assign(window, { frames });
      requestAnimationFrame(function note() {
        const [view, bar, stage] = ['.view', '.bar', '.stage'].map((selector) => document.querySelector<HTMLElement>(selector));
        if (view && bar && stage) {
          // Called after the last script and just before the browser draws, so it sees what a visitor does
          const observer = new ResizeObserver(() => {
            observer.disconnect();
            const { top, bottom } = stage.getBoundingClientRect();
            const middle = bar.offsetHeight / 2;
            frames.push({ current: view.dataset.current, bar: getComputedStyle(bar).color, view: getComputedStyle(view).color, isUnder: top <= middle && bottom > middle, scrollY });
          });
          observer.observe(bar);
        }
        if (frames.length < 40) requestAnimationFrame(note);
      });
    });
  const framesOf = async (page: Page) => {
    await page.waitForFunction(() => (window as unknown as { frames: unknown[] }).frames?.length >= 40);
    return page.evaluate(() => (window as unknown as { frames: Frame[] }).frames);
  };
  const expectRight = (frames: Frame[], index: number) => {
    for (const [at, { current, bar, view, isUnder, scrollY }] of frames.entries()) {
      expect(current, `frame ${at}, at ${scrollY}px`).toBe(`${index}`);
      expect(bar, `bar on frame ${at}, at ${scrollY}px`).toBe(isUnder ? view : ink);
    }
    expect(frames.at(-1)!.isUnder).toBe(true);
  };

  test('from the first frame on', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await recordFrames(page);
    for (const project of projects) {
      await open(page, `/creative/#${project.id}`);
      expectRight(await framesOf(page), project.index);
      await expectShows(page, project);
      await expect(page.getByRole('heading', { name: project.title })).toBeInViewport({ ratio: 1 });
    }
  });

  test('and Back returns to it', async ({ page }) => {
    await recordFrames(page);
    await open(page, '/creative/#wintrade');
    const project = (await projectsOn(page)).find(({ id }) => id === 'wintrade')!;
    await page.getByRole('link', { name: 'Open WinTrade' }).click();
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
    await page.goBack();
    expectRight(await framesOf(page), project.index);
    await expectShows(page, project);
  });

  test('and a reload keeps the place, whatever the address says', async ({ page }) => {
    await open(page, '/creative/#wintrade');
    const projects = await projectsOn(page);
    await goTo(page, 1);
    // Safari takes a moment to save where the visitor is. Before that, a reload can take them to the top, on any page.
    await page.waitForTimeout(1_000);
    await page.reload();
    await twoFrames(page);
    await settle(page);
    // Safari goes back to the address, the others to where the visitor was. Either way the right project has to show.
    await expectShows(page, projects[Math.round((await look(page)).place)]!);

    // At the top nothing scrolls, so nothing but the script can notice
    await page.evaluate(() => scrollTo(0, 0));
    await twoFrames(page);
    await page.reload();
    await twoFrames(page);
    await settle(page);
    const now = await look(page);
    expect(now.current).toBe(Math.round(now.place));
    if (!now.scrollY) expect(now.bar.color).toBe(ink);
  });
});

for (const [width, height, share] of screens) {
  test(`nothing touches at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const { index, title } of await projectsOn(page)) {
      await goTo(page, index);
      await expectClear(page, title);
    }
    const { nameBottom, captionTop, slab } = await page.evaluate(() => {
      const all = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
      return {
        nameBottom: Math.max(...all('.stage h2').map(({ bottom }) => bottom)),
        captionTop: Math.min(...all('.cap').map(({ top }) => top)),
        slab: document.querySelector('.slab')!.getBoundingClientRect(),
      };
    });
    // Held sideways, a phone has the words beside the slab instead of under it
    const [top, bottom] = [nameBottom + 14, height < 520 ? height - 16 : captionTop - 20];
    expect(slab.top).toBeGreaterThanOrEqual(top - 1);
    expect(slab.bottom).toBeLessThanOrEqual(bottom + 1);
    expect(slab.width / slab.height).toBeCloseTo(1600 / 980, 2);
    // As large as the room allows
    expect(Math.abs(slab.width - Math.min(width * share, ((bottom - top) * 1600) / 980))).toBeLessThan(2);
  });

  test(`names fill the line at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expectNamesFit(page, height);
  });
}

async function expectNamesFit(page: Page, height: number) {
  const names = await page.locator('.stage h2 span').evaluateAll((spans) =>
    spans.map((span) => {
      const line = span.parentElement!;
      const { paddingLeft } = getComputedStyle(line);
      return {
        name: span.textContent!.trim(),
        width: span.getBoundingClientRect().width,
        room: line.clientWidth - 2 * parseFloat(paddingLeft),
        size: parseFloat(getComputedStyle(span).fontSize),
      };
    }),
  );
  for (const { name, width, room, size } of names) {
    expect(width, name).toBeLessThanOrEqual(room * 1.02);
    if (size < height * 0.3 - 1) expect(width, name).toBeGreaterThanOrEqual(room * 0.98);
  }
}

test("the wheel stays the browser's", async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'for laptops');
  // The same page, but its own scripts never run
  const still = await context.newPage();
  await still.route('**/creative/', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('<script type="module"', '<script type="text/plain"') });
  });
  const moved: number[][] = [];
  for (const each of [page, still]) {
    await each.addInitScript(() => {
      const prevented: string[] = [];
      Object.assign(window, { prevented });
      const { preventDefault } = Event.prototype;
      Event.prototype.preventDefault = function () {
        prevented.push(this.type);
        preventDefault.call(this);
      };
    });
    await each.bringToFront();
    await open(each);
    await goTo(each, 0);
    await each.mouse.move(683, 380);
    const steps: number[] = [];
    // Far enough to turn the slab twice, and back
    for (const by of [120, 500, 900, 900, -120, -900]) {
      const before = await settle(each);
      await each.mouse.wheel(0, by);
      await expect.poll(() => each.evaluate(() => scrollY)).not.toBe(before);
      steps.push((await settle(each)) - before);
    }
    moved.push(steps);
    expect(await each.evaluate(() => (window as unknown as { prevented: string[] }).prevented)).toEqual([]);
  }
  moved[0]!.forEach((by, step) => expect(Math.abs(by - moved[1]![step]!), `wheel ${step}`).toBeLessThanOrEqual(1));
});

test.describe('with the keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'for laptops');

  const focused = (page: Page) => page.evaluate(() => document.activeElement!.ariaLabel ?? document.activeElement!.textContent!.trim());

  test("Tab reaches WinTrade's Open link, and WinTrade is on screen at once", async ({ page }) => {
    await open(page);
    const project = (await projectsOn(page)).find(({ id }) => id === 'wintrade')!;
    await page.locator('[data-go]').focus();
    for (let presses = 0; presses < 30 && (await focused(page)) !== 'Open WinTrade'; presses++) await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('Open WinTrade');
    // No waiting: the very next look has to find it
    await expectShows(page, project);
    await expectClear(page, 'WinTrade');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/projects\/wintrade\/$/);
  });

  for (const [width, height] of [[1366, 650], [740, 360]] as const) {
    test(`the whole walk, there and back, at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      const projects = await projectsOn(page);
      const buttons = projects.flatMap((project) => [`Look inside ${project.title}`, `Open ${project.title}`].map((name) => ({ name, project })));
      const hasDots = height >= 520;

      /** Presses until something outside the scene has the focus, checking every stop on the way */
      const walk = async (key: string) => {
        const names: string[] = [];
        for (let presses = 0; presses < 60; presses++) {
          await page.keyboard.press(key);
          const now = await page.evaluate(() => {
            const el = document.activeElement!;
            const { top, bottom, left, right } = el.getBoundingClientRect();
            return {
              name: el.ariaLabel ?? el.textContent!.trim(),
              isInside: !!el.closest('.stage'),
              isSeen: el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth,
              isMarked: el.matches(':focus-visible'),
            };
          });
          if (!now.isInside) return { names, end: now.name };
          names.push(now.name);
          expect(now, now.name).toMatchObject({ isSeen: true, isMarked: true });
          const button = buttons.find(({ name }) => name === now.name);
          if (!button) continue;
          await expectShows(page, button.project, now.name);
          expect((await look(page)).transform, now.name).toBe('none');
        }
        return { names, end: 'nowhere' };
      };

      const dotNames = hasDots ? projects.map(({ title }) => title) : [];
      const order = [...buttons.map(({ name }) => name), ...dotNames];
      await page.locator('[data-go]').focus();
      expect(await walk('Tab')).toEqual({ names: order, end: 'Resume' });
      expect(await walk('Shift+Tab')).toEqual({ names: order.toReversed(), end: 'Play, 15 seconds' });
    });
  }

  test('Tab starts from the project on screen, and Enter never opens one that has left', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await page.locator('[data-go]').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe(`Open ${projects[0]!.title}`);
    // Scrolls on by keyboard, with the first project's link still focused
    await goTo(page, 1);
    await page.keyboard.press('Enter');
    await twoFrames(page);
    await expect(page).toHaveURL(/\/creative\/$/);
    await expectShows(page, projects[1]!);
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe(`Look inside ${projects[1]!.title}`);
    await expectShows(page, projects[1]!);
  });

  test('End, Home, Page Down and Space', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    await watch(page);
    const press = async (key: string) => {
      const before = await page.evaluate(() => scrollY);
      await page.keyboard.press(key);
      await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(before);
      await settle(page);
    };
    for (const key of ['PageDown', 'PageDown', 'Space', 'Shift+Space', 'PageUp', 'End', 'Home']) await press(key);
    expect((await look(page)).current).toBe(0);
    await press('End');
    // The last project waits above the jobs
    expect((await look(page)).current).toBe(projects.length - 1);
    const { problems, frames } = await stopWatching(page);
    expect(problems).toEqual([]);
    expect(frames).toBeGreaterThan(20);
  });
});

test.describe('coming back to the window', () => {
  /** What still has the focus when the visitor has scrolled on to the jobs, in the order Tab reaches them */
  const spots = [
    { name: "HENRY's target", focus: '[data-dot]' },
    { name: "a project's button", focus: '.stage article:last-of-type a' },
    { name: 'a side dot', focus: '.pips a:nth-child(2)' },
    { name: 'a link in the closing', focus: '.last a:last-child' },
  ];
  // Both run in the page
  const scrollOn = () => scrollTo({ top: document.querySelector('#work')!.getBoundingClientRect().top + scrollY + 40, behavior: 'instant' });
  const lookAt = (focus: string) => {
    const el = document.querySelector(focus)!;
    const { top, bottom } = el.getBoundingClientRect();
    return { isFocused: document.activeElement === el, isMarked: el.matches(':focus-visible'), scrollY, isInView: top > document.querySelector<HTMLElement>('.bar')!.offsetHeight && bottom <= innerHeight + 1 };
  };

  test('leaves the page where it is, with a real change of tab', async ({ page, browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', "no other browser lets a test take the focus away, so there it's imitated below");
    const tab = await openRealTabs(`${baseURL}/creative/`, page.viewportSize()!);
    try {
      for (const { name, focus } of spots) {
        for (let presses = 0; presses < 30 && !(await tab.evaluate(lookAt, focus)).isFocused; presses++) await tab.pressTab();
        await tab.evaluate(scrollOn);
        await tab.twoFrames();
        const before = await tab.evaluate(lookAt, focus);
        expect(before, name).toMatchObject({ isFocused: true, isMarked: true, isInView: false });
        await tab.leaveAndReturn();
        expect.soft(await tab.evaluate(lookAt, focus), name).toEqual(before);
        // From there, Tab brings what it reaches into view again
        await tab.pressTab({ shift: true });
        await tab.pressTab();
        expect(await tab.evaluate(lookAt, focus), name).toMatchObject({ isFocused: true, isInView: true });
      }
    } finally {
      await tab.close();
    }
  });

  const leaveAndReturn = async (page: Page) => {
    await imitateTabs(page, 'leave');
    await imitateTabs(page, 'return');
    await twoFrames(page);
  };

  test('leaves the page where it is, with the same events', async ({ page }) => {
    await open(page);
    for (const { name, focus } of spots) {
      await page.keyboard.press('Tab');
      // A project's buttons can only be reached from inside the scene
      if (focus.includes('article')) await dots(page).first().focus();
      await page.locator(focus).focus();
      await page.evaluate(scrollOn);
      await twoFrames(page);
      const before = await page.evaluate(lookAt, focus);
      expect(before, name).toMatchObject({ isFocused: true, isMarked: true, isInView: false });
      await leaveAndReturn(page);
      expect.soft(await page.evaluate(lookAt, focus), name).toEqual(before);
    }
  });

  test('a screen reader moves the focus without a key, and what it reaches comes on screen', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await dots(page).first().focus();
    await leaveAndReturn(page);
    for (const index of [projects.length - 1, 0, 1]) {
      await article(page, projects[index]!.id).getByRole('link').focus();
      await expectShows(page, projects[index]!);
      await expect(article(page, projects[index]!.id).getByRole('link')).toBeInViewport({ ratio: 1 });
      await leaveAndReturn(page);
    }
    // The wheel works on a window without the focus too, and there it can take the button away
    const button = article(page, projects[1]!.id).getByRole('link');
    await imitateTabs(page, 'leave');
    await goTo(page, 3);
    await expectShows(page, projects[3]!);
    await imitateTabs(page, 'return');
    await goTo(page, 1.4);
    expect((await look(page)).place).toBeCloseTo(1.4, 2);
    await button.focus();
    await expectShows(page, projects[1]!);
    expect((await look(page)).place).toBeCloseTo(1, 2);

    // The closing's words show only once the circle has grown over them
    await page.locator('.last a').first().focus();
    await expect(page.locator('.words')).toHaveCSS('opacity', '1');
    await expect(page.locator('.last a').first()).toBeInViewport({ ratio: 1 });
  });
});

test.describe('the side dots work', () => {
  test('a click scrolls to the project', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    await watch(page);
    for (const index of [2, 0, projects.length - 1]) {
      await dots(page).nth(index).click();
      await expect(dots(page).nth(index)).toHaveAttribute('aria-current', 'true');
      await settle(page);
      await expectShows(page, projects[index]!);
      expect((await look(page)).place).toBeCloseTo(index, 2);
      expect((await look(page)).transform).toBe('none');
      // The address leads back here
      expect(new URL(page.url()).hash).toBe(`#${projects[index]!.id}`);
    }
    expect((await stopWatching(page)).problems).toEqual([]);
  });

  test('Enter goes there at once, and Tab carries on with its buttons', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    await dots(page).nth(2).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await look(page)).current).toBe(2);
    await expectShows(page, projects[2]!);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: `Look inside ${projects[2]!.title}` })).toBeFocused();
    await expectShows(page, projects[2]!);
  });

  test('Back undoes a click, and the right project shows', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    await dots(page).nth(2).click();
    await settle(page);
    await page.goBack();
    await settle(page);
    expect(new URL(page.url()).hash).toBe('');
    const now = await look(page);
    await expectShows(page, projects[Math.round(now.place)]!);
    expect(now.place).toBeCloseTo(0, 1);
  });

  test("a click isn't counted as another visit", async ({ page }) => {
    // Vercel's script reads a new address from the top of the site, not from this page. If that's another page, it counts a visit.
    await page.addInitScript(() => {
      const pushed: string[] = [];
      Object.assign(window, { pushed });
      const push = history.pushState.bind(history);
      history.pushState = (state, unused, url) => {
        pushed.push(new URL(url!, location.origin).pathname);
        push(state, unused, url);
      };
    });
    await open(page);
    await dots(page).nth(1).click();
    await expect(page).toHaveURL(/\/creative\/#/);
    expect(await page.evaluate(() => (window as unknown as { pushed: string[] }).pushed)).toEqual(['/creative/']);
  });

  test('pressing the same one again adds nothing for Back to undo', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    const before = await page.evaluate(() => history.length);
    for (const from of [0, 2, 1]) {
      await goTo(page, from);
      await dots(page).nth(2).click();
      await settle(page);
      await expectShows(page, projects[2]!);
      expect(await page.evaluate(() => history.length)).toBe(before + 1);
    }
    await page.goBack();
    expect(new URL(page.url()).hash).toBe('');
  });

  test('ctrl and click is left to the browser', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await goTo(page, 0);
    await dots(page).nth(1).click({ modifiers: ['ControlOrMeta'] });
    await settle(page);
    expect((await look(page)).current).toBe(0);
  });
});

test.describe('the turn', () => {
  test('follows the scroll exactly, and changes project edge-on', async ({ page }) => {
    await open(page);
    const count = (await projectsOn(page)).length;
    for (const place of [0, 0.2, 0.3, 0.45, 0.4995, 0.5005, 0.7, 1, 1.45, 1.55, count - 1.55, count - 1]) {
      await goTo(page, place);
      const now = await look(page);
      const { index, degrees } = turn(now.place / (count - 1), count);
      expect(now.current, `at ${place}`).toBe(index);
      // Its right side comes forward, so in CSS the angle is negative
      expect(now.degrees, `at ${place}`).toBeCloseTo(-degrees, 1);
    }
  });

  test('keeps up on every frame, however fast the scroll', async ({ page }) => {
    await open(page);
    const count = (await projectsOn(page)).length;
    await goTo(page, 0);
    await watch(page);
    const [first, last] = await page.locator('.stop').evaluateAll((stops) => [stops[0]!, stops.at(-1)!].map((stop) => stop.getBoundingClientRect().top + scrollY));
    // Dragging a scroll bar is a few large jumps. A flick is many small ones.
    for (const steps of [3, 7, 40])
      for (const isBack of [false, true])
        await page.evaluate(async ([from, to, steps]) => {
          for (let i = 1; i <= steps!; i++) {
            scrollTo({ top: from! + ((to! - from!) * i) / steps!, behavior: 'instant' });
            await new Promise(requestAnimationFrame);
          }
        }, isBack ? [last!, first!, steps] : [first!, last!, steps]);
    await twoFrames(page);
    const { problems, frames } = await stopWatching(page);
    expect(problems).toEqual([]);
    expect(frames).toBeGreaterThan(90);
    expect((await look(page)).current).toBe(0);
    expect(count).toBeGreaterThan(1);
  });

  test('at rest the slab is flat and nothing moves it', async ({ page }) => {
    await open(page);
    for (const { index } of await projectsOn(page)) {
      for (const place of [index - 0.2, index, index + 0.2]) {
        await goTo(page, Math.max(0, Math.min(place, (await dots(page).count()) - 1)));
        const styles = await page.locator('.slab').evaluate((slab) =>
          [slab, slab.querySelector('.face')!, slab.querySelector('img')!].map((el) => {
            const { transform, willChange, transformStyle } = getComputedStyle(el);
            return { transform, willChange, transformStyle };
          }),
        );
        for (const style of styles) expect(style, `at ${place}`).toEqual({ transform: 'none', willChange: 'auto', transformStyle: 'flat' });
        await expect(page.locator('.slab')).toHaveAttribute('class', 'slab');
      }
    }
  });

  test('shows its edge in the odd color, which changes with the rest', async ({ page }) => {
    await open(page);
    const edges = () =>
      page.locator('.slab').evaluate((slab) =>
        ['::before', '::after'].map((side) => {
          const { content, backgroundColor } = getComputedStyle(slab, side);
          return content === 'none' ? 'none' : backgroundColor;
        }),
      );
    const odd = (index: number) =>
      page.locator('.stage article .odd').nth(index).evaluate((link) => getComputedStyle(link).backgroundColor);
    await goTo(page, 0);
    expect(await edges()).toEqual(['none', 'none']);
    await goTo(page, 0.49);
    expect(await edges()).toEqual([await odd(0), await odd(0)]);
    await goTo(page, 0.51);
    expect(await edges()).toEqual([await odd(1), await odd(1)]);
    expect(await odd(0)).not.toBe(await odd(1));
  });

  test('never covers the words, and Open always opens the project on screen', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    for (const [width, height] of [[1366, 650], [360, 740], [740, 360]] as const) {
      await page.setViewportSize({ width, height });
      await twoFrames(page);
      for (let place = 0; place <= projects.length - 1; place += 0.125) {
        await goTo(page, place);
        const hit = await page.evaluate(() => {
          const id = document.querySelector('.stop:nth-of-type(1)') && document.querySelectorAll('.stop')[Number(document.querySelector<HTMLElement>('.view')!.dataset.current)]!.id;
          const project = document.querySelector(`article[data-project="${id}"]`)!;
          const top = (el: Element) => {
            const { left, top, width, height } = el.getBoundingClientRect();
            return document.elementFromPoint(left + width / 2, top + height / 2);
          };
          const link = top(project.querySelector('.odd')!)?.closest('a');
          return { href: link?.getAttribute('href'), id, words: project.querySelector('.cap p')!.contains(top(project.querySelector('.cap p')!)), name: project.querySelector('h2')!.contains(top(project.querySelector('h2 span')!)) };
        });
        expect(hit, `at ${place}, ${width} wide`).toEqual({ href: `/projects/${hit.id}/`, id: hit.id, words: true, name: true });
      }
    }
  });

  test('every picture asks to be decoded right away', async ({ page }) => {
    await open(page);
    // Otherwise it can be missing from the first frame after a jump
    for (const picture of await page.locator('.slab img').all()) await expect(picture).toHaveAttribute('decoding', 'sync');
  });

  test('stops as soon as the scrolling does', async ({ page }) => {
    await page.addInitScript(() => {
      const ask = window.requestAnimationFrame.bind(window);
      Object.assign(window, { asked: 0 });
      window.requestAnimationFrame = (callback) => {
        (window as unknown as { asked: number }).asked++;
        return ask(callback);
      };
    });
    await open(page);
    await goTo(page, 0.4);
    const before = await page.evaluate(() => (window as unknown as { asked: number }).asked);
    const still = await look(page);
    await page.waitForTimeout(300);
    expect(await look(page)).toEqual(still);
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(before);
  });
});

test.describe('while the page is still loading', () => {
  // Playwright's phones have no wheel
  test.use({ isMobile: false });

  test("scrolling to the top right after landing gives the bar HENRY's colors", async ({ page }) => {
    // The font keeps the page loading
    let arrive = () => {};
    const isHere = new Promise<void>((done) => (arrive = done));
    await page.route('**/*.woff2', async (route) => {
      await isHere;
      await route.continue();
    });
    await page.goto('/creative/#login-system', { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => (await look(page)).bar.color).not.toBe(ink);
    // A real wheel, as a visitor would. For a few frames after it lands, WebKit takes back any scrolling by a script.
    await page.mouse.move(100, 300);
    await page.mouse.wheel(0, -5_000);
    await expect.poll(async () => (await look(page)).scrollY).toBe(0);
    await twoFrames(page);
    expect(await look(page)).toMatchObject({ scrollY: 0, current: 0, bar: { color: ink } });
    expect(await page.evaluate(() => document.readyState)).toBe('interactive');
    arrive();
  });
});

test.describe('the bar', () => {
  test('can be read over everything it passes', async ({ page }) => {
    await open(page);
    const hex = (color: string) => `#${color.match(/\d+/g)!.slice(0, 3).map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`;
    for (const { index, id } of await projectsOn(page)) {
      await goTo(page, index);
      const { bar, view, track, knob, ring } = await look(page);
      expect(contrast(hex(bar.color), hex(view.backgroundColor)), id).toBeGreaterThanOrEqual(4.5);
      const [dot, around, edge] = [knob.backgroundColor, track.backgroundColor, ring].map(hex) as [string, string, string];
      // The dot stands out by itself, or its ring stands out from both
      expect(Math.max(contrast(dot, around), Math.min(contrast(edge, around), contrast(edge, dot))), id).toBeGreaterThanOrEqual(3);
    }
    const expectUsual = async (where: string) => {
      const { bar, knob } = await look(page);
      expect(bar.color, where).toBe(ink);
      expect(knob.backgroundColor, where).toBe(raspberry);
    };
    await page.evaluate(() => scrollTo(0, 0));
    await twoFrames(page);
    await expectUsual('over HENRY');
    await page.evaluate(() => document.querySelector('#work')!.scrollIntoView({ behavior: 'instant' }));
    await twoFrames(page);
    await expectUsual('over the jobs');
    expect(contrast(hex(ink), hex(pistachio))).toBeGreaterThanOrEqual(4.5);
  });

  test('nothing runs through its words, from the top of the page to the bottom', async ({ page }) => {
    test.slow(); // hundreds of pictures
    await open(page);
    const { width } = page.viewportSize()!;
    // The projects end between two pixels, as they do with one more of them
    await page.addStyleTag({ content: '.stage { height: calc(var(--count) * 115lvh + .5px) !important; }' });
    await twoFrames(page);
    const { height, stops, last } = await bar(page).evaluate((el: HTMLElement) => {
      const middle = el.offsetHeight / 2;
      const words = middle + parseFloat(getComputedStyle(el).fontSize) / 2;
      const { top, bottom } = document.querySelector('.stage')!.getBoundingClientRect();
      // What's behind the bar is the question, so the bar itself is away
      el.style.visibility = 'hidden';
      return {
        height: Math.ceil(Math.max(words, el.querySelector('.track')!.getBoundingClientRect().bottom)),
        stops: { from: top + scrollY, to: bottom + scrollY - innerHeight },
        last: document.documentElement.scrollHeight - innerHeight,
      };
    });
    const problems: string[] = [];
    // While the projects take turns nothing scrolls, so there the steps can be longer
    for (let y = 0; y <= last; y += y > stops.from + 20 && y < stops.to - 80 ? 60 : 10) {
      await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
      await twoFrames(page);
      const scenes = await page.evaluate(() => {
        const colorOf = (el: Element) => getComputedStyle(el).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number);
        const usual = colorOf(document.body);
        return ['.hero', '.view', '.work', '.last'].map((selector) => {
          const scene = document.querySelector(selector)!;
          const { top, bottom } = scene.getBoundingClientRect();
          // Only the closing has two: the page's, and the circle's
          const colors = selector === '.view' ? [colorOf(scene)] : selector === '.last' ? [usual, colorOf(scene.firstElementChild!)] : [usual];
          return { top, bottom, colors };
        });
      });
      const picture = await page.screenshot({ clip: { x: 0, y: 0, width, height }, scale: 'css' });
      const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
      /** Whether a pixel is one of two colors, or a mix of them, as on the edge of the circle */
      const isMix = (at: number, [r1, g1, b1]: number[], [r2, g2, b2]: number[]) => {
        const [from, way] = [[r1!, g1!, b1!], [r2! - r1!, g2! - g1!, b2! - b1!]];
        const off = from.map((part, i) => data[at + i]! - part);
        const long = way.reduce((sum, part) => sum + part * part, 0);
        const share = long && Math.max(0, Math.min(1, off.reduce((sum, part, i) => sum + part * way[i]!, 0) / long));
        return off.every((part, i) => Math.abs(part - share * way[i]!) <= 6);
      };
      for (let row = 0; row < info.height; row++) {
        // On the edge between two scenes, a row of pixels can be a bit of both
        const colors = scenes.filter(({ top, bottom }) => top < row + 1.5 && bottom > row - 0.5).flatMap(({ colors }) => colors);
        const [one, other] = [colors[0]!, colors.at(-1)!];
        // WebKit leaves a gray pixel in the first corner of any page that scrolls
        for (let x = row ? 0 : 1; x < info.width; x++) {
          const at = (row * info.width + x) * info.channels;
          if (isMix(at, one, other)) continue;
          problems.push(`scrolled ${y}: rgb(${[...data.subarray(at, at + 3)]}) at ${x}, ${row}`);
          row = info.height;
          break;
        }
      }
    }
    expect(problems.slice(0, 12), `${problems.length} in all`).toEqual([]);
  });

  /** The top of the window looks the same with whatever covers the text under the bar, and without. Colors go from 0 to 255. */
  async function expectNotCovered(page: Page, when: string, tolerance = 3) {
    const { width, height } = page.viewportSize()!;
    // A project's picture that arrives between the two would count as a difference
    await page.evaluate(() => {
      const isOnScreen = (img: Element) => img.getBoundingClientRect().bottom > 0 && img.getBoundingClientRect().top < innerHeight;
      return Promise.all([...document.images].filter(isOnScreen).map((img) => img.decode()));
    });
    await twoFrames(page);
    const picture = async (): Promise<Uint8Array> => sharp(await page.screenshot({ clip: { x: 0, y: 0, width, height: Math.min(height, 160) }, scale: 'css' })).raw().toBuffer();
    const covered = await picture();
    const style = await page.addStyleTag({ content: '.cover { visibility: hidden !important; }' });
    const plain = await picture();
    await style.evaluate((el: Element) => el.remove());
    let most = 0;
    plain.forEach((part, at) => (most = Math.max(most, Math.abs(part - covered[at]!))));
    expect(most, when).toBeLessThanOrEqual(tolerance);
  }

  // The last three are about as small as a window can be and still hold a project
  for (const [width, height] of [...screens, [1366, 768], [1366, 519], [568, 321], [320, 480], [320, 320]] as const)
    test(`dims nothing at rest at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await expectNotCovered(page, 'the first screen');
      for (const { index, title } of await projectsOn(page)) {
        await goTo(page, index);
        await expectNotCovered(page, title);
      }
      for (const id of ['projects', 'work', 'contact']) {
        await open(page, `/creative/#${id}`);
        if (id === 'contact') await expect(page.locator('.words')).toHaveCSS('opacity', '1');
        await twoFrames(page);
        await expectNotCovered(page, `#${id}`);
      }
    });

  test("a letter held as high as it goes isn't cut", async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    const letter = page.locator('#henry b').nth(1);
    const { x, y, width, height } = (await letter.boundingBox())!;
    await page.mouse.move(x + width / 4, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 4, 5, { steps: 8 });
    await expect.poll(async () => (await letter.boundingBox())!.y).toBeLessThan(70);
    await page.waitForTimeout(300);
    await expectNotCovered(page, 'in the hand');

    // The stylesheet decides how far down that is
    await page.addStyleTag({ content: '.cover { --deep: 90px !important; }' });
    await page.evaluate(() => dispatchEvent(new Event('resize')));
    await expect.poll(async () => (await letter.boundingBox())!.y).toBeGreaterThan(90);
    await expectNotCovered(page, 'in the hand, under a deeper cover');
    await page.mouse.up();
  });

  /** How much of a scene's soft edge shows, from 0 to 1 */
  const soft = (page: Page, scene: string) => page.locator(`${scene} .cover`).evaluate((el) => Number(getComputedStyle(el, '::after').opacity));

  for (const reducedMotion of ['no-preference', 'reduce'] as const)
    test(`the text fades out under it as a scene moves up, with motion ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await open(page);
      const scrollTo = async (y: number) => {
        await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), y);
        await twoFrames(page);
      };
      const ends = await page.evaluate(() => ['.stage', '.work'].map((scene) => document.querySelector(scene)!.getBoundingClientRect().bottom + scrollY));
      const { height } = page.viewportSize()!;
      const starts = { '.hero': 0, '.view': ends[0]! - height, '.work': ends[0]! };
      for (const [scene, start] of Object.entries(starts)) {
        await scrollTo(start);
        expect(await soft(page, scene), scene).toBeLessThan(0.05);
        // Little by little, so it never jumps
        await scrollTo(start + 10);
        expect(await soft(page, scene), scene).toBeGreaterThan(0.2);
        expect(await soft(page, scene), scene).toBeLessThan(0.5);
        await scrollTo(start + 100);
        expect(await soft(page, scene), scene).toBe(1);
      }
      // It's in nobody's way
      expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, 20)!.closest('.cover'))).toBeNull();
    });

  test('has its soft edge for a whole round', async ({ page }) => {
    await page.clock.install();
    await open(page);
    expect(await soft(page, '.hero')).toBe(0);
    // At once, before any letter can reach it
    expect(await page.evaluate(() => {
      document.querySelector<HTMLElement>('[data-go]')!.click();
      return getComputedStyle(document.querySelector('.hero .cover')!, '::after').opacity;
    })).toBe('1');
    await page.clock.runFor(14_000);
    expect(await soft(page, '.hero')).toBe(1);
    await page.clock.runFor(7_000);
    await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'over');
    await expectNotCovered(page, 'the result');

    // It comes in without a jump, even here, where HENRY rests closest to the bar
    await page.setViewportSize({ width: 568, height: 321 });
    await open(page);
    await page.addStyleTag({ content: '.hero .cover::after { opacity: 1 !important; }' });
    await expectNotCovered(page, 'as a round starts', 40);
  });

  for (const [width, height] of [...screens, [1366, 519], [568, 321], [320, 480]] as const)
    test(`no target can lie under its soft edge at ${width} × ${height}`, async ({ page }) => {
      // As high as a target can be
      await page.addInitScript(() => (Math.random = () => 0));
      await page.setViewportSize({ width, height });
      for (const size of ['100%', '200%']) {
        await open(page);
        await page.addStyleTag({ content: `html { font-size: ${size}; }` });
        await page.evaluate(() => dispatchEvent(new Event('resize')));
        await twoFrames(page);
        await page.locator('[data-go]').click();
        if (size === '100%') await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'playing');
        const { target, cover, isCovered } = await page.evaluate(() => {
          const cover = document.querySelector('.hero .cover')!;
          const { top, height } = getComputedStyle(cover, '::after');
          return {
            // With its dark ring
            target: document.querySelector('[data-dot]')!.getBoundingClientRect().top - 2,
            cover: parseFloat(top) + parseFloat(height),
            isCovered: getComputedStyle(cover).visibility === 'visible' && document.querySelector<HTMLElement>('#henry')!.dataset.phase === 'playing',
          };
        });
        if (size === '100%') expect(isCovered).toBe(true);
        if (isCovered) expect(target, `text at ${size}`).toBeGreaterThanOrEqual(cover);
      }
    });

  for (const [width, height] of [[320, 320], [320, 480], [360, 400], [683, 325], [1366, 650]] as const)
    test(`the focus never lands under it at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      const seen = new Set<string>();
      const problems: string[] = [];
      await page.locator('.last a').last().focus();
      for (const key of ['Shift+Tab', 'Tab'])
        for (let presses = 0; presses < 20; presses++) {
          await page.keyboard.press(key);
          await twoFrames(page);
          const { name, ring, cover, below } = await page.evaluate(() => {
            const focused = document.activeElement as HTMLElement;
            const { outlineOffset, outlineWidth } = getComputedStyle(focused);
            const { top, height } = getComputedStyle(document.querySelector('.hero .cover')!, '::after');
            return {
              name: focused.closest('main') ? (focused.ariaLabel ?? focused.textContent!.trim()) : '',
              ring: focused.getBoundingClientRect().top - parseFloat(outlineOffset) - parseFloat(outlineWidth),
              cover: parseFloat(top) + parseFloat(height),
              below: focused.getBoundingClientRect().bottom - innerHeight,
            };
          });
          if (!name) continue;
          seen.add(name);
          if (below > 1) problems.push(`${key} to ${name}: ${below}px of it are below the window`);
          if (ring < cover) problems.push(`${key} to ${name}: its ring starts at ${ring}, and the cover ends at ${cover}`);
        }
      expect(problems).toEqual([]);
      expect([...seen]).toEqual(expect.arrayContaining(['Start the 15-second aim round', 'Play, 15 seconds']));
    });

  test("there's no cover where the bar isn't fixed", async ({ page, browser }) => {
    await open(page);
    const covers = page.locator('.cover');
    expect(await covers.count()).toBe(4);
    for (const cover of await covers.all()) await expect(cover).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    for (const cover of await covers.all()) await expect(cover).toBeHidden();
    await page.emulateMedia({ media: null });
    await page.setViewportSize({ width: 568, height: 232 });
    for (const cover of await covers.all()) await expect(cover).toBeHidden();
    const context = await browser.newContext({ javaScriptEnabled: false });
    const plain = await context.newPage();
    await plain.goto('/creative/');
    for (const cover of await plain.locator('.cover').all()) await expect(cover).toBeHidden();
    await context.close();
  });

  test('changes with what is behind its words, not before', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    const middle = await bar(page).evaluate((el: HTMLElement) => el.offsetHeight / 2);
    const colorAt = async (edge: 'top' | 'bottom', y: number) => {
      await page.evaluate(([edge, y]) => scrollBy({ top: document.querySelector('.stage')!.getBoundingClientRect()[edge as 'top'] - (y as number), behavior: 'instant' }), [edge, y] as const);
      await twoFrames(page);
      return (await look(page)).bar.color;
    };
    expect(await colorAt('top', middle + 3)).toBe(ink);
    expect(await colorAt('top', middle - 3)).toBe(projects[0]!.ink);
    expect(await colorAt('bottom', middle + 3)).toBe(projects.at(-1)!.ink);
    expect(await colorAt('bottom', middle - 3)).toBe(ink);
  });

  test('keeps its size and place whatever it wears', async ({ page }) => {
    await open(page);
    const pieces = '.bar, .bar nav a, .switch, .track, .knob';
    const before = await boxes(page, pieces);
    for (const { index } of await projectsOn(page)) {
      await goTo(page, index);
      expect(await boxes(page, pieces)).toEqual(before);
    }
  });

  for (const reducedMotion of ['no-preference', 'reduce'] as const)
    test(`the switch's dot stands out on the last screen, with motion ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await open(page);
      const height = page.viewportSize()!.height;
      const top = await page.locator('#contact').evaluate((section) => section.getBoundingClientRect().top + scrollY);
      const seen = new Set<string>();
      for (let part = -0.3; part <= 1; part += 0.05) {
        await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), top + part * height);
        await twoFrames(page);
        const { knob, isOnDot } = await page.evaluate(() => {
          const knob = document.querySelector('.knob')!;
          const { left, top, width, height } = knob.getBoundingClientRect();
          const under = document.elementsFromPoint(left + width / 2, top + height / 2);
          return { knob: getComputedStyle(knob).backgroundColor, isOnDot: under.some((el) => el.matches('.last > div')) };
        });
        expect(knob, `${part.toFixed(2)} screens in`).toBe(isOnDot ? pistachio : raspberry);
        seen.add(knob);
      }
      expect(seen.size).toBe(2);
      expect((await look(page)).bar.color).toBe(ink);
    });

  test('Play from the projects scene brings back its own colors, on the same frame as the name', async ({ page }) => {
    await open(page);
    await goTo(page, 0);
    await page.evaluate(() => scrollBy(0, -200));
    await twoFrames(page);
    await watch(page);
    await page.locator('[data-go]').click();
    await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'playing');
    await twoFrames(page);
    expect((await stopWatching(page)).problems).toEqual([]);
    expect(await look(page)).toMatchObject({ scrollY: 0, current: 0, bar: { color: ink } });

    // From farther down, the button can only be pressed by a script or a screen reader
    await open(page);
    await goTo(page, 1);
    await watch(page);
    await page.locator('[data-go]').evaluate((button: HTMLElement) => button.click());
    await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'playing');
    await twoFrames(page);
    expect((await stopWatching(page)).problems).toEqual([]);
    expect(await look(page)).toMatchObject({ scrollY: 0, current: 0, bar: { color: ink } });
  });
});

test.describe('when the window changes', () => {
  test('resizing mid-turn is safe', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    const usual = page.viewportSize()!;
    // Just past edge-on: at exactly 1.5, rounding to a whole pixel would choose the project
    await goTo(page, 1.52);
    const { current } = await look(page);
    expect(current).toBe(2);
    for (const size of [{ width: 740, height: 360 }, usual]) {
      await page.setViewportSize(size);
      await twoFrames(page);
      const now = await look(page);
      expect(now.current).toBe(current);
      expect(now.articles).toEqual([projects[current]!.id]);
      expect(now.place).toBeCloseTo(1.52, 1);
      expect(now.bar.color).toBe(projects[current]!.ink);
      await expectClear(page, `${size.width} wide, edge-on`, '.stage h2 span, .cap p, .cap .pill');
    }
    await goTo(page, current);
    await expectClear(page, 'at rest again');
  });

  test('the visitor stays with their project', async ({ page }) => {
    test.slow(); // over fifty changes of size
    await open(page);
    const projects = await projectsOn(page);
    const { width, height } = page.viewportSize()!;
    for (const project of projects) {
      await page.setViewportSize({ width, height });
      await goTo(page, project.index);
      // Turned sideways and back, made smaller and larger, and small enough to come apart
      for (const [w, h] of [[height, width], [width, height], [740, 360], [1920, 1080], [320, 568], [1366, 768], [568, 232], [1024, 640], [273, 130], [360, 740], [341, 162], [320, 256], [width, height]] as const) {
        await page.setViewportSize({ width: w, height: h });
        await twoFrames(page);
        const when = `${project.id} at ${w} × ${h}`;
        if (await view(page).evaluate((el) => getComputedStyle(el).position === 'sticky')) {
          await expectShows(page, project, when);
          expect((await look(page)).place, when).toBeCloseTo(project.index, 1);
        } else {
          // From one small window to another, the browser keeps the place by itself, give or take a line
          const { y, height: long } = (await article(page, project.id).boundingBox())!;
          expect(y, when).toBeLessThan(h / 2);
          expect(y + long, when).toBeGreaterThan(h / 2);
          expect((await look(page)).bar.color, when).toBe(ink);
        }
      }
    }
  });

  test('coming from a small window, it opens on the project being read', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    for (const project of projects) {
      await page.setViewportSize({ width: 568, height: 232 });
      await twoFrames(page);
      await article(page, project.id).getByRole('link').evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await twoFrames(page);
      await page.setViewportSize({ width: 1024, height: 640 });
      await twoFrames(page);
      await expectShows(page, project);
      expect((await look(page)).transform).toBe('none');
    }
  });

  /** Every kind of place there is, with `count` projects */
  const spotsWith = (count: number) => ({
    'the top': 0,
    'a little scrolled': 0.1,
    'still arriving at the projects': 0.62,
    'at a project': 2,
    'mid-turn': 2.4,
    'already leaving the projects': count + 0.38,
    'at the jobs': count + 1,
    'halfway through the jobs': count + 1.5,
    'the circle half grown': count + 2.5,
    'at the closing': count + 3,
  });
  const print = async (page: Page) => {
    await page.emulateMedia({ media: 'print' });
    await twoFrames(page);
    await page.emulateMedia({ media: 'screen' });
    await twoFrames(page);
  };
  const resize = async (page: Page, [width, height]: readonly [number, number]) => {
    await page.setViewportSize({ width, height });
    await twoFrames(page);
  };
  const changes: { name: string; from?: [number, number]; to?: [number, number] }[] = [
    { name: 'printing' },
    { name: 'a window 40px shorter', from: [1366, 650], to: [1366, 610] },
    { name: 'a maximized window', from: [1366, 768], to: [1920, 1080] },
    { name: 'half the screen', from: [1366, 768], to: [700, 600] },
    { name: 'a phone turned sideways', from: [360, 740], to: [740, 360] },
    { name: 'a window too small to pin', from: [1366, 650], to: [568, 232] },
  ];
  for (const { name, from, to } of changes)
    test(`${name} leaves the visitor where they are, all over the page`, async ({ page }) => {
      test.slow(); // the whole page, ten times
      if (from) await page.setViewportSize({ width: from[0], height: from[1] });
      await open(page);
      const count = (await projectsOn(page)).length;
      for (const [spot, place] of Object.entries(spotsWith(count))) {
        const { parts } = await whereabouts(page);
        const [part, next] = [parts[Math.floor(place)]!, parts[Math.ceil(place)]!];
        await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), part + (place % 1) * (next - part));
        await twoFrames(page);
        const before = await whereabouts(page);
        expect(before.place, spot).toBeCloseTo(place, 2);
        if (!to) await print(page);
        else {
          await resize(page, to);
          const isPinned = await view(page).evaluate((el) => getComputedStyle(el).position === 'sticky');
          // With the projects one below the other nothing turns, so there it's the nearest project. The circle doesn't grow either.
          const isAmongProjects = place >= 1 && place < count + 1;
          const expected = isPinned ? place : isAmongProjects ? Math.round(place) : place > count + 2 ? count + 3 : place;
          expect(Math.abs((await whereabouts(page)).place - expected), `${spot}, after`).toBeLessThan(0.01);
          await resize(page, from!);
        }
        expect(Math.abs((await whereabouts(page)).scrollY - before.scrollY), `${spot}, back again`).toBeLessThanOrEqual(1);
      }
    });

  test('someone who came by a link stays there too', async ({ page }) => {
    const usual = page.viewportSize()!;
    await open(page);
    for (const id of [...(await projectsOn(page)).map(({ id }) => id), 'work', 'contact']) {
      await open(page, `/creative/#${id}`);
      await twoFrames(page);
      const { place, scrollY } = await whereabouts(page);
      expect(scrollY, id).toBeGreaterThan(0);
      await resize(page, [1024, 768]);
      expect(Math.abs((await whereabouts(page)).place - place), id).toBeLessThan(0.01);
      await resize(page, [usual.width, usual.height]);
      expect(Math.abs((await whereabouts(page)).scrollY - scrollY), id).toBeLessThanOrEqual(1);
    }
  });

  test("dragging the window's edge doesn't add up to a jump", async ({ page }) => {
    await open(page);
    const { width, height } = page.viewportSize()!;
    await goTo(page, 1.3);
    const before = (await look(page)).scrollY;
    for (let step = 0; step <= 40; step++) await page.setViewportSize({ width: width + 3 * (step % 20), height: height - 3 * (step % 20) });
    await resize(page, [width, height]);
    expect(Math.abs((await look(page)).scrollY - before)).toBeLessThanOrEqual(1);
  });

  test('in a small window it leaves everything alone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await open(page);
    const before = await look(page);
    const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let part = 0; part <= 1; part += 0.1) {
      await page.evaluate((y) => scrollTo(0, y), part * end);
      await twoFrames(page);
      const { current, bar, transform, knob } = await look(page);
      expect({ current, bar, transform, knob }).toEqual({ current: before.current, bar: { ...before.bar, color: ink }, transform: before.transform, knob: { ...before.knob, backgroundColor: raspberry } });
    }
  });

  /**
   * The page as a phone has it, whose toolbar takes this many pixels when it shows. By definition svh is measured with the
   * toolbar and lvh without, and neither changes while it slides. Only dvh and the window's height do, and those are real here.
   */
  async function openOnPhone(page: Page, { width, small, large }: { width: number; small: number; large: number }, path = '/creative/') {
    await page.route('**/creative/', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/(\d*\.?\d+)(svh|lvh|vh)\b/g, (_, share, unit) => `${(Number(share) / 100) * (unit === 'svh' ? small : large)}px`);
      expect(body).not.toMatch(/\d(s|l)?vh\b/);
      await route.fulfill({ response, body });
    });
    await page.setViewportSize({ width, height: small });
    await open(page, path);
    return async (isShown: boolean) => {
      await page.setViewportSize({ width, height: isShown ? small : large });
      await twoFrames(page);
    };
  }

  for (const phone of [{ width: 360, small: 684, large: 740 }, { width: 390, small: 664, large: 778 }, { width: 740, small: 304, large: 360 }, { width: 844, small: 340, large: 390 }, { width: 800, small: 280, large: 336 }, { width: 640, small: 290, large: 346 }]) {
    test(`a phone's toolbar neither moves the page nor changes the layout, at ${phone.width} × ${phone.large}`, async ({ page }) => {
      const showToolbar = await openOnPhone(page, phone);
      // The toolbar slides because a finger is scrolling, so nothing else may scroll then
      await page.evaluate(() => {
        const scrolls: string[] = [];
        Object.assign(window, { scrolls });
        for (const name of ['scrollTo', 'scrollBy'] as const) {
          const scroll = window[name].bind(window) as (to: ScrollToOptions) => void;
          Object.assign(window, { [name]: (to: ScrollToOptions & { byTest?: true }) => {
            if (!to.byTest) scrolls.push(`${name} ${JSON.stringify(to)} at ${scrollY}`);
            scroll(to);
          } });
        }
      });
      const count = (await projectsOn(page)).length;
      const measure = () =>
        page.evaluate(() => {
          const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
          return { position: getComputedStyle(document.querySelector('.view')!).position, scrollY, stage: top('.stage'), work: top('#work'), last: top('#contact') };
        });
      const top = await page.evaluate(() => document.querySelector('.stage')!.getBoundingClientRect().top + scrollY);
      const length = (await page.locator('.stage').boundingBox())!.height;
      // Closer to its end, WebKit cuts the scroll short, because its window grows a moment before the page does
      const last = (await whereabouts(page)).parts.at(-1)! - (phone.large - phone.small);
      for (const part of [0, 0.02, 0.2, 0.35, 0.5, 0.62, 0.8, 1.02, 1.2, 1.4]) {
        await showToolbar(true);
        await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant', byTest: true } as ScrollToOptions), Math.min(last, top + part * length));
        await twoFrames(page);
        const before = [await measure(), await look(page)] as const;
        for (const isShown of [false, true, false]) {
          await showToolbar(isShown);
          const when = `${part} of the way, toolbar ${isShown ? 'back' : 'gone'}`;
          const [now, seen] = [await measure(), await look(page)];
          expect(now.position, when).toBe(before[0].position);
          for (const key of ['scrollY', 'stage', 'work', 'last'] as const) expect(Math.abs(now[key] - before[0][key]), `${key}, ${when}`).toBeLessThan(1);
          expect(seen.current, when).toBe(before[1].current);
          expect(seen.transform, when).toBe(before[1].transform);
          expect(seen.bar.color, when).toBe(before[1].bar.color);
        }
      }
      expect(await page.evaluate(() => (window as unknown as { scrolls: string[] }).scrolls)).toEqual([]);
      expect(count).toBeGreaterThan(1);
    });
  }

  test('with a toolbar, every project still rests clear of everything', async ({ page }) => {
    const showToolbar = await openOnPhone(page, { width: 390, small: 664, large: 778 });
    for (const isShown of [true, false]) {
      await showToolbar(isShown);
      for (const project of await projectsOn(page)) {
        await goTo(page, project.index);
        await expectShows(page, project);
        await expectClear(page, `${project.title}, toolbar ${isShown ? 'shown' : 'hidden'}`);
        expect((await look(page)).transform).toBe('none');
      }
    }
  });
});

test.describe("a late font doesn't break the fit", () => {
  for (const [width, height] of screens)
    test(`at ${width} × ${height}`, async ({ page }) => {
      let arrive = () => {};
      const isHere = new Promise<void>((done) => (arrive = done));
      await page.route('**/*.woff2', async (route) => {
        await isHere;
        await route.continue();
      });
      await page.setViewportSize({ width, height });
      await page.goto('/creative/', { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('.pips [aria-current]'));
      const check = async (when: string) => {
        for (const { index, title } of await projectsOn(page)) {
          await goTo(page, index);
          await expectClear(page, `${title}, ${when}`);
        }
        await expectNamesFit(page, height);
      };
      expect(await page.evaluate(() => document.fonts.status)).toBe('loading');
      await check('before it arrives');
      await goTo(page, 1);
      await page.waitForTimeout(1_000);
      arrive();
      await page.evaluate(() => document.fonts.ready);
      await twoFrames(page);
      expect((await look(page)).current).toBe(1);
      expect((await look(page)).place).toBeCloseTo(1, 1);
      await check('after it arrives');
      // Back to the stylesheet's own fit
      for (const span of await page.locator('.stage h2 span').all()) expect(await span.evaluate((el: HTMLElement) => el.style.fontSize)).toBe('');
    });

  for (const [width, height] of [[1366, 650], [360, 740], [768, 1024], [1920, 1080]] as const)
    test(`and no name is cut or short while it arrives at ${width} × ${height}`, async ({ page }) => {
      let arrive = () => {};
      const isHere = new Promise<void>((done) => (arrive = done));
      await page.route('**/*.woff2', async (route) => {
        await isHere;
        await route.continue();
      });
      await page.setViewportSize({ width, height });
      await page.goto('/creative/#login-system', { waitUntil: 'commit' });
      await page.waitForFunction(() => document.querySelector('.pips [aria-current]'));
      // Every size the names have from here on, both when a frame is about to be drawn and right after it
      await page.evaluate(() => {
        const seen = { looks: 0, wrong: [] as string[] };
        const look = () => {
          seen.looks++;
          for (const span of document.querySelectorAll<HTMLElement>('.stage h2 span')) {
            const line = span.parentElement!;
            const room = line.clientWidth - 2 * parseFloat(getComputedStyle(line).paddingLeft);
            const { width } = span.getBoundingClientRect();
            const isLargest = parseFloat(getComputedStyle(span).fontSize) > innerHeight * 0.3 - 1;
            if (width > room * 1.02 || (width < room * 0.98 && !isLargest)) seen.wrong.push(`${span.textContent}: ${width} of ${room}`);
          }
        };
        const watch = () => {
          look();
          setTimeout(look);
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
        Object.assign(window, { seen });
      });
      const seen = () => page.evaluate(() => (window as unknown as { seen: { looks: number; wrong: string[] } }).seen);
      await expect.poll(async () => (await seen()).looks).toBeGreaterThan(2);
      arrive();
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const { looks } = await seen();
      await expect.poll(async () => (await seen()).looks).toBeGreaterThan(looks + 4);
      expect((await seen()).wrong).toEqual([]);
      expect(await page.evaluate(() => [...document.fonts].some(({ status }) => status === 'loaded'))).toBe(true);
    });

  for (const [width, height] of [[341, 162], [274, 720]] as const)
    test(`a link still lands where it leads at ${width} × ${height}, where the projects come apart`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      for (const id of [...(await projectsOn(page)).map(({ id }) => id), 'work', 'contact']) {
        let arrive = () => {};
        const isHere = new Promise<void>((done) => (arrive = done));
        await page.route('**/*.woff2', async (route) => {
          await isHere;
          await route.continue();
        });
        await page.goto('about:blank');
        await page.goto(`/creative/#${id}`, { waitUntil: 'commit' });
        await page.waitForFunction(() => document.querySelector('.pips [aria-current]') && scrollY > 0);
        await twoFrames(page);
        arrive();
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await page.waitForLoadState();
        await twoFrames(page);
        expect(Math.abs(await page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top)), id).toBeLessThan(2);
        await page.unroute('**/*.woff2');
      }
    });

  test('and a name never jumps when the script starts', async ({ page, context }) => {
    const still = await context.newPage();
    await still.route('**/creative/', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll('<script type="module"', '<script type="text/plain"') });
    });
    for (const [width, height] of [...screens, [1366, 768], [768, 1024], [390, 844], [2560, 1300], [320, 454]] as const) {
      const [now, before] = await Promise.all([page, still].map(async (each) => {
        await each.setViewportSize({ width, height });
        await open(each);
        return boxes(each, '.stage article:first-of-type h2 span, .slab, .stage article:first-of-type .cap p, .stage article:first-of-type .cap .pill');
      }));
      expect(now!.length).toBe(before!.length);
      now!.forEach((box, index) => {
        for (const side of ['left', 'right', 'top', 'bottom'] as const)
          expect(Math.abs(box[side] - before![index]![side]), `${box.name} at ${width} × ${height}`).toBeLessThan(0.5);
      });
    }
  });
});

test.describe('reduced motion swaps without turning', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('all the way through', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    for (let place = 0; place <= projects.length - 1; place += 0.1) {
      await goTo(page, place);
      const now = await look(page);
      expect(now.transform, `at ${place.toFixed(1)}`).toBe('none');
      if (Math.abs((place % 1) - 0.5) > 0.01) await expectShows(page, projects[Math.round(place)]!, `at ${place.toFixed(1)}`);
    }
    await expect(page.locator('.slab')).toHaveAttribute('class', 'slab');
  });

  test('a side dot goes there at once', async ({ page }) => {
    await open(page);
    const projects = await projectsOn(page);
    await goTo(page, 0);
    await dots(page).nth(2).click();
    await twoFrames(page);
    await expectShows(page, projects[2]!);
    expect((await look(page)).place).toBeCloseTo(2, 2);
  });
});

test('reduced motion switched on mid-turn lays the slab flat', async ({ page }) => {
  await open(page);
  await goTo(page, 0.4);
  expect((await look(page)).transform).not.toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await look(page)).transform).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await look(page)).transform).not.toBe('none');
});

test('printed from the middle of the projects, the bar can be read', async ({ page, browserName }) => {
  await open(page);
  const projects = await projectsOn(page);
  await goTo(page, 1);
  await page.emulateMedia({ media: 'print' });
  await expect(bar(page)).toHaveCSS('color', ink);
  expect((await look(page)).articles).toEqual(projects.map(({ id }) => id));
  // Firefox prints a copy of the page. Here it has to squeeze the real one, which moves it.
  if (browserName === 'firefox') return;
  await page.emulateMedia({ media: 'screen' });
  await twoFrames(page);
  await expectShows(page, projects[1]!);
});

test('nothing for axe to find, at any project', async ({ page }) => {
  await open(page);
  for (const { index, id } of await projectsOn(page)) {
    await goTo(page, index);
    // Axe compares the bar with the page and not with the project that's pinned under it. The test of the bar has the real pair.
    const { violations } = await new AxeBuilder({ page }).include('.stage').analyze();
    expect(violations.map((violation) => violation.id), id).toEqual([]);
  }
});
