// The store step between a theme and the builder: every product of the theme as a shop card (photo, name, price).
// The photos show the theme's example design on the product (scripts/card-images.mjs renders them from the builder).
// A card opens the builder with that product already picked: builder.html?theme=<id>&product=<family>.
import { mountSite } from './site';
import { GIFTS, SHOP, THEMES } from './shop';
import { TEMPLATES } from './template';

mountSite();

const base = import.meta.env.BASE_URL;
const id = new URLSearchParams(location.search).get('theme') ?? '';
const theme = THEMES.find((t) => t.id === id && !t.soon);
const tpl = TEMPLATES[id];
// Unknown or "Coming soon" theme: back to the theme picker.
if (!theme || !tpl) location.replace(`${base}#themes`);
else {
  document.title = `${theme.name} keepsakes · ${SHOP.name}`;
  document.querySelector('[data-eyebrow]')!.textContent = `${theme.name} collection`;
  document.querySelector('[data-sub]')!.textContent = theme.text;
  document.querySelector('[data-crumb]')!.textContent = theme.name;

  // One card per product family (the 11 oz and 15 oz mug are one card; the size is picked in the builder).
  const families = [...new Set(tpl.products.map((p) => p.family))];
  document.querySelector('[data-count]')!.textContent = `${families.length} products`;
  const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M14 6l6 6-6 6"/></svg>';
  document.querySelector('[data-products]')!.innerHTML = families
    .map((f) => {
      const items = tpl.products.filter((p) => p.family === f);
      const g = GIFTS[f] ?? { name: items[0].label, desc: '' };
      const price = SHOP.prices[items[0].id] ?? '';
      return `<li>
        <a class="cl-card" href="${base}builder.html?theme=${theme.id}&product=${f}">
          <span class="cl-img"><img src="${base}products/card-${theme.id}-${f}.webp" alt="" loading="lazy"><span class="cl-go">Personalize ${arrow}</span></span>
          <span class="cl-name">${g.name}</span>
          ${g.desc ? `<span class="cl-desc">${g.desc}</span>` : ''}
          <span class="cl-price">${items.length > 1 ? 'From ' : ''}${price}</span>
        </a>
      </li>`;
    })
    .join('');
}
