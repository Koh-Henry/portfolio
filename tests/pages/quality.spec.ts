import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { site } from '../../src/data/site';

const content = 'src/content/projects';
// Read from the content files, so a new project is checked without being added here. In the order the site shows them.
const projects = readdirSync(content)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ id: file.slice(0, -3), text: readFileSync(`${content}/${file}`, 'utf8') }))
  .filter(({ text }) => !/^draft:\s*true/m.test(text))
  .map(({ id, text }) => ({ path: `/projects/${id}/`, order: Number(/^order:\s*(\d+)/m.exec(text)![1]) }))
  .sort((a, b) => a.order - b.order)
  .map(({ path }) => path);
// The last one is a wrong address, which gets the 404 page
const pages = ['/', '/creative/', ...projects, '/nope/'];

const frames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** Waits until nothing is still moving or fading, so a half-drawn page is never judged */
const atRest = (page: Page) =>
  expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0);

/** Opens an address directly, and waits for its fonts and pictures */
async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  if (path.startsWith('/creative/')) return;
  const pictures = page.locator('.pic img');
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveClass(/shown/);
  }
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
}

/**
 * axe can't see what's behind a bar that stays on the screen while the page scrolls, and takes the page's own ground for it.
 * So while axe looks, the creative bar is given the ground that's really there. Nothing is left out of the check.
 */
const groundBar = (page: Page, isOn: boolean) =>
  page.evaluate((isOn) => {
    const bar = document.querySelector<HTMLElement>('[data-look="creative"] .bar');
    if (!bar) return;
    bar.style.background = '';
    if (!isOn || getComputedStyle(bar).position !== 'fixed') return;
    const { x, y, width, height } = bar.querySelector('a')!.getBoundingClientRect();
    const behind = document.elementsFromPoint(x + width / 2, y + height / 2).filter((el) => !bar.contains(el));
    bar.style.background = behind.map((el) => getComputedStyle(el).backgroundColor).find((color) => color !== 'rgba(0, 0, 0, 0)')!;
  }, isOn);

async function expectReadable(page: Page, when: string) {
  await frames(page);
  await atRest(page);
  await groundBar(page, true);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const found = violations.map(({ id, help, nodes }) => `${id}: ${help}. ${nodes.map((node) => `${node.target} ${node.failureSummary}`).join(' | ')}`);
  await groundBar(page, false);
  expect.soft(found, when).toEqual([]);
}

/** Brings a project onto the stage */
async function stageProject(page: Page, index: number) {
  await page.evaluate((index) => document.querySelectorAll('.stop')[index]!.scrollIntoView({ behavior: 'instant' }), index);
  await expect(page.locator('.view')).toHaveAttribute('data-current', `${index}`);
  const picture = page.locator('.slab img').nth(index);
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
}

test.describe('readable by everyone', () => {
  for (const colorScheme of ['light', 'dark'] as const)
    test.describe(`in ${colorScheme}`, () => {
      test.use({ colorScheme });

      for (const path of pages)
        test(path, async ({ page }) => {
          await open(page, path);
          await expectReadable(page, 'as it opens');
        });

      for (const path of ['/', ...projects])
        test(`${path} with Contact open`, async ({ page }) => {
          await open(page, path);
          await page.getByRole('button', { name: 'Contact' }).click();
          await expect(page.locator('#contact-menu')).toHaveCSS('opacity', '1');
          await expectReadable(page, 'Contact open');
        });

      test('the menu of places on a phone', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        await open(page, '/');
        await page.getByRole('button', { name: 'Menu' }).click();
        await expect(page.locator('#places')).toHaveCSS('opacity', '1');
        await expectReadable(page, 'menu open');
      });

      for (const path of projects)
        test(`${path} at step 2 of its example`, async ({ page }) => {
          await open(page, path);
          await page.locator('.follow').click();
          await page.locator('.step-on').click();
          await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
          await expectReadable(page, 'step 2');
        });

      test('every project on the creative stage, closed and looked inside', async ({ page }) => {
        test.slow();
        await open(page, '/creative/');
        for (let index = 0; index < projects.length; index++) {
          await stageProject(page, index);
          await expectReadable(page, projects[index]!);
          const button = page.locator('.stage [data-look]').nth(index);
          await button.click();
          await expect(page.locator('.slab')).toHaveAttribute('data-inside', 'open');
          await expectReadable(page, `${projects[index]} looked inside`);
          await button.click();
          await expect(page.locator('.slab')).toHaveAttribute('data-inside', 'closed');
        }
      });

      test('the result of a round', async ({ page }) => {
        await page.clock.install();
        await open(page, '/creative/');
        await page.locator('[data-go]').click();
        // One hit, so the result has a time to show
        await page.getByRole('button', { name: 'Target' }).dispatchEvent('pointerdown', { button: 0, isPrimary: true });
        await page.clock.runFor(16_000);
        await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'over');
        await expect(page.locator('[data-score]')).toHaveText(/1 hit/);
        await page.clock.runFor(5_000);
        await expectReadable(page, 'result');
      });

      test('the last screen', async ({ page }) => {
        await open(page, '/creative/');
        await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
        await expect(page.getByText(site.seeking)).toBeInViewport();
        await expectReadable(page, 'last screen');
      });
    });
});

