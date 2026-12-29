/** Words are typed with straight quotes, and a visitor reads curly ones. Markdown curls its own text. This does the rest. */
export function curly(text: string): string {
  return text
    .replace(/(^|[\s([{–—/])('?)"/g, '$1$2“')
    .replaceAll('"', '”')
    .replace(/'(?=\d0s)/g, '’')
    .replace(/(^|[\s([{–—/“])'/g, '$1‘')
    .replaceAll("'", '’');
}

/** For HTML, whose tags keep theirs. Right after a closing tag, a quote closes too. */
export function curlyHtml(html: string): string {
  return html.replace(/(<[^>]*>|^)([^<]+)/g, (_, tag: string, words: string) =>
    tag + (tag.startsWith('</') ? curly(`x${words}`).slice(1) : curly(words)),
  );
}

/** For every text in a list or an object */
export function allCurly<T>(value: T): T {
  if (typeof value === 'string') return curly(value) as T;
  if (Array.isArray(value)) return value.map(allCurly) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, allCurly(each)])) as T;
}
