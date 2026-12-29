import { expect, test } from 'vitest';
import { cardCell, nextProject, pageProblems, sectionLinks, visibleProjects } from '../../src/lib/projects';
import type { Project } from '../../src/lib/schema';

const p = (id: string, order: number, draft = false) => ({ id, data: { order, draft } as Project });
const heading = (depth: number) => (text: string) => ({ depth, text, slug: text.toLowerCase().replace(/[^a-z ]/g, '').replaceAll(' ', '-') });
const h2 = heading(2);
const h3 = heading(3);

const withHero = { team: false, hero: { src: 'picture', alt: 'A result.', focus: 'center' } } as unknown as Project;
const noHero = { team: false, front: 'picture' } as unknown as Project;

test('leaves out drafts and sorts by order', () =>
  expect(visibleProjects([p('c', 3), p('a', 1), p('draft', 2, true)]).map((e) => e.id)).toEqual(['a', 'c']));

test('the last project leads back to the first', () =>
  expect([nextProject([p('a', 1), p('b', 2)], 'a').id, nextProject([p('a', 1), p('b', 2)], 'b').id]).toEqual(['b', 'a']));

test('the diagram comes first only when there is no picture', () => {
  expect(sectionLinks(withHero, [h2('Limits')]).map((l) => l.label)).toEqual(['Overview', 'Architecture', 'Limits']);
  expect(sectionLinks(noHero, []).map((l) => l.label)).toEqual(['Architecture', 'Overview']);
});

test('links point at the section ids', () =>
  expect(sectionLinks(withHero, [h2('What failed first')]).map((l) => l.id)).toEqual(['overview', 'architecture', 'what-failed-first']));

test('uses short headings and skips smaller ones', () =>
  expect(
    sectionLinks({ ...withHero, shortHeadings: { "Being right isn't enough": 'Skipped trades' } }, [
      h2("Being right isn't enough"),
      h3('Detail'),
    ]).map((l) => l.label),
  ).toEqual(['Overview', 'Architecture', 'Skipped trades']));

test('a page needs its limits, and a team project needs credit', () => {
  expect(pageProblems({ ...withHero, team: true }, [])).toEqual(['Missing heading: Limits', 'Missing heading: Who built what']);
  expect(pageProblems({ ...withHero, shortHeadings: { Typo: 'x' } }, [h2('Limits')])).toEqual(['No heading called: Typo']);
});

test('a complete page has no problems', () =>
  expect(pageProblems({ ...withHero, team: true }, [h2('Limits'), h2('Who built what')])).toEqual([]));

test('cards stagger, however many there are', () =>
  expect([0, 1, 2, 3, 4].map(cardCell)).toEqual([
    { column: 2, row: 1 },
    { column: 1, row: 2 },
    { column: 2, row: 3 },
    { column: 1, row: 4 },
    { column: 2, row: 5 },
  ]));
