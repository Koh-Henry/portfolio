import { expect, test, type Page } from '@playwright/test';
import type { Diagram } from '../../src/lib/schema';
import { imitateTabs, openRealTabs } from './real-tabs';

const projects = ['precision-arena', 'login-system', 'wintrade', 'quercus-tracker'];

const section = (page: Page) => page.locator('#architecture');
const button = (page: Page, name: string) => section(page).getByRole('button', { name, exact: true });
const panel = (page: Page) => section(page).locator('.panel');
const partsOf = (diagram: Diagram) => diagram.layers.flatMap((layer) => layer.parts);

/** Opens a project page and returns the diagram written into it */
async function open(page: Page, id: string): Promise<Diagram> {
  await page.goto(`/projects/${id}/`);
  await page.evaluate(() => document.fonts.ready);
  return JSON.parse((await page.locator('script[data-diagram-data]').textContent())!);
}

/** Waits until the page has stopped scrolling and the dot has stopped moving. Runs in the page. */
async function untilStill() {
  const dot = document.querySelector('.you')!;
  const place = () => {
    const { x, y } = dot.getBoundingClientRect();
    return `${x} ${y} ${scrollY}`;
  };
  for (let still = 0, last = place(); still < 12; ) {
    await new Promise(requestAnimationFrame);
    const now = place();
    still = now === last ? still + 1 : 0;
    last = now;
  }
}
const settle = (page: Page) => page.evaluate(untilStill);

/** How far the middle of the dot is from the top left corner of the part being explained */
const distance = (page: Page) =>
  page.evaluate(() => {
    const dot = document.querySelector('.you')!.getBoundingClientRect();
    const part = document.querySelector('#architecture [aria-pressed="true"]')!.getBoundingClientRect();
    return Math.hypot(dot.left + dot.width / 2 - part.left, dot.top + dot.height / 2 - part.top);
  });

async function expectPart(page: Page, label: string) {
  await expect(section(page).locator('[aria-pressed="true"]')).toHaveText([label]);
  expect(await distance(page)).toBeLessThan(4);
}

/** Whether all of the part being explained is in view, and the panel's title and main button with it. Runs in the page. */
function look() {
  const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
  const barEnd = Math.max(box('.bar nav').bottom, box('.side').bottom);
  const [part, sheet, title] = [box('#architecture [aria-pressed="true"]'), box('.sheet:not(.room)'), box('.sheet:not(.room) h3')];
  const button = box('.step-on:not([hidden]), .run:not(.following) .follow');
  const isBehindPanel = sheet.left < part.right && sheet.right > part.left && sheet.top < part.bottom && sheet.bottom > part.top;
  return {
    part: part.top >= barEnd && part.bottom <= innerHeight && !isBehindPanel,
    title: title.top >= barEnd && title.bottom <= innerHeight,
    button: button.top >= barEnd && button.bottom <= innerHeight,
  };
}
const clearance = (page: Page) => page.evaluate(look);
const clear = { part: true, title: true, button: true };

// Phones held sideways, from narrow to wide, and the lowest one
const sideways = [[533, 320], [568, 320], [658, 320], [740, 360], [802, 293], [840, 312], [863, 360]] as const;

async function follow(page: Page, diagram: Diagram, atEachStep: (step: Diagram['steps'][number], index: number) => Promise<void>) {
  await button(page, diagram.follow).click();
  for (const [index, step] of diagram.steps.entries()) {
    // The page may be scrolling to the step
    await settle(page);
    await atEachStep(step, index);
    if (index < diagram.steps.length - 1) await button(page, 'Next').click();
  }
}

