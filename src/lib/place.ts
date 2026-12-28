/** Where something is along a list of marks, each farther down the page than the last: 2.5 is halfway from the third to the fourth */
export function placeAt(marks: number[], y: number): number {
  // A browser rounds, so it can stop just short of a mark
  const index = Math.max(0, marks.findLastIndex((mark) => mark < y + 1));
  const from = marks[index]!;
  return index + Math.max(0, y - from) / ((marks[index + 1] ?? Infinity) - from);
}

/** How far down the page a place is */
export function positionOf(marks: number[], place: number): number {
  const index = Math.floor(place);
  const from = marks[index]!;
  return from + (place - index) * ((marks[index + 1] ?? from) - from);
}
