# glimmory: AI-illustrated personalized gifts

[![Deploy](https://github.com/rokskrbec/pet-mug-demo/actions/workflows/deploy.yml/badge.svg)](https://github.com/rokskrbec/pet-mug-demo/actions/workflows/deploy.yml)

A product personalizer for a print-on-demand gift shop. Customers upload a photo of their pet, partner or child. An
image model paints it as a watercolor illustration, and they place it on a mug, pillow or t-shirt with their own
text. A photo-realistic preview shows the result, and the app produces print-ready files for
[Printful](https://www.printful.com/).

**Live demo: [rokskrbec.github.io/pet-mug-demo](https://rokskrbec.github.io/pet-mug-demo/)**. Try the
[kids builder](https://rokskrbec.github.io/pet-mug-demo/builder.html?theme=kids). "Use a sample photo" walks
through the whole flow without calling the AI.

> **Status: working prototype.** The full flow runs end to end, including real Printful orders in test mode.
> Payment is not wired up yet: checkout shows the order the shop would receive. Prices and reviews are placeholders.

![Landing page](docs/screenshots/landing.webp)

| Customer's photo | AI illustration | On the product |
|---|---|---|
| <img src="public/art/tips-kid.webp" width="240" alt="Photo of a child"> | <img src="public/examples/example-kids-balloons.webp" width="110" alt="Watercolor illustration of the child with balloons"> | <img src="public/products/card-kids-mug.webp" width="240" alt="The illustration printed on a mug"> |

## Highlights

- **Photo to illustration in 15–20 s.** The browser sends a downscaled photo and a style id to a Cloudflare
  Worker. The worker holds the prompts and the API key, and calls Google's Gemini image model. The model paints on a
  flat green background, and the browser keys it out in about 40 ms with a custom chroma key (soft edges, no green
  fringe). No segmentation model has to be downloaded.
- **Photo-realistic preview.** The flat print is warped onto real product photos with a triangle mesh (a cylinder
  for the mug, a Coons patch for the pillow), then multiplied with the photo's own shading. Folds, curvature and
  fabric texture show through. Once the illustration exists, live thumbnails show it on every product.
- **Direct-manipulation editor** built on Konva. Drag, resize and rotate the illustration and each text right on
  the product, with mouse, touch (pinch) or keyboard. Layouts are kept per product.
- **Print-ready output.** Print files match Printful's exact sizes per product and placement. A DPI guard stops
  the customer from zooming the illustration past print quality. A test mode uploads the files and creates real
  Printful draft orders to the checkout address.
- **Cost and abuse controls on the AI endpoint.** Fixed server-side prompts, a Cloudflare Turnstile bot check,
  per-visitor and global daily caps, an origin allowlist and a result cache (the same photo and style is free the
  second time).
- **Data-driven themes.** Pets, Love and Kids are each one `Template` object (print layout, backgrounds, styles,
  wording) plus their prompts. A new theme needs no new UI code.
- **No UI framework.** About 3,000 lines of TypeScript on Vite, with a mobile-first layout and accessible controls
  (keyboard, focus handling, ARIA). HEIC photos from iPhones are converted in the browser.

| Store page | Builder (desktop) | Builder (phone) |
|---|---|---|
| ![Store page](docs/screenshots/collection.webp) | ![Builder](docs/screenshots/builder.webp) | <img src="docs/screenshots/builder-phone.webp" width="200" alt="Builder on a phone"> |

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (static site on GitHub Pages)"]
    UI["Builder UI<br/>TypeScript + Konva"]
    Key["Chroma key +<br/>mockup compositor"]
  end
  subgraph CF["Cloudflare"]
    W["Worker<br/>/generate, /printful/*"]
    KV[("KV<br/>limits, cache,<br/>print files")]
    TS["Turnstile"]
  end
  G["Google Gemini<br/>image model"]
  P["Printful API"]

  UI -- "photo + style id" --> W
  W -- "fixed prompt + photo" --> G
  W <--> KV
  W -- "verify token" --> TS
  W -- "illustration" --> Key
  UI -- "print PNGs, draft order" --> W
  W -- "orders, mockups" --> P
  P -- "downloads print files" --> W
```

The site is fully static. The only server-side code is one Cloudflare Worker, which keeps the secrets, the prompts
and the limits. See [docs/architecture.md](docs/architecture.md) for the modules, the rendering pipeline and the
product specs.

## Tech stack

| Area | Choice |
|---|---|
| Frontend | TypeScript, Vite 6, Konva 9, plain CSS with design tokens |
| Image processing | Canvas 2D: custom chroma key, mesh warp and shading compositor; `heic-to` for HEIC photos |
| Backend | Cloudflare Workers (TypeScript), Workers KV, Turnstile |
| AI | Google Gemini image model ("Nano Banana") |
| Fulfilment | Printful API (print files, mockups, orders) |
| CI/CD | GitHub Actions to GitHub Pages; Wrangler for the worker |

## Project structure

```
├── index.html, collection.html, builder.html   three pages: landing, store, builder
├── src/
│   ├── customizer.ts      the step-by-step builder (state, steps, editor, export)
│   ├── template.ts        themes as data: products, print sizes, styles, wording
│   ├── photoMockup.ts     photo-realistic preview (mesh warp + shading)
│   ├── chromaKey.ts       green-screen removal
│   ├── petPhoto.ts        photo intake (HEIC, downscale), cut-out and trim
│   ├── ai.ts, turnstile.ts  client for the worker, bot check
│   ├── printfulCheck.ts   test mode: Printful mockups and draft orders
│   ├── landing.ts, collection.ts, site.ts   pages and shared header/footer
│   └── *.css              styles; tokens.css holds colours and fonts
├── public/                artwork, product photos and masks, example illustrations
├── worker/                Cloudflare Worker (AI proxy, limits, Printful endpoints)
├── scripts/               asset generation (store card images)
└── docs/                  architecture and operations notes
```

## Getting started

Requires Node 22+.

```bash
npm install
cd worker && npm install && npm run dev -- --var MOCK:1   # local worker, mock AI (no key, no cost)
# in a second terminal, from the project root:
npm run dev                                               # http://localhost:5173
```

In mock mode the worker returns the uploaded photo instead of a painting, so the whole flow can be tried without an
API key. To use the real model, put `GEMINI_API_KEY=...` in `worker/.dev.vars` (git-ignored) and run
`npm run dev` in `worker/`. `.env.development` points the site at the local worker and uses Cloudflare's public
Turnstile test key.

```bash
npm run build   # type-check + production build into dist/
```

## Deployment

- **Site:** every push to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`). The worker URL
  and Turnstile site key come from repository variables.
- **Worker:** `cd worker && npx wrangler deploy`. Secrets (Gemini key, Printful token, Turnstile secret, dev key) are
  set with `wrangler secret put` and never committed.

Step-by-step setup, the limits and the Printful test mode are in [docs/operations.md](docs/operations.md).

## Design decisions

- **No framework.** The hard parts (canvas compositing, the AI pipeline, print-file generation) are plain functions
  that don't depend on a UI framework. Only the builder's DOM layer would change in a move to React or similar.
- **Green screen instead of background removal.** Asking the model to paint on flat green and keying it out in the
  browser is instant, free and gives clean edges. A segmentation model would add a large download and visible
  latency.
- **The browser sends a style id, not a prompt.** Prompts live in the worker, so the endpoint can't be used as a
  general-purpose image generator.
- **One illustration, every product.** The same illustration is reused across all products and sizes, so
  switching products never costs another AI call.

## Roadmap

- Shopify custom app: a theme app extension loads the builder on product pages, print files are uploaded at
  "Add to cart", and the paid-order webhook creates the Printful order.
- Real payment and order confirmation emails (through Shopify).
- More themes (Friends, Family) and products.