for (const id of projects) {
  test.describe(id, () => {
    test('every part explains itself', async ({ page }) => {
      const diagram = await open(page, id);
      const pressed = section(page).locator('[aria-pressed="true"]');
      const start = partsOf(diagram).find((part) => part.id === diagram.start)!;
      await expect(pressed).toHaveText([start.label]);
      await expect(panel(page)).toContainText(start.text);
      for (const { label, text } of partsOf(diagram)) {
        await button(page, label).click();
        await expect(pressed).toHaveText([label]);
        await expect(panel(page).getByRole('heading')).toHaveText(label);
        await expect(panel(page)).toContainText(text);
      }
    });

    test('the example can be followed to the end', async ({ page }) => {
      const diagram = await open(page, id);
      const labels = new Map(partsOf(diagram).map((part) => [part.id, part.label]));
      const count = diagram.steps.length;
      await expect(page.getByRole('progressbar')).toHaveCount(0);
      await follow(page, diagram, async (step, index) => {
        await expect(panel(page).getByRole('heading')).toHaveText(step.title);
        await expect(panel(page)).toContainText(step.text);
        await expect(section(page).locator('[aria-pressed="true"]')).toHaveText([labels.get(step.part)!]);
        await expect(page.getByRole('progressbar', { name: `Step ${index + 1} of ${count}`, exact: true })).toHaveCount(1);
        await expect(section(page).locator('.you')).toHaveText(`${index + 1}`);
        await expect(button(page, index ? 'Back' : 'Stop')).toBeVisible();
        await expect(button(page, diagram.follow)).toBeHidden();
      });
      await button(page, 'Done').click();
      await expect(button(page, diagram.follow)).toBeFocused();
      await expect(button(page, 'Back')).toBeHidden();
      await expect(page.getByRole('progressbar')).toHaveCount(0);
      const last = partsOf(diagram).find((part) => part.id === diagram.steps.at(-1)!.part)!;
      await expect(panel(page)).toContainText(last.text);
    });

    test('it can be walked back and stopped', async ({ page }) => {
      const diagram = await open(page, id);
      await button(page, diagram.follow).click();
      await button(page, 'Next').click();
      await button(page, 'Next').click();
      await button(page, 'Back').click();
      await expect(panel(page)).toContainText(diagram.steps[1]!.text);
      await button(page, 'Back').click();
      await button(page, 'Stop').click();
      await expect(button(page, diagram.follow)).toBeFocused();
      await expect(section(page).locator('[data-passed]')).toHaveCount(0);
    });

    test('works by keyboard alone', async ({ page }) => {
      const diagram = await open(page, id);
      await button(page, diagram.follow).focus();
      await page.keyboard.press('Enter');
      for (const [index, step] of diagram.steps.entries()) {
        const isLast = index === diagram.steps.length - 1;
        await expect(panel(page)).toContainText(step.text);
        await expect(button(page, isLast ? 'Done' : 'Next')).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await expect(button(page, diagram.follow)).toBeFocused();
      await expect(button(page, diagram.follow)).toHaveCSS('outline-style', 'solid');
    });

    test('the dot is where you are', async ({ page }) => {
      const diagram = await open(page, id);
      expect(await distance(page)).toBeLessThan(4);
      await follow(page, diagram, async () => {
        expect(await distance(page)).toBeLessThan(4);
      });
    });

    test('the dot is there at once when motion is reduced', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const diagram = await open(page, id);
      const labels = partsOf(diagram).map((part) => part.label);
      // Looked at in the same moment as the click, before another frame is drawn
      const distances = await page.evaluate((labels) => {
        const buttons = [...document.querySelectorAll<HTMLElement>('#architecture [aria-pressed]')];
        return labels.map((label) => {
          const part = buttons.find((other) => other.textContent === label)!;
          part.click();
          const [dot, box] = [document.querySelector('.you')!.getBoundingClientRect(), part.getBoundingClientRect()];
          return Math.hypot(dot.left + dot.width / 2 - box.left, dot.top + dot.height / 2 - box.top);
        });
      }, labels);
      expect(distances).toHaveLength(labels.length);
      expect(Math.max(...distances)).toBeLessThan(4);
    });

    test('each step is announced once', async ({ page }) => {
      const diagram = await open(page, id);
      const region = panel(page).locator('[aria-live="polite"][aria-atomic="true"]');
      await expect(region).toHaveCount(1);
      await expect(section(page).locator('[aria-live], [role="status"], [role="alert"]')).toHaveCount(1);
      await region.evaluate((el) => {
        const heard: string[] = [];
        Object.assign(window, { heard });
        // Anything added inside the region is read out, so a step may only add one thing
        new MutationObserver((changes) => {
          for (const { type, addedNodes } of changes)
            if (type === 'characterData') heard.push('a change of letters');
            else for (const node of addedNodes) heard.push(node.textContent!.replace(/\s+/g, ' ').trim());
        }).observe(el, { subtree: true, childList: true, characterData: true });
      });
      const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
      const labels = new Map(partsOf(diagram).map((part) => [part.id, part.label]));
      const expected: string[] = [];
      await follow(page, diagram, async ({ part, title, text }, index) => {
        expected.push(`Step ${index + 1} of ${diagram.steps.length}, ${labels.get(part)}. ${title} ${text}`);
        await expect.poll(heard).toEqual(expected);
      });
      await button(page, 'Done').click();
      const last = partsOf(diagram).find((part) => part.id === diagram.steps.at(-1)!.part)!;
      expected.push(`${last.label} ${last.text}`);
      await expect.poll(heard).toEqual(expected);
      // Choosing the part already explained changes nothing, so nothing is said
      await button(page, last.label).click();
      await settle(page);
      expect(await heard()).toEqual(expected);
    });

    for (const size of [null, ...sideways])
      test(`the panel never covers the part${size ? ` on a phone held sideways, ${size.join(' by ')}` : ''}`, async ({ page, isMobile }) => {
        test.skip(!isMobile && size !== null, 'for phones');
        if (size) await page.setViewportSize({ width: size[0], height: size[1] });
        const diagram = await open(page, id);
        await expect(page.locator('.toc')).toBeVisible({ visible: !isMobile });
        await button(page, diagram.follow).scrollIntoViewIfNeeded();
        await follow(page, diagram, async (step) => {
          expect(await clearance(page), step.title).toEqual(clear);
        });
        // And all the way back up
        for (const step of diagram.steps.slice(0, -1).reverse()) {
          await button(page, 'Back').click();
          await settle(page);
          expect(await clearance(page), step.title).toEqual(clear);
        }
      });

    test('a part chosen by hand is in view with its explanation, wherever it was', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, id);
      await page.addScriptTag({ content: `${look}` });
      for (const [width, height] of [...sideways, [320, 568], [360, 740], [821, 740], [1366, 650]] as const) {
        await page.setViewportSize({ width, height });
        const covered = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('#architecture .part button')].flatMap((part) =>
            (['start', 'center', 'end'] as const).flatMap((block) => {
              part.scrollIntoView({ block });
              part.click();
              const found = look();
              return found.part && found.title && found.button ? [] : [{ name: part.textContent, block, ...found }];
            }),
          ),
        );
        expect(covered, `${width} by ${height}`).toEqual([]);
      }
    });

    test('nothing below it moves, whatever the panel says', async ({ page }) => {
      const diagram = await open(page, id);
      const sizes = [[1366, 650], [1024, 768], [821, 740], [863, 360], [740, 360], [533, 320], [360, 740], [320, 568]] as const;
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        const heights = await page.evaluate(
          ({ labels, steps }) => {
            const find = (name: string) =>
              [...document.querySelectorAll<HTMLElement>('#architecture button')].find((el) => el.textContent!.trim() === name)!;
            const measure = () => `${document.documentElement.scrollHeight} ${document.querySelector('.panel')!.getBoundingClientRect().height}`;
            const found = labels.map((label) => (find(label).click(), measure()));
            find(steps.follow).click();
            for (let i = 1; i < steps.count; i++) found.push(measure(), (find('Next').click(), measure()));
            find('Done').click();
            return [...new Set([...found, measure()])];
          },
          { labels: partsOf(diagram).map((part) => part.label), steps: { follow: diagram.follow, count: diagram.steps.length } },
        );
        expect(heights, `${width} by ${height}`).toHaveLength(1);
      }
    });

    test('no dot or number touches the words', async ({ page }) => {
      await open(page, id);
      for (const [width, height] of [[1366, 650], [1024, 768], [821, 740], [863, 360], [740, 360], [568, 320], [533, 320], [360, 740], [320, 568]] as const) {
        await page.setViewportSize({ width, height });
        const { touching, spilling } = await page.evaluate(() => {
          const letters = [...document.querySelectorAll('#architecture .layer h3, #architecture .part button')].flatMap((el) =>
            [...el.textContent!].map((letter, at) => {
              const range = document.createRange();
              range.setStart(el.firstChild!, at);
              range.setEnd(el.firstChild!, at + 1);
              const { left, right, top, bottom, height } = range.getBoundingClientRect();
              // A letter doesn't fill the height of its line, and only some reach below it
              return { text: el.textContent!, left, right, top: top + height * 0.2, bottom: bottom - height * (/[gjpqyQ,]/.test(letter) ? 0.04 : 0.23) };
            }),
          );
          const parts = [...document.querySelectorAll('.part')];
          const radius = document.querySelector<HTMLElement>('.you')!.offsetWidth / 2 + 2;
          const touching = parts.flatMap((part) => {
            const corner = part.getBoundingClientRect();
            const [x, y] = [corner.left + 2, corner.top + 2];
            const isInCorner = (letter: (typeof letters)[number]) =>
              letter.left < corner.left + 15 && letter.right > corner.left && letter.top < corner.top + 15 && letter.bottom > corner.top;
            return letters
              .filter((letter) => isInCorner(letter) || Math.hypot(Math.max(letter.left - x, 0, x - letter.right), Math.max(letter.top - y, 0, y - letter.bottom)) < radius)
              .map((letter) => `the dot on ${part.textContent!.trim()} touches ${letter.text}`);
          });
          const spilling = parts.flatMap((part) => {
            const inner = part.querySelector('button')!;
            return inner.scrollWidth > inner.clientWidth || inner.scrollHeight > inner.clientHeight ? [inner.textContent!] : [];
          });
          return { touching, spilling };
        });
        expect({ touching, spilling }, `${width} by ${height}`).toEqual({ touching: [], spilling: [] });
      }
    });

    test('quick hands end on the right part', async ({ page }) => {
      const diagram = await open(page, id);
      const labels = new Map(partsOf(diagram).map((part) => [part.id, part.label]));
      const press = (name: string, times = 1) =>
        page.evaluate(
          ({ name, times }) => {
            for (let i = 0; i < times; i++)
              [...document.querySelectorAll<HTMLElement>('#architecture button')].find((el) => el.textContent!.trim() === name)!.click();
          },
          { name, times },
        );
      await press(diagram.follow);
      await press('Next', 3);
      await settle(page);
      await expectPart(page, labels.get(diagram.steps[3]!.part)!);
      expect(await clearance(page)).toEqual(clear);

      // A part chosen while the dot is on its way to another
      await press('Next');
      await page.waitForTimeout(60);
      await press(partsOf(diagram)[0]!.label);
      await settle(page);
      await expectPart(page, partsOf(diagram)[0]!.label);
      await expect(button(page, diagram.follow)).toBeVisible();
    });

    test('turning the phone keeps the step', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'for phones');
      const diagram = await open(page, id);
      const labels = new Map(partsOf(diagram).map((part) => [part.id, part.label]));
      await button(page, diagram.follow).click();
      for (const [index, size] of [{ width: 740, height: 360 }, { width: 360, height: 740 }, { width: 740, height: 360 }].entries()) {
        await button(page, 'Next').click();
        await page.waitForTimeout(80);
        await page.setViewportSize(size);
        await settle(page);
        await expectPart(page, labels.get(diagram.steps[index + 1]!.part)!);
        expect(await clearance(page)).toEqual(clear);
        await expect(section(page).locator('.you')).toHaveText(`${index + 2}`);
      }
    });

    test('turning the phone keeps the step when the page is told before it has its new width', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'for phones');
      // A busy phone can send the resize event first, and it doesn't send another
      await page.addInitScript(() => {
        let width = 0;
        addEventListener('DOMContentLoaded', () => (width = document.documentElement.clientWidth));
        addEventListener('resize', () => {
          const root = document.documentElement;
          const old = width;
          Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => old });
          requestAnimationFrame(() => {
            delete (root as { clientWidth?: number }).clientWidth;
            width = root.clientWidth;
          });
        });
      });
      const diagram = await open(page, id);
      await button(page, diagram.follow).click();
      for (const size of [{ width: 740, height: 360 }, { width: 360, height: 740 }, { width: 740, height: 360 }]) {
        await button(page, 'Next').click();
        await settle(page);
        await page.setViewportSize(size);
        await settle(page);
        expect(await clearance(page)).toEqual(clear);
      }
    });

    test('turning the phone keeps the step when the page scrolls before it says so', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'for phones');
      // Added before the page's own listeners, so they hear of a scroll in the new size first
      await page.addInitScript(() => addEventListener('resize', () => dispatchEvent(new Event('scroll'))));
      const diagram = await open(page, id);
      await button(page, diagram.follow).click();
      for (const size of [{ width: 740, height: 360 }, { width: 360, height: 740 }, { width: 740, height: 360 }]) {
        await button(page, 'Next').click();
        await settle(page);
        await page.setViewportSize(size);
        await settle(page);
        expect(await clearance(page)).toEqual(clear);
      }
    });

    test('Next stays under a thumb', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'for phones');
      const diagram = await open(page, id);
      const places: number[] = [];
      await follow(page, diagram, async () => {
        places.push(await section(page).locator('.step-on').evaluate((el) => el.getBoundingClientRect().top));
      });
      expect(places).toHaveLength(diagram.steps.length);
      expect(Math.max(...places) - Math.min(...places)).toBeLessThan(1);
    });

    test('the contents list stays on Architecture', async ({ page, isMobile }) => {
      test.skip(isMobile, 'phones have no contents list');
      const diagram = await open(page, id);
      const contents = page.getByRole('navigation', { name: 'On this page' });
      await contents.getByRole('link', { name: 'Architecture' }).click();
      await settle(page);
      await follow(page, diagram, async (step) => {
        expect(await contents.locator('[aria-current]').allTextContents(), step.title).toEqual(['Architecture']);
      });
    });

    test.describe('without JavaScript', () => {
      test.use({ javaScriptEnabled: false });

      test('a list says it all', async ({ page }) => {
        await page.goto(`/projects/${id}/`);
        const diagram: Diagram = JSON.parse((await page.locator('script[data-diagram-data]').textContent())!);
        await expect(section(page).locator('.arch')).toBeHidden();
        await expect(section(page).getByRole('button')).toHaveCount(0);
        for (const layer of diagram.layers) await expect(section(page).getByRole('heading', { name: layer.name, exact: true })).toBeVisible();
        await expect(section(page).getByRole('term')).toHaveText(partsOf(diagram).map((part) => part.label));
        await expect(section(page).getByRole('definition')).toHaveText(partsOf(diagram).map((part) => part.text));
        // Its last line says to select a part, and there's nothing to select
        for (const line of diagram.intro.slice(0, -1)) await expect(page.getByText(line)).toBeVisible();
        await expect(page.getByText(diagram.intro.at(-1)!)).toBeHidden();
      });
    });
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  // The list goes down the page, so nothing is on the left or the right
  test('Login System says how its sides meet, and not where they are', async ({ page }) => {
    await page.goto('/projects/login-system/');
    await expect(section(page).getByText('One side reaches into the other in only one place')).toBeVisible();
    await expect(section(page).getByText('on the left')).toBeHidden();
  });
});

