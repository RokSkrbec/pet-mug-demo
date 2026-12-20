# Operations

## Local development

```bash
npm install
cd worker && npm install
npm run dev -- --var MOCK:1    # worker on :8787, mock AI: returns the input photo, costs nothing
# second terminal, project root:
npm run dev                    # site on :5173
```

- **Real model locally:** put `GEMINI_API_KEY=...` in `worker/.dev.vars` (git-ignored) and run `npm run dev` in
  `worker/` without `MOCK`.
- **Bot check locally:** `.env.development` uses Cloudflare's public Turnstile test site key. Add
  `--var TURNSTILE_SECRET:1x0000000000000000000000000000000AA` (always passes) to exercise the check.

## Deploying the worker

```bash
cd worker
npx wrangler login
npx wrangler kv namespace create LIMITS   # put the id into wrangler.toml
npx wrangler secret put GEMINI_API_KEY    # paste when prompted; never commit it
npx wrangler deploy                       # prints https://pet-mug-ai.<subdomain>.workers.dev
gh variable set AI_ENDPOINT --body "https://pet-mug-ai.<subdomain>.workers.dev"
```

Then push to `main`, or re-run the Pages workflow, so the site is rebuilt with the AI endpoint. Model names, limits
and allowed origins are plain variables in `worker/wrangler.toml`.

## Turnstile (bot check)

Create a widget in the Cloudflare dashboard (Turnstile → Add widget, the site's hostname, mode *Managed*). Set the
site key first and the secret second; the other order would reject visitors until the site is rebuilt.

```bash
gh variable set TURNSTILE_SITEKEY --body "<site key>"   # then re-run the Pages workflow
cd worker && npx wrangler secret put TURNSTILE_SECRET    # paste the secret when prompted
```

## Printful test mode

Open the builder with `?printful`, for example
`https://rokskrbec.github.io/pet-mug-demo/builder.html?theme=kids&product=mug&printful`. It needs the worker's
`DEV_KEY`, entered once in the "Printful check" panel under the builder and kept in the browser.

- **Create test order** (the checkout button): uploads the print files and creates a Printful **draft order** to the
  address entered at checkout, with Printful's real costs. A draft is never produced or charged until it is
  confirmed in the Printful dashboard.
- **Show Printful mockups:** asks Printful to render its own mockups of the current print files, to compare with
  the in-app preview (new stores get about 2 requests per minute).
- **Create draft order** (in the panel): the same as above, to a fixed test address.

Print files are stored in KV for 30 days at unguessable URLs that Printful downloads from.

```bash
cd worker
npx wrangler secret put PRINTFUL_TOKEN   # Printful private token (orders, file library)
npx wrangler secret put DEV_KEY          # any long random string; also in worker/.dev.vars for local use
npx wrangler deploy
```

## Generated assets

- **Store card images** (`public/products/card-<theme>-<family>.webp`) are rendered from the builder's own preview.
  Re-render them when a template's look changes:
  ```bash
  npm run dev   # keep running
  npm i --no-save puppeteer-core && node scripts/card-images.mjs http://localhost:5173
  ```
- **Product photos and example illustrations** were generated once with the image model through the dev-only config
  in `worker/tools/` (`npx wrangler dev --remote -c tools/wrangler.tools.toml`). It uses the worker's key locally
  and is never deployed.

## Configuration

| What | Where |
|---|---|
| Shop name, prices, delivery options, themes | `src/shop.ts` (undecided values are `[PLACEHOLDERS]`) |
| Colours and fonts | `src/tokens.css` |
| Themes, products, print sizes, styles | `src/template.ts` |
| Prompts | `PROMPTS` in `worker/src/index.ts` |
| Model, limits, allowed origins | `worker/wrangler.toml` |
| Worker URL and Turnstile site key for the site build | GitHub repository variables `AI_ENDPOINT`, `TURNSTILE_SITEKEY` |
