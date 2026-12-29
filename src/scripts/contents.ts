/** Marks the section being read. The dot's front edge leads, and its back edge catches up. */
export function mountContents(nav: HTMLElement): void {
  const dot = nav.querySelector('i')!;
  const links = [...nav.querySelectorAll('a')];
  const sections = links.map((link) => document.getElementById(link.getAttribute('href')!.slice(1))!);
  const page = document.documentElement;
  const topSpace = parseFloat(getComputedStyle(page).scrollPaddingTop);
  let now = -1;
  // The section a link asked for. Near the end of the page it may not get as high as the rule below needs,
  // so it counts from when the page arrives there until the visitor scrolls on.
  let asked = -1;
  let arrived = false;

  const mark = (next: number) => {
    if (next === now) return;
    const link = links[next]!;
    const middle = link.offsetTop + link.offsetHeight / 2;
    const half = dot.offsetWidth / 2 || 4.5;
    dot.className = `on ${now < 0 ? '' : next > now ? 'fwd' : 'back'}`;
    dot.style.top = `${middle - half}px`;
    dot.style.bottom = `${nav.clientHeight - middle - half}px`;
    links.forEach((other, index) => {
      if (index === next) other.setAttribute('aria-current', 'true');
      else other.removeAttribute('aria-current');
    });
    now = next;
  };

  const spy = () => {
    const furthest = page.scrollHeight - innerHeight;
    const goal = sections[asked];
    if (goal) {
      const landing = Math.min(goal.getBoundingClientRect().top + scrollY - topSpace, furthest);
      if (Math.abs(scrollY - landing) < 2) {
        arrived = true;
        return mark(asked);
      }
      if (arrived) asked = -1;
    }
    if (scrollY > 0 && scrollY > furthest - 4) return mark(sections.length - 1);
    const passed = sections.filter((section) => section.getBoundingClientRect().top < innerHeight * 0.4);
    mark(Math.max(0, passed.length - 1));
  };
  const readAddress = () => {
    asked = links.findIndex((link) => link.hash === location.hash);
    arrived = false;
    spy();
  };
  const placeAgain = () => {
    now = -1;
    spy();
  };

  addEventListener('scroll', spy, { passive: true });
  addEventListener('hashchange', readAddress);
  // Asking twice in a row doesn't change the address
  nav.addEventListener('click', readAddress);
  addEventListener('resize', placeAgain);
  document.fonts.ready.then(placeAgain);
  readAddress();
}
