// Draws the pictures that are made from a page. Run with: npm run images
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 735 } });
  await page.goto(new URL('images/login-front.html', import.meta.url).href);
  // Without this a missing font file would quietly leave a system font in the picture
  const loaded = await page.evaluate(async () => (await document.fonts.load('900 118px Slab')).length);
  if (!loaded) throw new Error('The Anybody font did not load');
  const picture = fileURLToPath(new URL('../src/assets/pictures/login-front.webp', import.meta.url));
  const { size } = await sharp(await page.screenshot()).webp({ quality: 90 }).toFile(picture);
  if (size > 60_000) throw new Error(`login-front.webp is ${size} bytes, over 60 KB`);
  console.log(`login-front.webp: ${size} bytes`);
} finally {
  await browser.close();
}
