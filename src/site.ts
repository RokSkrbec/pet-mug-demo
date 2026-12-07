// Site chrome shared by the landing page and the builder: announcement bar, header, footer.
// In Shopify the theme provides these; here they stand in so the demo looks like the real shop.
import { SHOP, THEMES } from './shop';

const base = import.meta.env.BASE_URL;

const svg = (path: string, size = 22, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${path}</svg>`;

export const ICON = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  bag: '<path d="M5 8h14l-1 13H6L5 8Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  arrow: '<path d="M4 12h15M14 6l6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  camera: '<rect x="3" y="6.5" width="18" height="13" rx="2.5"/><circle cx="12" cy="13" r="3.6"/><path d="M8.5 6.5 10 4h4l1.5 2.5"/>',
  gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="1"/><path d="M2.5 9h19M12 9v11.5M12 9c-1.5-4-6-5-6.5-2.5S9 9 12 9Zm0 0c1.5-4 6-5 6.5-2.5S15 9 12 9Z"/>',
  heart: '<path d="M12 20.5C7 16.6 3 13.3 3 8.9 3 6.2 5.1 4 7.7 4c1.8 0 3.3.9 4.3 2.4C13 4.9 14.5 4 16.3 4 18.9 4 21 6.2 21 8.9c0 4.4-4 7.7-9 11.6Z"/>',
};
export const icon = (k: keyof typeof ICON, size = 22) => svg(ICON[k], size);

/** The logo's ribbon bow, also used as the small ornament above the section titles. */
export const BOW_LOGO =
  '<svg class="st-bow" viewBox="0 0 52 26" aria-hidden="true"><path d="M26 13C21 6.5 11 2.5 6.5 5.5S8 14.5 26 13Zm0 0c5-6.5 15-10.5 19.5-7.5S44 14.5 26 13Zm0 0-9 10.5M26 13l9 10.5"/><ellipse cx="26" cy="13" rx="2.4" ry="2"/></svg>';
export const BOW_ORNAMENT =
  '<svg class="st-ornament" viewBox="0 0 220 48" aria-hidden="true"><path d="M110 20c-9-11-27-18-34-12s9 15 34 12Zm0 0c9-11 27-18 34-12s-9 15-34 12Zm0 0c-12 5-30 14-52 17S14 38 4 30m106-10c12 5 30 14 52 17s44 1 54-7"/><ellipse cx="110" cy="20" rx="4" ry="3.2"/></svg>';

const MESSAGES = [`✨ Free shipping on keepsakes ${SHOP.freeShippingFrom}+ &nbsp;|&nbsp; A more personal way to hold onto what matters. ✨`, `✨ Order by ${SHOP.christmasBy} for delivery before Christmas ✨`];

export function mountSite() {
  const header = document.querySelector('[data-site-header]');
  if (header) {
    header.innerHTML = `
      <div class="st-bar" role="region" aria-label="Announcements">
        <button type="button" class="st-bar-btn" data-bar="-1" aria-label="Previous announcement">${icon('chevL', 16)}</button>
        <p class="st-bar-msg" aria-live="polite">${MESSAGES[0]}</p>
        <button type="button" class="st-bar-btn" data-bar="1" aria-label="Next announcement">${icon('chevR', 16)}</button>
      </div>
      <header class="st-head">
        <a class="st-logo" href="${base}" aria-label="${SHOP.name}, home">${BOW_LOGO}<span>${SHOP.name}</span></a>
        <nav class="st-nav" aria-label="Main">
          <div class="st-shop">
            <button type="button" class="st-link" aria-expanded="false" aria-controls="st-shop-menu">Shop ${icon('chevD', 15)}</button>
            <ul class="st-menu" id="st-shop-menu" hidden>
              ${THEMES.map((t) => (t.soon ? `<li><span class="st-menu-soon">${t.name}<small>Coming soon</small></span></li>` : `<li><a href="${base}collection.html?theme=${t.id}">${t.name}</a></li>`)).join('')}
            </ul>
          </div>
          <a class="st-link" href="${base}#how">How it works</a>
          <a class="st-link" href="${base}#moments">About</a>
          <a class="st-link" href="${base}#reviews">Reviews</a>
        </nav>
        <div class="st-icons">
          <span class="st-icon" title="Search (coming with the shop)">${icon('search')}</span>
          <span class="st-icon st-hide-sm" title="Account (coming with the shop)">${icon('user')}</span>
          <a class="st-icon st-cart" href="${base}builder.html" aria-label="Cart, 0 items">${icon('bag')}<span>0</span></a>
          <button type="button" class="st-icon st-burger" aria-label="Menu" aria-expanded="false">${icon('menu')}</button>
        </div>
      </header>`;

    let i = 0;
    const msg = header.querySelector('.st-bar-msg')!;
    const show = (d: number) => {
      i = (i + d + MESSAGES.length) % MESSAGES.length;
      msg.innerHTML = MESSAGES[i];
    };
    header.querySelectorAll<HTMLButtonElement>('[data-bar]').forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.bar))));
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => show(1), 7000);

    const shopBtn = header.querySelector<HTMLButtonElement>('.st-shop > button')!;
    const menu = header.querySelector<HTMLElement>('.st-menu')!;
    const setMenu = (open: boolean) => {
      menu.hidden = !open;
      shopBtn.setAttribute('aria-expanded', String(open));
    };
    shopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenu(menu.hidden);
    });
    document.addEventListener('click', () => setMenu(false));
    document.addEventListener('keydown', (e) => e.key === 'Escape' && setMenu(false));

    const head = header.querySelector('.st-head')!;
    const burger = header.querySelector<HTMLButtonElement>('.st-burger')!;
    burger.addEventListener('click', () => {
      const open = head.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
    });
  }

  const footer = document.querySelector('[data-site-footer]');
  if (footer)
    footer.innerHTML = `<footer class="st-foot">
      <a class="st-logo st-logo-sm" href="${base}">${BOW_LOGO}<span>${SHOP.name}</span></a>
      <p>Keepsakes for a life well loved · printed in the EU and US · <a href="mailto:${SHOP.email}">Contact</a></p>
    </footer>`;
}
