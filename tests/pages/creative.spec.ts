import { expect, test, type Page } from '@playwright/test';
import { site } from '../../src/data/site';
import type { Diagram } from '../../src/lib/schema';

const projects = [
  { id: 'precision-arena', title: 'PrecisionArena', line: 'Aim trainer. The server decides every ranked shot. With Kevin Huang.', ground: '#F6CBD4', ink: '#4A0F24' },
  { id: 'login-system', title: 'Login System', line: 'Keeps users and admins apart, down to the database.', ground: '#16284C', ink: '#EFE8DA' },
  { id: 'wintrade', title: 'WinTrade', line: 'Replays a trading day without peeking at what comes next.', ground: '#F3DC7B', ink: '#0F3F3A' },
  { id: 'quercus-tracker', title: 'Quercus Course Tracker', line: 'Every deadline on one calendar. I built the tasks and animations, in a team of five.', ground: '#BFDDF5', ink: '#0D1628' },
];
const jobs = [
  { place: 'E.J. Pratt Library', role: 'Technical Support & Development Student Assistant', line: 'Help desk and web pages.', dates: 'Sep 2026 – now' },
  { place: 'Web Dev Club', role: 'Developer', line: 'A weekly planner for a non-profit.', dates: 'Sep 2026 – now' },
  { place: 'School Basketball', role: 'Director of Development and Lead Developer', line: 'Live brackets and video, 150+ viewers.', dates: 'Sep 2023 – May 2025' },
  { place: 'Mee Rae Learning', role: 'Office Secretary', line: 'Contact for 300+ parents.', dates: 'Jul 2023 – Aug 2024' },
];
const screens = [
  { width: 1366, height: 768 },
  { width: 1366, height: 650 },
  { width: 1366, height: 540 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 640 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 740, height: 360 },
  { width: 360, height: 740 },
  { width: 320, height: 568 },
  { width: 320, height: 454 },
];
const closing = site.seeking;

