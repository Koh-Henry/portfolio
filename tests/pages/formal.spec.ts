import { expect, test, type Page } from '@playwright/test';
import { site } from '../../src/data/site';

const cards = [
  { id: 'precision-arena', title: 'PrecisionArena', card: 'Aim trainer, with a teammate' },
  { id: 'login-system', title: 'Login System', card: 'Users and admins, kept apart' },
  { id: 'wintrade', title: 'WinTrade', card: 'Market replay, no peeking ahead' },
  { id: 'quercus-tracker', title: 'Quercus Course Tracker', card: 'Team of five' },
];
const places = [
  'E.J. Pratt Library, U of T',
  'U of T Web Development Club',
  'School basketball tournament, Calgary',
  'Mee Rae Learning & Development, Calgary',
];
const pictureFiles = '**/*.webp';

const currentLinks = (page: Page) => page.getByRole('navigation', { name: 'Main' }).locator('[aria-current]');

test.describe('what it says', () => {
  test.beforeEach(({ page }) => page.goto('/'));

  test('shows the projects in order', async ({ page }) => {
    const headings = page.locator('#projects h3');
    await expect(headings).toHaveCount(cards.length);
    for (const [index, { id, title }] of cards.entries()) {
      await expect(headings.nth(index)).toContainText(title);
      const links = page.getByRole('link').filter({ has: page.locator('h3', { hasText: title }) });
      await expect(links).toHaveCount(1);
      await expect(links).toHaveAttribute('href', `/projects/${id}/`);
    }
  });

  test('cards say only what they should', async ({ page }) => {
    const texts = await page.locator('.card').evaluateAll((all) =>
      all.map((card) => {
        const copy = card.cloneNode(true) as Element;
        // Login System's picture is a drawing with words in it
        copy.querySelectorAll('[role="img"]').forEach((drawing) => drawing.remove());
        return copy.textContent!.replace(/\s+/g, ' ').trim();
      }),
    );
    expect(texts).toEqual(cards.map(({ title, card }) => `${title} ${card}`));
  });

  test('every card has a picture with words for it', async ({ page }) => {
    for (const { title } of cards) {
      const card = page.locator('.card').filter({ hasText: title });
      await expect(card.getByRole('img')).toHaveAccessibleName(/\w+ \w+/);
    }
  });

  test('lists four jobs, newest first', async ({ page }) => {
    const headings = page.locator('#experience h3');
    await expect(headings).toHaveCount(places.length);
    for (const [index, place] of places.entries()) await expect(headings.nth(index)).toContainText(place);
  });

  test('gives the facts and the ways to reach him', async ({ page }) => {
    const about = page.locator('#about');
    await expect(about.getByRole('term')).toHaveText(site.facts.map((fact) => fact.label));
    await expect(about.getByRole('definition')).toHaveText(site.facts.map((fact) => fact.text));

    await expect(page.getByText(site.seeking)).toBeVisible();
    const resumes = page.getByRole('link', { name: 'Resume' });
    await expect(resumes).toHaveCount(2);
    for (const resume of await resumes.all()) await expect(resume).toHaveAttribute('href', '/resume.pdf');
    const footer = page.getByRole('contentinfo').getByRole('link');
    await expect(footer).toHaveText(['Creative side', 'GitHub', 'How this site is built']);
    expect(await footer.evaluateAll((all) => all.map((link) => link.getAttribute('href')))).toEqual(['/creative/', site.github, site.source]);
    await expect(
      page.getByRole('link', { name: 'Creative, off. Go to the creative side', exact: true }),
    ).toHaveAttribute('href', '/creative/');
  });
});

test('Resume and Contact answer the mouse in the same way', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a mouse');
  await page.goto('/');
  const [resume, contact] = [page.getByRole('banner').getByRole('link', { name: 'Resume' }), page.getByRole('button', { name: 'Contact' })];
  const ground = (el: typeof resume) => el.evaluate((el) => getComputedStyle(el).backgroundColor);
  const plain = await ground(contact);
  expect(await ground(resume)).toBe(plain);
  await contact.hover();
  const hovered = await ground(contact);
  expect(hovered).not.toBe(plain);
  await resume.hover();
  expect(await ground(resume)).toBe(hovered);
  expect(await ground(contact)).toBe(plain);
  // The switch shows it with its knob
  await page.locator('.switch').hover();
  expect(await ground(page.locator('.switch'))).toBe(plain);
  await contact.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(resume).toBeFocused();
  await expect(resume).toHaveCSS('outline-style', 'solid');
});

