import { expect, test } from 'vitest';
import { initialState, update, view, type DiagramAction } from '../../src/lib/diagram';
import type { Diagram } from '../../src/lib/schema';

const part = (id: string) => ({ id, label: id.toUpperCase(), text: `About ${id}.` });
const step = (id: string, title: string) => ({ part: id, title, text: `${title}, explained.` });
const d: Diagram = {
  intro: ['Select any part, or follow one example.'],
  follow: 'Follow one example',
  example: 'One example',
  start: 'b',
  layers: [
    { name: 'Top', parts: [part('a'), part('b')] },
    { name: 'Bottom', parts: [part('c')] },
  ],
  steps: [step('a', 'First step'), step('b', 'Second step'), step('a', 'Third step')],
};
const run = (...types: ('follow' | 'next' | 'back')[]) =>
  types.reduce((state, type) => update(d, state, { type } satisfies DiagramAction), initialState(d));

test('one part is already explained', () =>
  expect(view(d, initialState(d))).toMatchObject({ title: 'B', progress: 0, stepLabel: null, dot: '', left: {}, buttons: null }));

test('following shows the step, and the first one offers Stop', () =>
  expect(view(d, run('follow'))).toMatchObject({ title: 'First step', stepLabel: 'Step 1 of 3', dot: '1', left: {}, buttons: { back: 'Stop', next: 'Next' } }));

test('leaves numbers on the parts it passed', () => {
  expect(view(d, run('follow', 'next'))).toMatchObject({ dot: '2', left: { a: 1 } });
  expect(view(d, run('follow', 'next', 'next'))).toMatchObject({ dot: '3', left: { b: 2 }, progress: 1, buttons: { back: 'Back', next: 'Done' } });
});

test('the dot stands in for the number on the part it is on', () =>
  expect(view(d, run('follow', 'next', 'next')).left).toEqual({ b: 2 }));

test('going back takes the numbers with it', () => {
  expect(run('follow', 'next', 'next', 'back')).toEqual({ part: 'b', step: 1 });
  expect(view(d, run('follow', 'next', 'back'))).toEqual(view(d, run('follow')));
});

test('Stop and Done end it on the current part', () => {
  expect(run('follow', 'back')).toEqual({ part: 'a', step: null });
  expect(run('follow', 'next', 'next', 'next')).toEqual({ part: 'a', step: null });
  expect(view(d, run('follow', 'back'))).toMatchObject({ title: 'A', text: 'About a.', left: {}, buttons: null });
});

test('Next and Back do nothing outside the walk-through', () => {
  expect(run('next')).toEqual(initialState(d));
  expect(run('back')).toEqual(initialState(d));
});

test('choosing a part leaves the walk-through', () =>
  expect(update(d, run('follow', 'next'), { type: 'select', part: 'c' })).toEqual({ part: 'c', step: null }));

test('an example with one step offers Stop and Done', () =>
  expect(view({ ...d, steps: [step('c', 'Only step')] }, { part: 'c', step: 0 })).toMatchObject({
    stepLabel: 'Step 1 of 1', progress: 1, buttons: { back: 'Stop', next: 'Done' },
  }));
