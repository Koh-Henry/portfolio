import { defineConfig, fontProviders } from 'astro/config';
import { satteri } from '@astrojs/markdown-satteri';
import { curlyHtml } from './src/lib/curly.ts';

const local = (name, cssVariable, file, weight, fallbacks, stretch) => ({
  provider: fontProviders.local(), name, cssVariable, fallbacks,
  options: { variants: [{ src: [file], weight, style: 'normal', ...(stretch && { stretch }) }] },
});

// A picture in Markdown gets the same frame as every other picture
const framePictures = {
  name: 'frame-pictures',
  element: {
    filter: ['p'],
    visit(node, context) {
      const [picture, ...others] = node.children;
      if (picture?.tagName === 'img' && !others.length) context.setProperty(node, 'className', ['pic']);
    },
  },
};

// smartPunctuation leaves HTML in Markdown alone, and the tables are HTML
const curlyTables = {
  name: 'curly-tables',
  raw: (node) => ({ type: 'raw', value: curlyHtml(node.value) }),
};

// Code that two pages share becomes a file of its own, and formal pages wait for no script file.
// So the diagram gets its own copy of the two files it shares with the creative side.
const ownCopies = {
  name: 'own-copies',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!/\/(spring|focus)$/.test(source) || !importer?.endsWith('/scripts/arch-diagram.ts')) return;
    const shared = await this.resolve(source, importer, { ...options, skipSelf: true });
    return shared && `${shared.id}?formal`;
  },
};

export default defineConfig({
  // Vercel sets this to the site's real address, without https://
  site: process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:4321',
  trailingSlash: 'always',
  compressHTML: true, // Astro 7's default removes spaces between inline elements
  vite: {
    plugins: [ownCopies],
    // Scripts up to 64 KB go in the page, not the usual 4. The diagram's has to for the reason above, and HENRY's has to fit
    // the name before the first paint, in whatever font is there.
    build: { assetsInlineLimit: (file, content) => (file.endsWith('.js') ? content.length < 65_536 : undefined) },
  },
  markdown: { processor: satteri({ hastPlugins: [framePictures, curlyTables], features: { smartPunctuation: { quotes: true, dashes: false, ellipses: false } } }) },
  fonts: [
    local('EB Garamond', '--font-formal', '@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2', '400 800', ['Sized Noto Serif', 'serif']),
    local('Anybody', '--font-creative', '@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2', '100 900', ['sans-serif'], '50% 150%'),
  ],
});
