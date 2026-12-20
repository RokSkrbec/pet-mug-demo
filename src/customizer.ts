// Embeddable customizer widget. Same bundle is used by the standalone demo
// and (later) by the Shopify theme app extension.
//
// Flow: before upload the product shows an example illustration for the selected style. When the customer
// uploads a photo, the AI illustration for the selected style is generated automatically and used (the raw
// photo is never placed on a product). Switching style generates that style once and caches it.
//
// Products: the SAME illustration/text is shown on every product (mug, pillow, t-shirt), so switching
// products never costs another AI call. Each product has its own print size, mockup and design position.
// A product's print can have several faces (2 on a mug) that all carry the same design. Print sizes and face
// positions are Printful's (see template.ts), so the exported print file can go to Printful as-is.
//
// Preview: the flat, editable print (Konva) sits underneath; on top, photoMockup.ts renders the real product
// photo with the print warped onto it and lit by the photo's own shading. Hits pass through to the flat print.
import Konva from 'konva';
import type { ProductDef, Template } from './template';
import { loadImage } from './assets';
import { cutout, openablePhoto } from './petPhoto';
import { Compositor, flatRect, loadMockup, type LoadedMockup, type View } from './photoMockup';
import { aiEnabled, aiErrorMessage, illustrate, AiError } from './ai';
import { preloadTurnstile } from './turnstile';
import { GIFTS, SHOP, SIZE_NAMES } from './shop';

export interface Personalization {
  templateId: string;
  productId: string;
  options: Record<string, string>;
  /** Small JPEG for the cart/order preview. */
  previewDataUrl: string;
  /** Full-resolution print file (PNG; transparent for the t-shirt). */
  printBlob: Blob;
  /** What to send to Printful: catalogue product, variant and one print file per placement. */
  printful: { product: number; variant: number; files: { placement: string; blob: Blob; width: number; height: number }[] };
}

/** What the customer filled in at checkout. */
export interface Checkout {
  recipient: 'them' | 'me';
  delivery: string;
  name: string;
  street: string;
  postcode: string;
  city: string;
  /** ISO country code ("SI"). */
  country: string;
  email: string;
  note: string;
}

export interface CustomizerOptions {
  /**
   * "Pay": place the order. Resolves when it's placed (the thank-you screen then shows `html`, if given); throws to
   * show an error. `progress` shows a status line while it runs.
   */
  onCheckout?: (p: Personalization, c: Checkout, progress: (text: string) => void) => Promise<{ html?: string } | void>;
  /** Label of the pay button (default "Pay [TOTAL]"). */
  payLabel?: string;
  /** Small print under the checkout summary. */
  payNote?: string;
  /** Product to start with: a product id ("mug15") or a family ("pillow"). Default: the template's. */
  product?: string;
}

/** The builder's steps. Everything after "Photo" needs the customer's painted pet. */
const STEPS = ['Photo', 'Style', 'Words', 'Gift', 'Checkout'];
const DONE = STEPS.length;
/** Shipping countries: ISO code (what Printful needs) and name. */
const COUNTRIES: [string, string][] = [['SI', 'Slovenia'], ['AT', 'Austria'], ['HR', 'Croatia'], ['DE', 'Germany'], ['IT', 'Italy']];