test.describe('how it fits', () => {
  test('GPA is never alone on a line', async ({ page }) => {
    for (const width of [1366, 1280, 1920, 1000, 768, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const before = await page.locator('#about dd').first().evaluate((fact) => {
        const text = fact.firstChild as Text;
        const topOf = (at: number) => {
          const range = document.createRange();
          range.setStart(text, at);
          range.setEnd(text, at + 1);
          return range.getBoundingClientRect().top;
        };
        const at = text.data.indexOf('GPA');
        return { word: text.data.slice(at - 7, at), isBeside: Math.abs(topOf(at) - topOf(at - 3)) < 2 };
      });
      expect(before, `${width} px`).toEqual({ word: 'minor. ', isBeside: true });
    }
  });

  test('the footer keeps its links apart, and inside the page', async ({ page }) => {
    for (const width of [1366, 390, 360, 320, 274]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const links = await page.getByRole('contentinfo').getByRole('link').evaluateAll((all) => all.map((link) => link.getBoundingClientRect().toJSON() as DOMRect));
      for (const [index, a] of links.entries()) {
        expect(a.left >= 0 && a.right <= width, `${width} px`).toBe(true);
        // One line each
        expect(a.height, `${width} px`).toBeLessThan(40);
        for (const b of links.slice(index + 1)) expect(a.right + 20 <= b.left || a.bottom + 4 <= b.top, `${width} px`).toBe(true);
      }
    }
  });

  test('the essentials show without scrolling', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('banner').getByRole('link', { name: 'Resume' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('heading', { name: 'PrecisionArena' })).toBeInViewport({ ratio: 1 });
  });

  for (const width of [1366, 1024, 820, 360]) {
    test(`cards never overlap at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const { boxes, pageWidth, pageHeight } = await page.evaluate(() => ({
        // A block's contents count too: they can spill out of a box that stays in place
        boxes: [...document.querySelectorAll('.hi, .card, .end')].map((block) => {
          const parts = [block, ...block.children].map((part) => part.getBoundingClientRect());
          return {
            name: block.textContent!.trim().slice(0, 24),
            left: Math.min(...parts.map((part) => part.left)),
            right: Math.max(...parts.map((part) => part.right)),
            top: Math.min(...parts.map((part) => part.top)) + scrollY,
            bottom: Math.max(...parts.map((part) => part.bottom)) + scrollY,
          };
        }),
        pageWidth: document.documentElement.clientWidth,
        pageHeight: document.documentElement.scrollHeight,
      }));

      expect(boxes.length).toBeGreaterThan(2);
      for (const [index, a] of boxes.entries()) {
        expect(a.left, a.name).toBeGreaterThanOrEqual(0);
        expect(a.right, a.name).toBeLessThanOrEqual(pageWidth);
        expect(a.bottom, a.name).toBeLessThanOrEqual(pageHeight);
        for (const b of boxes.slice(index + 1)) {
          const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
          expect(apart, `${a.name} and ${b.name}`).toBe(true);
        }
      }
    });
  }
});

test.describe('the bar', () => {
  for (const width of [820, 390, 360, 320]) {
    test(`its words sit in the middle of their boxes at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto('/');
      await page.evaluate(() => document.fonts.ready);
      const spaces = await page.locator('.bar nav a, .side > a:first-child, .side > button').evaluateAll((all) =>
        all.filter((item) => (item as HTMLElement).offsetWidth).map((item) => {
          const words = document.createRange();
          words.selectNodeContents(item);
          const [text, box] = [words.getBoundingClientRect(), item.getBoundingClientRect()];
          return { name: item.textContent, before: text.left - box.left, after: box.right - text.right };
        }),
      );
      expect(spaces).toHaveLength(4);
      for (const { name, before, after } of spaces) {
        expect(before, name!).toBeGreaterThan(3);
        expect(Math.abs(before - after), name!).toBeLessThan(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
  }

  test('shows where you are', async ({ page, isMobile }) => {
    test.skip(isMobile, 'phones have no Experience link');
    await page.goto('/');
    await expect(currentLinks(page)).toHaveText(['Henry']);
    await page.locator('#experience').evaluate((section) => section.scrollIntoView());
    await expect(currentLinks(page)).toHaveText(['Experience']);
    await expect(async () => {
      const link = (await currentLinks(page).boundingBox())!;
      const glide = (await page.locator('.glide').boundingBox())!;
      expect(Math.abs(glide.x - link.x)).toBeLessThan(1);
      expect(Math.abs(glide.width - link.width)).toBeLessThan(1);
      expect(glide.y).toBeLessThanOrEqual(link.y + 1);
      expect(glide.y + glide.height).toBeGreaterThanOrEqual(link.y + link.height - 1);
    }).toPass({ timeout: 2000 });
  });

  test.describe('a pressed link', () => {
    /** Notes each link the bar marks, in order */
    const noteMarks = (page: Page) =>
      page.evaluate(() => {
        const nav = document.querySelector('.bar nav')!;
        const marks: string[] = [];
        new MutationObserver(() => {
          const name = nav.querySelector('[aria-current]')?.textContent;
          if (name && name !== marks.at(-1)) marks.push(name);
          nav.setAttribute('data-marks', marks.join(', '));
        }).observe(nav, { subtree: true, attributes: true, attributeFilter: ['aria-current'] });
      });
    const marks = (page: Page) => page.locator('.bar nav').getAttribute('data-marks');
    const press = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
    /** The page has moved, and then stood still for half a second */
    const arrives = (page: Page, from: number) =>
      page.evaluate(
        (start) =>
          new Promise<void>((done) => {
            let [last, since] = [scrollY, performance.now()];
            const look = (now: number) => {
              if (scrollY !== last || scrollY === start) [last, since] = [scrollY, now];
              if (now - since > 500) done();
              else requestAnimationFrame(look);
            };
            requestAnimationFrame(look);
          }),
        from,
      );

    test.beforeEach(({ isMobile }) => test.skip(isMobile, 'phones have no Experience or About link'));

    test('is marked at once, without stopping at the links between', async ({ page }) => {
      await page.goto('/');
      await noteMarks(page);
      await press(page, 'About');
      await arrives(page, 0);
      expect(await marks(page)).toBe('About');
      await press(page, 'Henry');
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      expect(await marks(page)).toBe('About, Henry');
    });

    test('stays marked when the page ends before its section reaches the top', async ({ page }) => {
      await page.setViewportSize({ width: 1366, height: 1300 });
      await page.goto('/');
      await noteMarks(page);
      await press(page, 'Experience');
      await arrives(page, 0);
      expect(await marks(page)).toBe('Experience');
    });

    test('keeps the ground under its word when the window changes on the way', async ({ page }) => {
      await page.goto('/');
      await press(page, 'About');
      // Narrower words, as when the real font arrives late
      await page.addStyleTag({ content: '.bar nav a { letter-spacing: -.05em; }' });
      await page.evaluate(() => dispatchEvent(new Event('resize')));
      await arrives(page, 0);
      const link = (await currentLinks(page).boundingBox())!;
      const glide = (await page.locator('.glide').boundingBox())!;
      await expect(currentLinks(page)).toHaveText(['About']);
      expect(Math.abs(glide.x - link.x)).toBeLessThan(1);
      expect(Math.abs(glide.width - link.width)).toBeLessThan(1);
    });

    test('gives way as soon as the visitor scrolls', async ({ page }) => {
      await page.goto('/');
      await press(page, 'About');
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
      await expect(async () => {
        await page.mouse.wheel(0, -5000);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }).toPass({ timeout: 4000 });
      await expect(currentLinks(page)).toHaveText(['Henry']);
    });
  });

  test('marks Projects when asked for, even with the first one already in view', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect(currentLinks(page)).toHaveText(['Projects']);
    await page.getByRole('link', { name: 'Henry', exact: true }).click();
    await expect(currentLinks(page)).toHaveText(['Henry']);

    // From the end of the page, the way up passes the other sections first
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(currentLinks(page)).toHaveText(['Projects']);
  });

  test('forgets that Projects was asked for once the visitor scrolls away', async ({ page, isMobile }) => {
    // WebKit has no wheel to send to a phone. There, a finger touches the page before it moves.
    const move = (distance: number) =>
      isMobile
        ? page.evaluate((top) => {
            document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
            scrollBy({ top, behavior: 'instant' });
          }, distance)
        : page.mouse.wheel(0, distance);
    // The page hears of its scrolling once a frame. Read in a frame, it has heard of this move, and the next can't cancel it out.
    const place = () => page.evaluate(() => new Promise<number>((done) => requestAnimationFrame(() => done(scrollY))));
    const projects = page.getByRole('link', { name: 'Projects' });
    await page.goto('/');
    await projects.click();
    await expect(currentLinks(page)).toHaveText(['Projects']);

    await move(1200);
    await expect.poll(place).toBeGreaterThan(1000);
    await move(-3000);
    await expect.poll(place).toBe(0);
    await expect(currentLinks(page)).toHaveText(['Henry']);

    // The address already ends in #projects by now, and asking again still counts
    await projects.click();
    await expect(currentLinks(page)).toHaveText(['Projects']);
  });

  test('Contact opens, copies and closes', async ({ page }) => {
    // A stand-in, so a test run never touches the clipboard of the computer it runs on
    await page.addInitScript(() => {
      let written = '';
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text: string) => void (written = text), readText: async () => written },
      });
    });
    await page.goto('/');

    const contact = page.getByRole('button', { name: 'Contact' });
    const address = page.getByRole('button', { name: site.email });
    await expect(address).toBeHidden();
    await contact.click();
    await expect(address).toBeVisible();
    await expect(page.locator('.menu').getByRole('link')).toHaveText(['GitHub', 'LinkedIn']);
    await expect(async () => {
      const button = (await contact.boundingBox())!;
      const menu = (await page.locator('.menu').boundingBox())!;
      const middle = button.x + button.width / 2;
      expect(menu.y).toBeGreaterThanOrEqual(button.y + button.height);
      expect(menu.y).toBeLessThan(button.y + button.height + 20);
      expect(menu.x).toBeLessThan(middle);
      expect(menu.x + menu.width).toBeGreaterThan(middle);
    }).toPass({ timeout: 2000 });
    await expect(page.locator('.menu')).toBeInViewport({ ratio: 1 });

    await address.click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(site.email);
    await expect(address).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(address).toBeHidden();
    await expect(contact).toBeFocused();
  });

  test('clicking away from Contact leaves the keyboard with the page', async ({ page }) => {
    await page.goto('/');
    const contact = page.getByRole('button', { name: 'Contact' });
    const menu = page.locator('.menu');
    await contact.click();
    await expect(menu).toBeVisible();
    // The empty margin beside the greeting
    await page.mouse.click(5, 300);
    await expect(menu).toBeHidden();
    await expect(contact).not.toBeFocused();

    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
    await expect(menu).toBeHidden();
  });

  test('the keyboard reaches everything, and focus keeps its corners', async ({ page, isMobile }) => {
    test.skip(isMobile, 'for laptops');
    await page.goto('/');
    const reached: string[] = [];
    const wanted = ['Henry', 'Projects', 'Experience', 'About', 'Resume', 'Contact', 'Creative, off. Go to the creative side'];
    const focused = page.locator(':focus');
    for (let i = 0; i < wanted.length; i++) {
      await page.keyboard.press('Tab');
      reached.push(await focused.evaluate((el) => el.ariaLabel ?? el.textContent!.trim()));
    }
    expect(reached).toEqual(wanted);
    for (const { title } of cards) {
      await page.keyboard.press('Tab');
      await expect(focused).toContainText(title);
      await expect(focused).toHaveCSS('outline-style', 'solid');
      await expect(focused).toHaveCSS('border-radius', '16px');
    }
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('Contact works', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Contact' }).click();
      const mail = page.getByRole('link', { name: site.email });
      await expect(mail).toBeInViewport({ ratio: 1 });
      await expect(mail).toHaveAttribute('href', `mailto:${site.email}`);
      const links = { GitHub: site.github, LinkedIn: 'https://www.linkedin.com/in/henry-koh-9b42743b7/' };
      for (const [name, href] of Object.entries(links)) {
        const link = page.locator('.menu').getByRole('link', { name });
        await expect(link).toBeInViewport({ ratio: 1 });
        await expect(link).toHaveAttribute('href', href);
      }
      await expect(page.getByRole('button', { name: site.email })).toBeHidden();
    });

    test('the current link has its own ground', async ({ page }) => {
      await page.goto('/');
      await expect(currentLinks(page)).toHaveText(['Henry']);
      await expect(currentLinks(page)).toHaveCSS('background-color', 'rgb(246, 242, 233)');
      await expect(page.locator('.glide')).toBeHidden();
    });
  });
});

