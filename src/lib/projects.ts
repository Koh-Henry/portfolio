import type { Project } from './schema';

type Entry = { id: string; data: Project };
type Heading = { depth: number; slug: string; text: string };

export function visibleProjects<T extends Entry>(entries: T[]): T[] {
  return entries.filter((entry) => !entry.data.draft).sort((a, b) => a.data.order - b.data.order);
}

export function nextProject<T extends Entry>(entries: T[], id: string): T {
  const shown = visibleProjects(entries);
  return shown[(shown.findIndex((entry) => entry.id === id) + 1) % shown.length]!;
}

export function sectionLinks(project: Project, headings: Heading[]): { id: string; label: string }[] {
  const overview = { id: 'overview', label: 'Overview' };
  const architecture = { id: 'architecture', label: 'Architecture' };
  // With no picture, the diagram takes its place at the top of the page
  const first = project.hero ? [overview, architecture] : [architecture, overview];
  const rest = headings
    .filter((heading) => heading.depth === 2)
    .map((heading) => ({ id: heading.slug, label: project.shortHeadings?.[heading.text] ?? heading.text }));
  return [...first, ...rest];
}

export function pageProblems(project: Project, headings: Heading[]): string[] {
  const found = headings.filter((heading) => heading.depth === 2).map((heading) => heading.text);
  const needed = project.team ? ['Limits', 'Who built what'] : ['Limits'];
  return [
    ...needed.filter((text) => !found.includes(text)).map((text) => `Missing heading: ${text}`),
    ...Object.keys(project.shortHeadings ?? {})
      .filter((text) => !found.includes(text))
      .map((text) => `No heading called: ${text}`),
  ];
}

// Cards alternate columns, one per row, starting on the right beside the greeting
export function cardCell(index: number): { column: 1 | 2; row: number } {
  return { column: index % 2 ? 1 : 2, row: index + 1 };
}
