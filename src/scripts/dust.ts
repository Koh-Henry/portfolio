type Speck = { x: number; y: number; vx: number; vy: number; toX: number; toY: number; size: number; age: number; life: number };

const count = 90;
/** Specks start inside the dot and land inside the next one. The dot is 26 to 46px, by screen size. */
const dotRadius = 36;
const sharpest = 2;

/** A hit dot falls apart, and its dust streams into the next one */
export function createDust(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')!;
  let specks: Speck[] = [];
  let scale = 1;

  /** Sized when it's first needed, so visitors who don't play never pay for it */
  const fitScreen = () => {
    scale = Math.min(devicePixelRatio, sharpest);
    const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.fillStyle = getComputedStyle(canvas).color;
  };

  return {
    burst(x: number, y: number, toX: number, toY: number): void {
      fitScreen();
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const fromMiddle = Math.sqrt(Math.random()) * dotRadius;
        const speed = 120 + Math.random() * 520;
        specks.push({
          x: x + Math.cos(angle) * fromMiddle,
          y: y + Math.sin(angle) * fromMiddle,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          toX: toX + (Math.random() - 0.5) * dotRadius,
          toY: toY + (Math.random() - 0.5) * dotRadius,
          size: 1.5 + Math.random() * 3.5,
          age: 0,
          life: 0.5 + Math.random() * 0.35,
        });
      }
    },

    /** Moves the dust on by dt seconds, and says whether there's any left */
    draw(dt: number): boolean {
      if (!specks.length) return false;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const speck of specks) speck.age += dt;
      specks = specks.filter(({ age, life }) => age < life);
      for (const speck of specks) {
        const part = speck.age / speck.life;
        // It bursts outward first, and the next dot's pull grows until it wins
        const pull = part * part * 60;
        const drag = 3 + part * 10;
        speck.vx += ((speck.toX - speck.x) * pull - speck.vx * drag) * dt;
        speck.vy += ((speck.toY - speck.y) * pull - speck.vy * drag) * dt;
        speck.x += speck.vx * dt;
        speck.y += speck.vy * dt;
        context.globalAlpha = 1 - part ** 3;
        context.beginPath();
        context.arc(speck.x, speck.y, speck.size * (1 - part * 0.4), 0, Math.PI * 2);
        context.fill();
      }
      return specks.length > 0;
    },
  };
}