const ICONS: Record<string, string> = {
  zoomIn: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l5 5M10 7v6M7 10h6"/>',
  zoomOut: '<circle cx="10" cy="10" r="6.5"/><path d="M15 15l5 5M7 10h6"/>',
  rotL: '<path d="M4.5 13a7.5 7.5 0 1 0 2.2-6.3"/><path d="M5 3.5V8h4.5"/>',
  rotR: '<path d="M19.5 13a7.5 7.5 0 1 1-2.2-6.3"/><path d="M19 3.5V8h-4.5"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  mirror: '<path d="M12 3v18" stroke-dasharray="2 2.5"/><path d="M9 7L3.5 17H9zM15 7l5.5 10H15z"/>',
  mug: '<path d="M5 6h11v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"/>',
  pillow: '<path d="M4 5q8 2 16 0q-2 7 0 14q-8-2-16 0q2-7 0-14z"/>',
  tshirt: '<path d="M9 4l-5 3 2 4 2-1v10h8V10l2 1 2-4-5-3a3 3 0 0 1-6 0z"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v5h5"/><circle cx="12" cy="12" r="1.2"/>',
};
const icon = (k: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The three things on a print that the customer can move, resize and rotate independently. */
type El = 'pet' | 'name' | 'greeting';
type TextEl = Exclude<El, 'pet'>;
// Two texts: a line above the painting (prefilled with a greeting) and the name(s) under it. An empty text is left off.
const ELS: El[] = ['pet', 'greeting', 'name'];
const TEXTS: TextEl[] = ['greeting', 'name'];

interface Face {
  face: Konva.Group;
  bg?: Konva.Image;
  els: { pet: Konva.Group; name: Konva.Text; greeting: Konva.Text };
}
/** Position of an element's centre (face px), its scale and rotation. */
type Transform = { x: number; y: number; scale: number; rotation: number };

export async function mountCustomizer(root: HTMLElement, tpl: Template, opts: CustomizerOptions = {}) {
  const product = (id: string) => tpl.products.find((p) => p.id === id)!;
  const tshirt = tpl.products.find((p) => p.colors);
  /** Product families = the product tabs (the 11 oz and 15 oz mug are one tab). */
  const families = [...new Set(tpl.products.map((p) => p.family))];
  const copy = tpl.copy;
  /** "Pet" (or "Couple", "Child") / "Top line" / "Name": the edit switch and the order details. */
  const EL_LABEL: Record<El, string> = { pet: copy.subject, greeting: 'Top line', name: tpl.id === 'love-couple' ? 'Names' : 'Name' };
  const familyProducts = (f: string) => tpl.products.filter((p) => p.family === f);

  const start = tpl.products.find((p) => p.id === opts.product) ?? tpl.products.find((p) => p.family === opts.product);
  const state = {
    product: start?.id ?? tpl.defaultProduct,
    background: tpl.backgrounds[0].id,
    shirtColor: tshirt?.colors?.[0].id ?? '',
    shirtSize: tshirt?.sizes?.includes('M') ? 'M' : (tshirt?.sizes?.[0] ?? ''),
    /** Product last picked in each family (the size picked on the mug tab). */
    familyPick: Object.fromEntries(families.map((f) => [f, familyProducts(f)[0].id])) as Record<string, string>,
    /** The two texts, each with its own font and colour. `picked`: the customer chose the colour (a new background
     *  then no longer resets it to the background's matching colour). */
    text: {
      name: { value: tpl.petName.default, font: tpl.fonts[0], color: tpl.backgrounds[0].textColor, picked: false, on: true },
      greeting: { value: tpl.greetingDefault, font: tpl.fonts[0], color: tpl.backgrounds[0].textColor, picked: false, on: true },
    } as Record<TextEl, { value: string; font: string; color: string; picked: boolean; on: boolean }>,
    /** Element the tool buttons act on (and that has handles when selected on the stage). */
    selected: 'pet' as El,
    mirror: false,
    style: tpl.defaultStyle,
    photo: undefined as File | undefined,
    photoThumb: '',
    /** Using our example dog (no AI): its illustrations are the template's example pictures. */
    example: false,
    /** Finished illustrations (background removed) per style id, for the current photo. Shared by all products. */
    illustrations: {} as Record<string, HTMLCanvasElement>,
    /** Last illustration shown, kept on screen while another style is being painted. */
    lastShown: undefined as HTMLCanvasElement | undefined,
    busy: false,
    busyMsg: '',
    error: '',
    triesLeft: tpl.ai.triesPerPhoto,
    /** Element positions per product (each product has its own print area); missing = product default. */
    transforms: {} as Record<string, Partial<Record<El, Transform>>>,
  };
  if (start) state.familyPick[start.family] = start.id;
  const own = () => state.illustrations[state.style];

  const base = import.meta.env.BASE_URL;
  const gift = (f: string) => GIFTS[f] ?? { name: familyProducts(f)[0].label, desc: '', photo: '' };
  const field = (label: string, name: string, attrs: string, span = true) =>
    `<label class="mb-field-sm${span ? ' mb-span2' : ''}"><span${name === 'name' ? ' data-name-label' : ''}>${label}</span><input class="mb-input" name="${name}" ${attrs}></label>`;
  root.classList.add('mb');
  const arrow = `<svg class="mb-arrow" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M14 6l6 6-6 6"/></svg>`;
  const tick = `<span class="mb-tick-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${ICONS.check}</svg></span>`;
  root.innerHTML = `
    <nav class="mb-steps" aria-label="Steps">
      ${STEPS.map((s, k) => `${k ? '<span class="mb-steps-line" aria-hidden="true"></span>' : ''}<button type="button" data-go="${k}"><span class="mb-steps-num">${k + 1}</span><span class="mb-steps-name">${s}</span></button>`).join('')}
    </nav>
    <div class="mb-main">
    <section class="mb-preview" aria-label="Live preview">
      <div class="mb-stage-box">
        <div class="mb-stage-wrap">
          <div class="pc-stage" tabindex="0" aria-label="Product preview. Drag the design. Arrow keys move it, plus and minus zoom."></div>
          <button type="button" class="mb-adjust-btn" aria-expanded="false" aria-controls="mb-adjust">${icon('move')}<span>Adjust</span></button>
        </div>
        <div class="mb-live" aria-hidden="true">
          <span class="mb-live-tape"></span>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5C7 16.6 3 13.3 3 8.9 3 6.2 5.1 4 7.7 4c1.8 0 3.3.9 4.3 2.4C13 4.9 14.5 4 16.3 4 18.9 4 21 6.2 21 8.9c0 4.4-4 7.7-9 11.6Z"/></svg>
          <span><b>Live preview</b><i>See your keepsake come to life.</i></span>
        </div>
        <span class="mb-example" hidden>${esc(copy.example.badge)}</span>
        <div class="mb-painting" role="status" hidden>
          <div class="mb-sweep" aria-hidden="true"></div>
          <p class="mb-painting-msg"></p>
          <div class="mb-bar" aria-hidden="true"><div></div></div>
        </div>
        <div class="mb-confetti" aria-hidden="true"></div>
        <!-- Layout tools: attached under the image so the result is always in view while adjusting (also on a phone). -->
        <div class="mb-adjust" id="mb-adjust" role="group" aria-label="Adjust the layout" hidden>
          <div class="mb-adjust-top">
            <div class="pc-els" role="radiogroup" aria-label="What to edit">
              ${ELS.map((el) => `<button type="button" role="radio" data-el="${el}">${EL_LABEL[el]}</button>`).join('')}
            </div>
            <button type="button" class="mb-adjust-done" aria-label="Done adjusting">${icon('check')}<span>Done</span></button>
          </div>
          <div class="pc-tools">
            <button type="button" data-tool="zoomIn" aria-label="Bigger" title="Bigger">${icon('zoomIn')}</button>
            <button type="button" data-tool="zoomOut" aria-label="Smaller" title="Smaller">${icon('zoomOut')}</button>
            <button type="button" data-tool="rotL" aria-label="Rotate left" title="Rotate left">${icon('rotL')}</button>
            <button type="button" data-tool="rotR" aria-label="Rotate right" title="Rotate right">${icon('rotR')}</button>
            <button type="button" data-tool="mirror" aria-label="Mirror the painting" title="Mirror the painting">${icon('mirror')}</button>
            <button type="button" data-tool="up" aria-label="Move up" title="Move up">${icon('up')}</button>
            <button type="button" data-tool="down" aria-label="Move down" title="Move down">${icon('down')}</button>
            <button type="button" data-tool="left" aria-label="Move left" title="Move left">${icon('left')}</button>
            <button type="button" data-tool="right" aria-label="Move right" title="Move right">${icon('right')}</button>
            <button type="button" data-tool="reset" aria-label="Reset positions" title="Reset positions">${icon('reset')}</button>
          </div>
          <p class="pc-hint"><span class="pc-hint-mouse">Or drag it on the product · drag a corner to resize</span><span class="pc-hint-touch">Or drag it on the product · pinch to resize</span></p>
        </div>
      </div>

      <div class="mb-panel">
        <div class="mb-row">
          <span class="mb-row-label" id="mb-product-label">Product</span>
          <div class="mb-tiles" role="group" aria-labelledby="mb-product-label">
            ${families
              .map((f) => {
                const g = gift(f);
                return `<button type="button" class="mb-tile" data-product="${f}">
                  <span class="mb-tile-img">${g.photo ? `<img src="${base}${g.photo}" alt="">` : ''}<canvas class="pc-thumb" aria-hidden="true"></canvas>${tick}</span>
                  <span>${esc(familyProducts(f)[0].label)}</span>
                </button>`;
              })
              .join('')}
          </div>
        </div>
        <div class="mb-row" data-section="size" hidden>
          <span class="mb-row-label">Size</span>
          <div class="pc-sizes" role="radiogroup" aria-label="Size"></div>
        </div>
        <div class="mb-row" data-section="shirt" hidden>
          <span class="mb-row-label">Colour<small data-shirt-label></small></span>
          <div class="mb-swatch-row" data-field="shirtColor" role="radiogroup" aria-label="Shirt colour"></div>
        </div>
        <div class="mb-giftnote">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="9" width="17" height="11.5" rx="1"/><path d="M2.5 9h19M12 9v11.5M12 9c-1.5-4-6-5-6.5-2.5S9 9 12 9Zm0 0c1.5-4 6-5 6.5-2.5S15 9 12 9Z"/></svg>
          <span><b>A meaningful gift, beautifully made.</b><small>A timeless keepsake for yourself or someone you love.</small></span>
          <img src="${base}art/gift-lavender.webp" alt="" aria-hidden="true">
        </div>
      </div>

    </section>

    <form class="mb-card" autocomplete="on" novalidate>
      <div class="mb-step" data-step="0">
        <h1 class="mb-h1">${copy.photoTitle}</h1>
        <p class="mb-lead">${esc(copy.photoLead)}</p>
        <div class="pc-pet"></div>
        <div class="mb-tips">
          <figure class="mb-tips-photo"><span class="mb-tape" aria-hidden="true"></span><img src="${esc(copy.tips.img)}" alt="${esc(copy.tips.alt)}"></figure>
          <svg class="mb-tips-arrow" viewBox="0 0 60 30" aria-hidden="true"><path d="M58 10C44 2 24 2 8 18m0 0 2-11M8 18l11-1"/></svg>
          <div>
            <h2>Photo tips for the best result</h2>
            <ul>
              ${copy.tips.items.map((t) => `<li>${esc(t)}</li>`).join('')}
              <li>JPG, PNG or HEIC, any size</li>
            </ul>
          </div>
          <svg class="mb-tips-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5C7 16.6 3 13.3 3 8.9 3 6.2 5.1 4 7.7 4c1.8 0 3.3.9 4.3 2.4C13 4.9 14.5 4 16.3 4 18.9 4 21 6.2 21 8.9c0 4.4-4 7.7-9 11.6Z"/></svg>
        </div>
        <ul class="mb-trust">
          <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15Zm0 0 9-9"/></svg><span>Illustrated just for you</span></li>
          <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg><span>Preview before you buy</span></li>
          <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 6.5h11v9h-11zM13.5 9.5h4l3 3.5v2.5h-7z"/><circle cx="6.5" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/></svg><span>Free shipping on ${esc(SHOP.freeShippingFrom)}+</span></li>
        </ul>
      </div>

      <div class="mb-step" data-step="1" hidden>
        <h1 class="mb-h1">How should we<br>paint <em><span data-pet-name="them"></span>?</em></h1>
        <p class="mb-lead" data-styles-lead></p>
        <div class="pc-styles"></div>
        <div class="pc-ai"></div>
        <div class="pc-botcheck"></div>
        <div class="mb-field" data-section="background">
          <div class="mb-label">Background</div>
          <div class="pc-swatches" data-field="background"></div>
        </div>
      </div>

      <div class="mb-step" data-step="2" hidden>
        <h1 class="mb-h1">Add the <em>words</em></h1>
        <p class="mb-lead">A name, a line, a date. Leave a field empty to leave it off.</p>
        <div class="mb-words">
          <label class="mb-field"><span class="mb-label">${esc(copy.words.nameLabel)}</span>
            <input type="text" class="mb-input" data-text="name" maxlength="28" placeholder="${esc(copy.words.namePlaceholder)}" autocomplete="off"></label>
          <div class="mb-field">
            <label class="mb-field"><span class="mb-label">${esc(copy.words.lineLabel)}</span>
              ${
                copy.words.linePrefix
                  ? // Only the year is typed: the line reads "<prefix><year>" (empty = no line).
                    `<input type="text" class="mb-input mb-input-year" data-text="greeting" data-prefix="${esc(copy.words.linePrefix)}" inputmode="numeric" maxlength="4" placeholder="${esc(copy.words.linePlaceholder)}" autocomplete="off">`
                  : `<input type="text" class="mb-input" data-text="greeting" maxlength="28" placeholder="${esc(copy.words.linePlaceholder)}" autocomplete="off">`
              }</label>
            ${copy.words.suggestions.length ? `<div class="mb-chips">${copy.words.suggestions.map((t) => `<button type="button" data-suggest="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
          </div>
          <div class="mb-field">
            <div class="mb-label">Lettering</div>
            <div class="mb-fonts" role="radiogroup" aria-label="Lettering">${tpl.fonts.map((f) => `<button type="button" role="radio" data-font="${esc(f)}" style="font-family:'${esc(f)}'" aria-label="${esc(f)}"></button>`).join('')}</div>
          </div>
          <div class="mb-field">
            <div class="mb-label">Colour <span class="mb-label-note" data-ink-note></span></div>
            <div class="mb-swatch-row" role="radiogroup" aria-label="Text colour">${tpl.textColors.map((c) => `<button type="button" role="radio" data-color="${c}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
          </div>
        </div>
      </div>

      <div class="mb-step" data-step="3" hidden>
        <h1 class="mb-h1">Where will you<br><em>keep it?</em></h1>
        <p class="mb-lead">Your painting goes on every one. Pick the size and colour under the preview.</p>
        <div class="mb-gifts">
          ${families
            .map((f) => {
              const g = gift(f);
              return `<button type="button" class="mb-gift" data-product="${f}">
            <span class="mb-gift-img">${g.photo ? `<img src="${base}${g.photo}" alt="">` : ''}<canvas class="pc-thumb" aria-hidden="true"></canvas></span>
            <span class="mb-gift-body"><b>${esc(g.name)}</b><small>${esc(g.desc)}</small></span>
            <span class="mb-gift-price" data-price="${f}"></span>
          </button>`;
            })
            .join('')}
        </div>
        <p class="mb-note" data-section="pillow" hidden>18″ × 18″, soft and washable. The painting is on the front, the pattern continues on the back.</p>
      </div>

      <div class="mb-step" data-step="4" hidden>
        <h1 class="mb-h1">Almost <em>theirs</em></h1>
        <div class="mb-field">
          <div class="mb-label">Who's it for?</div>
          <div class="mb-choice2" role="radiogroup" aria-label="Who's it for?">
            <button type="button" role="radio" data-recipient="them"><b>Send it to them</b><small>Gift-ready, no price inside</small></button>
            <button type="button" role="radio" data-recipient="me"><b>Send it to me</b><small>I’ll wrap it myself</small></button>
          </div>
        </div>
        <div class="mb-field">
          <div class="mb-label">When should it arrive?</div>
          <div class="mb-speeds" role="radiogroup" aria-label="Delivery">
            ${SHOP.delivery.map((d) => `<button type="button" role="radio" data-delivery="${d.id}"><span><b>${esc(d.title)}</b><small>${esc(d.text)}</small></span><span>${esc(d.price)}</span></button>`).join('')}
          </div>
        </div>
        <div class="mb-address">
          ${field('Their full name', 'name', 'autocomplete="name" required')}
          ${field('Street and number', 'street', 'autocomplete="street-address" required')}
          ${field('Postcode', 'postcode', 'autocomplete="postal-code" required', false)}
          ${field('City', 'city', 'autocomplete="address-level2" required', false)}
          <label class="mb-field-sm mb-span2"><span>Country</span><select class="mb-input" name="country" autocomplete="country-name">${COUNTRIES.map(([code, n]) => `<option value="${code}">${n}</option>`).join('')}</select></label>
          ${field('Your email, for tracking', 'email', 'type="email" autocomplete="email" required')}
          <label class="mb-field-sm mb-span2"><span>A note in the box <span class="mb-label-note">(optional)</span></span><textarea class="mb-input" name="note" rows="2" maxlength="300" placeholder="${esc(copy.notePlaceholder)}"></textarea></label>
        </div>
        <div class="mb-summary">
          <span data-sum="product"></span><span data-sum="product-price"></span>
          <span data-sum="delivery"></span><span data-sum="delivery-price"></span>
          <b>Total</b><b>${esc(SHOP.total)}</b>
        </div>
        ${opts.payNote ? `<p class="mb-note">${esc(opts.payNote)}</p>` : ''}
      </div>

      <div class="mb-step mb-done" data-step="${DONE}" hidden>
        <div class="mb-tick"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.check}</svg></div>
        <h1 class="mb-h1"><span data-pet-name-s="Your"></span> keepsake<br>is <em>on its way.</em></h1>
        <p class="mb-lead">We're printing it now. You'll get an email with tracking as soon as it ships.</p>
        <div class="mb-done-extra"></div>
        <div class="mb-done-actions">
          <a class="mb-btn" href="${base}#themes">Make another memory</a>
          <button type="button" class="mb-link" data-restart>Start over with this photo</button>
          <button type="button" class="mb-link" data-action="download">Download the print file</button>
        </div>
      </div>

      <div class="mb-nav">
        <button type="button" class="mb-btn-quiet" data-nav="back">${icon('left')}Back</button>
        <p class="mb-nav-msg" role="status"></p>
        <button type="button" class="mb-btn" data-nav="next"><span></span>${arrow}</button>
      </div>
    </form>
    </div>`;

  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector(sel) as T;

  // ---------- assets ----------
  const exampleImgs = Object.fromEntries(
    await Promise.all(tpl.styles.map(async (s) => [s.id, await loadImage(s.example)])),
  ) as Record<string, HTMLImageElement>;
  // Background patterns are rendered per product size, on demand, and cached.
  const bgCache = new Map<string, Promise<HTMLImageElement>>();
  const bgImage = (bgId: string, p: ProductDef) => {
    const key = `${bgId}:${p.id}`;
    if (!bgCache.has(key)) bgCache.set(key, loadImage(tpl.backgrounds.find((b) => b.id === bgId)!.render(p.print.width, p.print.height, p.design.scale)));
    return bgCache.get(key)!;
  };

  // ---------- Konva stage ----------
  const stageEl = $('.pc-stage');
  const stage = new Konva.Stage({ container: stageEl as HTMLDivElement, width: 10, height: 10 });
  const faceLayer = new Konva.Layer(); // the flat print (interactive, hidden under the photo preview)
  const photoLayer = new Konva.Layer({ listening: false }); // photo-realistic preview (clicks pass through)
  const uiLayer = new Konva.Layer();
  stage.add(faceLayer, photoLayer, uiLayer);
  const compositor = new Compositor();
  const photoNode = new Konva.Image({ image: undefined, x: 0, y: 0 });
  photoLayer.add(photoNode);
  // Product photos are loaded on demand and cached.
  const mockups = new Map<string, Promise<LoadedMockup>>();
  const loaded = new Map<string, LoadedMockup>();
  const mockupFor = (p: ProductDef) => {
    if (!mockups.has(p.id)) mockups.set(p.id, loadMockup(p.photo).then((m) => (loaded.set(p.id, m), m)));
    return mockups.get(p.id)!;
  };

  const tr = new Konva.Transformer({
    rotateEnabled: true,
    keepRatio: true,
    flipEnabled: false,
    enabledAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
    anchorSize: 14,
    anchorCornerRadius: 7,
    anchorFill: '#ffffff',
    anchorStroke: '#1d1d1f',
    anchorStrokeWidth: 2,
    borderStroke: '#1d1d1f',
    borderStrokeWidth: 1.5,
    rotateAnchorOffset: 26,
    ignoreStroke: true,
  });
  // Dashed outline of where the design is safe to go (t-shirt: printable area; pillow: inside the seam), shown while
  // something is selected.
  const printArea = new Konva.Rect({ visible: false, listening: false, strokeWidth: 1.5, dash: [6, 5] });
  uiLayer.add(printArea, tr);

  let P = product(state.product);
  let FW = 0;
  let FH = 0;
  let faces: Face[] = [];
  /** Face that shows the selection handles (-1 = nothing selected). */
  let selFace = -1;
  /** Views (product photos on the stage) and which face is shown in each. */
  let views: View[] = [];
  let viewFaces: Face[] = [];

  /** Default layout: pet in the middle, name under it, greeting on top (from the template's design units). */
  function defaultTransform(p: ProductDef, el: El): Transform {
    const d = p.design;
    const s = tpl.pet;
    if (el === 'pet') return { x: d.x + s.x * d.scale, y: d.y + (s.y - s.h / 2) * d.scale, scale: d.scale, rotation: 0 };
    if (el === 'name') return { x: d.x + s.x * d.scale, y: d.y + (s.y + tpl.petName.gap + tpl.petName.fontSize / 2) * d.scale, scale: d.scale, rotation: 0 };
    return { x: p.faces.width / 2, y: p.greeting.y + p.greeting.fontSize / 2, scale: 1, rotation: 0 };
  }
  const transformOf = (p: ProductDef, el: El) => state.transforms[p.id]?.[el] ?? defaultTransform(p, el);
  const toAttrs = (t: Transform) => ({ x: t.x, y: t.y, scaleX: t.scale, scaleY: t.scale, rotation: t.rotation });
  const saveTransform = (el: El) => {
    const n = faces[0]?.els[el];
    if (n) (state.transforms[P.id] ??= {})[el] = { x: n.x(), y: n.y(), scale: n.scaleX(), rotation: n.rotation() };
  };
  /** Pet image px → design units (set in buildPet). Used to keep the printed pet sharp enough. */
  let petFit = 1;
  const zoomRange = (el: El) => {
    const s = defaultTransform(P, el).scale;
    let hi = s * tpl.zoom.max;
    // Printed resolution of the pet = print dpi / (petFit × scale): never zoom below Printful's minimum dpi.
    if (el === 'pet') hi = Math.max(s, Math.min(hi, P.print.dpi / (P.minDpi * petFit)));
    return [s * tpl.zoom.min, hi] as const;
  };

  /** Text colour on product `p`: on a dark shirt, texts whose colour the customer didn't pick turn white. */
  const textColor = (el: TextEl, p: ProductDef) => {
    const t = state.text[el];
    const shirt = p.colors?.find((c) => c.id === state.shirtColor);
    if (t.picked || !shirt) return t.color;
    const n = parseInt(shirt.hex.slice(1), 16);
    const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum < 0.45 ? '#ffffff' : t.color;
  };

  /**
   * Part of the print that face `i` shows, in face px: the face itself plus the background around it, up to halfway
   * to the next face (the strip between the mug's two sides) or the print edge. Each view shows this region, and the
   * print file is put together from these regions, so the preview and the print match.
   */
  function faceRegion(p: ProductDef, i: number) {
    const { x, width } = p.faces;
    const lo = i === 0 ? 0 : (x[i - 1] + width + x[i]) / 2;
    const hi = i === x.length - 1 ? p.print.width : (x[i] + width + x[i + 1]) / 2;
    return { x0: lo - x[i], x1: hi - x[i] };
  }

  /** One print face of product `p` with all its elements. Used on stage and for thumbnails. */
  function makeFace(p: ProductDef, i: number, draggable: boolean): Face {
    const fh = p.print.height;
    const { x0, x1 } = faceRegion(p, i);
    const face = new Konva.Group({ clipFunc: (ctx) => ctx.rect(x0, 0, x1 - x0, fh) });
    const bg = p.background
      ? new Konva.Image({ image: undefined, x: x0, width: x1 - x0, height: fh, crop: { x: p.faces.x[i] + x0, y: 0, width: x1 - x0, height: fh }, listening: false })
      : undefined;
    const common = { name: 'el', draggable };
    const els = {
      pet: new Konva.Group({ ...common, el: 'pet' }),
      name: new Konva.Text({ ...common, el: 'name', wrap: 'none' }),
      greeting: new Konva.Text({ ...common, el: 'greeting', wrap: 'none' }),
    };
    if (bg) face.add(bg);
    face.add(els.greeting, els.pet, els.name);
    buildPet(els.pet);
    styleText(els.name, 'name', p);
    styleText(els.greeting, 'greeting', p);
    ELS.forEach((el) => els[el].setAttrs(toAttrs(transformOf(p, el))));
    return { face, bg, els };
  }

  /** Text content, font and colour. Text is centred on its position, so editing it keeps it in place. */
  function styleText(t: Konva.Text, el: TextEl, p: ProductDef) {
    const { value, font, on } = state.text[el];
    const base = el === 'name' ? tpl.petName.fontSize : p.greeting.fontSize;
    t.setAttrs({ text: value, fontFamily: font, fill: textColor(el, p), fontSize: base });
    // Long texts shrink to fit the print at their default size (the customer can still resize them).
    const maxW = (p.faces.width * 0.86) / defaultTransform(p, el).scale;
    if (t.width() > maxW) t.fontSize((base * maxW) / t.width());
    t.offset({ x: t.width() / 2, y: t.height() / 2 });
    t.visible(on && value.trim().length > 0);
  }

  /** (Re)build the print faces for the current product. */
  function setupProduct() {
    tr.nodes([]);
    selFace = -1;
    faceLayer.destroyChildren();
    const prev = P;
    P = product(state.product);
    // Other size of the same product (15 oz ↔ 11 oz mug): keep the customer's layout, re-centred vertically.
    if (prev !== P && prev.family === P.family && state.transforms[prev.id] && !state.transforms[P.id]) {
      const dy = (P.print.height - prev.print.height) / 2;
      state.transforms[P.id] = Object.fromEntries(
        Object.entries(state.transforms[prev.id]).map(([el, t]) => [el, { ...t, y: t.y + dy }]),
      );
    }
    FW = P.faces.width;
    FH = P.print.height;
    faces = P.faces.x.map((_, i) => makeFace(P, i, true));
    faces.forEach((f) => faceLayer.add(f.face));
    // Every element exists once per face (both sides of the mug) and always moves together.
    for (const el of ELS) {
      faces.forEach((f) => {
        const n = f.els[el];
        const sync = () => faces.forEach((o) => o !== f && o.els[el].setAttrs({ x: n.x(), y: n.y(), scaleX: n.scaleX(), scaleY: n.scaleY(), rotation: n.rotation() }));
        n.on('dragmove', () => {
          sync();
          scheduleCompose();
        });
        n.on('transform', () => {
          const [lo, hi] = zoomRange(el);
          const s = clamp(n.scaleX(), lo, hi);
          n.scale({ x: s, y: s });
          sync();
          scheduleCompose();
        });
        n.on('dragend transformend', () => {
          saveTransform(el);
          changed();
        });
      });
    }
    void applyBackground();
    // UI that depends on the product
    root.querySelectorAll<HTMLButtonElement>('[data-product]').forEach((b) => {
      const on = b.dataset.product === P.family;
      b.classList.toggle('is-active', on);
      b.setAttribute(b.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed', String(on));
    });
    $<HTMLElement>('[data-section=background]').hidden = !P.background;
    $<HTMLElement>('[data-section=shirt]').hidden = !P.colors;
    $<HTMLElement>('[data-section=pillow]').hidden = P.mockup !== 'pillow';
    renderPrices();
    renderSizes();
    syncPanel();
    layout();
    select(state.selected, selFace >= 0 ? lastVisible() : -1);
  }

  // ---------- pet illustration (identical on every face) ----------
  function buildPet(g: Konva.Group) {
    g.destroyChildren();
    const slot = tpl.pet;
    const mine = own();
    // What to show: own illustration > previous illustration (while painting another style) > example.
    const img: CanvasImageSource = mine ?? (state.photo && state.lastShown ? state.lastShown : exampleImgs[state.style]);
    const iw = (img as HTMLCanvasElement).width;
    const ih = (img as HTMLCanvasElement).height;
    const pending = !!state.photo && !mine; // photo uploaded but this style isn't painted (yet)
    const scale = Math.min(slot.h / ih, (slot.w ?? slot.h * 1.1) / iw);
    petFit = scale;
    const w = iw * scale;
    const h = ih * scale;

    // The group's origin is the centre of the pet slot; the pet stands on the slot's bottom edge.
    // Mirror flips the pet around its own centre.
    const flip = new Konva.Group({ scaleX: state.mirror ? -1 : 1 });
    flip.add(new Konva.Image({ image: img, width: w, height: h, offsetX: w / 2, offsetY: h, y: slot.h / 2, opacity: pending ? 0.3 : 1 }));
    g.add(flip);

    if (pending) {
      const msg = state.busy ? '' : state.error ? 'Not painted yet' : ''; // while painting, the overlay says so
      if (msg) {
        const t = new Konva.Text({ name: 'placeholder', text: msg, fontSize: 70, fontFamily: 'Figtree', fill: '#5f6e64', align: 'center' });
        t.offset({ x: t.width() / 2, y: t.height() / 2 });
        g.add(t);
      }
    }

    // Invisible hit area so the whole pet (incl. transparent gaps) is draggable.
    const box = g.getClientRect({ relativeTo: g, skipShadow: true, skipStroke: true });
    const pad = 20;
    const hit = new Konva.Rect({ x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2, fill: 'rgba(0,0,0,0)' });
    g.add(hit);
    hit.moveToBottom();
  }

  function rebuildPets() {
    faces.forEach((f) => buildPet(f.els.pet));
    tr.forceUpdate();
    changed();
  }

  function applyText(el: TextEl) {
    faces.forEach((f) => styleText(f.els[el], el, P));
    if (state.selected === el) select(el, selFace >= 0 ? selFace : -1); // handles follow the new size (or hide when empty)
    changed();
  }

  async function applyBackground() {
    if (!P.background) return;
    const p = P;
    const img = await bgImage(state.background, p);
    if (p !== P) return; // product changed meanwhile
    faces.forEach(({ bg }) => bg?.image(img));
    changed();
  }

  // ---------- transforms (applied to the selected element, on every face) ----------
  function applyAll(el: El, a: Partial<Konva.NodeConfig>) {
    faces.forEach((f) => f.els[el].setAttrs(a));
    saveTransform(el);
    tr.forceUpdate();
    changed();
  }
  const cur = () => faces[0].els[state.selected];
  const zoomBy = (f: number) => {
    const [lo, hi] = zoomRange(state.selected);
    const s = clamp(cur().scaleX() * f, lo, hi);
    applyAll(state.selected, { scaleX: s, scaleY: s });
  };
  const rotateBy = (deg: number) => applyAll(state.selected, { rotation: cur().rotation() + deg });
  // Steps are in face px, so scale them with the product's design scale for a similar on-screen distance.
  const moveBy = (dx: number, dy: number) => applyAll(state.selected, { x: cur().x() + dx * P.design.scale, y: cur().y() + dy * P.design.scale });

  const lastVisible = () => faces.map((f) => f.face.visible()).lastIndexOf(true);
  /**
   * Make `el` the element being edited. Handles are shown on face `i` (default: the visible face) unless i = -1.
   * Also highlights it in the "Edit" switch and its section in the panel.
   */
  function select(el: El, i = lastVisible()) {
    state.selected = el;
    const n = i >= 0 && faces[i]?.face.visible() ? faces[i].els[el] : undefined;
    tr.nodes(n?.visible() ? [n] : []);
    selFace = tr.nodes().length ? i : -1;
    printArea.visible((P.mockup === 'tshirt' || !!P.safe) && selFace >= 0);
    root.querySelectorAll<HTMLButtonElement>('[data-el]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.el === el);
      b.setAttribute('aria-checked', String(b.dataset.el === el));
    });
    root.querySelectorAll<HTMLElement>('[data-text]').forEach((f) => f.classList.toggle('is-editing', f.dataset.text === el));
    mirrorBtn.disabled = el !== 'pet'; // mirror is for the pet only (kept in place so the buttons don't jump)
    uiLayer.batchDraw();
  }
  const deselect = () => select(state.selected, -1);
  /** The element (and face) under a stage event target, if any. */
  function hitEl(target: Konva.Node): [El, number] | undefined {
    const n = target.findAncestor('.el', true);
    if (!n) return;
    const el = n.getAttr('el') as El;
    return [el, faces.findIndex((f) => f.els[el] === n)];
  }
  const openUpload = () => {
    go(0);
    root.querySelector<HTMLInputElement>('input[type=file][data-photo]')?.click();
  };

  stage.on('click tap', (e) => {
    const hit = hitEl(e.target);
    if (!hit) return deselect();
    select(...hit);
    if (hit[0] === 'pet' && !state.photo) openUpload(); // tapping the example pet invites the upload
    else setAdjust(true);
  });
  // Pressing on an element selects it immediately (so you see handles while dragging).
  stage.on('mousedown touchstart', (e) => {
    const hit = hitEl(e.target);
    if (hit) select(...hit);
  });
  // Double-click a text to type in it.
  stage.on('dblclick dbltap', (e) => {
    const el = hitEl(e.target)?.[0];
    if (!el || el === 'pet' || !own()) return;
    go(2);
    $<HTMLInputElement>(`[data-text=${el}]`).focus();
  });
  stage.on('mouseover', (e) => (stageEl.style.cursor = hitEl(e.target) ? 'move' : ''));
  stage.on('mouseout', () => (stageEl.style.cursor = ''));

  // Mouse wheel zoom (only while something is selected, so the page still scrolls otherwise)
  stageEl.addEventListener(
    'wheel',
    (e) => {
      if (selFace < 0) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.05 : 1 / 1.05);
    },
    { passive: false },
  );

  // Two-finger pinch zoom
  let lastDist = 0;
  stage.on('touchmove', (e) => {
    const t = e.evt.touches;
    if (t.length !== 2 || selFace < 0) return;
    e.evt.preventDefault();
    faces.forEach((f) => ELS.forEach((el) => f.els[el].isDragging() && f.els[el].stopDrag()));
    const dist = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    if (lastDist) zoomBy(dist / lastDist);
    lastDist = dist;
  });
  stage.on('touchend', () => (lastDist = 0));

  // Keyboard
  stageEl.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 60 : 15;
    const actions: Record<string, () => void> = {
      ArrowUp: () => moveBy(0, -step),
      ArrowDown: () => moveBy(0, step),
      ArrowLeft: () => moveBy(-step, 0),
      ArrowRight: () => moveBy(step, 0),
      '+': () => zoomBy(1.1),
      '=': () => zoomBy(1.1),
      '-': () => zoomBy(1 / 1.1),
    };
    const fn = actions[e.key];
    if (!fn) return;
    e.preventDefault();
    if (selFace < 0) select(state.selected);
    fn();
  });

  // Pet / text switch (the easy way to pick a small text on a phone)
  root.querySelectorAll<HTMLButtonElement>('[data-el]').forEach((b) => b.addEventListener('click', () => select(b.dataset.el as El)));

  // Toolbar
  const mirrorBtn = $<HTMLButtonElement>('[data-tool=mirror]');
  root.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
    b.addEventListener('click', () => {
      if (selFace < 0) select(state.selected);
      const step = 40;
      switch (b.dataset.tool) {
        case 'zoomIn': return zoomBy(1.1);
        case 'zoomOut': return zoomBy(1 / 1.1);
        case 'rotL': return rotateBy(-5);
        case 'rotR': return rotateBy(5);
        case 'up': return moveBy(0, -step);
        case 'down': return moveBy(0, step);
        case 'left': return moveBy(-step, 0);
        case 'right': return moveBy(step, 0);
        case 'mirror':
          state.mirror = !state.mirror;
          mirrorBtn.classList.toggle('is-active', state.mirror);
          return rebuildPets();
        case 'reset':
          state.mirror = false;
          mirrorBtn.classList.remove('is-active');
          delete state.transforms[P.id];
          faces.forEach((f) => buildPet(f.els.pet));
          ELS.forEach((el) => faces.forEach((f) => f.els[el].setAttrs(toAttrs(defaultTransform(P, el)))));
          tr.forceUpdate();
          return changed();
      }
    }),
  );

  // "Adjust" strip under the image: opens from the pill on the image, or by tapping the pet or a text on the product.
  const adjustEl = $('.mb-adjust');
  const adjustBtn = $<HTMLButtonElement>('.mb-adjust-btn');
  const previewEl = $('.mb-preview');
  function setAdjust(open: boolean, focus = false) {
    if (open === !adjustEl.hidden) return;
    adjustEl.hidden = !open;
    adjustBtn.hidden = open || step === DONE;
    adjustBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      if (selFace < 0) select(state.selected);
      if (focus) $<HTMLButtonElement>('.pc-els .is-active').focus({ preventScroll: true });
      // Phone: the strip must be on screen with the image (it's attached right under it).
      const r = adjustEl.getBoundingClientRect();
      if (r.bottom > innerHeight) adjustEl.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } else {
      deselect();
      if (focus) adjustBtn.focus({ preventScroll: true });
    }
    stick();
  }
  adjustBtn.addEventListener('click', () => setAdjust(true, true));
  $('.mb-adjust-done').addEventListener('click', () => setAdjust(false, true));
  adjustEl.addEventListener('keydown', (e) => e.key === 'Escape' && setAdjust(false, true));

  // Desktop: the preview column sticks while the step card scrolls. When it's taller than the screen it sticks by its
  // bottom instead (so nothing is out of reach) — except while adjusting, when the image itself stays in view.
  function stick() {
    const h = previewEl.offsetHeight;
    previewEl.style.top = `${adjustEl.hidden ? Math.min(12, innerHeight - h - 12) : 12}px`;
  }
  new ResizeObserver(stick).observe(previewEl);
  addEventListener('resize', stick);

  // ---------- preview layout + photo compositing ----------
  function layout() {
    const cw = stageEl.clientWidth;
    if (!cw) return; // not visible yet
    // One big product (like a product photo) unless the preview is wide enough to show both sides of the mug.
    const single = cw < 700;
    const ch = Math.round(cw * (single ? (cw < 440 ? 0.86 : 0.92) : 0.6));
    stage.size({ width: cw, height: ch });
    if (!faces.length) return; // product not set up yet
    const m = loaded.get(P.id);
    if (!m) {
      const p = P;
      void mockupFor(p).then(() => p === P && layout());
      return;
    }
    // One photo per visible face: the mug shows both sides (mirrored photo = handle on the left).
    const n = faces.length > 1 && !single ? faces.length : 1;
    const { crop } = m.def;
    const aspect = crop.w / crop.h;
    const vh = Math.min(ch, cw / n / aspect);
    const vw = vh * aspect;
    const x0 = (cw - n * vw) / 2;
    const y0 = (ch - vh) / 2;
    views = Array.from({ length: n }, (_, i) => ({ x: x0 + i * vw, y: y0, w: vw, h: vh, mirror: n > 1 && i === 0 }));
    viewFaces = n === faces.length ? faces : [faces[faces.length - 1]];
    faces.forEach((f) => f.face.visible(viewFaces.includes(f)));
    viewFaces.forEach((f, i) => {
      const r = flatRect(m.def, views[i], FW, FH);
      f.face.setAttrs({ x: r.x, y: r.y, scaleX: r.scale, scaleY: r.scale });
    });
    if (P.photo.warp.kind === 'rect' || P.safe) {
      const f = viewFaces[0].face;
      const k = f.scaleX();
      const m = P.safe ?? 0;
      const shirtHex = P.colors?.find((c) => c.id === state.shirtColor)?.hex ?? '#ffffff';
      const dark = parseInt(shirtHex.slice(1), 16) < 0x808080;
      printArea.setAttrs({ x: f.x() + m * k, y: f.y() + m * k, width: (FW - 2 * m) * k, height: (FH - 2 * m) * k, stroke: dark ? 'rgba(255,255,255,0.6)' : 'rgba(40,30,20,0.45)' });
    }
    photoNode.setAttrs({ width: cw, height: ch });
    if (selFace >= 0 && !faces[selFace].face.visible()) select(state.selected);
    tr.forceUpdate();
    compose();
  }
  new ResizeObserver(layout).observe(stageEl);

  /** Render the photo-realistic preview from the current flat print. */
  function compose() {
    const m = loaded.get(P.id);
    if (!m || !views.length) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const regions = viewFaces.map((f) => faceRegion(P, faces.indexOf(f)));
    const prints = viewFaces.map((f, i) => {
      const s = f.face.scaleX();
      const { x0, x1 } = regions[i];
      return f.face.toCanvas({ x: f.face.x() + x0 * s, y: f.face.y(), width: (x1 - x0) * s, height: FH * s, pixelRatio: dpr * 1.25 });
    });
    const shirt = P.colors?.find((c) => c.id === state.shirtColor);
    const color = shirt && shirt.id !== 'white' ? shirt.hex : undefined;
    const ranges = regions.map(({ x0, x1 }) => [x0 / FW, x1 / FW] as [number, number]);
    photoNode.image(compositor.render(m, views, prints, stage.width(), stage.height(), dpr, color, ranges));
    photoLayer.batchDraw();
  }
  let composeQueued = false;
  function scheduleCompose() {
    if (composeQueued) return;
    composeQueued = true;
    requestAnimationFrame(() => {
      composeQueued = false;
      compose();
    });
  }

  // ---------- export ----------
  /** The print file: every face's region side by side (they tile the whole print, background included). */
  function renderPrint(ratio = 1): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = Math.round(P.print.width * ratio);
    out.height = Math.round(FH * ratio);
    const ctx = out.getContext('2d')!;
    const placeholders = faceLayer.find('.placeholder');
    placeholders.forEach((n) => n.visible(false));
    faces.forEach((f, i) => {
      const wasVisible = f.face.visible();
      f.face.visible(true);
      const s = f.face.scaleX();
      const { x0, x1 } = faceRegion(P, i);
      const c = f.face.toCanvas({ x: f.face.x() + x0 * s, y: f.face.y(), width: (x1 - x0) * s, height: FH * s, pixelRatio: ratio / s });
      ctx.drawImage(c, Math.round((P.faces.x[i] + x0) * ratio), 0, Math.round((x1 - x0) * ratio), out.height);
      f.face.visible(wasVisible);
    });
    placeholders.forEach((n) => n.visible(true));
    return out;
  }

  /** Back of the pillow: the background pattern alone. */
  async function renderBack(): Promise<HTMLCanvasElement> {
    const out = document.createElement('canvas');
    out.width = P.print.width;
    out.height = P.print.height;
    out.getContext('2d')!.drawImage(await bgImage(state.background, P), 0, 0, out.width, out.height);
    return out;
  }

  function changed() {
    faceLayer.batchDraw();
    scheduleCompose();
    scheduleThumbs();
  }

  // ---------- "your pet on every product" thumbnails (in the product switcher, once the pet is painted) ----------
  // Rendered offscreen with the same faces + compositor as the main preview, so they always match it.
  const thumbLayer = new Konva.Layer();
  new Konva.Stage({ container: document.createElement('div'), width: 1, height: 1 }).add(thumbLayer);
  const thumbCompositor = new Compositor();
  const THUMB = 120; // css px (square)
  let thumbTimer = 0;
  let thumbRun = 0;
  const showThumbs = () => !!state.photo && !!(own() ?? state.lastShown);

  function scheduleThumbs() {
    clearTimeout(thumbTimer);
    thumbTimer = window.setTimeout(() => void renderThumbs(), 250);
  }

  async function renderThumbs() {
    const on = showThumbs();
    root.classList.toggle('has-thumbs', on);
    if (!on) return;
    const run = ++thumbRun;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const p of families.map((f) => product(state.familyPick[f]))) {
      const [m, bgImg] = await Promise.all([mockupFor(p), p.background ? bgImage(state.background, p) : undefined]);
      if (run !== thumbRun) return; // something changed meanwhile; a newer run takes over
      // One view, showing the last face (on the mug: handle on the right), like the main preview on a phone.
      const { crop } = m.def;
      const vh = Math.min(THUMB, THUMB / (crop.w / crop.h));
      const vw = vh * (crop.w / crop.h);
      const view: View = { x: (THUMB - vw) / 2, y: (THUMB - vh) / 2, w: vw, h: vh, mirror: false };
      const last = p.faces.x.length - 1;
      const f = makeFace(p, last, false);
      thumbLayer.add(f.face);
      f.bg?.image(bgImg);
      f.face.find('.placeholder').forEach((n) => n.visible(false));
      const fw = p.faces.width;
      const r = flatRect(m.def, view, fw, p.print.height);
      f.face.setAttrs({ x: r.x, y: r.y, scaleX: r.scale, scaleY: r.scale });
      const { x0, x1 } = faceRegion(p, last);
      const print = f.face.toCanvas({ x: r.x + x0 * r.scale, y: r.y, width: (x1 - x0) * r.scale, height: p.print.height * r.scale, pixelRatio: dpr * 1.25 });
      f.face.destroy();
      const shirt = p.colors?.find((c) => c.id === state.shirtColor);
      const out = thumbCompositor.render(m, [view], [print], THUMB, THUMB, dpr, shirt && shirt.id !== 'white' ? shirt.hex : undefined, [[x0 / fw, x1 / fw]]);
      root.querySelectorAll<HTMLCanvasElement>(`[data-product="${p.family}"] .pc-thumb`).forEach((c) => {
        c.width = out.width;
        c.height = out.height;
        c.getContext('2d')!.drawImage(out, 0, 0);
      });
    }
  }

  async function exportPersonalization(): Promise<Personalization> {
    await document.fonts.ready;
    const print = renderPrint(1);
    const png = (c: HTMLCanvasElement) => new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/png'));
    const printBlob = await png(print);
    const shirt = P.colors?.find((c) => c.id === state.shirtColor);
    const pf = P.printful;
    const variant = pf.variant ?? pf.variants![state.shirtColor][state.shirtSize];
    const files = [{ placement: pf.placement, blob: printBlob, width: print.width, height: print.height }];
    if (pf.back) {
      const back = await renderBack();
      files.push({ placement: 'back', blob: await png(back), width: back.width, height: back.height });
    }
    const prev = document.createElement('canvas');
    prev.width = 800;
    prev.height = Math.round((800 * print.height) / print.width);
    const pctx = prev.getContext('2d')!;
    pctx.fillStyle = shirt?.hex ?? '#ffffff'; // transparent prints (t-shirt) previewed on the shirt colour
    pctx.fillRect(0, 0, prev.width, prev.height);
    pctx.drawImage(print, 0, 0, prev.width, prev.height);
    const options: Record<string, string> = {
      Product: P.sizeLabel ? `${P.label} ${P.sizeLabel}` : P.label,
      Style: tpl.styles.find((s) => s.id === state.style)!.label,
      ...(P.background ? { Background: tpl.backgrounds.find((b) => b.id === state.background)!.label } : {}),
      ...(shirt ? { 'Shirt color': shirt.label, Size: state.shirtSize } : {}),
      ...Object.fromEntries(
        TEXTS.flatMap((el) => {
          const t = state.text[el];
          if (!t.on || !t.value.trim()) return [[EL_LABEL[el], '(off)']];
          return [[EL_LABEL[el], t.value], [`${EL_LABEL[el]} font`, t.font], [`${EL_LABEL[el]} color`, t.color]];
        }),
      ),
      Mirrored: state.mirror ? 'Yes' : 'No',
    };
    return {
      templateId: tpl.id,
      productId: P.id,
      options,
      previewDataUrl: prev.toDataURL('image/jpeg', 0.85),
      printBlob,
      printful: { product: pf.product, variant, files },
    };
  }

  // ---------- panel (the steps on the right) ----------
  const card = $<HTMLFormElement>('.mb-card');
  const petEl = $('.pc-pet');
  const stylesEl = $('.pc-styles');
  const aiEl = $('.pc-ai');
  const wordsEl = $('.mb-words');
  const navMsg = $('.mb-nav-msg');
  const nextBtn = $<HTMLButtonElement>('[data-nav=next]');
  const backBtn = $<HTMLButtonElement>('[data-nav=back]');
  const stepEls = [...root.querySelectorAll<HTMLElement>('.mb-step')];
  const stepBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-go]')];
  const NEXT = ['Continue to Style', 'Continue to Words', 'Continue to Gift', 'Continue to Checkout', opts.payLabel ?? `Pay ${SHOP.total}`];
  let step = 0;
  /** Furthest step reached (the step buttons at the top can jump back to any step up to here). */
  let maxStep = 0;
  let paying = false;
  const checkout = { recipient: 'them' as Checkout['recipient'], delivery: SHOP.delivery[0].id };

  const petName = () => state.text.name.value.trim();
  const say = (text: string, error = false) => {
    navMsg.textContent = text;
    navMsg.classList.toggle('is-error', error);
  };

  function go(k: number) {
    if (k > 0 && k < DONE && !own()) return;
    step = k;
    maxStep = Math.max(maxStep, Math.min(k, DONE - 1));
    stepEls.forEach((el) => (el.hidden = Number(el.dataset.step) !== k));
    say('');
    if (k === DONE - 1) renderSummary();
    renderNav();
    // On a phone the steps are under the preview: bring the new step into view.
    if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  function renderNav() {
    stepBtns.forEach((b, k) => {
      b.disabled = step === DONE || paying || k > maxStep || (k > 0 && !own());
      b.classList.toggle('is-current', k === step);
      b.classList.toggle('is-reached', k <= maxStep);
      if (k === step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    // Until there's a painted pet the Continue button is disabled (and, on a phone, not shown: the photo picker is the only action).
    $('.mb-nav').hidden = step === DONE;
    if (step === DONE) setAdjust(false);
    adjustBtn.hidden = step === DONE || !adjustEl.hidden;
    $('.mb-nav').classList.toggle('is-waiting', step === 0 && !own());
    backBtn.hidden = step === 0;
    nextBtn.querySelector('span')!.textContent = NEXT[Math.min(step, NEXT.length - 1)];
    nextBtn.disabled = paying || state.busy || !own();
  }

  /** The pet's name in headings ("How should we paint Luna?"). */
  function renderNames() {
    const n = petName();
    root.querySelectorAll<HTMLElement>('[data-pet-name]').forEach((e) => (e.textContent = n || e.dataset.petName!));
    root.querySelectorAll<HTMLElement>('[data-pet-name-s]').forEach((e) => (e.textContent = n ? `${n}’s` : e.dataset.petNameS!));
    root.querySelectorAll<HTMLButtonElement>('[data-font]').forEach((b) => (b.textContent = n || tpl.petName.default));
  }

  function renderPetPanel() {
    if (!state.photo) {
      petEl.innerHTML = `
        <label class="mb-drop">
          <input class="mb-file" type="file" accept="image/*,.heic,.heif" data-photo>
          <span class="mb-drop-icon">${icon('upload')}</span>
          <b class="mb-drop-title">Upload a photo</b>
          <span class="mb-drop-text">Drag &amp; drop here, or <u>click</u> to choose a file</span>
          <small>JPG, PNG or HEIC <span aria-hidden="true">•</span> Any size</small>
          <span class="mb-btn mb-drop-btn" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="m3.5 17 5-5 4 4 3-3 5 5"/></svg>Choose a photo<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M14 6l6 6-6 6"/></svg></span>
        </label>
        <button type="button" class="mb-btn-outline mb-sample" data-example><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9.5" r="1.8"/><path d="m3.5 17 5-5 4 4 3-3 5 5"/></svg>Use a sample photo</button>`;
      return;
    }
    const status = state.busy
      ? `<span>Painting… <span data-pct>0</span>%</span>`
      : state.error
        ? `<span class="is-error">${esc(state.error)}</span>`
        : own()
          ? `<span class="is-ok">${state.example ? esc(copy.example.ok) : 'Painted ✓'}</span>`
          : '<span>Not painted yet</span>';
    const retry = !state.busy && !own() && !state.example && state.triesLeft > 0;
    petEl.innerHTML = `
      <div class="mb-photo">
        <img src="${state.photoThumb}" alt="Your photo">
        <div class="mb-photo-text"><b>${esc(state.example ? copy.example.file : state.photo.name || 'Your photo')}</b>${status}</div>
        <label class="mb-btn-outline mb-btn-sm${state.busy ? ' is-disabled' : ''}"><input class="mb-file" type="file" accept="image/*,.heic,.heif" data-photo ${state.busy ? 'disabled' : ''}>Change</label>
      </div>
      ${retry ? '<button type="button" class="mb-btn-outline" data-ai="paint">Try again</button>' : ''}`;
  }

  // Style cards show the customer's own painting once it exists (data URLs cached per canvas).
  const dataUrls = new WeakMap<HTMLCanvasElement, string>();
  const dataUrl = (c: HTMLCanvasElement) => {
    if (!dataUrls.has(c)) dataUrls.set(c, c.toDataURL('image/png'));
    return dataUrls.get(c)!;
  };

  function renderStyles() {
    stylesEl.innerHTML = tpl.styles
      .map((s) => {
        const on = s.id === state.style;
        const done = state.illustrations[s.id];
        const tag =
          on && state.busy ? 'Painting…'
          : on && done ? 'On your gift'
          : done ? (state.example ? 'Example' : 'Painted · free')
          : aiEnabled && state.triesLeft <= 0 ? 'No paintings left'
          : 'Paint this style';
        return `<button type="button" class="mb-style${on ? ' is-active' : ''}" data-style="${s.id}" aria-pressed="${on}" ${state.busy ? 'disabled' : ''}>
          <span class="mb-style-art" style="background:${s.bg ?? 'var(--sand)'}"><img src="${done ? dataUrl(done) : s.example}" alt=""></span>
          <span class="mb-style-body"><b>${esc(s.label)}</b><small>${tag}</small></span>
        </button>`;
      })
      .join('');
    $('[data-styles-lead]').textContent = state.example
      ? copy.example.lead
      : aiEnabled
        ? `Switching back to a style you've tried is free. ${state.triesLeft} ${state.triesLeft === 1 ? 'painting' : 'paintings'} left.`
        : 'Switching back to a style you’ve tried is free.';
    const parts: string[] = [];
    if (state.error) parts.push(`<p class="mb-error">${esc(state.error)}</p>`);
    if (state.photo && !state.example && !state.busy && aiEnabled && state.triesLeft > 0)
      parts.push(`<button type="button" class="mb-btn-outline mb-btn-sm" data-ai="paint">${own() ? '↻ Paint this style again' : '✨ Paint this style'}</button>`);
    aiEl.innerHTML = parts.join('');
  }

  // Painting overlay on the preview: the AI takes 20–30 s, so the bar eases towards the end and messages change.
  const overlay = $('.mb-painting');
  const bar = $<HTMLElement>('.mb-bar > div');
  const overlayMsg = $('.mb-painting-msg');
  let paintTimer = 0;
  function renderPainting() {
    overlay.hidden = !state.busy;
    clearInterval(paintTimer);
    if (!state.busy) return;
    const t0 = performance.now();
    const who = petName() ? `${petName()}’s` : 'their';
    const msgs = [`Looking for ${who} best side…`, 'Mixing the watercolours…', copy.paintingStep, 'Adding the finishing touches…'];
    const tick = () => {
      const pct = Math.min(96, Math.round(100 * (1 - Math.exp((performance.now() - t0) / -11000))));
      bar.style.width = `${pct}%`;
      overlayMsg.textContent = msgs[Math.min(3, Math.floor(pct / 26))];
      root.querySelectorAll('[data-pct]').forEach((e) => (e.textContent = String(pct)));
    };
    tick();
    paintTimer = window.setInterval(tick, 250);
  }

  function renderAll() {
    $('.mb-example').hidden = !!state.photo;
    renderPetPanel();
    renderStyles();
    renderPainting();
    renderNav();
    rebuildPets();
  }

  function renderPrices() {
    root.querySelectorAll<HTMLElement>('[data-price]').forEach((e) => (e.textContent = SHOP.prices[state.familyPick[e.dataset.price!]] ?? ''));
    const shirt = P.colors?.find((c) => c.id === state.shirtColor);
    if (shirt) $('[data-shirt-label]').textContent = shirt.label;
  }

  function syncPanel() {
    const pressed = (b: HTMLButtonElement, on: boolean) => {
      b.classList.toggle('is-active', on);
      b.setAttribute(b.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed', String(on));
    };
    root.querySelectorAll<HTMLButtonElement>('[data-field=background] button').forEach((b) => pressed(b, b.dataset.v === state.background));
    root.querySelectorAll<HTMLButtonElement>('[data-field=shirtColor] button').forEach((b) => pressed(b, b.dataset.v === state.shirtColor));
    // One lettering and one colour for both texts.
    const t = state.text.name;
    root.querySelectorAll<HTMLButtonElement>('[data-font]').forEach((b) => pressed(b, b.dataset.font === t.font));
    const color = textColor('name', P);
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) => pressed(b, b.dataset.color === color));
    const shirt = P.colors?.find((c) => c.id === state.shirtColor);
    $('[data-ink-note]').textContent = shirt && color === '#ffffff' && !t.picked ? `· white is used on the ${shirt.label.toLowerCase()} tee` : '';
    root.querySelectorAll<HTMLButtonElement>('[data-recipient]').forEach((b) => pressed(b, b.dataset.recipient === checkout.recipient));
    root.querySelectorAll<HTMLButtonElement>('[data-delivery]').forEach((b) => pressed(b, b.dataset.delivery === checkout.delivery));
    $('[data-name-label]').textContent = checkout.recipient === 'them' ? 'Their full name' : 'Your full name';
    renderPrices();
  }

  function renderSummary() {
    const shirt = P.colors?.find((c) => c.id === state.shirtColor);
    const option = shirt ? `${shirt.label}, ${state.shirtSize}` : (P.sizeLabel ?? (P.mockup === 'pillow' ? '18″ × 18″' : ''));
    const who = petName() ? `${petName()}’s` : 'Your';
    const d = SHOP.delivery.find((x) => x.id === checkout.delivery)!;
    $('[data-sum=product]').textContent = `${who} ${P.label.toLowerCase()}${option ? ` · ${option}` : ''}`;
    $('[data-sum=product-price]').textContent = SHOP.prices[P.id] ?? '';
    $('[data-sum=delivery]').textContent = `${d.title} delivery`;
    $('[data-sum=delivery-price]').textContent = d.price;
  }

  $('[data-field=background]').innerHTML = tpl.backgrounds
    .map((b) => `<button type="button" data-v="${b.id}" aria-pressed="false"><img src="${b.render(240, 200, 0.22)}" alt=""><span>${b.label}</span></button>`)
    .join('');
  $('[data-field=shirtColor]').innerHTML = (tshirt?.colors ?? [])
    .map((c) => `<button type="button" role="radio" data-v="${c.id}" style="--c:${c.hex}" aria-label="${c.label}" title="${c.label}"></button>`)
    .join('');
  root.querySelectorAll<HTMLInputElement>('[data-text]').forEach((i) => {
    const v = state.text[i.dataset.text as TextEl].value;
    const prefix = i.dataset.prefix;
    i.value = prefix && v.startsWith(prefix) ? v.slice(prefix.length) : v;
  });

  const pick = (e: Event) => (e.target as HTMLElement).closest('button')?.dataset.v;
  root.querySelectorAll<HTMLButtonElement>('[data-product]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.product === P.family) return;
      state.product = state.familyPick[b.dataset.product!];
      setupProduct();
      scheduleThumbs();
      if (step === DONE - 1) renderSummary();
    }),
  );

  // Size: the mug's 11 oz / 15 oz are separate products (different print height); shirt sizes share one print.
  const sizesEl = $('.pc-sizes');
  function renderSizes() {
    const fam = familyProducts(P.family);
    const opts = fam.length > 1 ? fam.map((p) => [p.id, p.sizeLabel ?? p.label, SIZE_NAMES[p.id] ?? '']) : (P.sizes ?? []).map((s) => [s, s, '']);
    const cur = fam.length > 1 ? P.id : state.shirtSize;
    $<HTMLElement>('[data-section=size]').hidden = opts.length < 2;
    sizesEl.classList.toggle('is-wide', fam.length > 1);
    sizesEl.innerHTML = opts
      .map(([v, l, n]) => `<button type="button" role="radio" data-size="${esc(v)}" class="${v === cur ? 'is-active' : ''}" aria-checked="${v === cur}">${n ? `<b>${esc(n)}</b><small>(${esc(l)})</small>` : esc(l)}${v === cur ? tick : ''}</button>`)
      .join('');
  }
  sizesEl.addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.size;
    if (!v) return;
    if (familyProducts(P.family).length > 1) {
      if (v === P.id) return;
      state.product = state.familyPick[P.family] = v;
      setupProduct();
      scheduleThumbs();
    } else {
      state.shirtSize = v;
      renderSizes();
    }
  });
  $('[data-field=background]').addEventListener('click', (e) => {
    const v = pick(e);
    if (!v) return;
    state.background = v;
    // Texts follow the background's matching colour, unless the customer picked one themselves.
    const color = tpl.backgrounds.find((b) => b.id === v)!.textColor;
    for (const el of TEXTS) {
      if (state.text[el].picked) continue;
      state.text[el].color = color;
      applyText(el);
    }
    void applyBackground();
    syncPanel();
  });
  $('[data-field=shirtColor]').addEventListener('click', (e) => {
    const v = pick(e);
    if (!v) return;
    state.shirtColor = v;
    TEXTS.forEach((el) => !state.text[el].picked && applyText(el)); // white text on dark shirts
    syncPanel();
    layout();
    scheduleThumbs();
  });

  // Words: typing in a field selects that text on the product, so you see what you're changing.
  wordsEl.addEventListener('input', (e) => {
    const i = e.target as HTMLInputElement;
    const el = i.dataset.text as TextEl | undefined;
    if (!el) return;
    const prefix = i.dataset.prefix;
    if (prefix) i.value = i.value.replace(/\D/g, ''); // year: digits only
    state.text[el].value = prefix ? (i.value ? prefix + i.value : '') : i.value;
    applyText(el);
    if (el === 'name') renderNames();
  });
  wordsEl.addEventListener('focusin', (e) => {
    const el = (e.target as HTMLElement).dataset.text as TextEl | undefined;
    if (el && state.selected !== el) select(el, -1);
  });
  wordsEl.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.suggest) {
      state.text.greeting.value = $<HTMLInputElement>('[data-text=greeting]').value = b.dataset.suggest;
      applyText('greeting');
      return;
    }
    if (b.dataset.color) {
      for (const el of TEXTS) Object.assign(state.text[el], { color: b.dataset.color, picked: true });
    } else if (b.dataset.font) {
      const font = b.dataset.font;
      await document.fonts.load(`80px "${font}"`);
      for (const el of TEXTS) state.text[el].font = font;
    } else return;
    syncPanel();
    TEXTS.forEach(applyText);
  });

  // Checkout choices
  card.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b?.dataset.recipient) checkout.recipient = b.dataset.recipient as Checkout['recipient'];
    else if (b?.dataset.delivery) checkout.delivery = b.dataset.delivery;
    else return;
    syncPanel();
    renderSummary();
  });
  card.addEventListener('submit', (e) => e.preventDefault()); // Enter in a field must not reload the page

  petEl.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.photo !== undefined && t.files?.[0]) void onUpload(t.files[0]);
  });
  // Drag & drop a photo onto the upload box.
  petEl.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files') || state.busy) return;
    e.preventDefault();
    petEl.querySelector('.mb-drop')?.classList.add('is-over');
  });
  petEl.addEventListener('dragleave', () => petEl.querySelector('.mb-drop')?.classList.remove('is-over'));
  petEl.addEventListener('drop', (e) => {
    petEl.querySelector('.mb-drop')?.classList.remove('is-over');
    const file = e.dataTransfer?.files[0];
    if (!file || state.busy) return;
    e.preventDefault();
    if (file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) void onUpload(file);
    else say('Please drop a photo (JPG, PNG or HEIC).', true);
  });
  petEl.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-example]')) useExample();
    else if (t.closest('[data-ai=paint]')) void paint(state.style);
  });

  stylesEl.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest('button')?.dataset.style;
    if (!id || id === state.style || state.busy) return;
    state.style = id;
    state.error = '';
    renderStyles();
    rebuildPets();
    // Paint the newly picked style automatically (once; cached afterwards).
    if (state.photo && !own()) void paint(id);
    else renderNav();
  });
  aiEl.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('[data-ai=paint]')) void paint(state.style);
  });

  // Step navigation
  stepBtns.forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.go))));
  backBtn.addEventListener('click', () => go(Math.max(0, step - 1)));
  nextBtn.addEventListener('click', () => (step === DONE - 1 ? void pay() : go(step + 1)));
  $('[data-restart]').addEventListener('click', () => {
    $('.mb-done-extra').innerHTML = '';
    go(1);
  });

  // ---------- upload + AI ----------
  const revokeThumb = () => state.photoThumb.startsWith('blob:') && URL.revokeObjectURL(state.photoThumb);

  async function onUpload(picked: File) {
    let file: File;
    try {
      say('Opening your photo…');
      file = await openablePhoto(picked);
    } catch {
      say("We couldn't open this photo. Please use a JPG, PNG or HEIC photo.", true);
      return;
    }
    revokeThumb();
    state.photo = file;
    state.photoThumb = URL.createObjectURL(file);
    state.example = false;
    state.illustrations = {};
    state.lastShown = undefined;
    state.triesLeft = tpl.ai.triesPerPhoto;
    state.error = '';
    say('');
    await paint(state.style);
  }

  /** "Use a sample photo": the template's example pictures stand in for the painting (no AI call). */
  function useExample() {
    revokeThumb();
    state.photo = new File([], copy.example.file);
    state.photoThumb = exampleImgs[state.style].src;
    state.example = true;
    state.error = '';
    state.illustrations = Object.fromEntries(
      tpl.styles.map((s) => {
        const img = exampleImgs[s.id];
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')!.drawImage(img, 0, 0);
        return [s.id, c];
      }),
    );
    state.lastShown = own();
    renderAll();
    setTimeout(() => step === 0 && go(1), 600);
  }

  async function paint(style: string) {
    if (!state.photo || state.busy || state.example) return;
    if (aiEnabled && state.triesLeft <= 0) return;
    const first = !Object.keys(state.illustrations).length;
    state.busy = true;
    state.error = '';
    renderAll();
    try {
      let image: Blob = state.photo;
      if (aiEnabled) {
        // Already painted = "Paint again": ask for a new picture, not the cached one.
        const fresh = !!state.illustrations[style];
        const { blob, remaining, cached } = await illustrate(state.photo, style, { fresh, botCheck: $('.pc-botcheck') });
        state.triesLeft = Math.min(state.triesLeft - (cached ? 0 : 1), remaining);
        image = blob;
      }
      const { canvas } = await cutout(image);
      state.illustrations[style] = canvas;
      state.lastShown = canvas;
    } catch (err) {
      console.error(err);
      // Overload/network problems don't cost the customer a try.
      if (err instanceof AiError && !['network', 'timeout', 'upstream_busy', 'bot_check'].includes(err.code)) state.triesLeft--;
      if (err instanceof AiError && err.remaining !== undefined) state.triesLeft = Math.min(state.triesLeft, err.remaining);
      state.triesLeft = Math.max(0, state.triesLeft);
      state.error = aiErrorMessage(err);
    }
    state.busy = false;
    renderAll();
    // First painting of a new photo: move on to the styles by itself.
    if (first && own() && step === 0) setTimeout(() => step === 0 && go(1), 700);
  }

  // ---------- order ----------
  function readyForExport() {
    if (own()) return true;
    say(state.busy ? copy.waitPaint : copy.needPhoto, true);
    return false;
  }

  function confetti() {
    const box = $('.mb-confetti');
    const colors = ['var(--pink)', 'var(--butter)', 'var(--mint)', 'var(--cranberry)'];
    box.innerHTML = Array.from(
      { length: 24 },
      (_, k) => `<span style="left:${(k * 53) % 100}%;background:${colors[k % 4]};animation-duration:${(2.2 + (k % 5) * 0.3).toFixed(1)}s;animation-delay:${((k % 6) * 0.15).toFixed(2)}s"></span>`,
    ).join('');
    setTimeout(() => (box.innerHTML = ''), 6000);
  }

  async function pay() {
    if (!readyForExport() || paying) return;
    const fields = [...stepEls[DONE - 1].querySelectorAll<HTMLInputElement>('input, select, textarea')];
    const bad = fields.find((f) => !f.checkValidity());
    if (bad) {
      bad.reportValidity();
      return;
    }
    const v = (name: string) => fields.find((f) => f.name === name)?.value.trim() ?? '';
    const c: Checkout = { ...checkout, name: v('name'), street: v('street'), postcode: v('postcode'), city: v('city'), country: v('country'), email: v('email'), note: v('note') };
    paying = true;
    renderNav();
    say('Placing your order…');
    try {
      const p = await exportPersonalization();
      const res = await opts.onCheckout?.(p, c, (t) => say(t));
      $('.mb-done-extra').innerHTML = res?.html ?? '';
      paying = false;
      deselect();
      go(DONE);
      confetti();
    } catch (err) {
      paying = false;
      say(err instanceof Error ? err.message : String(err), true);
      renderNav();
    }
  }

  root.querySelector('[data-action=download]')!.addEventListener('click', async () => {
    if (!readyForExport()) return;
    const p = await exportPersonalization();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(p.printBlob);
    a.download = `${tpl.id}-${P.id}-print-${P.print.width}x${P.print.height}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    const back = p.printful.files.find((f) => f.placement === 'back');
    if (back) {
      const b = document.createElement('a');
      b.href = URL.createObjectURL(back.blob);
      b.download = `${tpl.id}-${P.id}-back-${back.width}x${back.height}.png`;
      setTimeout(() => b.click(), 300);
      setTimeout(() => URL.revokeObjectURL(b.href), 5000);
    }
  });

  // ---------- initial render ----------
  await Promise.all(tpl.fonts.map((f) => document.fonts.load(`80px "${f}"`).catch(() => undefined)));
  await mockupFor(P);
  renderNames();
  renderAll();
  setupProduct();
  tpl.products.forEach((p) => void mockupFor(p)); // warm the other product photos
  if (aiEnabled) void preloadTurnstile();

  /** Has the customer's own illustration (not the example)? */
  const ready = () => !!own();
  return { exportPersonalization, ready };
}
