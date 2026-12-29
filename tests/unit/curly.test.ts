import { expect, test } from 'vitest';
import { allCurly, curly, curlyHtml } from '../../src/lib/curly';

test.each([
  ["Hi, I'm Henry.", 'Hi, I’m Henry.'],
  ["Being right isn't enough", 'Being right isn’t enough'],
  ["the players' scores", 'the players’ scores'],
  ['"Missed," it says', '“Missed,” it says'],
  ['It says "Missed".', 'It says “Missed”.'],
  ['("Missed")', '(“Missed”)'],
  ["one 'word' here", 'one ‘word’ here'],
  [`She said "it's 'done'"`, 'She said “it’s ‘done’”'],
  [`'"Done" is a word'`, '‘“Done” is a word’'],
  ["from the '90s", 'from the ’90s'],
  ["the class of '29", 'the class of ’29'],
  ['Already “curly”, isn’t it', 'Already “curly”, isn’t it'],
])('%s', (typed, read) => expect(curly(typed)).toBe(read));

test('dashes, dots and accents stay as they were typed', () => {
  const text = 'Sep 2023 – May 2025 -- wait... 5-6 --- `x`';
  expect(curly(text)).toBe(text);
});

test('in HTML, only the words change', () => {
  expect(curlyHtml(`<table class="words-only"><caption>What isn't</caption><td>"<b>No</b>", it's <b>"off"</b></td></table>`)).toBe(
    `<table class="words-only"><caption>What isn’t</caption><td>“<b>No</b>”, it’s <b>“off”</b></td></table>`,
  );
  expect(curlyHtml(`<b title="isn't">`)).toBe(`<b title="isn't">`);
});

test('every text in an object, and nothing else', () => {
  expect(allCurly({ a: "isn't", b: ["can't", { c: "won't" }], d: null, e: 3 })).toEqual({ a: 'isn’t', b: ['can’t', { c: 'won’t' }], d: null, e: 3 });
});