const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`;
const article = (page: Page, id: string) => page.locator(`article[data-project="${id}"]`);
const drawing = (page: Page, id: string) => page.locator(`svg[data-inside-of="${id}"]`);
const contact = (page: Page) => page.locator('#contact');

async function open(page: Page, path = '/creative/') {
  // From the same page, a new address would only scroll it
  await page.goto('about:blank');
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('says everything', async ({ page }) => {
    await page.goto('/creative/');
    await expect(page.getByRole('heading', { level: 1, name: 'Henry' })).toBeVisible();
    await expect(page.locator('#henry b')).toHaveText(['H', 'E', 'N', 'R', 'Y']);
    for (const line of site.greeting.slice(1)) await expect(page.locator('#henry').getByText(line)).toBeVisible();

    await expect(page.locator('article h2')).toHaveText(projects.map(({ title }) => title));
    for (const { id, title, line } of projects) {
      await expect(article(page, id).getByText(line)).toBeVisible();
      const link = article(page, id).getByRole('link', { name: `Open ${title}` });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `/projects/${id}/`);
    }

    const rows = page.locator('#work .row');
    await expect(rows).toHaveCount(jobs.length);
    for (const [index, { place, role, line, dates }] of jobs.entries()) {
      await expect(rows.nth(index).getByRole('heading', { name: place })).toBeVisible();
      for (const words of [role, line, dates]) await expect(rows.nth(index).getByText(words)).toBeVisible();
    }

    await expect(contact(page).getByText(closing)).toBeVisible();
    const links = { Resume: '/resume.pdf', Email: `mailto:${site.email}`, GitHub: site.github };
    for (const [name, href] of Object.entries(links))
      await expect(contact(page).getByRole('link', { name })).toHaveAttribute('href', href);
  });

  test('shows nothing that needs a script', async ({ page }) => {
    await page.goto('/creative/');
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.locator('[data-hint], .slab, .pips, canvas').filter({ visible: true })).toHaveCount(0);
  });

  test('a still dot follows the name', async ({ page }) => {
    for (const size of screens) {
      await page.setViewportSize(size);
      await page.goto('/creative/');
      const dot = page.locator('#henry i.dot');
      await expect(dot).toBeVisible();
      await expect(dot).toHaveCSS('background-color', rgb('#E9145E'));
      const [last, stop] = [(await page.locator('#henry b').last().boundingBox())!, (await dot.boundingBox())!];
      expect(stop.width).toBeCloseTo(stop.height, 0);
      expect(Math.abs(stop.x - (last.x + last.width)), `gap at ${size.width} wide`).toBeLessThan(12);
      expect(stop.x + stop.width).toBeLessThanOrEqual(size.width);
    }
  });

  test('each project has its picture and its own colors', async ({ page }) => {
    await page.goto('/creative/');
    for (const { id, ground, ink } of projects) {
      await expect(article(page, id)).toHaveCSS('background-color', rgb(ground));
      await expect(article(page, id)).toHaveCSS('color', rgb(ink));
      const picture = article(page, id).locator('img');
      await picture.scrollIntoViewIfNeeded();
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(300);
    }
  });

  test('a link lands on its project', async ({ page }) => {
    for (const { id, title } of projects) {
      await page.goto(`/creative/#${id}`);
      const top = (await article(page, id).boundingBox())!.y;
      expect(Math.abs(top), title).toBeLessThan(2);
    }
  });

  for (const { width, height } of screens) {
    test(`nothing overlaps or spills at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/creative/');
      await expectApart(page, '#henry b, #henry i.dot, [data-line]');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      for (const { id } of projects) await expectApart(page, `[data-project="${id}"] :is(h2 span, img, .cap p, .cap a)`);
      for (const box of await boxes(page, 'h2, h3, p, article img, .pill')) {
        expect(box.left, box.name).toBeGreaterThanOrEqual(0);
        expect(box.right, box.name).toBeLessThanOrEqual(width);
      }
    });
  }
});

type Box = { name: string; left: number; right: number; top: number; bottom: number };

const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.locator(selector).evaluateAll((all) =>
    all.filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { name: el.textContent!.trim().slice(0, 24) || el.tagName, left, right, top, bottom };
    }),
  );

async function expectApart(page: Page, selector: string) {
  const all = await boxes(page, selector);
  expect(all.length).toBeGreaterThan(2);
  for (const [index, a] of all.entries())
    for (const b of all.slice(index + 1)) {
      // Letters stand edge to edge, and their boxes are rounded
      const apart = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      expect(apart, `${a.name} and ${b.name}`).toBe(true);
    }
}

test.describe('the first frame', () => {
  const cases = [
    { path: '/creative/', index: 0 },
    { path: '/creative/#projects', index: 0 },
    { path: '/creative/#nothing-here', index: 0 },
    ...projects.map(({ id }, index) => ({ path: `/creative/#${id}`, index })),
  ];
  for (const { path, index } of cases) {
    test(`is right for ${path}`, async ({ page }) => {
      await page.addInitScript(() => {
        requestAnimationFrame(function look() {
          const view = document.querySelector<HTMLElement>('.view');
          if (!view) return void requestAnimationFrame(look);
          Object.assign(window, { firstFrame: view.dataset.current });
        });
      });
      await page.goto(path);
      expect(await page.evaluate(() => (window as unknown as { firstFrame: string }).firstFrame)).toBe(`${index}`);

      const { id, title, ground, ink } = projects[index]!;
      await expect(page.locator('article:visible')).toHaveCount(1);
      await expect(article(page, id)).toBeVisible();
      await expect(page.locator('.slab img:visible')).toHaveCount(1);
      await expect(page.locator(`img[data-front="${id}"]`)).toBeVisible();
      for (const el of [article(page, id), page.locator('.view')]) {
        await expect(el).toHaveCSS('background-color', rgb(ground));
        await expect(el).toHaveCSS('color', rgb(ink));
      }
      if (path.endsWith(id)) await expect(page.getByRole('heading', { name: title })).toBeInViewport({ ratio: 1 });
    });
  }
});

test('with JavaScript, nothing meant for visitors without it shows', async ({ page }) => {
  await open(page);
  await expect(page.locator('noscript').filter({ visible: true })).toHaveCount(0);
  expect(await page.locator('main').innerText()).not.toMatch(/<\w/);
  await expect(page.getByRole('button', { name: 'Target' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play, 15 seconds' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Look inside PrecisionArena' })).toBeVisible();
});

