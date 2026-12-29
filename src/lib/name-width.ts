// How wide the heavy letters are, in em, in the font's narrowest and widest cut. The rest are all close to the last pair.
const letterWidths: [letters: string, narrow: number, wide: number][] = [
  [' ', 0.1, 0.425],
  ['il', 0.188, 0.478],
  ['jI', 0.191, 0.508],
  ['f', 0.289, 0.799],
  ['t', 0.28, 0.855],
  ['FL', 0.252, 0.865],
  ['EZz', 0.253, 0.967],
  ['T', 0.31, 1.069],
  ['N', 0.48, 1.258],
  ['M', 0.605, 1.408],
  ['w', 0.636, 1.462],
  ['m', 0.554, 1.55],
  ['W', 0.609, 1.61],
  ['A', 0.38, 1.195],
  ['GHOQUVY', 0.375, 1.131],
  ['KP', 0.377, 1.029],
  ['ckvxy', 0.393, 1],
  ['hnrsu', 0.371, 1.061],
  ['', 0.373, 1.083],
];
/** Letters move closer to a T beside them. No other pair makes a difference anyone could see. */
const closer: [pair: RegExp, narrow: number, wide: number][] = [
  [/[a-z]T/g, 0.02, 0.15],
  [/T[a-z]/g, 0.006, 0.1],
];
/**
 * How wide a big name is, in em, in the narrowest cut (1) or the widest (2). It counts the spaces between letters that
 * the stylesheet sets: a little open when narrow, a little tight when wide.
 */
export function nameWidth(name: string, cut: 1 | 2): string {
  const spacing = [0, 0.014, -0.005][cut]!;
  const letters = [...name].map((letter) => letterWidths.find(([letters]) => letters.includes(letter) || !letters)![cut] + spacing);
  const overlaps = closer.map((pair) => [...name.matchAll(pair[0])].length * pair[cut]);
  const sum = (all: number[]) => all.reduce((total, each) => total + each, 0);
  return (sum(letters) - sum(overlaps)).toFixed(3);
}
