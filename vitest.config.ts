/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

export default getViteConfig({
  // Without css, Vitest hands tests an empty string for every stylesheet
  test: { include: ['tests/unit/**/*.test.ts'], css: true },
});