test('a screen too low for everything keeps the title and the button', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'for phones');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The outer screen of a folding phone
  await page.setViewportSize({ width: 322, height: 308 });
  for (const id of projects) {
    const diagram = await open(page, id);
    for (const { label } of partsOf(diagram)) {
      await button(page, label).evaluate((el: HTMLElement) => el.click());
      expect(await clearance(page), label).toMatchObject({ title: true, button: true });
    }
  }
});

test('double-clicking the follow button only starts it, and clicking past the end only ends it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a mouse');
  // Tall enough to show the whole diagram, so the page has no reason to scroll away from the mouse
  await page.setViewportSize({ width: 1366, height: 1100 });
  // The button and the steps take each other's place at once, so a quick click always lands on one of them
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const diagram = await open(page, 'precision-arena');
  await button(page, diagram.follow).scrollIntoViewIfNeeded();
  await settle(page);
  const start = (await button(page, diagram.follow).boundingBox())!;
  // Where Next will be
  const [x, y] = [start.x + start.width - 20, start.y + start.height / 2];
  const step = (number: number) => expect(page.getByRole('progressbar', { name: `Step ${number} of 6`, exact: true })).toHaveCount(1);
  const pause = () => page.waitForTimeout(500);

  await page.mouse.dblclick(x, y);
  await step(1);
  await pause();
  await page.mouse.click(x, y, { clickCount: 3 });
  await step(4);
  await pause();
  // Two more steps, Done, and three clicks too many
  await page.mouse.click(x, y, { clickCount: 6 });
  await expect(button(page, diagram.follow)).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await pause();
  await page.mouse.click(x, y);
  await step(1);
});

