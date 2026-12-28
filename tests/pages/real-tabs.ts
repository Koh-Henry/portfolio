import { chromium, expect, type Page } from '@playwright/test';

type Answer = { result?: unknown; error?: { message: string } };
type Evaluated = { result: { value: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } };

/**
 * A page that really loses the focus to another tab, and gets it back. Playwright keeps every page it manages focused, so
 * these two are in a browser context it doesn't know. It takes the full Chromium: the small one never moves the focus.
 */
export async function openRealTabs(url: string, { width, height }: { width: number; height: number }) {
  const browser = await chromium.launch({ channel: 'chromium' });
  const root = await browser.newBrowserCDPSession();
  const { browserContextId } = await root.send('Target.createBrowserContext');
  const waiting = new Map<number, (answer: Answer) => void>();
  root.on('Target.receivedMessageFromTarget', ({ message }) => {
    const { id, ...answer } = JSON.parse(message);
    waiting.get(id)?.(answer);
    waiting.delete(id);
  });

  const { targetId: other } = await root.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { targetId } = await root.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await root.send('Target.attachToTarget', { targetId, flatten: false });
  let last = 0;
  const send = async <T>(method: string, params = {}) => {
    const id = ++last;
    const answered = new Promise<Answer>((done) => waiting.set(id, done));
    await root.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
    const { result, error } = await answered;
    if (error) throw new Error(`${method}: ${error.message}`);
    return result as T;
  };

  const evaluate = async <T, A>(run: (arg: A) => T, arg?: A) => {
    const expression = `(${run})(${JSON.stringify(arg)})`;
    const { result, exceptionDetails: failure } = await send<Evaluated>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (failure) throw new Error(failure.exception?.description ?? failure.text);
    return result.value as Awaited<T>;
  };
  const twoFrames = () => evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

  await root.send('Target.activateTarget', { targetId });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await expect.poll(() => evaluate((url) => location.href === url && document.readyState === 'complete', url).catch(() => false)).toBe(true);
  await evaluate(() => document.fonts.ready.then(() => {}));

  return {
    evaluate,
    twoFrames,
    async pressTab({ shift = false } = {}) {
      const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 };
      for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, ...key });
      await twoFrames();
    },
    async leaveAndReturn() {
      for (const [front, state] of [[other, 'false hidden'], [targetId, 'true visible']] as const) {
        await root.send('Target.activateTarget', { targetId: front });
        await expect.poll(() => evaluate(() => `${document.hasFocus()} ${document.visibilityState}`)).toBe(state);
      }
      await twoFrames();
    },
    close: () => browser.close(),
  };
}

/**
 * For the browsers that never let a test take the focus away: the same events in the same order as from a real change of tab.
 * The window is the last to lose the focus, and the first to get it.
 */
export const imitateTabs = (page: Page, change: 'leave' | 'return') =>
  page.evaluate((change) => {
    const had = document.activeElement!;
    const events = [[had, 'blur'], [had, 'focusout'], [window, 'blur'], [window, 'focus'], [had, 'focus'], [had, 'focusin']] as const;
    for (const [to, type] of change === 'leave' ? events.slice(0, 3) : events.slice(3))
      if (to !== document.body) to.dispatchEvent(new FocusEvent(type, { bubbles: type.length > 5 }));
  }, change);
