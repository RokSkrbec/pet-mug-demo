// Cloudflare Worker: tiny proxy between the customizer and Google's Nano Banana (Gemini image) API.
//
// Why it exists:
//  - keeps the Gemini API key secret (GitHub Pages can't hide secrets)
//  - enforces limits so nobody can run up the bill:
//      * only allowed websites (CORS origin allowlist)
//      * per-visitor daily limit (by IP)          -> PER_IP_DAILY
//      * global daily limit across all visitors   -> GLOBAL_DAILY (hard budget cap)
//      * input size/type validation, output fixed at 1K
//      * Cloudflare Turnstile bot check on every request (when TURNSTILE_SECRET is set)
//  - caches results in KV (photo + exact prompt → illustration, 7 days): a repeat costs nothing and no try
//  - prompts live HERE (pets, love, kids), the browser only sends a style id, so the endpoint
//    can't be abused as a general-purpose image generator.
//
// It also hosts the Printful endpoints (print files, Printful mockups, draft orders): see printful.ts.
import { handlePrintful, type PrintfulEnv } from './printful';

export interface Env extends PrintfulEnv {
  LIMITS: KVNamespace;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL: string;
  /** Used when GEMINI_MODEL is overloaded. Empty = no fallback. */
  GEMINI_FALLBACK_MODEL?: string;
  ALLOWED_ORIGINS: string;
  PER_IP_DAILY: string;
  GLOBAL_DAILY: string;
  /** "1" = don't call Google, return the input image (for testing without a key / without cost). */
  MOCK?: string;
  /** Turnstile secret key. Unset = bot check off (local dev). */
  TURNSTILE_SECRET?: string;
}

const CACHE_TTL = 60 * 60 * 24 * 7;

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cloudflare Turnstile: the browser solved an (invisible) challenge and sent us a one-time token. */
async function humanCheck(env: Env, token: unknown, ip: string) {
  if (!env.TURNSTILE_SECRET) return true;
  if (typeof token !== 'string' || !token) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const out = await res.json<{ success: boolean; 'error-codes'?: string[] }>().catch(() => null);
  if (!out?.success) console.warn('Turnstile failed', JSON.stringify(out));
  return !!out?.success;
}

// Green screen: the browser keys it out (src/chromaKey.ts). White would eat into white fur / clothes.
const greenScreen = (what: string) =>
  'Place it on a perfectly flat, solid pure green background (#00FF00), like a chroma-key green screen: one uniform ' +
  'color from edge to edge, with no gradient, no texture, no paper grain, no vignette, no shadow, no ground and no ' +
  `scenery. Paint ${what} with clean edges against the green. Do not use this bright green anywhere on ${what}, ` +
  'their clothes or the decorations, and do not let green light reflect onto them. No text and no frame.';

// Pets (Christmas). Kept word for word: the prompt is part of the cache key.
const PET =
  'Turn the animal in this photo into a soft, hand-painted watercolor illustration in gentle pastel colors, ' +
  'like a cute Christmas greeting card. Keep the exact same animal: same breed, fur colors, markings, eye color, ' +
  'ear shape and pose, so the owner instantly recognizes their own pet. Show only the animal, complete and not cropped. ' +
  'Place it on a perfectly flat, solid pure green background (#00FF00), like a chroma-key green screen: one uniform ' +
  'color from edge to edge, with no gradient, no texture, no paper grain, no vignette, no shadow, no ground and no ' +
  'scenery. Paint the animal with clean edges against the green. Do not use this bright green anywhere on the animal ' +
  'or its accessories, and do not let green light reflect onto the fur. No text and no frame.';

// Love: the couple in the photo, together.
const COUPLE =
  'Turn the two people in this photo into a soft, hand-painted watercolor illustration in gentle pastel colors, ' +
  'like a romantic greeting card. Keep both people instantly recognizable: the same faces, face shapes, hair styles ' +
  'and hair colors, skin tones, eye colors, facial hair, glasses and clothing colors, and the same closeness and pose ' +
  'as in the photo. Warm, natural smiles. Show only the two of them together as a half-length portrait, from the head ' +
  'down to the waist, with some empty green space all around them so nothing touches the edge of the image. Below the ' +
  'waist the painting gently ends in loose, feathered watercolor brush strokes, like a vignette, never a straight cut. ' +
  'Respectful and tasteful, like a portrait a professional illustrator would paint. ' +
  greenScreen('the couple');