test.describe('the stage', () => {
  test('stops are spread from its start to its end', async ({ page }) => {
    await open(page);
    const { stops, start, end } = await page.evaluate(() => {
      const stage = document.querySelector('.stage')!.getBoundingClientRect();
      return {
        stops: [...document.querySelectorAll('.stop')].map((stop) => stop.getBoundingClientRect().top - stage.top),
        start: 0,
        end: stage.height - innerHeight,
      };
    });
    expect(stops).toHaveLength(projects.length);
    stops.forEach((top, index) => expect(top).toBeCloseTo(start + ((end - start) * index) / (stops.length - 1), 0));
  });

  for (const { width, height } of screens) {
    test(`name, picture and words fit at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const { id, title } of projects) {
        await open(page, `/creative/#${id}`);
        await expect(article(page, id)).toBeVisible();
        await expectApart(page, '.bar nav, article h2 span, .slab, .cap p, .cap .pill, .pips');
        const inView = await boxes(page, 'article h2 span, .slab, .cap p, .cap .pill');
        expect(inView).toHaveLength(5);
        for (const box of inView) {
          expect(box.left, `${title}: ${box.name}`).toBeGreaterThanOrEqual(0);
          expect(box.right, `${title}: ${box.name}`).toBeLessThanOrEqual(width);
          expect(box.top, `${title}: ${box.name}`).toBeGreaterThanOrEqual(0);
          expect(box.bottom, `${title}: ${box.name}`).toBeLessThanOrEqual(height);
        }
        expect((await boxes(page, '.slab'))[0]!.right - (await boxes(page, '.slab'))[0]!.left).toBeGreaterThan(150);

        const { name, room, size } = await page.locator(`[data-project="${id}"] h2 span`).evaluate((span) => {
          const { paddingLeft, paddingRight, width } = getComputedStyle(span.parentElement!);
          return {
            name: span.getBoundingClientRect().width,
            room: parseFloat(width) - parseFloat(paddingLeft) - parseFloat(paddingRight),
            size: parseFloat(getComputedStyle(span).fontSize),
          };
        });
        expect(name, title).toBeLessThanOrEqual(room * 1.005);
        if (size < height * 0.299) expect(name, title).toBeGreaterThan(room * 0.97);
      }
    });
  }

  test('the words and the dot after HENRY fit', async ({ page }) => {
    for (const { width, height } of screens) {
      await page.setViewportSize({ width, height });
      await open(page);
      await expectApart(page, '.bar nav, .switch, #henry b, [data-dot], [data-line], [data-hint], [data-go]');
      for (const box of await boxes(page, '#henry b, [data-dot], [data-line], [data-hint], [data-go]')) {
        expect(box.left, `${box.name} at ${width}`).toBeGreaterThanOrEqual(0);
        expect(box.right, `${box.name} at ${width}`).toBeLessThanOrEqual(width);
        expect(box.bottom, `${box.name} at ${width}`).toBeLessThanOrEqual(height);
      }
      const dot = (await boxes(page, '[data-dot]'))[0]!;
      expect(dot.right - dot.left).toBeGreaterThanOrEqual(52);
      expect(width - dot.right).toBeLessThan(48);
    }
  });

  test('Tab never reaches a project that is out of sight', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    const reached: string[] = [];
    const focused = page.locator(':focus');
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('Tab');
      await expect(focused).toBeVisible();
      reached.push(await focused.evaluate((el) => el.ariaLabel ?? el.textContent!.trim()));
      if (reached.at(-1) === 'GitHub') break;
    }
    expect(reached).toEqual([
      'Projects', 'Experience', 'Resume', 'Creative, on. Go to the formal side', 'Target', 'Play, 15 seconds',
      'Look inside PrecisionArena', 'Open PrecisionArena', ...projects.map(({ title }) => title), 'Resume', 'Email', 'GitHub',
    ]);
  });
});

