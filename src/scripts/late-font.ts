/**
 * Fits words to their line, and fits them again once the page's own font is there. The browser puts a late font in by
 * itself, and draws a frame with it before a script can fit it. So until then the words keep the fonts that stand in for
 * it, and they get the font and its size at once.
 */
export function fitToFont(words: HTMLElement[], fit: () => void): void {
  const useFonts = (fontFamily: string) => words.forEach((word) => Object.assign(word.style, { fontFamily }));
  const [font, ...standIns] = getComputedStyle(words[0]!).fontFamily.split(',');
  if (!document.fonts.check(`1px ${font}`)) useFonts(standIns.join());
  fit();
  // This also comes when the font can't be had
  document.fonts.ready.then(() => {
    useFonts('');
    fit();
  });
}