// Kids: the child in the photo.
const CHILD =
  'Turn the child in this photo into a soft, hand-painted watercolor illustration in gentle pastel colors, like a ' +
  "sweet page from a children's picture book. Keep the exact same child: the same face, hair style and hair color, " +
  'skin tone, eye color, expression and clothing colors, so the parents instantly recognize their own child. ' +
  'Show only the child, the whole body from head to toe including the feet and shoes, with some empty green space ' +
  'all around so nothing touches the edge of the image. Wholesome and age-appropriate. ' +
  greenScreen('the child');

/** Style id → prompt. The browser only sends the id (see template.ts `styles`). */
const PROMPTS: Record<string, string> = {
  none: PET,
  'hat-scarf': `${PET} Give the animal a red Santa hat that sits naturally on its head, fitted around the ears, and a cozy knitted scarf with soft red, sage-green and cream stripes wrapped around its neck.`,
  'hat-lights': `${PET} Give the animal a red Santa hat that sits naturally on its head, fitted around the ears, and wrap a string of small pastel-colored Christmas lights loosely around its body.`,
  'love-hearts': `${COUPLE} Add a few small pastel pink and soft red watercolor hearts floating just around and above their heads, close to them.`,
  'love-roses': `${COUPLE} One of them holds a small bouquet of soft blush-pink and cream roses tied with a pink ribbon, and a few loose rose petals drift close around them.`,
  'love-none': COUPLE,
  'kids-balloons': `${CHILD} The child happily holds the strings of three round pastel balloons (soft pink, butter yellow and powder blue) that float just above their head.`,
  'kids-teddy': `${CHILD} The child hugs a small, soft, light-brown teddy bear with a pink bow, and a few tiny pastel yellow stars float close around them.`,
  'kids-none': CHILD,
};

const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
const MIME_OK = new Set(['image/png', 'image/jpeg', 'image/webp']);

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  const ok = origin && allowed.some((a) => a === origin || (a.endsWith(':*') && origin.startsWith(a.slice(0, -1))));
  return ok
    ? {
        'Access-Control-Allow-Origin': origin!,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Dev-Key',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : {};
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

/** Find the first generated image anywhere in the Interactions API response. */
function findImage(node: unknown): { data: string; mime: string } | null {
  if (!node || typeof node !== 'object') return null;
  const o = node as Record<string, unknown>;
  if (typeof o.data === 'string' && (o.type === 'image' || String(o.mime_type ?? o.mimeType ?? '').startsWith('image/'))) {
    return { data: o.data, mime: String(o.mime_type ?? o.mimeType ?? 'image/png') };
  }
  for (const v of Object.values(o)) {
    const found = Array.isArray(v) ? v.map(findImage).find(Boolean) : findImage(v);
    if (found) return found;
  }
  return null;
}

/** Google overloaded / rate limited / hiccup: worth retrying, and not the customer's fault. */
const TRANSIENT = new Set([429, 500, 502, 503, 504]);

async function callNanoBanana(env: Env, prompt: string, image: string, mime: string) {
  // Main model: up to 2 attempts, then the fallback model: up to 2 attempts.
  const plan = [
    { model: env.GEMINI_MODEL, delay: 0 },
    { model: env.GEMINI_MODEL, delay: 2500 },
    ...(env.GEMINI_FALLBACK_MODEL
      ? [
          { model: env.GEMINI_FALLBACK_MODEL, delay: 0 },
          { model: env.GEMINI_FALLBACK_MODEL, delay: 3000 },
        ]
      : []),
  ];
  let lastStatus = 0;
  for (const { model, delay } of plan) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    try {
      return await callOnce(env, model, prompt, image, mime);
    } catch (err) {
      lastStatus = err instanceof UpstreamError ? err.status : 0;
      if (!TRANSIENT.has(lastStatus)) throw err;
    }
  }
  throw new UpstreamError(lastStatus);
}

class UpstreamError extends Error {
  status: number;
  constructor(status: number) {
    super(TRANSIENT.has(status) ? 'upstream_busy' : `upstream_${status}`);
    this.status = status;
  }
}