test('steady clicking in one spot walks on', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a mouse');
  await page.setViewportSize({ width: 1366, height: 1100 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const diagram = await open(page, 'precision-arena');
  await button(page, diagram.follow).scrollIntoViewIfNeeded();
  const start = (await button(page, diagram.follow).boundingBox())!;
  for (const gap of [250, 350]) {
    for (let click = 0; click < 5; click++) {
      await page.mouse.click(start.x + start.width - 20, start.y + start.height / 2);
      await page.waitForTimeout(gap);
    }
    // The second click may belong to the follow button. The rest are for Next.
    const step = await page.getByRole('progressbar').getAttribute('aria-valuenow');
    expect(Number(step), `${gap} ms apart`).toBeGreaterThanOrEqual(4);
    await page.waitForTimeout(500);
    await button(page, partsOf(diagram)[0]!.label).click();
  }
});

test('nothing of the dot shows beside the panel it passes under', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'for phones');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const id of projects) {
    const diagram = await open(page, id);
    await button(page, diagram.layers[2]!.parts[0]!.label).click();
    const clip = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      scrollBy(0, box('.you').top - box('.sheet:not(.room)').top - 40);
      const [dot, sheet] = [box('.you'), box('.sheet:not(.room)')];
      if (dot.top < sheet.top || dot.bottom > sheet.bottom) throw new Error("the dot isn't under the panel");
      return { x: 0, y: sheet.top, width: sheet.left, height: sheet.height };
    });
    const withDot = await page.screenshot({ clip });
    await page.addStyleTag({ content: '.you { visibility: hidden }' });
    expect(withDot.equals(await page.screenshot({ clip })), id).toBe(true);
  }
});

