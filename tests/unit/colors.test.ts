import { expect, test } from 'vitest';
import formalCss from '../../src/styles/formal.css?raw';
import creativeCss from '../../src/styles/creative.css?raw';
import { contrast } from '../../src/lib/contrast';

// --on-dot: #16284C  ->  { onDot: '#16284C' }. Only six-digit colors are read.
const colors = (block: string) =>
  Object.fromEntries(
    [...block.matchAll(/--([a-z-]+)\s*:\s*(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi)].map(([, name, hex]) => [
      name!.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()),
      hex!.length === 4 ? '#' + [...hex!.slice(1)].map((c) => c + c).join('') : hex!,
    ]),
  );

const rootBlock = (css: string) => css.match(/:root[^{]*\{([^}]*)\}/)![1]!;

// The first :root is light. The one after "prefers-color-scheme: dark" overrides it.
function tokens(theme: string) {
  const light = colors(rootBlock(formalCss));
  if (theme === 'light') return light;
  const dark = formalCss.split(/prefers-color-scheme:\s*dark/)[1]!;
  return { ...light, ...colors(rootBlock(dark)) };
}

const inks = () => colors(rootBlock(creativeCss));

test('measures contrast', () => expect(contrast('#16284C', '#FFFFFF')).toBeCloseTo(14.56, 1));

test.each(['light', 'dark'])('%s formal colors are readable', (theme) => {
  const c = tokens(theme);
  for (const bg of [c.page!, c.card!, c.raised!]) {
    expect(contrast(c.text!, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.muted!, bg)).toBeGreaterThanOrEqual(4.5);
  }
  expect(contrast(c.onDot!, c.dot!)).toBeGreaterThanOrEqual(4.5);
});

test('creative colors are readable', () => {
  const c = inks();
  expect(contrast(c.i!, c.g!)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(c.i!, c.o!)).toBeGreaterThanOrEqual(3); // large bold text only
});
