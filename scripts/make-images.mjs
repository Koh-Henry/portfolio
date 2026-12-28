// Draws the pictures that are made from a page. Run with: npm run images
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

/** `font` is one the page uses, as CSS writes it. `limit` is in bytes. */
const pictures = [
  { page: 'login-front', size: [1200, 735], font: '900 118px Slab', to: '../src/assets/pictures/login-front.webp', encode: (shot) => shot.webp({ quality: 90 }), limit: 60_000 },
  { page: 'share', size: [1200, 630], font: '400 150px Greeting', to: '../public/share.png', encode: (shot) => shot.png({ compressionLevel: 9 }), limit: 100_000 },
];

const browser = await chromium.launch();
try {
  for (const { page: name, size: [width, height], font, to, encode, limit } of pictures) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(new URL(`images/${name}.html`, import.meta.url).href);
    // Without this a missing font file would quietly leave a system font in the picture
    const loaded = await page.evaluate(async (font) => (await document.fonts.load(font)).length, font);
    if (!loaded) throw new Error(`The font in ${name}.html did not load`);
    const bytes = await encode(sharp(await page.screenshot())).toBuffer();
    if (bytes.length > limit) throw new Error(`${name} is ${bytes.length} bytes, over ${limit}`);
    await writeFile(fileURLToPath(new URL(to, import.meta.url)), bytes);
    console.log(`${to.split('/').at(-1)}: ${bytes.length} bytes`);
    await page.close();
  }
} finally {
  await browser.close();
}
