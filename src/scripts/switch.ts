/** How long the knob has to get across before the page follows, in ms */
const headStart = 240;
/** If the next page isn't here by now, the knob goes back. By then Chrome has given up on a transition too. */
const patience = 4_000;

/** The knob squashes across, and then the other side opens out of it */
export function mountSwitch(link: HTMLAnchorElement): void {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0;
  let isGone = false;

  const reset = () => {
    clearTimeout(timer);
    timer = 0;
    isGone = false;
    link.classList.remove('flip');
    root.classList.remove('leaving');
  };
  const go = () => {
    isGone = true;
    timer = window.setTimeout(reset, patience);
    location.href = link.href;
  };

  link.addEventListener('click', (event) => {
    if (calm.matches || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    // Pressed again while the next page is on its way, or was stopped: the browser follows the link itself
    if (isGone) return;
    event.preventDefault();
    if (timer) return;
    link.classList.add('flip');
    root.classList.add('leaving');
    timer = window.setTimeout(go, headStart);
  });
  addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') reset();
  });
  // The visitor gets what they pressed last. With no press to undo, `leaving` is about a link that was just pressed.
  addEventListener('click', ({ target }) => {
    const pressed = (target as Element).closest('a, button');
    if (timer && pressed && pressed !== link) reset();
  });
  // Back can bring the page out of memory just as it was left. The knob goes back while nobody sees it.
  const settle = () => {
    reset();
    for (const animation of link.getAnimations({ subtree: true })) animation.finish();
  };
  addEventListener('pagehide', settle);
  // A page that has just loaded gets this event too, and the visitor may have pressed already
  addEventListener('pageshow', ({ persisted }) => {
    if (persisted) settle();
  });
}
