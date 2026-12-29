import { z } from 'astro/zod';
import { describe, expect, test } from 'vitest';
import { diagramSchema, jobSchema, projectSchema } from '../../src/lib/schema';

// Astro's image() only exists inside a build
const schema = projectSchema(() => z.any());

const layer = (name: string, ids: string[]) => ({
  name,
  parts: ids.map((id) => ({ id, label: id, text: 'What it does.' })),
});

const validDiagram = () => ({
  intro: ['Select any part.'],
  follow: 'Follow one shot',
  example: 'One shot',
  start: 'server',
  layers: [layer('Game', ['game']), layer('Server', ['server'])],
  steps: [{ part: 'game', title: 'You click', text: 'The game sends it.' }],
});

const valid = () => ({
  title: 'PrecisionArena',
  summary: 'An aim trainer.',
  card: 'Aim trainer',
  result: 'Faster rounds.',
  line: 'Aim trainer.',
  part: 'The server',
  when: 'Nov 2026 – now',
  stack: ['C#'],
  order: 1,
  team: true,
  palette: { ground: '#F6CBD4', ink: '#4A0F24', dot: '#2DC92A', onDot: '#4A0F24' },
  hero: { src: 'picture', alt: 'A result.', focus: 'center' },
  overview: ['Click targets.'],
  diagram: validDiagram(),
});

const parse = (project: unknown) => schema.safeParse(project);
const issues = (result: { error?: z.ZodError }) =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n');
const message = (project: unknown) => issues(parse(project));
const diagramMessage = (diagram: unknown) => issues(diagramSchema.safeParse(diagram));
const omit = (object: object, field: string) => Object.fromEntries(Object.entries(object).filter(([key]) => key !== field));

test('accepts a complete project', () => expect(parse(valid()).success).toBe(true));

test.each(['title', 'summary', 'card', 'result', 'line', 'when', 'stack', 'order', 'team', 'palette', 'overview', 'diagram'])(
  'refuses a project with no %s',
  (field) => expect(parse(omit(valid(), field)).success).toBe(false),
);

test('curls the words a visitor reads, and leaves names for code alone', () => {
  const typed = "It's here";
  const read = 'It’s here';
  const { diagram, hero, ...project } = parse({
    ...valid(),
    ...Object.fromEntries(['title', 'summary', 'card', 'result', 'line', 'with', 'part', 'when'].map((field) => [field, typed])),
    stack: [typed],
    hero: { ...valid().hero, alt: typed },
    overview: [typed],
    shortHeadings: { [typed]: typed },
    diagram: {
      intro: [typed], follow: typed, example: typed, start: "it's",
      layers: [{ name: typed, parts: [{ id: "it's", label: typed, text: typed }] }],
      steps: [{ part: "it's", title: typed, text: typed }],
    },
  }).data!;
  expect(project).toMatchObject({
    title: read, summary: read, card: read, result: read, line: read, with: read, part: read, when: read, stack: [read], overview: [read], shortHeadings: { [read]: read },
  });
  expect(hero!.alt).toBe(read);
  expect(diagram).toEqual({
    intro: [read], follow: read, example: read, start: "it's",
    layers: [{ name: read, parts: [{ id: "it's", label: read, text: read }] }],
    steps: [{ part: "it's", title: read, text: read }],
  });
});

test('refuses a misspelled field', () => expect(parse({ ...valid(), sumary: 'x' }).success).toBe(false));

test('a project with no picture needs a front', () => {
  expect(parse({ ...valid(), hero: undefined }).success).toBe(false);
  expect(parse({ ...valid(), hero: undefined, front: 'x' }).success).toBe(true);
});

test('a team project says which part was mine', () => {
  expect(message(omit(valid(), 'part'))).toMatch(/part/);
  expect(parse({ ...omit(valid(), 'part'), team: false }).success).toBe(true);
});

test('refuses colors nobody can read', () => {
  expect(message({ ...valid(), palette: { ...valid().palette, ink: '#E8A0B0' } })).toMatch(/ink on ground/);
  expect(message({ ...valid(), palette: { ...valid().palette, onDot: '#FFFFFF' } })).toMatch(/label on dot/); // white on green
});

test.each([
  ['a step for a missing part', { steps: [{ part: 'ghost', title: 'T', text: 't' }] }, /ghost/],
  ['a missing starting part', { start: 'ghost' }, /ghost/],
  ['two parts with one id', { layers: [layer('One', ['twin', 'twin'])], start: 'twin' }, /twin/],
  ['a layer with five parts', { layers: [layer('One', ['a', 'b', 'c', 'd', 'e'])] }, /layers/],
])('refuses %s', (_, change, text) => expect(diagramMessage({ ...validDiagram(), ...change })).toMatch(text));

describe('jobs', () => {
  const job = { place: 'A library', role: 'Developer', dates: 'Sep 2026 – now', order: 1, line: 'Pages.', short: 'Library', shortLine: 'Pages.' };

  test('accepts a complete job', () => expect(jobSchema.safeParse(job).success).toBe(true));
  test('curls its words', () => {
    const words = Object.fromEntries(Object.keys(job).filter((field) => field !== 'order').map((field) => [field, "It's"]));
    expect(jobSchema.parse({ ...words, order: 1 })).toEqual({ ...Object.fromEntries(Object.keys(words).map((field) => [field, 'It’s'])), order: 1 });
  });
  test.each(Object.keys(job))('refuses a job with no %s', (field) => expect(jobSchema.safeParse(omit(job, field)).success).toBe(false));
});