test.describe('pictures', () => {
  const first = (page: Page) => page.locator('.card').first();

  test('a late picture is uncovered', async ({ page }) => {
    await page.route(pictureFiles, async (route) => {
      await new Promise((done) => setTimeout(done, 800));
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await expect(first(page).locator('.wait')).toHaveCount(1);
    // Timed inside the page, from the moment the picture arrives, so a busy machine doesn't count against it
    const uncovering = await first(page).locator('img').evaluate(async (img: HTMLImageElement) => {
      if (!img.complete) await new Promise((arrived) => img.addEventListener('load', arrived, { once: true }));
      const start = performance.now();
      while (getComputedStyle(img).maskImage !== 'none') await new Promise(requestAnimationFrame);
      return { time: performance.now() - start, width: img.naturalWidth };
    });
    expect(uncovering.width).toBeGreaterThan(0);
    expect(uncovering.time).toBeLessThan(1500);
    await expect(first(page).locator('.wait')).toHaveCount(0);
  });

  test('a ready picture just shows', async ({ page }) => {
    await page.addInitScript(() => {
      const late: string[] = [];
      Object.assign(window, { late });
      new MutationObserver((changes) => {
        for (const { target } of changes)
          if ((target as Element).classList.contains('wait')) late.push((target as Element).className);
      }).observe(document, { subtree: true, attributeFilter: ['class'] });
    });
    const seeEveryPicture = async () => {
      const pictures = await page.locator('.card img').all();
      expect(pictures.length).toBeGreaterThan(0);
      for (const picture of pictures) {
        await picture.scrollIntoViewIfNeeded();
        await expect(picture).toHaveJSProperty('complete', true);
      }
    };
    await page.goto('/');
    await seeEveryPicture();
    await page.goto('/');
    await seeEveryPicture();
    expect(await page.evaluate(() => (window as unknown as { late: string[] }).late)).toEqual([]);
  });

  test("a broken picture doesn't hide its card", async ({ page }) => {
    // Slow to fail, so the cover is already on when it does
    await page.route(pictureFiles, async (route) => {
      await new Promise((done) => setTimeout(done, 500));
      await route.abort();
    });
    await page.goto('/', { waitUntil: 'commit' });
    await expect(first(page).locator('.wait')).toHaveCount(1);
    await page.waitForTimeout(1000);
    expect(await page.locator('.wait').count()).toBe(0);
    const picture = first(page).locator('img');
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAccessibleName(/An official ranked result/);
    await expect(picture).toHaveCSS('mask-image', 'none');
    await expect(first(page).getByRole('heading')).toBeVisible();
  });

  test("a picture's seconds don't count while the tab is hidden", async ({ page }) => {
    // One that never arrives, so only the count can give up on it
    await page.route(pictureFiles, () => {});
    await page.clock.install();
    await page.goto('/', { waitUntil: 'commit' });
    const frame = page.locator('.card .pic').first();
    await expect(frame.locator('img')).toBeAttached();
    const hide = (isHidden: boolean) =>
      page.evaluate((isHidden) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden }), isHidden);
    await hide(true);
    await page.clock.runFor(30_000);
    await expect(frame).not.toHaveAttribute('data-words');
    await hide(false);
    await page.clock.runFor(5_000);
    await expect(frame).not.toHaveAttribute('data-words');
    await page.clock.runFor(5_000);
    await expect(frame).toHaveAttribute('data-words', /An official ranked result/);
  });
});

test.describe('the Resume button', () => {
  const button = (page: Page) => page.locator('.end').getByRole('link', { name: 'Resume' });
  const shift = (page: Page) =>
    button(page).evaluate((link) => {
      const { e, f } = new DOMMatrix(getComputedStyle(link).transform);
      // Adding 0 turns -0 into 0
      return [Math.round(e) + 0, Math.round(f) + 0];
    });

  test('leans toward the cursor and lets go', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no cursor on a phone');
    await page.goto('/');
    await button(page).evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = (await button(page).boundingBox())!;
    // 30 px past the right edge is within reach, 60 px isn't
    await page.mouse.move(box.x + box.width + 30, box.y + box.height / 2);
    await expect.poll(() => shift(page)).toEqual([Math.round((box.width / 2 + 30) * 0.12), 0]);
    await page.mouse.move(box.x + box.width + 60, box.y + box.height / 2);
    await expect.poll(() => shift(page)).toEqual([0, 0]);
  });

  test('stays still when motion is reduced', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no cursor on a phone');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await button(page).hover();
    expect(await shift(page)).toEqual([0, 0]);
  });
});