test.describe('look inside', () => {
  /** The words the drawing shows at this size, whether or not it's open */
  const wordsIn = (page: Page, id: string) =>
    drawing(page, id).locator('text').evaluateAll((all) =>
      all.filter((text) => getComputedStyle(text.closest('g')!).display !== 'none').map((text) => text.textContent!.trim()),
    );

  test("each project shows how it's built", async ({ page, isMobile }) => {
    for (const { id } of projects) {
      await page.goto(`/projects/${id}/`);
      const diagram: Diagram = JSON.parse((await page.locator('script[data-diagram-data]').textContent())!);
      const parts = diagram.layers.flatMap((layer) => layer.parts);
      const onPath = diagram.steps.map((step) => parts.find((part) => part.id === step.part)!.label);
      await page.goto('/creative/');
      const numbers = diagram.steps.map((_, index) => `${index + 1}`);
      const labels = isMobile ? onPath : parts.map((part) => part.label);
      expect((await wordsIn(page, id)).sort(), id).toEqual([diagram.example, ...labels, ...numbers].sort());
    }
  });

  for (const { width, height } of screens) {
    test(`every word in the drawing fits and can be read at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const { id } of projects) {
        await open(page, `/creative/#${id}`);
        await page.locator('.slab').evaluate((slab: HTMLElement) => (slab.dataset.inside = 'open'));
        await expect(drawing(page, id)).toBeVisible();
        await expect(page.locator('.slab img:visible')).toHaveCount(0);
        const problems = await drawing(page, id).evaluate((svg) => {
          const shown = [...svg.querySelectorAll('g')].find((g) => getComputedStyle(g).display !== 'none')!;
          const edge = svg.getBoundingClientRect();
          const parts = [...shown.querySelectorAll('rect')].map((rect) => rect.getBoundingClientRect());
          const numbers = [...shown.querySelectorAll('circle')].map((circle) => circle.getBoundingClientRect());
          const path = shown.querySelector('path')!;
          const matrix = path.getScreenCTM()!;
          const length = path.getTotalLength();
          const points = Array.from({ length: 800 }, (_, index) => path.getPointAtLength((length * index) / 799).matrixTransform(matrix));
          const found: string[] = [];
          const scale = edge.width / 1600;
          for (const text of shown.querySelectorAll('text')) {
            const box = text.getBoundingClientRect();
            const words = text.textContent!.trim();
            const isInside = (outer: DOMRect) =>
              box.left > outer.left && box.right < outer.right && box.top > outer.top - 2 && box.bottom < outer.bottom + 2;
            if (!isInside(edge)) found.push(`${words} is cut`);
            if (/^\d+$/.test(words)) {
              if (!numbers.some(isInside)) found.push(`${words} is off its dot`);
              continue;
            }
            const size = Number(text.getAttribute('font-size')) * scale;
            if (size < 9.5) found.push(`${words} is only ${size.toFixed(1)}px`);
            if (parts.length && !text.matches('.example') && !parts.some(isInside)) found.push(`${words} leaves its box`);
            if (points.some(({ x, y }) => x > box.left && x < box.right && y > box.top && y < box.bottom)) found.push(`${words} is crossed`);
            if (numbers.some((dot) => dot.right > box.left && dot.left < box.right && dot.bottom > box.top && dot.top < box.bottom))
              found.push(`${words} touches a number`);
          }
          return found;
        });
        expect(problems, id).toEqual([]);
      }
    });
  }
});

