import type { Diagram } from './schema';

export type Box = { id: string; label: string; x: number; y: number; width: number; height: number };

type Point = [x: number, y: number];
/** Where a step's number sits */
type Stop = { id: string; row: number; x: number; y: number };
/** The part of a trip that crosses one space between rows. A space is named after the row under it. */
type Run = { order: number; space: number; ends: Stop[]; toward: number[] };

const [width, height] = [1600, 980];
const margin = 76;
const [top, bottom] = [118, 60];
const gap = 46;
/** How far a number sits from its part's left edge. The label starts to the right of it. */
const numberInset = 58;
const cornerSize = 18;

/** Shares a narrow space out between the lines in it, around the middle */
const spread = (index: number, count: number) => (index - (count - 1) / 2) * Math.min(14, 28 / Math.max(1, count - 1));
const placeIn = <T>(all: T[], one: T, rank: (item: T) => number) =>
  spread([...all].sort((a, b) => rank(a) - rank(b)).indexOf(one), all.length);

/** The parts as boxes, and one example's way through them, running only between the boxes */
export function wiring(d: Diagram): { boxes: Box[]; path: string; badges: { x: number; y: number; n: number }[] } {
  const boxHeight = (height - top - bottom - gap * (d.layers.length - 1)) / d.layers.length;
  const rowTop = (row: number) => top + row * (boxHeight + gap);
  const rows: Box[][] = d.layers.map(({ parts }, row) => {
    const boxWidth = (width - 2 * margin - gap * (parts.length - 1)) / parts.length;
    return parts.map(({ id, label }, column) => ({
      id, label, x: margin + column * (boxWidth + gap), y: rowTop(row), width: boxWidth, height: boxHeight,
    }));
  });

  const stops: Stop[] = d.steps.map(({ part }) => {
    const row = rows.findIndex((boxes) => boxes.some(({ id }) => id === part));
    const box = rows[row]!.find(({ id }) => id === part)!;
    return { id: part, row, x: box.x + numberInset, y: box.y + boxHeight / 2 };
  });

  const trips = stops
    .slice(1)
    .map((to, index) => ({ from: stops[index]!, to }))
    .filter(({ from, to }) => from.id !== to.id)
    .map(({ from, to }, order) => {
      const down = to.row > from.row;
      const first = down ? from.row + 1 : Math.max(from.row, 1);
      if (Math.abs(to.row - from.row) < 2) {
        const run: Run = { order, space: first, ends: [from, to], toward: [to.x, from.x] };
        return { order, from, to, out: run, back: run, side: null };
      }
      // A trip past other rows goes around them, on the nearer side
      const side: 'left' | 'right' = from.x + to.x > width ? 'right' : 'left';
      const edge = side === 'left' ? 0 : width;
      return {
        order, from, to, side,
        out: { order, space: first, ends: [from], toward: [edge] } as Run,
        back: { order, space: down ? to.row : to.row + 1, ends: [to], toward: [edge] } as Run,
      };
    });
  const runs = [...new Set(trips.flatMap(({ out, back }) => [out, back]))];

  // Lines that go up from a space keep to its top, and lines that go down keep to its bottom, so few of them cross
  const lean = (run: Run) => run.ends.reduce((sum, end) => sum + (end.row < run.space ? -1 : 1), 0);
  const laneRank = (run: Run) => lean(run) * trips.length + (lean(run) > 0 ? -run.order : run.order);
  const laneOf = (run: Run) =>
    rowTop(run.space) - gap / 2 + placeIn(runs.filter(({ space }) => space === run.space), run, laneRank);

  // The longest way around is the outermost
  const around = (trip: (typeof trips)[number]) => {
    const sharing = trips.filter(({ side }) => side === trip.side);
    const inset = margin / 2 + placeIn(sharing, trip, ({ out, back, order }) => order - Math.abs(out.space - back.space) * trips.length);
    return trip.side === 'left' ? inset : width - inset;
  };

  // Two lines on the same side of a number stand next to each other. The one that turns off first is on the outside.
  const isAbove = (run: Run, stop: Stop) => run.space <= stop.row;
  const standRank = (run: Run, stop: Stop) => {
    const toward = run.toward[run.ends.findIndex(({ id }) => id === stop.id)]!;
    return Math.sign(toward - stop.x) / Math.abs(laneOf(run) - stop.y);
  };
  const standAt = (run: Run, stop: Stop) => {
    const sharing = runs.filter((other) => other.ends.some(({ id }) => id === stop.id) && isAbove(other, stop) === isAbove(run, stop));
    return stop.x + placeIn(sharing, run, (other) => standRank(other, stop));
  };

  const path = trips.map((trip) => {
    const { from, to, out, back, side } = trip;
    const [start, end] = [standAt(out, from), standAt(back, to)];
    const x = around(trip);
    const detour: Point[] = side ? [[x, laneOf(out)], [x, laneOf(back)]] : [];
    return bend([[start, from.y], [start, laneOf(out)], ...detour, [end, laneOf(back)], [end, to.y]]);
  });

  const last = new Map(stops.map((stop, index) => [stop.id, index + 1]));
  const badges = stops.flatMap(({ id, x, y }, index) => (last.get(id) === index + 1 ? [{ x, y, n: index + 1 }] : []));
  return { boxes: rows.flat(), path: path.join(''), badges };
}

/** One line through the points, with round corners */
function bend(points: Point[]): string {
  const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const text = (point: Point) => point.map((value) => Number(value.toFixed(1))).join(' ');
  const corners = points.filter((point, index) => !index || distance(point, points[index - 1]!) > 1);
  const middle = corners.slice(1, -1).map((corner, index) => {
    const [before, after] = [corners[index]!, corners[index + 2]!];
    const size = Math.min(cornerSize, distance(before, corner) / 2, distance(corner, after) / 2);
    const near = (other: Point): Point => {
      const share = size / distance(corner, other);
      return [corner[0] + (other[0] - corner[0]) * share, corner[1] + (other[1] - corner[1]) * share];
    };
    return `L${text(near(before))}Q${text(corner)} ${text(near(after))}`;
  });
  return `M${text(corners[0]!)}${middle.join('')}L${text(corners.at(-1)!)}`;
}
