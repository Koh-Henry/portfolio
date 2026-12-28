// A picture is late once it has been on screen this long. One the browser already has takes about 20 ms.
const patience = 150;
const uncoverTime = 700;

export function mountPictures(root: ParentNode): void {
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      setTimeout(() => coverIfLate(target as HTMLImageElement), patience);
    }
  });
  root.querySelectorAll('.pic img').forEach((img) => watcher.observe(img));
}

function coverIfLate(img: HTMLImageElement): void {
  if (img.complete) return;
  const frame = img.parentElement!;
  frame.classList.add('wait');
  img.addEventListener('error', () => frame.classList.remove('wait'), { once: true });
  img.addEventListener('load', () => {
    frame.classList.replace('wait', 'in');
    setTimeout(() => frame.classList.remove('in'), uncoverTime);
  }, { once: true });
}
