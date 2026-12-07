import { mountSite } from './site';
import { THEMES } from './shop';

mountSite();
document.documentElement.classList.add('js');

const base = import.meta.env.BASE_URL;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// ---- scroll reveal ----
const io = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    }),
  { rootMargin: '0px 0px -8% 0px' },
);
document.querySelectorAll('.lp-reveal').forEach((el) => io.observe(el));

// ---- themes ----
// The first card in the grid is the big one (with the "Start" button); clicking a small card swaps it into the big
// spot and the big one moves into its place. Themes marked `soon` show a "Coming soon" tape and can't be picked.
const CAT_ICON: Record<string, string> = {
  pets: '<path d="M12 11c-3 0-6 3.6-6 6.2 0 1.6 1.4 2.3 3 2.3 1.2 0 2-.6 3-.6s1.8.6 3 .6c1.6 0 3-.7 3-2.3C18 14.6 15 11 12 11Z"/><ellipse cx="6.5" cy="9" rx="1.9" ry="2.4"/><ellipse cx="10" cy="5.6" rx="1.9" ry="2.4"/><ellipse cx="14" cy="5.6" rx="1.9" ry="2.4"/><ellipse cx="17.5" cy="9" rx="1.9" ry="2.4"/>',
  kids: '<path d="M12 3.5l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.5l-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.5Z"/>',
  friends: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 20c0-3.4 2.7-6 6-6s6 2.6 6 6"/><path d="M15.5 5.6a3.2 3.2 0 1 1 1.2 6.1M17.5 14.3c2.1.6 3.5 2.9 3.5 5.7"/>',
  love: '<path d="M12 20.5C7 16.6 3 13.3 3 8.9 3 6.2 5.1 4 7.7 4c1.8 0 3.3.9 4.3 2.4C13 4.9 14.5 4 16.3 4 18.9 4 21 6.2 21 8.9c0 4.4-4 7.7-9 11.6Z"/>',
  family: '<path d="M3.5 11 12 4l8.5 7M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>',
};
const HEART_CLIP =
  '<svg class="lp-clip" viewBox="0 0 70 60" aria-hidden="true"><defs><linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9cf95"/><stop offset=".5" stop-color="#b98a45"/><stop offset="1" stop-color="#e2c07f"/></linearGradient></defs><path d="M35 55C14 40 5 28 8 16 11 5 26 3 35 15 44 3 59 5 62 16c3 12-6 24-27 39Zm0-9C20 35 14 27 16 19c2-6 11-7 17 1" fill="none" stroke="url(#gold)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const grid = document.querySelector<HTMLElement>('[data-cats]')!;
grid.innerHTML = THEMES.map((t) => {
  const art = `<div class="lp-cat-art"><img src="${base}art/art-${t.id}.webp" alt=""></div>`;
  if (t.soon)
    // Not ready yet: a small card with a "Coming soon" tape, not clickable.
    return `<article class="lp-cat is-soon" data-theme="${t.id}" style="view-transition-name: cat-${t.id}">
    <span class="lp-cat-soon">Coming soon</span>
    ${art}
    <h3 class="lp-cat-name"><svg class="lp-cat-icon" viewBox="0 0 24 24" aria-hidden="true">${CAT_ICON[t.id]}</svg><span>${t.name}</span></h3>
    <p class="lp-cat-text">${t.text}</p>
    <svg class="lp-cat-line" viewBox="0 0 100 8" aria-hidden="true"><path d="M2 6c20-4 50-5 96-2"/></svg>
  </article>`;
  return `<article class="lp-cat" data-theme="${t.id}" style="view-transition-name: cat-${t.id}">
    ${HEART_CLIP}
    ${art}
    <h3 class="lp-cat-name"><svg class="lp-cat-icon" viewBox="0 0 24 24" aria-hidden="true">${CAT_ICON[t.id]}</svg><span>${t.name}</span></h3>
    <p class="lp-cat-text">${t.text}</p>
    <svg class="lp-cat-line" viewBox="0 0 100 8" aria-hidden="true"><path d="M2 6c20-4 50-5 96-2"/></svg>
    <a class="st-btn lp-cat-cta" href="${base}collection.html?theme=${t.id}">${t.cta} <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M14 6l6 6-6 6"/></svg></a>
    <button type="button" class="lp-cat-pick" aria-label="${t.name}: show this theme"></button>
  </article>`;
}).join('');

const sync = () =>
  [...grid.children].forEach((c, i) => {
    c.classList.toggle('is-featured', i === 0);
    // The small cards are buttons; the big card's button is its "Start" link.
    const pick = c.querySelector<HTMLButtonElement>('.lp-cat-pick');
    if (!pick) return; // "Coming soon" card
    pick.hidden = i === 0;
    c.querySelector<HTMLAnchorElement>('.lp-cat-cta')!.tabIndex = i === 0 ? 0 : -1;
  });
sync();

grid.addEventListener('click', (e) => {
  const pick = (e.target as HTMLElement).closest('.lp-cat-pick');
  const card = pick?.closest<HTMLElement>('.lp-cat');
  const first = grid.firstElementChild as HTMLElement;
  if (!card || card === first) return;
  const swap = () => {
    const next = card.nextSibling;
    grid.insertBefore(card, first);
    grid.insertBefore(first, next);
    sync();
  };
  const done = () => {
    const cta = card.querySelector<HTMLElement>('.lp-cat-cta')!;
    // Keyboard users keep their place: focus moves to the button that's now in the big card.
    if ((e as MouseEvent).detail === 0) cta.focus({ preventScroll: true });
    // On a phone the big card is above the small ones: bring it into view.
    const r = card.getBoundingClientRect();
    if (r.top < 0 || r.top > innerHeight * 0.6) card.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'center' });
  };
  if (document.startViewTransition && !reduced.matches) document.startViewTransition(swap).finished.then(done, done);
  else {
    swap();
    done();
  }
});
