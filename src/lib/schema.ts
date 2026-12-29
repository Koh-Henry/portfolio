import { z } from 'astro/zod';
import { contrast } from './contrast';
import { curly } from './curly';

const text = z.string().min(1);
/** What a visitor reads */
const words = text.transform(curly);
const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "A color is written '#RRGGBB'");

export const paletteSchema = z
  .strictObject({ ground: color, ink: color, dot: color, onDot: color })
  .superRefine((palette, context) => {
    const pairs = [
      ['ink', 'ink on ground', palette.ink, palette.ground],
      ['onDot', 'label on dot', palette.onDot, palette.dot],
    ] as const;
    for (const [field, pair, front, back] of pairs) {
      const ratio = contrast(front, back);
      // WCAG AA for body text
      if (ratio < 4.5) context.addIssue({ code: 'custom', path: [field], message: `${pair} is ${ratio.toFixed(1)}:1, and needs 4.5:1` });
    }
  });

const part = z.strictObject({ id: text, label: words, text: words });

export const diagramSchema = z
  .strictObject({
    intro: z.array(words).min(1),
    follow: words,
    example: words,
    start: text,
    layers: z.array(z.strictObject({ name: words, parts: z.array(part).min(1).max(4) })).min(1),
    steps: z.array(z.strictObject({ part: text, title: words, text: words })).min(1),
  })
  .superRefine((diagram, context) => {
    const problem = (path: PropertyKey[], message: string) => context.addIssue({ code: 'custom', path, message });
    const ids = new Set<string>();
    for (const { id } of diagram.layers.flatMap((layer) => layer.parts)) {
      if (ids.has(id)) problem(['layers'], `Two parts are called ${id}`);
      ids.add(id);
    }
    if (!ids.has(diagram.start)) problem(['start'], `There is no part called ${diagram.start}`);
    diagram.steps.forEach((step, index) => {
      if (!ids.has(step.part)) problem(['steps', index, 'part'], `There is no part called ${step.part}`);
    });
  });

export type Diagram = z.infer<typeof diagramSchema>;

// Astro passes its own image() in, which only exists inside a build
export const projectSchema = <Image extends z.ZodType>(image: () => Image) =>
  z
    .strictObject({
      title: words,
      summary: words,
      card: words,
      // One thing it achieved, for its card
      result: words,
      line: words,
      // What I did myself. A project made with others needs it.
      part: words.optional(),
      with: words.optional(),
      when: words,
      stack: z.array(words).min(1),
      repo: z.url().optional(),
      order: z.number(),
      team: z.boolean(),
      palette: paletteSchema,
      hero: z.strictObject({ src: image(), alt: words, focus: z.enum(['center', 'left']) }).optional(),
      front: image().optional(),
      overview: z.array(words).min(1).max(2),
      // The keys are headings, and Markdown curls those
      shortHeadings: z.record(words, words).optional(),
      diagram: diagramSchema,
      draft: z.boolean().default(false),
    })
    .superRefine((project, context) => {
      if (!project.hero && !project.front)
        context.addIssue({ code: 'custom', path: ['front'], message: 'A project with no hero needs a front picture' });
      if (project.team && !project.part)
        context.addIssue({ code: 'custom', path: ['part'], message: 'A team project needs a part, which says what I did' });
    });

export type Project = z.infer<ReturnType<typeof projectSchema>>;

export const jobSchema = z.strictObject({
  place: words,
  role: words,
  dates: words,
  order: z.number(),
  line: words,
  short: words,
  shortLine: words,
});
