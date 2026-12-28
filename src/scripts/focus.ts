/** What a script just gave the focus to, or what had it when the visitor left the window. Getting it again isn't the visitor's doing. */
let kept: Element | null = null;
addEventListener('blur', () => (kept = document.activeElement));
// The window gets the focus before the element does, and scrolling may have taken it from the element meanwhile
addEventListener('focus', () => {
  if (document.activeElement !== kept) kept = null;
});
// On the window, so it runs after every other listener has compared
addEventListener('focusin', () => (kept = null));

/** Calls back when the visitor moves the focus into an element, with Tab, a press or a screen reader */
export function onFocusMoved(within: Element, fn: (target: Element) => void): void {
  within.addEventListener('focusin', ({ target }) => {
    if (target !== kept) fn(target as Element);
  });
}

/** Moves the focus for the visitor, and leaves the page where it is */
export function giveFocus(element: HTMLElement): void {
  kept = element;
  element.focus({ preventScroll: true });
}
