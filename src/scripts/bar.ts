const copiedTime = 1600;

export function mountBar(header: HTMLElement): void {
  markPlace(header.querySelector('nav')!);
  mountContact(header.querySelector('.contact')!, header.querySelector('.menu')!);
}

/** Marks the section on screen. The ground's front edge leads, and its back edge catches up. */
function markPlace(nav: HTMLElement): void {
  const glide = nav.querySelector<HTMLElement>('.glide')!;
  const links = [...nav.querySelectorAll('a')];
  const start = links.findIndex((link) => link.hasAttribute('aria-current'));
  const experience = document.getElementById('experience');
  const about = document.getElementById('about');
  let now = -1;
  // The first project is already in view at the top, so asking for Projects may not scroll at all. The request counts until
  // another section is asked for, or the page moves down with most of the greeting gone. Going to Projects moves it up to the top.
  let askedForProjects = false;
  let lastScroll = 0;

  const mark = (wanted: number) => {
    // Phones hide the last links, and Projects stands in for them
    const next = Math.min(wanted, links.filter((link) => link.offsetWidth).length - 1);
    if (next === now || next < 0) return;
    const outer = nav.getBoundingClientRect();
    const inner = links[next]!.getBoundingClientRect();
    glide.className = `glide on ${now < 0 ? '' : next > now ? 'fwd' : 'back'}`;
    glide.style.left = `${inner.left - outer.left - nav.clientLeft}px`;
    glide.style.right = `${outer.right - inner.right - nav.clientLeft}px`;
    links.forEach((link, index) => {
      if (index === next) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
    now = next;
  };

  const spy = () => {
    // Project pages have no sections to follow
    if (!experience || !about) return mark(start);
    const passed = (section: HTMLElement) => section.getBoundingClientRect().top < innerHeight * 0.45;
    const pastGreeting = scrollY > 140;
    if (pastGreeting && scrollY > lastScroll) askedForProjects = false;
    lastScroll = scrollY;
    const atEnd = scrollY > 0 && scrollY + innerHeight > document.documentElement.scrollHeight - 4;
    if (passed(about) || atEnd) mark(3);
    else if (passed(experience)) mark(2);
    else mark(pastGreeting || askedForProjects ? 1 : 0);
  };
  const readAddress = () => {
    askedForProjects = location.hash === '#projects';
    spy();
  };
  const placeAgain = () => {
    now = -1;
    spy();
  };

  addEventListener('scroll', spy, { passive: true });
  addEventListener('hashchange', readAddress);
  // Asking twice in a row doesn't change the address
  links[1]!.addEventListener('click', readAddress);
  addEventListener('resize', placeAgain);
  document.fonts.ready.then(placeAgain);
  readAddress();
}

function mountContact(contact: HTMLElement, menu: HTMLElement): void {
  const mail = menu.querySelector<HTMLAnchorElement>('.mail')!;
  const copy = menu.querySelector<HTMLButtonElement>('.copy')!;
  const label = copy.querySelector('span')!;
  const address = label.textContent!;
  let reset = 0;

  // Opens under its button, and grows from it
  const place = () => {
    const button = contact.getBoundingClientRect();
    const middle = button.left + button.width / 2;
    const width = parseFloat(getComputedStyle(menu).width);
    const left = Math.max(12, Math.min(middle - width / 2, document.documentElement.clientWidth - width - 12));
    menu.style.inset = `${button.bottom + 10}px auto auto ${left}px`;
    menu.style.setProperty('--ox', `${middle - left}px`);
  };
  menu.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState === 'open') place();
  });
  addEventListener('resize', place);
  // Safari doesn't focus a button on click, and Escape only returns focus that was in the menu
  for (const button of [contact, copy]) button.addEventListener('click', () => button.focus());

  mail.hidden = true;
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      location.href = mail.href;
      return;
    }
    copy.classList.add('done');
    label.textContent = 'Copied';
    clearTimeout(reset);
    reset = window.setTimeout(() => {
      copy.classList.remove('done');
      label.textContent = address;
    }, copiedTime);
  });
}