async function callOnce(env: Env, model: string, prompt: string, image: string, mime: string) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
    body: JSON.stringify({
      model,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', mime_type: mime, data: image },
      ],
      // Nano Banana 2.1 only returns JPEG; the browser keys out the green background afterwards.
      response_format: { type: 'image', image_size: '1K', mime_type: 'image/jpeg' },
    }),
  });
  const body = await res.json<unknown>().catch(() => null);
  if (!res.ok) {
    console.error('Gemini error', model, res.status, JSON.stringify(body).slice(0, 2000));
    throw new UpstreamError(res.status);
  }
  const img = findImage(body);
  if (!img) {
    console.error('Gemini returned no image', JSON.stringify(body).slice(0, 2000));
    throw new Error('no_image');
  }
  return img;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = req.headers.get('Origin');
    const cors = corsHeaders(origin, env);
    const url = new URL(req.url);

    if (req.method === 'OPTIONS') return new Response(null, { status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors });
    // Print files are fetched by Printful's servers (no Origin); the rest of printful.ts needs an allowed origin.
    if (url.pathname.startsWith('/f/') || cors['Access-Control-Allow-Origin']) {
      const res = await handlePrintful(req, env, url, (body, status = 200) => json(body, status, cors));
      if (res) return res;
    }
    if (url.pathname !== '/generate' || req.method !== 'POST') return json({ error: 'not_found' }, 404, cors);
    if (!cors['Access-Control-Allow-Origin']) return json({ error: 'origin_not_allowed' }, 403, cors);

    // ---- validate input ----
    let payload: { accessory?: string; image?: string; mime?: string; token?: string; fresh?: boolean };
    try {
      payload = await req.json();
    } catch {
      return json({ error: 'bad_json' }, 400, cors);
    }
    const { accessory = 'none', image, mime = 'image/jpeg', token, fresh = false } = payload;
    if (!(accessory in PROMPTS)) return json({ error: 'bad_accessory' }, 400, cors);
    if (!MIME_OK.has(mime)) return json({ error: 'bad_mime' }, 400, cors);
    if (typeof image !== 'string' || !image.length || (image.length * 3) / 4 > MAX_IMAGE_BYTES) return json({ error: 'bad_image' }, 400, cors);

    // ---- bot check ----
    const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await humanCheck(env, token, ip))) return json({ error: 'bot_check' }, 403, cors);

    // ---- limits (KV counters, reset daily at 00:00 UTC) ----
    const day = new Date().toISOString().slice(0, 10);
    const ipKey = `ip:${day}:${ip}`;
    const globalKey = `global:${day}`;
    const perIp = Number(env.PER_IP_DAILY);
    const global = Number(env.GLOBAL_DAILY);
    const [ipCount, globalCount] = await Promise.all([env.LIMITS.get(ipKey), env.LIMITS.get(globalKey)]).then((v) => v.map((x) => Number(x ?? 0)));

    // ---- cache: same photo + same prompt = same request. Free, and doesn't use a try. ----
    // "Paint again" sends fresh=true: skip the lookup (they want a new picture), but store the new result.
    const prompt = PROMPTS[accessory];
    const cacheKey = `img:${env.MOCK === '1' ? 'mock:' : ''}${await sha256(`${prompt}\n${mime}\n${image}`)}`;
    if (!fresh) {
      const hit = await env.LIMITS.get<{ image: string; mime: string }>(cacheKey, 'json');
      if (hit) return json({ ...hit, remaining: Math.max(0, perIp - ipCount), cached: true }, 200, cors);
    }

    if (ipCount >= perIp) return json({ error: 'daily_limit', remaining: 0 }, 429, cors);
    if (globalCount >= global) return json({ error: 'busy' }, 429, cors);
    // Count the attempt up-front (a failed upstream call still costs a try; keeps abuse bounded).
    const ttl = { expirationTtl: 60 * 60 * 48 };
    await Promise.all([env.LIMITS.put(ipKey, String(ipCount + 1), ttl), env.LIMITS.put(globalKey, String(globalCount + 1), ttl)]);
    const remaining = perIp - ipCount - 1;

    // ---- generate ----
    try {
      let out: { data: string; mime: string };
      if (env.MOCK === '1') {
        await new Promise((r) => setTimeout(r, 1200));
        out = { data: image, mime };
      } else {
        if (!env.GEMINI_API_KEY) return json({ error: 'not_configured' }, 500, cors);
        out = await callNanoBanana(env, prompt, image, mime);
      }
      ctx.waitUntil(env.LIMITS.put(cacheKey, JSON.stringify({ image: out.data, mime: out.mime }), { expirationTtl: CACHE_TTL }));
      return json({ image: out.data, mime: out.mime, remaining }, 200, cors);
    } catch (err) {
      // Google was overloaded: give the try back so the customer isn't charged for it.
      if (err instanceof UpstreamError && TRANSIENT.has(err.status)) {
        await Promise.all([env.LIMITS.put(ipKey, String(ipCount), ttl), env.LIMITS.put(globalKey, String(globalCount), ttl)]);
        return json({ error: 'upstream_busy', remaining: remaining + 1 }, 503, cors);
      }
      return json({ error: err instanceof Error ? err.message : 'failed', remaining }, 502, cors);
    }
  },
} satisfies ExportedHandler<Env>;
