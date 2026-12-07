# Pet gift customizer (demo)

Teeinblue-style product personalizer. Runs entirely in the browser, so it costs $0 per customer.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static files in dist/ → deploy to Cloudflare Pages / Vercel
```

## Pages

- **`index.html`: landing page.** Hero, "moments", how it works, then the theme picker ("What memories do you want to
  make?"): five themes (Pets, Kids, Love, Friends, Family). The big card has the Start button; clicking a
  small card swaps it into the big spot (View Transitions). Each theme opens its products, `collection.html?theme=<id>`: **pets**
  (Christmas pet), **love** (a couple painted together, "Together since <year>" + names) and **kids** (a child,
  picture-book style) have their own template (`TEMPLATES` in `src/template.ts`). Friends and Family show a "Coming
  soon" tape and aren't clickable yet (`soon` in `src/shop.ts`).
- **`collection.html`: the theme's products** as a shop grid (product photo, name, price placeholder). A card opens
  `builder.html?theme=<id>&product=<family>` with that product already picked. The card photos
  (`public/products/card-<theme>-<family>.webp`) are the builder's own preview of the theme's example; re-render them
  with `scripts/card-images.mjs` when a template's look changes.
- **`builder.html`: the gift builder.** Banner, step bar, the live product preview with the product / size / colour
  picker under it on the left, one step at a time on the right: Photo → Style → Words → Gift → Checkout → thank-you
  screen. Photos can be dropped on the upload box. "Use a sample photo" walks through it without the AI. Checkout is a
  demo (no payment): the thank-you screen shows what the shop would receive.

The design is drawn 1122 px wide: desktop sizes are "design px" × `--k` (`src/site.css`), so the pages scale like the
design (up to 1.3×). The paper/ribbon/polaroid artwork in `public/art/` is cut from the design mockups.

Prices, delivery times, the shop name and other undecided details are in **`src/shop.ts`** (`[PLACEHOLDERS]`, plus the
review quote on the landing page and the rating in builder.html). Colours and fonts are in `src/tokens.css`.

## How it works

1. Before upload the mug shows an **example illustration** for the selected style (`public/examples/`).
2. When the customer uploads a photo, it goes (downscaled) to the AI worker, which returns a **watercolor
   illustration with the chosen accessories painted in**. The raw photo is never placed on the mug.
3. Nano Banana paints the pet on a flat green screen; the browser keys the green out instantly (no ML model, no download) and places the pet on the product.
4. Switching style paints that style once; already painted styles are cached, so switching back is free.

| File | What it does |
|---|---|
| `src/template.ts` | Template = pure data (print size, backgrounds, styles + example images, fonts, limits, and `copy`: the wording that depends on who's in the photo). Three templates: `christmasPet`, `loveCouple`, `kidsPortrait`. New theme = new template + its prompts in `worker/src/index.ts` (`PROMPTS`) + example images in `public/examples/`. |
| `src/assets.ts` | Background patterns generated as SVG. |
| `src/petPhoto.ts` | Photo downscale for upload; cut-out of the AI illustration + trim. |
| `src/chromaKey.ts` | Green-screen key: the AI paints the pet on flat green, this removes it (with soft edges and no green halo). No ML model, ~40 ms. |
| `src/ai.ts` | Client for the AI worker. |
| `src/customizer.ts` | `mountCustomizer(el, template, { onCheckout, payLabel, payNote, product })`: the step-by-step builder. One pet, product switcher (+ size). A print has `faces` (2 on a mug) with the same design on each; three independent elements (pet, line above, name; an empty text is left off) can be moved directly on the product mockup: tap to select, drag, handles, wheel/pinch zoom, arrow keys, plus the tools under "Adjust the layout" (mirror, reset). One lettering and colour for both texts; positions are kept per product. |
| `src/shop.ts` | Shop details (name, placeholders for prices/delivery/free-shipping amount), the themes, product texts. |
| `src/site.ts` / `site.css` | Shared header (announcement bar, nav, Shop menu), footer, buttons, ornaments. In Shopify the theme provides these. |
| `src/landing.ts` / `landing.css` | Landing page: theme picker and swap, scroll reveals. |
| `src/collection.ts` / `collection.css` | The store step: a theme's products as shop cards. |
| `src/builder-page.css` | Builder page banner and "Why glimmory?" strip. |
| `src/printfulCheck.ts` | Shop-owner tool (`?printful`): Printful's own mockups and draft orders for the current design. |
| `src/photoMockup.ts` | Photo-realistic preview: warps the print onto a real product photo and multiplies it with the photo's shading. |

## Realistic preview

Each product has a photo of the blank white product (`public/mockups/*.jpg`) and a cut-out mask
(`*-mask.webp`). The flat print is warped onto the product with a triangle mesh (cylinder for the mug,
a pinched Coons patch for the pillow, a rectangle for the t-shirt), multiplied with the photo's own
shading so light, curvature, fabric texture and folds show through, and clipped to the mask. T-shirt
colours are applied the same way (colour × shading). The editable flat print stays underneath the
preview for dragging; the print files are unaffected. Geometry per photo lives in `template.products[].photo`.

The photos were generated once with Nano Banana (~$0.04 each) using the dev-only tool in
`worker/tools/` (`npx wrangler dev --remote -c tools/wrangler.tools.toml`, uses the worker's key, never
deployed). Replace them with real supplier photos any time: update the photo, mask and geometry.

## Products

The same illustration, name and text appear on every product; switching products never calls the AI again. Once the pet is painted, the product switcher turns into three live thumbnails (rendered offscreen with the same compositor), so the customer sees their pet on every product at once.
Each product has its own print file, mockup and design position (`template.products`):

Products are printed by **Printful**. Print sizes are exactly Printful's print files (`GET /mockup-generator/printfiles/{id}`):

| Product | Printful product | Print file | Notes |
|---|---|---|---|
| Mug 11 oz / 15 oz | White Glossy Mug (19), variants 1320 / 4830 | 2700×1050 / 2700×1140 px (9"×3.5" / 3.8" @ 300 DPI) | 2 sides, centred 21.8 % from each edge (Printful's template: the side you see with the handle left / right); background between them. Size picker. |
| Pillow | All-Over Print Premium Pillow 18″ (214), variant 9515 | 2850×2850 px front + back (19" @ 150 DPI) | 0.5" per side goes into the seam; dashed safe area 156 px (~1") in. Back = background pattern only. |
| T-shirt | Bella + Canvas 3001 (71), colour × size → variant | 1800×2400 px (12"×16" @ 150 DPI) | transparent PNG, 6 colours × S–2XL (all in stock in Printful's EU warehouses), dashed print area while editing. Texts turn white on dark shirts unless a colour was picked. |

The pet can't be zoomed so far that it prints below Printful's minimum resolution (`minDpi`: 150 mug, 75 fabric);
the AI illustration is 1K (about 1000 px of pet). Output per product: print PNG(s) per Printful placement,
800 px JPEG preview and an options object (product, style, background or shirt colour, texts…).
Export is only possible with the customer's own illustration (never the example).

## AI illustration (Nano Banana)

The AI step turns the pet photo into a pastel watercolor with the chosen accessories painted in,
using Google's Nano Banana 2.1 (`gemini-nano-banana-2.1`). The browser never sees the API key: requests go
through a tiny Cloudflare Worker in [`worker/`](worker/) that holds the key and the prompts and enforces the limits.

| Limit | Where | Default |
|---|---|---|
| Paint on upload / style switch only, cached per style, max tries per photo | browser | 10 (`template.ai.triesPerPhoto`) |
| Per visitor (IP) per day | worker, KV counter | 10 (`PER_IP_DAILY`) |
| All visitors per day (budget cap) | worker, KV counter | 200 (`GLOBAL_DAILY`) |
| Allowed websites | worker, CORS | `ALLOWED_ORIGINS` |
| Bot check on every request (Cloudflare Turnstile, invisible for almost everyone) | browser + worker | on when `TURNSTILE_SECRET` is set |
| Result cache: same photo + same prompt → stored illustration, free and no try used ("Paint again" skips it) | worker, KV, 7 days | – |
| Fixed prompts (browser only sends a style id, see `PROMPTS`), input ≤ 2.5 MB, output 1K | worker | – |

Counters reset at 00:00 UTC. KV is eventually consistent, so limits are approximate (fine as a budget guard).

**Local test without a key:** `cd worker && npm run dev -- --var MOCK:1` (returns the input image, costs nothing).
Local dev uses Cloudflare's public Turnstile test site key (`.env.development`); add
`--var TURNSTILE_SECRET:1x0000000000000000000000000000000AA` (always passes) to test the bot check locally.
**Local test with a key:** put `GEMINI_API_KEY=...` in `worker/.dev.vars` (git-ignored), then `npm run dev`.

**Deploy:**
```bash
cd worker
npx wrangler login                       # opens browser, free Cloudflare account
npx wrangler kv namespace create LIMITS  # paste the id into wrangler.toml
npx wrangler secret put GEMINI_API_KEY   # paste the key when prompted (never commit it)
npx wrangler deploy                      # prints https://pet-mug-ai.<subdomain>.workers.dev
gh variable set AI_ENDPOINT --body "https://pet-mug-ai.<subdomain>.workers.dev"
```
Then push to `main` (or re-run the Pages workflow) so the site is rebuilt with the AI button.

**Turnstile (bot check):** Cloudflare dashboard → Turnstile → Add widget (hostname of the site, mode *Managed*).
Set the site key first, then the secret (the other order would reject visitors until the site is rebuilt):
```bash
gh variable set TURNSTILE_SITEKEY --body "<site key>"   # then re-run the Pages workflow
cd worker && npx wrangler secret put TURNSTILE_SECRET    # paste the secret key when prompted
```

## Printful check (shop-owner tool)

Open the builder with **`?printful`** (e.g. `https://rokskrbec.github.io/pet-mug-demo/builder.html?printful`). The
checkout's button becomes **Create test order** (a Printful draft, see below), and under the builder:

- **Show Printful mockups**: uploads the current print files to the worker and asks Printful to render its own mockups
  of them, to compare with our preview (Printful allows ~2 mockup requests per minute for new stores).
- **Create draft order**: a real Printful order for a test address in Ljubljana, with Printful's actual costs. A draft
  is never produced or charged unless someone confirms it in the Printful dashboard.

It asks for the worker's `DEV_KEY` once (kept in the browser). Worker endpoints are in `worker/src/printful.ts`;
print files are stored in KV for 30 days at unguessable URLs that Printful downloads from.

```bash
cd worker
npx wrangler secret put PRINTFUL_TOKEN   # Printful private token (store-level: orders, file library, webhooks)
npx wrangler secret put DEV_KEY          # any long random string; also in worker/.dev.vars for local use
npx wrangler deploy
```

## Shopify custom app (next phase)

1. **App**: Shopify CLI Remix template, hosted cheaply (Fly.io / Render / Cloudflare), DB = SQLite/Postgres for templates.
2. **Theme app extension** (app embed block) loads this same bundle on product pages that have a template assigned (product metafield `personalizer.template_id`).
3. **Add to cart**: upload `printBlob` + preview to storage (Cloudflare R2 / Shopify Files via app proxy) → `POST /cart/add.js` with line item properties: visible options + hidden `_preview_url`, `_print_file_url`.
4. **orders/paid webhook** → worker creates the Printful order via the API (same files and placements as the draft
   orders above, `external_id` = Shopify order) in a separate "Manual order / API" Printful store, so Printful's own
   Shopify app can't fulfil it twice; Printful webhooks (shipped / failed) update the Shopify order.
5. **Admin UI** to upload artwork and edit templates; assign templates to products.
6. Optional paid upgrade: AI "cartoon/painted" style via Replicate/fal.ai through a serverless proxy, charged as a product add-on.
