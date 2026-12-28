// A picture is late once it has been on screen this long. One the browser already has takes under 50 ms.
const patience = 150;

/** Marks late pictures, so they get uncovered when they arrive. Showing them is up to the script in Page.astro. */
export function mountPictures(root: ParentNode): void {
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      setTimeout(() => {
        // A page that another one turned into has moved enough
        const isStill = !document.documentElement.classList.contains('arrived');
        if (isStill && !target.classList.contains('shown')) target.parentElement!.classList.add('wait');
      }, patience);
    }
  });
  root.querySelectorAll('.pic img').forEach((img) => watcher.observe(img));
}
