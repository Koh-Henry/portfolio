import type { Diagram } from './schema';

/** Which part is explained, and the step it belongs to, counted from 0. No step means nothing is being followed. */
export type DiagramState = { part: string; step: number | null };
export type DiagramAction = { type: 'select'; part: string } | { type: 'follow' | 'next' | 'back' };
export type DiagramView = {
  title: string;
  text: string;
  /** From 0 to 1, and 0 when nothing is being followed */
  progress: number;
  stepLabel: string | null;
  /** What the dot shows */
  dot: string;
  /** The number to leave on each part already passed */
  left: Record<string, number>;
  /** Without these, the follow button shows */
  buttons: { back: 'Stop' | 'Back'; next: 'Next' | 'Done' } | null;
};

export function initialState(d: Diagram): DiagramState {
  return { part: d.start, step: null };
}

export function update(d: Diagram, s: DiagramState, a: DiagramAction): DiagramState {
  if (a.type === 'select') return { part: a.part, step: null };
  if (a.type !== 'follow' && s.step === null) return s;
  const step = a.type === 'follow' ? 0 : s.step! + (a.type === 'next' ? 1 : -1);
  const goal = d.steps[step];
  // Past either end there's no step, so it stops where it is
  return goal ? { part: goal.part, step } : { part: s.part, step: null };
}

export function view(d: Diagram, s: DiagramState): DiagramView {
  if (s.step === null) {
    const part = d.layers.flatMap((layer) => layer.parts).find(({ id }) => id === s.part)!;
    return { title: part.label, text: part.text, progress: 0, stepLabel: null, dot: '', left: {}, buttons: null };
  }
  const { title, text } = d.steps[s.step]!;
  const count = d.steps.length;
  const passed = d.steps.slice(0, s.step).map((step, index) => [step.part, index + 1] as const);
  return {
    title,
    text,
    progress: (s.step + 1) / count,
    stepLabel: `Step ${s.step + 1} of ${count}`,
    dot: `${s.step + 1}`,
    left: Object.fromEntries(passed.filter(([part]) => part !== s.part)),
    buttons: { back: s.step === 0 ? 'Stop' : 'Back', next: s.step === count - 1 ? 'Done' : 'Next' },
  };
}
