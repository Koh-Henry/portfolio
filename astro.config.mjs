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

export default defineConfig({
  // Vercel sets this to the site's real address, without https://
  site: process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:4321',
  trailingSlash: 'always',
  compressHTML: true, // Astro 7's default removes spaces between inline elements
  // Formal pages wait for no script file, and the diagram's script is just over the usual 4 KB
  vite: { build: { assetsInlineLimit: (file, content) => (file.endsWith('.js') ? content.length < 8192 : undefined) } },
  markdown: { processor: satteri({ hastPlugins: [framePictures], features: { smartPunctuation: false } }) },
  fonts: [
    local('EB Garamond', '--font-formal', '@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2', '400 800', 'serif'),
    local('Anybody', '--font-creative', '@fontsource-variable/anybody/files/anybody-latin-standard-normal.woff2', '100 900', 'sans-serif', '50% 150%'),
  ],
});
