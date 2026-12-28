import { COLS, hole, ROWS, type Liquid } from '../lib/liquid';

export const isTurned = (slab: Element) => slab.classList.contains('turning');

/**
 * Where a picture goes on a canvas that stands in for it, along one side. Browsers put a picture on the screen's whole pixels,
 * and Safari puts a canvas on the page's. So the canvas starts and ends on both, just outside the face, which cuts it.
 */
function layOut(from: number, to: number, size: number, density: number) {
  const unit = Number.isInteger(density) ? 1 : 1 / density;
  // The sums can be a hair off a whole number
  const [start, end] = [Math.floor(from / unit + 0.001) * unit, Math.ceil(to / unit - 0.001) * unit];
  const pixel = (place: number) => Math.round(place * density) - Math.round(start * density);
  const middle = (from + to) / 2;
  return { start: start - from, length: end - start, pixels: pixel(end), first: pixel(middle - size / 2), last: pixel(middle + size / 2) };
}

/** A bitmap takes up memory until it's closed. The picture on the page isn't one, and stays. */
const letGo = (source: CanvasImageSource | null) => {
  if (source && 'close' in source) source.close();
};

/** Draws a picture just as the page shows it, with the liquid's holes in it */
export function mountLiquidPicture(canvas: HTMLCanvasElement) {
  const front = canvas.getContext('2d')!;
  // Firefox doesn't have it. Asked later it would say it does, because setting it below adds it.
  const isSmooth = 'imageSmoothingQuality' in front;
  const mask = document.createElement('canvas');
  [mask.width, mask.height] = [COLS, ROWS];
  const holes = mask.getContext('2d')!;
  const pixels = holes.createImageData(COLS, ROWS);

  let layout = '';
  let source: CanvasImageSource | null = null;
  let place: [x: number, y: number, width: number, height: number] = [0, 0, 0, 0];

  return {
    /** Gets the canvas ready for a picture, and says whether there's any room for it */
    fit(picture: HTMLImageElement): boolean {
      const face = canvas.parentElement!;
      // Turned, the face has another shape on the screen. Then a pixel more or less can't be seen.
      const { left, top, right, bottom, width, height } = isTurned(face.parentElement!) ? new DOMRect(0, 0, face.offsetWidth, face.offsetHeight) : face.getBoundingClientRect();
      if (!width || !height) return false;
      // Zoomed in with two fingers, the picture has more to show
      const density = devicePixelRatio * Math.min(3, Math.ceil((visualViewport?.scale ?? 1) - 0.01));
      // Its own width and height come rounded, but the page has them in full
      const [wide, tall] = ['width', 'height'].map((name) => Number(picture.getAttribute(name))) as [number, number];
      const scale = Math.max(width / wide, height / tall);
      const [x, y] = [layOut(left, right, wide * scale, density), layOut(top, bottom, tall * scale, density)];

      const now = JSON.stringify([picture.currentSrc, x, y]);
      if (now === layout) return true;
      this.clear();
      layout = now;
      place = [x.first, y.first, x.last - x.first, y.last - y.first];
      const take = (from: CanvasImageSource) => {
        // It can come too late. If two were asked for, taking the second as well would empty the canvas.
        if (now !== layout || source) return letGo(from);
        source = from;
        [canvas.width, canvas.height] = [x.pixels, y.pixels];
        Object.assign(canvas.style, { left: `${x.start}px`, top: `${y.start}px`, width: `${x.length}px`, height: `${y.length}px` });
        front.imageSmoothingQuality = 'medium';
      };
      const [resizeWidth, resizeHeight] = [place[2], place[3]];
      // Firefox makes a picture smaller with more care on a page than on a canvas, but as a bitmap it comes out the same
      if (isSmooth) take(picture);
      else createImageBitmap(picture)
        .then((whole) => (whole.width > resizeWidth ? createImageBitmap(whole, { resizeWidth, resizeHeight, resizeQuality: 'high' }).finally(() => whole.close()) : whole))
        .then(take, () => take(picture));
      return true;
    },
    /** In Firefox the picture takes a moment */
    isReady: () => source !== null,
    draw(liquid: Liquid): void {
      if (!source) return;
      for (let row = 0, at = 3; row < ROWS; row++) for (let col = 0; col < COLS; col++, at += 4) pixels.data[at] = hole(liquid, col, row) * 255;
      holes.putImageData(pixels, 0, 0);
      front.globalCompositeOperation = 'source-over';
      front.clearRect(0, 0, canvas.width, canvas.height);
      front.drawImage(source, ...place);
      front.globalCompositeOperation = 'destination-out';
      front.drawImage(mask, 0, 0, canvas.width, canvas.height);
    },
    clear(): void {
      letGo(source);
      layout = '';
      source = null;
    },
  };
}