test.describe('has room for a finger', () => {
  /** The controls that take presses in less than 44px across or down, whatever they look like. Measured out from the middle, half a pixel at a time. */
  const tooSmall = (page: Page, selector: string) =>
    page.locator(selector).evaluateAll((all) =>
      all.filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true })).flatMap((el) => {
        // What's on the stage is in sight already, and scrolling there would go on to the next scene
        if (!el.closest('.bar, .view')) el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const { x, y, width, height } = el.getBoundingClientRect();
        const [middleX, middleY] = [x + width / 2, y + height / 2];
        // How far out it still takes a press
        const reach = (dx: number, dy: number) => {
          let far = 0;
          while (far < 44 && el.contains(document.elementFromPoint(middleX + dx * (far + 0.5), middleY + dy * (far + 0.5)))) far += 0.5;
          return far;
        };
        const [across, down] = [reach(-1, 0) + reach(1, 0), reach(0, -1) + reach(0, 1)];
        // The last half pixel doesn't always count
        return across >= 43.5 && down >= 43.5 ? [] : [`${el.ariaLabel ?? el.textContent!.trim()}, ${across} by ${down}`];
      }),
    );

  for (const width of [1366, 390, 360, 320]) {
    test(`on the formal side at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await open(page, '/');
      expect(await tooSmall(page, '.bar :is(nav a, nav button, .side > *), .ask a, footer a')).toEqual([]);
      await page.getByRole('button', { name: 'Contact' }).click();
      await expect(page.locator('#contact-menu')).toHaveCSS('opacity', '1');
      await atRest(page);
      expect(await tooSmall(page, '#contact-menu :is(a, button)')).toEqual([]);
      if (width > 640) return;
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.locator('#places')).toHaveCSS('opacity', '1');
      await atRest(page);
      expect(await tooSmall(page, '#places a')).toEqual([]);
    });

    test(`on a project page at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      for (const path of projects) {
        await open(page, path);
        expect(await tooSmall(page, '.facts a, .toc a, .next'), path).toEqual([]);
      }
    });

    test(`on the creative side at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await open(page, '/creative/');
      expect(await tooSmall(page, '.bar a, [data-dot], [data-go]')).toEqual([]);
      for (let index = 0; index < projects.length; index++) {
        await stageProject(page, index);
        expect(await tooSmall(page, '.pips a, .cap .pill'), projects[index]).toEqual([]);
      }
      await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      await expect(page.locator('.words')).toHaveCSS('opacity', '1');
      expect(await tooSmall(page, '.acts a')).toEqual([]);
    });
  }
});

test.describe('never scrolls sideways', () => {
  for (const path of pages)
    test(path, async ({ page }) => {
      for (const width of [320, 360, 768, 1920]) {
        await page.setViewportSize({ width, height: width < 768 ? 740 : 900 });
        await open(page, path);
        // At the top, and then a screen at a time to the end
        for (let isAtEnd = false; !isAtEnd; ) {
          const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
          expect(scrollWidth, `${width} px wide at ${await page.evaluate(() => scrollY)} px down`).toBeLessThanOrEqual(clientWidth);
          isAtEnd = await page.evaluate(() => {
            const isAtEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
            scrollBy({ top: innerHeight, behavior: 'instant' });
            return isAtEnd;
          });
          await frames(page);
        }
      }
    });
});

test.describe('nothing shifts', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium counts layout shifts');

  const load = [
    { when: 'as it loads', font: false, pictures: 0 },
    { when: 'with slow pictures', font: false, pictures: 600 },
    { when: 'with a font that arrives after the first paint', font: true, pictures: 0 },
  ];
  for (const path of ['/', '/creative/', '/projects/precision-arena/'])
    for (const { when, font, pictures } of load)
      test(`${path} ${when}`, async ({ page }) => {
        let arrive = () => {};
        const held = new Promise<void>((done) => (arrive = done));
        if (font)
          await page.route('**/*.woff2', async (route) => {
            await held;
            await route.continue();
          });
        if (pictures)
          await page.route('**/*.webp', async (route) => {
            await new Promise((done) => setTimeout(done, pictures));
            await route.continue();
          });
        await page.addInitScript(() => {
          const shifts: string[] = [];
          let total = 0;
          Object.assign(window, { shifts: () => ({ total, shifts }) });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node?: Element }[] }[]) {
              if (entry.hadRecentInput) continue;
              total += entry.value;
              shifts.push(`${entry.value.toFixed(4)} ${entry.sources.map(({ node }) => node && `${node.nodeName}.${(node as Element).className}`).join(' ')}`);
            }
          }).observe({ type: 'layout-shift', buffered: true });
        });
        await page.goto(path, { waitUntil: 'commit' });
        if (font) {
          await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
          arrive();
        }
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        await frames(page);
        // Down the whole page, where the later pictures are
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let top = 0; top < height; top += 300) {
          await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), top);
          await frames(page);
        }
        await page.waitForLoadState('networkidle');
        await frames(page);
        const { total, shifts } = await page.evaluate(() => (window as unknown as { shifts(): { total: number; shifts: string[] } }).shifts());
        test.info().annotations.push({ type: 'layout shift', description: total.toFixed(4) });
        expect(total, shifts.join('\n')).toBeLessThan(0.02);
      });
});

test.describe('stays light', () => {
  for (const [path, limit] of [['/', 5], ['/creative/', 20]] as const)
    test(`${path} sends at most ${limit} KB of scripts`, async ({ page }) => {
      await page.goto(path);
      const bytes = await page.evaluate(async () => {
        // A script with a type of its own, such as JSON, is data and not code.
        // The one that counts visits (2 KB) is Vercel's. Only Vercel has it, so here its address gives the 404 page.
        const scripts = [...document.scripts].filter(({ type, src }) => (!type || type === 'module') && !src.includes('/_vercel/'));
        const code = await Promise.all(scripts.map(async ({ src, text }) => (src ? (await fetch(src)).text() : text)));
        const compressed = new Blob(code).stream().pipeThrough(new CompressionStream('gzip'));
        return (await new Response(compressed).arrayBuffer()).byteLength;
      });
      test.info().annotations.push({ type: 'scripts, compressed', description: `${bytes} bytes` });
      expect(bytes).toBeGreaterThan(0);
      expect(bytes).toBeLessThanOrEqual(limit * 1000);
    });
});

test('looks right when shared', async ({ page, request }) => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const path of pages) {
    await page.goto(path);
    const { origin } = new URL(page.url());
    const meta = (name: string) => page.locator(`head meta[name="${name}"], head meta[property="${name}"]`);
    const title = await page.title();
    expect(title, path).not.toBe('');
    titles.add(title);
    const description = (await meta('description').getAttribute('content'))!;
    expect(description, path).not.toBe('');
    descriptions.add(description);

    // A wrong address has no page of its own, so its canonical address is the 404 page's
    await expect(page.locator('head link[rel="canonical"]'), path).toHaveAttribute('href', origin + (path === '/nope/' ? '/404/' : path));
    await expect(meta('og:title'), path).toHaveAttribute('content', title);
    await expect(meta('og:description'), path).toHaveAttribute('content', description);
    await expect(meta('og:image'), path).toHaveAttribute('content', `${origin}/share.png`);
    await expect(meta('og:image:alt'), path).toHaveAttribute('content', 'Hi, I’m Henry. Software developer. Data science and CS at U of T');
    await expect(meta('twitter:card'), path).toHaveAttribute('content', 'summary_large_image');
    await expect(meta('robots'), path).toHaveCount(path === '/nope/' ? 1 : 0);
    if (path === '/nope/') await expect(meta('robots'), path).toHaveAttribute('content', 'noindex');
  }
  expect(titles.size, 'every page has a title of its own').toBe(pages.length);
  expect(descriptions.size, 'every page has a description of its own').toBe(pages.length);

  const picture = await request.get('/share.png');
  expect(picture.headers()['content-type']).toBe('image/png');
  const bytes = await picture.body();
  // A PNG says its width and height right after its signature
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(bytes.length).toBeLessThan(100_000);
});

test('a tap on a control shows only its own press', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebKit only has this color on a real phone');
  const controls = {
    '/': '.switch, .contact, .more, .copy',
    '/creative/': '.switch, .pill, [data-go], [data-dot], .pips a, .slab',
    '/projects/wintrade/': '.switch, .contact, .more, .copy, .part button, .run button',
  };
  for (const [path, selector] of Object.entries(controls)) {
    await page.goto(path);
    const colors = await page.locator(selector).evaluateAll((all) => all.map((el) => [el.className, getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color')]));
    expect(colors.length, path).toBeGreaterThanOrEqual(selector.split(',').length);
    expect(colors.filter(([, color]) => color !== 'rgba(0, 0, 0, 0)'), path).toEqual([]);
  }
});

test('every quotation mark and apostrophe is a curly one', async ({ page }) => {
  for (const path of pages) {
    await page.goto(path);
    const straight = await page.evaluate(() => {
      const found: string[] = [];
      const check = (words: string | null | undefined, where: string) => {
        if (/['"]/.test(words ?? '')) found.push(`${where}: ${words!.trim()}`);
      };
      const read = (root: Node) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node instanceof Element) {
            // The names of parts, what's written by the stylesheet, and share tags
            for (const name of node.getAttributeNames())
              if (/^(alt|title|placeholder|aria-(label|description|valuetext|roledescription)|data-(title|text|words|look))$/.test(name)) check(node.getAttribute(name), name);
            if (node.matches('meta[content]:not([name="viewport"])')) check(node.getAttribute('content'), 'meta');
            // With a script running, this holds plain text
            if (node.matches('noscript')) read(new DOMParser().parseFromString(node.textContent!, 'text/html'));
          } else if (!node.parentElement?.closest('script, style, noscript, code, pre')) check(node.textContent, 'text');
        }
      };
      read(document);
      const isWord = (value: unknown): value is string => typeof value === 'string';
      const readAll = (value: unknown): void => {
        if (isWord(value)) check(value, 'diagram');
        else if (value && typeof value === 'object') Object.values(value).forEach(readAll);
      };
      document.querySelectorAll('script[type="application/json"]').forEach((data) => readAll(JSON.parse(data.textContent!)));
      return found;
    });
    expect(straight, path).toEqual([]);
  }
});

test.describe('gives away nothing private', () => {
  const phoneNumber = /(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/;

  for (const path of pages)
    test(path, async ({ page }) => {
      await page.goto(path);
      // Everything the page says, seen or not: its words, and what its links, pictures and share tags carry
      const said = await page.evaluate(() => {
        const copy = document.documentElement.cloneNode(true) as Element;
        copy.querySelectorAll('style, script:not([type="application/json"])').forEach((code) => code.remove());
        const hidden = [...copy.querySelectorAll('*')].flatMap((el) => ['alt', 'aria-label', 'content', 'href', 'title'].map((name) => el.getAttribute(name)));
        return [copy.textContent, ...hidden].filter(Boolean).join('\n');
      });
      expect(said).not.toMatch(phoneNumber);
      expect(said).not.toContain('tel:');
    });

  test('git holds no private papers', () => {
    const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n');
    expect(files.length).toBeGreaterThan(1);
    expect(files.filter((file) => file.startsWith('docs/'))).toEqual([]);
    expect(files.filter((file) => /\.pdf$/i.test(file) && file !== 'public/resume.pdf')).toEqual([]);
  });
});
