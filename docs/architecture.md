# Architecture

## Pages and flow

| Page | What it does |
|---|---|
| `index.html` | Landing page and theme picker (Pets, Kids, Love; Friends and Family are "Coming soon"). Clicking a small theme card swaps it into the featured spot with a View Transition. |
| `collection.html?theme=<id>` | The theme's products as a store grid. A card opens the builder with that product picked. |
| `builder.html?theme=<id>&product=<family>` | The builder: Photo → Style → Words → Gift → Checkout → thank-you screen. |

The builder flow:

1. Before upload, the product shows an **example illustration** for the selected style (`public/examples/`).
2. When the customer uploads a photo, it is converted if needed (HEIC to JPEG), downscaled to 1024 px and sent to
   the worker with the chosen **style id**.
3. The worker picks the fixed prompt for that style and calls the Gemini image model. The model paints the subject
   on a flat green background.
4. The browser keys out the green (`chromaKey.ts`), trims the result and places it on the print.
5. Switching style paints that style once. Painted styles are cached in the browser, and the worker caches results
   by photo and prompt, so switching back is free.
6. At checkout the builder exports print PNGs per Printful placement, an 800 px JPEG preview and the chosen options.
   Export is only possible with the customer's own illustration, never the example.

The desktop layout is drawn on a 1122 px wide design. Sizes are "design px" × `--k` (`src/site.css`), so the pages
scale with the viewport (up to 1.3×). Phones get their own layout.

## Modules

| File | Responsibility |
|---|---|
| `src/customizer.ts` | `mountCustomizer(el, template, options)`: the step-by-step builder. Owns the state, renders the steps and the Konva stage, and handles the editor (select, drag, resize handles, wheel or pinch zoom, arrow keys, the Adjust tools), product switching and export. |
| `src/template.ts` | Themes as data. A `Template` has products (print size, faces, mockup geometry, Printful ids), backgrounds, fonts, AI styles with example images, limits and `copy` (the wording that depends on who is in the photo). Three templates: `christmasPet`, `loveCouple`, `kidsPortrait`. |
| `src/photoMockup.ts` | Photo-realistic preview: warps the flat print onto a product photo and applies the photo's shading. |
| `src/chromaKey.ts` | Green-screen removal with soft edges and green spill suppression. |
| `src/petPhoto.ts` | Photo intake (HEIC conversion, downscale to JPEG) and cut-out of the illustration (key, speck removal, trim). |
| `src/assets.ts` | Background patterns, generated as SVG at the print's resolution. |
| `src/ai.ts`, `src/turnstile.ts` | Client for the worker and the invisible bot check. |
| `src/printfulCheck.ts` | Test mode (`?printful`): Printful's own mockups and draft orders. |
| `src/shop.ts` | Shop configuration: name, prices, delivery options, themes, product names. |
| `src/landing.ts`, `src/collection.ts`, `src/site.ts` | Landing page, store page, shared header and footer. |
| `worker/src/index.ts` | `/generate`: validation, bot check, limits, cache and the Gemini call. Holds `PROMPTS`. |
| `worker/src/printful.ts` | Print-file storage and the Printful endpoints (mockups, draft orders). |

Adding a theme means adding a `Template` object, its prompts in `worker/src/index.ts` and its example images in
`public/examples/`. The UI picks everything else up from the data.

## Realistic preview

Each product has a photo of the blank white product (`public/mockups/*.jpg`) and a cut-out mask (`*-mask.webp`).
The flat print is warped onto the product with a triangle mesh:

- **Mug:** a cylinder, with the rim and base ellipses measured from the photo. The mug shows both printed sides
  when the preview is wide enough.
- **Pillow:** a pinched Coons patch that follows the pillow's corners and edges.
- **T-shirt:** a rectangle. Shirt colours are applied the same way, as colour × shading.

The warped print is multiplied with the photo's own shading, so light, curvature, fabric texture and folds show
through, and then clipped to the mask. The editable flat print stays underneath the preview and receives the
pointer events. Print files are not affected by the preview. Geometry per photo lives in
`template.products[].photo`.

Once the customer's illustration exists, the product switcher becomes live thumbnails, rendered offscreen with the
same compositor.

The product photos were generated once with the image model, using a dev-only worker config in `worker/tools/`.
They can be replaced with real supplier photos by updating the photo, the mask and the geometry.

## Products and print files

Print sizes match Printful's print files (`GET /mockup-generator/printfiles/{id}`) exactly.

| Product | Printful product | Print file | Notes |
|---|---|---|---|
| Mug 11 oz / 15 oz | White Glossy Mug (19), variants 1320 / 4830 | 2700×1050 / 2700×1140 px (9″ × 3.5″ / 3.8″ at 300 DPI) | Two sides, centred 21.8 % from each edge (Printful's template), background between them. |
| Pillow | All-Over Print Premium Pillow 18″ (214), variant 9515 | 2850×2850 px, front and back (19″ at 150 DPI) | 0.5″ per side goes into the seam; dashed safe area about 1″ in. The back carries the background pattern only. |
| T-shirt | Bella + Canvas 3001 (71), colour × size → variant | 1800×2400 px (12″ × 16″ at 150 DPI) | Transparent PNG; 6 colours, S–2XL. Texts turn white on dark shirts unless the customer picked a colour. |

The illustration can't be zoomed so far that it prints below Printful's minimum resolution (`minDpi`: 150 for the
mug, 75 for fabric). The AI output is about 1000 px tall.

## AI endpoint and limits

The browser never sees the API key or the prompts. It sends a downscaled photo and a style id; the worker does the
rest.

| Control | Where | Default |
|---|---|---|
| Tries per uploaded photo | browser | 10 (`template.ai.triesPerPhoto`) |
| Per visitor (IP) per day | worker, KV counter | 10 (`PER_IP_DAILY`) |
| All visitors per day (budget cap) | worker, KV counter | 200 (`GLOBAL_DAILY`) |
| Allowed websites | worker, CORS | `ALLOWED_ORIGINS` |
| Bot check on every request (Cloudflare Turnstile, invisible for almost everyone) | browser + worker | on when `TURNSTILE_SECRET` is set |
| Result cache: the same photo and prompt return the stored illustration without using a try | worker, KV | 7 days |
| Fixed prompts (the browser only sends a style id), input ≤ 2.5 MB | worker | — |

Counters reset at 00:00 UTC. KV is eventually consistent, so the limits are approximate, which is fine for a budget
guard. If the model is overloaded or fails (HTTP 429 or 5xx), the worker retries with a fallback model; if that
fails too, the customer gets the try back.
