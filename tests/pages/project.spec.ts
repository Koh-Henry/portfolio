import { expect, test, type Locator, type Page } from '@playwright/test';

const pages = {
  'precision-arena': {
    title: 'PrecisionArena', facts: ['The ranked server, the game client and most of the later protocol', 'A teammate', 'Nov 2026 – now', 'GitHub'], next: 'Login System',
    sections: ['Overview', 'Architecture', 'What failed first', 'Limits', 'Who built what'],
    ground: 'rgb(246, 203, 212)',
  },
  'login-system': {
    title: 'Login System', facts: ['Jul – Sep 2026', 'Private'], next: 'WinTrade',
    sections: ['Architecture', 'Overview', 'What failed first', 'If it’s broken into', 'Limits'],
    ground: 'rgb(22, 40, 76)',
  },
  wintrade: {
    title: 'WinTrade', facts: ['Dec 2026 – now', 'Private'], next: 'Quercus Course Tracker',
    sections: ['Overview', 'Architecture', 'Corrected prices', 'Skipped trades', 'Limits'],
    ground: 'rgb(243, 220, 123)',
  },
  'quercus-tracker': {
    title: 'Quercus Course Tracker', facts: ['The personal tasks, their link to the calendar, and the app’s animations', 'A team of five', 'Sep – Dec 2026', 'GitHub'], next: 'PrecisionArena',
    sections: ['Overview', 'Architecture', 'What failed first', 'Separate features', 'Limits', 'Who built what'],
    ground: 'rgb(191, 221, 245)',
  },
};
const all = Object.entries(pages);
const idOf = (title: string) => all.find(([, project]) => project.title === title)![0];

const contents = (page: Page) => page.getByRole('navigation', { name: 'On this page' });
const currentEntry = (page: Page) => contents(page).locator('[aria-current]');

/** Waits until the page has stopped scrolling */
const settle = (page: Page) =>
  page.evaluate(async () => {
    for (let still = 0, last = scrollY; still < 12; last = scrollY) {
      await new Promise(requestAnimationFrame);
      still = scrollY === last ? still + 1 : 0;
    }
  });