test('a part chosen while the page is scrolling to another stays in view', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'for phones');
  const diagram = await open(page, 'precision-arena');
  const last = partsOf(diagram).at(-1)!.label;
  await button(page, last).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  // The first step is far above, and the page hasn't moved yet when the part is chosen
  await section(page).evaluate((el) => {
    el.querySelector<HTMLElement>('.follow')!.click();
    [...el.querySelectorAll<HTMLElement>('.part button')].at(-1)!.click();
  });
  await settle(page);
  await expectPart(page, last);
  expect(await clearance(page)).toEqual(clear);
});

test('a part reached with Tab is never behind the panel', async ({ page, isMobile }) => {
  test.skip(isMobile, 'for a keyboard');
  // A small window, or a laptop zoomed in, has the panel under the diagram too
  await page.setViewportSize({ width: 700, height: 650 });
  const diagram = await open(page, 'quercus-tracker');
  await button(page, partsOf(diagram)[0]!.label).focus();
  for (const { label } of partsOf(diagram)) {
    await expect(button(page, label)).toBeFocused();
    await settle(page);
    const { part, sheet } = await page.evaluate(() => ({
      part: document.activeElement!.getBoundingClientRect().toJSON() as DOMRect,
      sheet: document.querySelector('.sheet:not(.room)')!.getBoundingClientRect().toJSON() as DOMRect,
    }));
    expect(part.top, label).toBeGreaterThan(78);
    expect(part.bottom, label).toBeLessThan(sheet.top);
    await page.keyboard.press('Tab');
  }
});