test.describe('the last screen', () => {
  /** What the closing looks like now, and how much farther the circle reaches than the words do. Runs in the page. */
  const look = (page: Page) =>
    contact(page).evaluate((section) => {
      const panel = section.firstElementChild!;
      const { clipPath } = getComputedStyle(panel);
      const radius = clipPath === 'none' ? Infinity : Number(clipPath.match(/^circle\(([\d.]+)px/)![1]);
      const { left, width, top, height } = panel.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      const boxes = [...section.querySelectorAll('h2, a')].map((el) => el.getBoundingClientRect());
      const reach = Math.max(...boxes.map((box) => Math.hypot(Math.max(x - box.left, box.right - x), Math.max(y - box.top, box.bottom - y))));
      let opacity = 1;
      for (let el = section.querySelector('h2') as Element | null; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
      return { radius, opacity, spare: radius - reach, inView: boxes.every((box) => box.top >= 0 && box.bottom <= innerHeight) };
    });
  const settle = (page: Page) => page.waitForTimeout(350);
  const scrollToEnd = (page: Page) => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  /** The words are either all there, on raspberry, or not there at all */
  const expectReadable = async (page: Page, when: string) => {
    const { opacity, spare } = await look(page);
    expect([0, 1], when).toContain(opacity);
    if (opacity === 1) expect(spare, when).toBeGreaterThan(0);
    else expect(spare, when).toBeLessThan(40);
  };
  const expectWhole = async (page: Page) => {
    await expect.poll(async () => (await look(page)).opacity).toBe(1);
    const { spare, inView } = await look(page);
    expect(spare).toBeGreaterThan(0);
    expect(inView).toBe(true);
  };

  test('reads', async ({ page }) => {
    await open(page);
    await scrollToEnd(page);
    await expectWhole(page);
    await expect(contact(page).getByText(closing)).toBeInViewport({ ratio: 1 });
    const bar = page.getByRole('banner').getByRole('link', { name: 'Projects' });
    await expect(bar).toBeInViewport({ ratio: 1 });
    const { size, weight } = await bar.evaluate((link) => {
      const { fontSize, fontWeight } = getComputedStyle(link);
      return { size: parseFloat(fontSize), weight: Number(fontWeight) };
    });
    expect(size).toBeGreaterThanOrEqual(19);
    expect(weight).toBeGreaterThanOrEqual(700);
  });

  for (const { width, height } of [...screens, { width: 800, height: 2600 }]) {
    test(`words only show once the circle holds all of them, at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      const top = await contact(page).evaluate((section) => section.getBoundingClientRect().top + scrollY);
      const radii: number[] = [];
      for (let part = 0; part <= 0.9; part += 0.075) {
        await page.evaluate((y) => scrollTo(0, y), top + part * height);
        await settle(page);
        await expectReadable(page, `${part} screens in`);
        radii.push((await look(page)).radius);
      }
      expect(radii[0]).toBeCloseTo(Math.max(width, height) * 0.04, 0);
      expect(radii).toEqual([...radii].sort((a, b) => a - b));
      await scrollToEnd(page);
      await expectWhole(page);
    });
  }

  test('a link to it lands on the words', async ({ page }) => {
    await open(page, '/creative/#contact');
    await expectWhole(page);
  });

  test('a reload halfway keeps its place', async ({ page }) => {
    await open(page);
    await contact(page).evaluate((section) => scrollTo(0, section.getBoundingClientRect().top + scrollY + innerHeight * 0.4));
    await settle(page);
    const before = await look(page);
    await page.reload();
    await settle(page);
    expect((await look(page)).radius).toBeCloseTo(before.radius, 0);
    await expectReadable(page, 'after the reload');
  });

  test('a new window size is measured again', async ({ page }) => {
    await open(page);
    await scrollToEnd(page);
    for (const { width, height } of [{ width: 740, height: 360 }, { width: 360, height: 740 }]) {
      await page.setViewportSize({ width, height });
      await settle(page);
      await expectReadable(page, `at ${width} wide`);
      await scrollToEnd(page);
      await expectWhole(page);
    }
  });

  test('tabbing to its links shows them', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await open(page);
    await page.locator('.pips a').last().focus();
    for (const name of ['Resume', 'Email', 'GitHub']) {
      await page.keyboard.press('Tab');
      await expect(contact(page).getByRole('link', { name })).toBeFocused();
      await expectWhole(page);
    }
  });

  test.describe('with reduced motion', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test('is simply raspberry', async ({ page }) => {
      await open(page);
      const { width, height } = page.viewportSize()!;
      const box = (await contact(page).boundingBox())!;
      expect(box.width).toBe(width);
      expect(box.height).toBeCloseTo(height, 0);
      expect(await look(page)).toMatchObject({ radius: Infinity, opacity: 1 });
      await expect(contact(page).locator('> div')).toHaveCSS('background-color', 'rgb(233, 20, 94)');
      await open(page, '/creative/#contact');
      await expectWhole(page);
    });
  });
});

test.describe('buttons lean toward the cursor', () => {
  const cases = [
    { side: 'formal', path: '/', selector: '.end a', share: 0.12 },
    { side: 'creative', path: '/creative/', selector: 'article[data-project="precision-arena"] .cap a', share: 0.22 },
  ];
  for (const { side, path, selector, share } of cases) {
    test(`on the ${side} side`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'for laptops');
      await open(page, path);
      const button = page.locator(selector);
      await button.scrollIntoViewIfNeeded();
      const { x, y, width, height } = (await button.boundingBox())!;
      const right = 20;
      await page.mouse.move(x + width / 2 + right, y + height / 2);
      const leaning = () => button.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e);
      // Firefox rounds the cursor's place to whole pixels
      await expect.poll(async () => Math.abs((await leaning()) - right * share)).toBeLessThan(0.5);
      await page.mouse.move(2, 2);
      await expect.poll(async () => Math.abs(await leaning())).toBeLessThan(0.1);
    });
  }
});