for (const [id, { title, facts, next, sections, ground }] of all) {
  test.describe(title, () => {
    test('has its facts, sections and next project', async ({ page }) => {
      await page.goto(`/projects/${id}/`);
      await expect(page).toHaveTitle(`${title} – Henry Koh’s portfolio`);
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', `${title} – Henry Koh’s portfolio`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      const values = page.locator('.facts').getByRole('definition');
      for (const fact of facts) await expect(values.getByText(fact, { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(sections.length);

      const strip = page.getByRole('main').getByRole('link').last();
      await expect(strip).toContainText(next);
      await expect(strip).toContainText('Next');
      await expect(strip).toHaveAttribute('href', `/projects/${idOf(next)}/`);
      await expect(page.getByRole('link', { name: 'Creative, off.' })).toHaveAttribute('href', `/creative/#${id}`);
    });

    for (const height of [650, 1200]) {
      test(`its contents list works, ${height} px tall`, async ({ page, isMobile }) => {
        if (!isMobile) await page.setViewportSize({ width: 1366, height });
        await page.goto(`/projects/${id}/`);
        if (isMobile) {
          await expect(page.locator('.toc')).toHaveCount(1);
          return expect(page.locator('.toc')).toBeHidden();
        }

        await page.evaluate(() => document.fonts.ready);
        const links = contents(page).getByRole('link');
        await expect(links).toHaveText(sections);
        for (const link of await links.all()) {
          const label = (await link.textContent())!;
          await link.click();
          await settle(page);
          const target = page.locator((await link.getAttribute('href'))!);
          await expect(target).toBeInViewport();
          expect(await currentEntry(page).allTextContents()).toEqual([label]);
        }
      });
    }

    test('says who did what, when and with what before its picture', async ({ page }) => {
      await page.goto(`/projects/${id}/`);
      const terms = page.locator('.facts').getByRole('term');
      const isTeam = facts.length > 3;
      await expect(terms).toHaveText([...(isTeam ? ['My part', 'With'] : []), 'When', 'Built with', 'Code']);
      const list = (await page.locator('.facts').boundingBox())!;
      const first = (await page.locator('.band .pic, .band section').boundingBox())!;
      expect(list.y + list.height).toBeLessThanOrEqual(first.y);
      const summary = (await page.locator('.band > p').boundingBox())!;
      expect(list.y).toBeGreaterThanOrEqual(summary.y + summary.height - 1);
    });

    test('wears its own colors', async ({ page }) => {
      await page.goto(`/projects/${id}/`);
      await expect(page.locator('.band')).toHaveCSS('background-color', ground);
      await expect(page.locator('.next')).toHaveCSS('background-color', pages[idOf(next) as keyof typeof pages].ground);
    });

    test('fits every screen', async ({ page }) => {
      await page.goto(`/projects/${id}/`);
      await page.evaluate(() => document.fonts.ready);
      for (const [width, height] of [[1366, 650], [1024, 768], [821, 740], [740, 360], [360, 740], [320, 568]] as const) {
        await page.setViewportSize({ width, height });
        const found = await page.evaluate(() => {
          const holders = [...document.querySelectorAll('.band, .facts, .words, .next')];
          // Words and pictures that reach past the block holding them. The diagram's dot is neither, and sits on a corner.
          const spills = holders.flatMap((holder) => {
            const edge = holder.getBoundingClientRect();
            return [...holder.querySelectorAll('h1, h2, h3, p, dd, img, td, th, button, span:not(.you)')].flatMap((part) => {
              const isDrawn = part.getClientRects().length > 0;
              if (!isDrawn) return [];
              const range = document.createRange();
              range.selectNodeContents(part);
              const box = (part.childNodes.length ? range : part).getBoundingClientRect();
              return box.left < edge.left - 1 || box.right > edge.right + 1 ? [part.textContent!.trim() || part.tagName] : [];
            });
          });
          const { scrollWidth, clientWidth } = document.documentElement;
          return { holders: holders.length, spills, spare: clientWidth - scrollWidth };
        });
        expect(found, `${width} by ${height}`).toEqual({ holders: 4, spills: [], spare: 0 });
      }
    });
  });
}

test('credits the teammate', async ({ page }) => {
  await page.goto('/projects/precision-arena/');
  await expect(page.getByText('My teammate: the original simulation, the first protocol and the project setup.')).toBeVisible();
});

test('credits the team', async ({ page }) => {
  await page.goto('/projects/quercus-tracker/');
  await expect(
    page.getByText('My four teammates led the Quercus connection, calendar, grades and announcements.'),
  ).toBeVisible();
});

test('the dot follows the section on screen when scrolling by hand', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no contents list');
  await page.goto('/projects/wintrade/');
  const dotIsBeside = (label: string) =>
    expect(async () => {
      await expect(currentEntry(page)).toHaveText([label]);
      const link = (await currentEntry(page).boundingBox())!;
      const dot = (await page.locator('.toc i').boundingBox())!;
      expect(dot.height).toBeCloseTo(dot.width, 0);
      expect(Math.abs(dot.y + dot.height / 2 - (link.y + link.height / 2))).toBeLessThan(1);
    }).toPass({ timeout: 2000 });

  await dotIsBeside('Overview');
  await page.locator('#when-a-price-is-corrected-later').evaluate((heading) => heading.scrollIntoView({ behavior: 'instant' }));
  await dotIsBeside('Corrected prices');
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await dotIsBeside('Limits');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await dotIsBeside('Overview');
});

test('a chosen section is forgotten once the visitor scrolls away', async ({ page, isMobile }) => {
  test.skip(isMobile, 'phones have no contents list');
  // Tall enough that Limits can only reach the end of the page
  await page.setViewportSize({ width: 1366, height: 1200 });
  await page.goto('/projects/precision-arena/');
  await contents(page).getByRole('link', { name: 'Limits' }).click();
  await settle(page);
  expect(await currentEntry(page).allTextContents()).toEqual(['Limits']);
  await page.mouse.move(400, 600);
  await page.mouse.wheel(0, -600);
  await settle(page);
  await page.mouse.wheel(0, 3000);
  await settle(page);
  expect(await currentEntry(page).allTextContents()).toEqual(['Who built what']);
});

test.describe('pictures', () => {
  for (const id of ['precision-arena', 'quercus-tracker'])
    test(`${id} never shows an unfinished one`, async ({ page }) => {
      await page.route('**/*.webp', async (route) => {
        await new Promise((done) => setTimeout(done, 900));
        await route.continue();
      });
      // Looks at every frame, from the first one on
      await page.addInitScript(() => {
        const seen = { unfinished: 0, finished: 0 };
        Object.assign(window, { seen });
        const look = () => {
          for (const img of document.querySelectorAll('main img')) {
            const { opacity, maskPosition, maskImage } = getComputedStyle(img);
            const covered = opacity === '0' || (maskImage !== 'none' && maskPosition.startsWith('100%'));
            if (!(img as HTMLImageElement).complete) seen.unfinished += covered ? 0 : 1;
            else if (!covered) seen.finished += 1;
          }
          requestAnimationFrame(look);
        };
        look();
      });
      await page.goto(`/projects/${id}/`);
      for (const picture of await page.locator('main img').all()) {
        await picture.scrollIntoViewIfNeeded();
        await expect(picture).toHaveJSProperty('complete', true);
        await expect(picture).toHaveCSS('opacity', '1');
        await expect(picture).toHaveCSS('mask-image', 'none');
      }
      const seen = await page.evaluate(() => (window as unknown as { seen: { unfinished: number; finished: number } }).seen);
      expect(seen.finished).toBeGreaterThan(0);
      expect(seen.unfinished).toBe(0);
    });

  // Browsers don't all write out a missing picture's description, so its frame does
  const saysWhatItWas = async (picture: Locator) => {
    await expect(picture).toHaveCSS('opacity', '1');
    await expect(picture).toHaveCSS('mask-image', 'none');
    const frame = picture.locator('..');
    await expect(frame).toHaveAttribute('data-words', (await picture.getAttribute('alt'))!);
    await expect(frame).not.toHaveClass(/wait/);
    const { shown, height } = await frame.evaluate((el) => ({
      shown: getComputedStyle(el, '::before').content,
      height: el.clientHeight,
    }));
    expect(shown).not.toBe('none');
    expect(height).toBeGreaterThan(100);
  };
  /** Keeps every picture waiting. Calling what it returns lets them through. */
  const holdPictures = async (page: Page) => {
    let letGo = () => {};
    const held = new Promise<void>((done) => (letGo = done));
    await page.route('**/*.webp', async (route) => {
      await held;
      // Nobody is waiting for a cancelled one
      await route.continue().catch(() => {});
    });
    return letGo;
  };

  test('a broken one says what it was', async ({ page }) => {
    await page.route('**/*.webp', (route) => route.abort());
    await page.goto('/projects/precision-arena/');
    await saysWhatItWas(page.getByRole('img', { name: /An official ranked result/ }));
  });

  for (const path of ['/', '/projects/wintrade/'])
    test(`one that is cancelled says what it was, on ${path}`, async ({ page }) => {
      await holdPictures(page);
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const picture = page.locator('.pic img').first();
      await expect(page.locator('.wait').first()).toBeVisible();
      // What the browser's Stop button does
      await page.evaluate(() => stop());
      await saysWhatItWas(picture);
    });

  test('one that never comes says what it was after 8 seconds on screen, and still shows if it arrives', async ({ page }) => {
    const letGo = await holdPictures(page);
    await page.clock.install();
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const pictures = page.locator('.pic img');
    await page.clock.runFor(5000);
    await expect(pictures.first()).toHaveCSS('opacity', '0');
    await page.clock.runFor(5000);
    await saysWhatItWas(pictures.first());
    // Its 8 seconds haven't started
    await expect(pictures.last()).not.toBeInViewport();
    await expect(pictures.last()).toHaveCSS('opacity', '0');

    letGo();
    await expect(pictures.first()).toHaveJSProperty('complete', true);
    await expect(pictures.first().locator('..')).not.toHaveAttribute('data-words');
    await expect(pictures.first()).toHaveCSS('clip-path', 'none');
  });

  test('nothing keeps checking once they are all here', async ({ page }) => {
    await page.addInitScript(() => {
      const running = new Set<number>();
      Object.assign(window, { running });
      const [start, end] = [window.setInterval, window.clearInterval];
      window.setInterval = ((...args: Parameters<typeof start>) => {
        const id = start(...args);
        running.add(id);
        return id;
      }) as typeof start;
      window.clearInterval = (id) => {
        running.delete(id as number);
        end(id);
      };
    });
    const running = () => page.evaluate(() => (window as unknown as { running: Set<number> }).running.size);
    const letGo = await holdPictures(page);
    await page.goto('/projects/wintrade/', { waitUntil: 'domcontentloaded' });
    expect(await running()).toBe(1);
    letGo();
    await expect.poll(running).toBe(0);
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('they show', async ({ page }) => {
      await page.goto('/projects/precision-arena/');
      const picture = page.getByRole('img', { name: /An official ranked result/ });
      await expect(picture).toBeVisible();
      await expect(picture).toHaveCSS('opacity', '1');
    });
  });
});