test.describe('coming back to the window', () => {
  // All three run in the page. The visitor has scrolled on, and the focus is still on something in the diagram.
  const scrollOn = () => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
  const startExample = () => document.querySelector<HTMLElement>('.follow')!.click();
  const lookAtFocus = () => {
    const el = document.activeElement!;
    const { top, bottom } = el.getBoundingClientRect();
    return { isPart: !!el.closest('.part'), isStep: el.matches('.step-on'), isMarked: el.matches(':focus-visible'), scrollY, isInView: top > 0 && bottom < innerHeight };
  };

  test('leaves the page where it is, with a real change of tab', async ({ page, browserName, baseURL }) => {
    test.skip(browserName !== 'chromium', "no other browser lets a test take the focus away, so there it's imitated below");
    const tab = await openRealTabs(`${baseURL}/projects/precision-arena/`, page.viewportSize()!);
    const expectSamePlace = async (focused: object) => {
      await tab.evaluate(scrollOn);
      await tab.evaluate(untilStill);
      const before = await tab.evaluate(lookAtFocus);
      expect(before).toMatchObject({ ...focused, isMarked: true, isInView: false });
      await tab.leaveAndReturn();
      await tab.evaluate(untilStill);
      expect.soft(await tab.evaluate(lookAtFocus)).toEqual(before);
    };
    try {
      for (let presses = 0; presses < 30 && !(await tab.evaluate(lookAtFocus)).isPart; presses++) await tab.pressTab();
      await expectSamePlace({ isPart: true });
      // From there, Tab brings the part it reaches into view again
      await tab.pressTab();
      await expect.poll(() => tab.evaluate(lookAtFocus)).toMatchObject({ isPart: true, isInView: true });
      await tab.evaluate(startExample);
      await expectSamePlace({ isStep: true });
    } finally {
      await tab.close();
    }
  });

  test('leaves the page where it is, with the same events', async ({ page }) => {
    const diagram = await open(page, 'precision-arena');
    const [first, second] = partsOf(diagram).map(({ label }) => button(page, label));
    const expectSamePlace = async (focused: object) => {
      await page.evaluate(scrollOn);
      await settle(page);
      const before = await page.evaluate(lookAtFocus);
      expect(before).toMatchObject({ ...focused, isMarked: true, isInView: false });
      await imitateTabs(page, 'leave');
      await imitateTabs(page, 'return');
      await settle(page);
      expect.soft(await page.evaluate(lookAtFocus)).toEqual(before);
    };
    await page.keyboard.press('Tab');
    await first!.focus();
    await expectSamePlace({ isPart: true });
    await second!.focus();
    await expect.poll(() => page.evaluate(lookAtFocus)).toMatchObject({ isPart: true, isInView: true });
    await page.evaluate(startExample);
    await expectSamePlace({ isStep: true });
  });
});

test('the dot arrives even if no frame is ever drawn', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 1;
  });
  const diagram = await open(page, 'wintrade');
  const first = partsOf(diagram)[0]!.label;
  await button(page, first).evaluate((el: HTMLElement) => el.click());
  await expect.poll(() => distance(page)).toBeLessThan(4);
  await expect(section(page).locator('[aria-pressed="true"]')).toHaveText([first]);
});
