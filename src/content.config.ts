import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { jobSchema, projectSchema } from './lib/schema';

const markdownIn = (folder: string) => glob({ pattern: '*.md', base: `./src/content/${folder}` });

export const collections = {
  projects: defineCollection({ loader: markdownIn('projects'), schema: ({ image }) => projectSchema(image) }),
  experience: defineCollection({ loader: markdownIn('experience'), schema: jobSchema }),
};
