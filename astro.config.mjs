import { defineConfig, fontProviders } from 'astro/config';
import { satteri } from '@astrojs/markdown-satteri';

const local = (name, cssVariable, file, weight, fallback, stretch) => ({
  provider: fontProviders.local(), name, cssVariable, fallbacks: [fallback],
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

// Code that two pages share becomes a file of its own, and formal pages wait for no script file.
// So the creative side gets its own copy of the one thing they share.
const ownSpring = {
  name: 'own-spring',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.endsWith('/lib/spring') || !/\/scripts\/(henry|stage)\.ts$/.test(importer ?? '')) return;
    const spring = await this.resolve(source, importer, { ...options, skipSelf: true });
    return spring && `${spring.id}?creative`;
  },
};

export default defineConfig({
  // Vercel sets this to the site's real address, without https://
  site: process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:4321',
  trailingSlash: 'always',
  compressHTML: true, // Astro 7's default removes spaces between inline elements
  vite: {
    plugins: [ownSpring],
    // Scripts up to 64 KB go in the page, not the usual 4. The diagram's has to for the reason above, and HENRY's has to fit
    // the name before the first paint, in whatever font is there.
    build: { assetsInlineLimit: (file, content) => (file.endsWith('.js') ? content.length < 65_536 : undefined) },
  },
  markdown: { processor: satteri({ hastPlugins: [framePictures], features: { smartPunctuation: false } }) },
  fonts: [
    local('EB Garamond', '--font-formal', '@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2', '400 800', 'serif'),
    local('Anybody', '--font-creative', '@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2', '100 900', 'sans-serif', '50% 150%'),
  ],
});
