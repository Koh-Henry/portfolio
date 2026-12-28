// How far past the edge the button feels the cursor, and how much of the distance it covers
const sizes = {
  slight: { reach: 36, button: [0.12, 0.18], label: [0.06, 0.1] },
  strong: { reach: 50, button: [0.22, 0.3], label: [0.1, 0.14] },
} as const;

/** The button leans toward the cursor, its label a little further. */
export function mountPull(el: HTMLElement, size: 'slight' | 'strong'): void {
  if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
  const { reach, button, label } = sizes[size];
  const text = el.querySelector('span')!;

  const lean = (part: HTMLElement, [across, down]: readonly [number, number], x: number, y: number) => {
    part.style.transform = `translate(${x * across}px, ${y * down}px)`;
  };
  const letGo = () => {
    el.classList.remove('near');
    el.style.transform = text.style.transform = '';
  };

  addEventListener('pointermove', ({ clientX, clientY }) => {
    const box = el.getBoundingClientRect();
    // Measured from where the button rests, or its own lean would feed back into the next one
    const { e, f } = new DOMMatrix(getComputedStyle(el).transform);
    const x = clientX - (box.x - e + box.width / 2);
    const y = clientY - (box.y - f + box.height / 2);
    if (Math.hypot(x / (box.width / 2 + reach), y / (box.height / 2 + reach)) >= 1) return letGo();
    el.classList.add('near');
    lean(el, button, x, y);
    lean(text, label, x, y);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', letGo);
}
