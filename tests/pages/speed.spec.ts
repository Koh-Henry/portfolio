import { expect, test, type Page } from '@playwright/test';

/** A frame at 60 a second takes 17 ms. One over this was late. */
const late = 20;

test.beforeEach(async ({ page }) => {
  test.skip(!!process.env.CI, 'timing means nothing on a shared computer');
  test.skip(test.info().project.name !== 'laptop', 'measured on the laptop only');
  // Beside other tests it fails for no reason
  test.skip(test.info().config.workers > 1, 'has to run alone: npm run test:speed');
  await page.goto('/creative/');
  await page.evaluate(() => document.fonts.ready);
});

/** Brings a project onto the stage, with its picture */
async function stageFirstProject(page: Page) {
  await page.evaluate(() => document.querySelector('.stop')!.scrollIntoView({ behavior: 'instant' }));
  await expect.poll(() => page.locator('.slab img').first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
}

/**
 * Presses with the mouse where the button was before the clock started. Playwright's own click() and expect() look the
 * page over with scripts of theirs, which on a slowed processor makes frames late that the site didn't.
 */
async function presser(page: Page, selector: string) {
  const { x, y, width, height } = (await page.locator(selector).first().boundingBox())!;
  return () => page.mouse.click(x + width / 2, y + height / 2);
}

/** Slows the processor four times, notes how long every frame takes while `act` runs, and checks how many were late */
async function expectSmooth(page: Page, act: () => Promise<unknown>) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Two frames to settle into the slower pace
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.evaluate(() => {
    const times: number[] = [];
    let last = performance.now();
    let frame = requestAnimationFrame(function note(now) {
      times.push(now - last);
      last = now;
      frame = requestAnimationFrame(note);
    });
    Object.assign(window, { frameTimes: () => (cancelAnimationFrame(frame), times.slice(1)) });
  });
  await act();
  const times = await page.evaluate(() => (window as unknown as { frameTimes(): number[] }).frameTimes());
  const share = times.filter((time) => time > late).length / times.length;
  console.log(`${test.info().title}: ${(share * 100).toFixed(1)}% of ${times.length} frames over ${late} ms`);
  // Too few would mean nothing was measured
  expect(times.length).toBeGreaterThan(30);
  expect(share).toBeLessThan(0.05);
}

test('the start of a round', async ({ page }) => {
  const press = await presser(page, '[data-go]');
  await expectSmooth(page, async () => {
    await press();
    await page.waitForTimeout(2_000);
  });
  await expect(page.locator('#henry')).toHaveAttribute('data-phase', 'playing');
});

test('moving over a slab', async ({ page }) => {
  await stageFirstProject(page);
  const { x, y, width, height } = (await page.locator('.slab').boundingBox())!;
  await expectSmooth(page, async () => {
    for (let sweep = 0; sweep < 6; sweep++) {
      const [from, to] = sweep % 2 ? [0.9, 0.1] : [0.1, 0.9];
      await page.mouse.move(x + width * from, y + height * (0.2 + sweep * 0.12));
      await page.mouse.move(x + width * to, y + height * (0.3 + sweep * 0.12), { steps: 20 });
    }
  });
});

test('scrolling through every project', async ({ page }) => {
  await stageFirstProject(page);
  await expectSmooth(page, () =>
    page.evaluate(async () => {
      const last = [...document.querySelectorAll('.stop')].at(-1)!;
      const to = last.getBoundingClientRect().top + scrollY;
      // About as fast as a quick scroll of the wheel
      while (scrollY < to - 1) {
        scrollBy({ top: 16, behavior: 'instant' });
        await new Promise(requestAnimationFrame);
      }
    }),
  );
  await expect(page.locator('.view')).toHaveAttribute('data-current', `${(await page.locator('.stop').count()) - 1}`);
});

test('opening and closing "Look inside"', async ({ page }) => {
  await stageFirstProject(page);
  const press = await presser(page, '.stage [data-look]');
  // Watched in the page on every frame, so nothing is measured after it has stopped moving
  const reaches = (state: string) => page.waitForFunction((state) => document.querySelector<HTMLElement>('.slab')!.dataset.inside === state, state);
  await expectSmooth(page, async () => {
    for (const state of ['open', 'closed']) {
      await press();
      await reaches(state);
    }
  });
});
