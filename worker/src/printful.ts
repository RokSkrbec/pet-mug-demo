// Printful (print on demand) side of the worker.
//
//   POST /print-files            store a print file (PNG body), returns its public URL      [dev key]
//   GET  /f/<id>.png             the stored print file (Printful downloads it from here)   [public, unguessable id]
//   POST /printful/mockups       ask Printful to render its own mockups of our print files [dev key]
//   GET  /printful/mockups?task= poll that task                                              [dev key]
//   POST /printful/draft         create a DRAFT order to `recipient` or a test address      [dev key]
//                                (never confirmed in the dashboard = never produced or charged)
//
// For now these are a verification tool for the shop owner (does our print really fit Printful's products?), so
// everything that talks to Printful needs the DEV_KEY secret. With Shopify, print files will be uploaded at
// "Add to cart" and orders created from Shopify's paid-order webhook instead.
//
// Print files live in KV (max 25 MB per value) for 30 days: enough for Printful to download them and for reprints.
// Production would move them to R2.

export interface PrintfulEnv {
  LIMITS: KVNamespace;
  PRINTFUL_TOKEN?: string;
  DEV_KEY?: string;
}

const API = 'https://api.printful.com';
const FILE_TTL = 60 * 60 * 24 * 30;
const MAX_FILE = 24 * 1024 * 1024;

/** Products we sell, with the exact Printful print file size per variant (from GET /mockup-generator/printfiles). */
const PRODUCTS: Record<number, { name: string; sizes: Record<string, [number, number]>; options?: { id: string; value: string }[] }> = {
  19: { name: 'White Glossy Mug', sizes: { default: [2700, 1050] } }, // 15 oz: 2700 × 1140
  // Printful requires a stitch colour on the pillow (white or black).
  214: { name: 'All-Over Print Premium Pillow', sizes: { front: [2850, 2850], back: [2850, 2850] }, options: [{ id: 'stitch_color', value: 'white' }] },
  71: { name: 'Bella + Canvas 3001', sizes: { front: [1800, 2400] } },
};
const MUG_15OZ = 4830;

/** Where drafts from the "Printful check" panel go (the checkout sends its own address). Never produced unless confirmed. */
const TEST_RECIPIENT = {
  name: 'Test Customer',
  address1: 'Slovenska cesta 1',
  city: 'Ljubljana',
  zip: '1000',
  country_code: 'SI',
  email: 'test@example.com',
};

type Json = (body: unknown, status?: number) => Response;
type OrderBody = { product?: unknown; variant?: unknown; files?: unknown; label?: unknown; recipient?: unknown };
type Recipient = typeof TEST_RECIPIENT;

/** The checkout's address, if complete and sane; otherwise undefined (→ the test address). */
function recipientOf(r: unknown): Recipient | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const o = r as Record<string, unknown>;
  const str = (k: keyof Recipient, max: number) => (typeof o[k] === 'string' ? (o[k] as string).trim().slice(0, max) : '');
  const out: Recipient = { name: str('name', 100), address1: str('address1', 200), city: str('city', 100), zip: str('zip', 20), country_code: str('country_code', 2).toUpperCase(), email: str('email', 200) };
  const ok = out.name && out.address1 && out.city && out.zip && /^[A-Z]{2}$/.test(out.country_code) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email);
  return ok ? out : undefined;
}
const readBody = (req: Request) => req.json<OrderBody>().catch((): OrderBody => ({}));
interface FileRef {
  placement: string;
  url: string;
}

const devOk = (req: Request, env: PrintfulEnv) => !!env.DEV_KEY && req.headers.get('X-Dev-Key') === env.DEV_KEY;

async function printful(env: PrintfulEnv, path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.PRINTFUL_TOKEN}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const body = await res.json<{ code?: number; result?: unknown; error?: { message?: string } }>().catch(() => null);
  return { status: res.status, ok: res.ok, body };
}

/** PNG width/height from the IHDR chunk (and a PNG signature check). */
function pngSize(buf: ArrayBuffer): [number, number] | null {
  const b = new Uint8Array(buf);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v)) return null;
  const v = new DataView(buf);
  return [v.getUint32(16), v.getUint32(20)];
}

/** Our print file URLs only (so the dev endpoints can't be used to send Printful arbitrary images). */
function ownFile(f: unknown, origin: string): f is FileRef {
  if (!f || typeof f !== 'object') return false;
  const { placement, url } = f as FileRef;
  return typeof placement === 'string' && typeof url === 'string' && new RegExp(`^${origin}/f/[0-9a-f]{32}\\.png$`).test(url);
}

function checkOrder(body: OrderBody, origin: string) {
  const product = Number(body.product);
  const variant = Number(body.variant);
  const def = PRODUCTS[product];
  if (!def || !Number.isInteger(variant) || variant <= 0) return null;
  if (!Array.isArray(body.files) || !body.files.length || !body.files.every((f) => ownFile(f, origin))) return null;
  const files = body.files as FileRef[];
  if (!files.every((f) => f.placement in def.sizes)) return null;
  return { product, variant, files };
}

/** Position = the whole print area, so Printful places the file exactly as we laid it out. */
function position(product: number, variant: number, placement: string) {
  let [w, h] = PRODUCTS[product].sizes[placement];
  if (variant === MUG_15OZ) h = 1140;
  return { area_width: w, area_height: h, width: w, height: h, top: 0, left: 0 };
}

export async function handlePrintful(req: Request, env: PrintfulEnv, url: URL, json: Json): Promise<Response | null> {
  const { pathname } = url;

  // ---- public: serve a stored print file ----
  const file = pathname.match(/^\/f\/([0-9a-f]{32})\.png$/);
  if (file && req.method === 'GET') {
    const data = await env.LIMITS.get(`pf:${file[1]}`, 'arrayBuffer');
    if (!data) return new Response('not found', { status: 404 });
    return new Response(data, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } });
  }

  const ours = pathname === '/print-files' || pathname.startsWith('/printful/');
  if (!ours) return null;
  if (!devOk(req, env)) return json({ error: 'dev_key' }, 401);
  if (!env.PRINTFUL_TOKEN) return json({ error: 'not_configured' }, 500);

  // ---- store a print file ----
  if (pathname === '/print-files' && req.method === 'POST') {
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_FILE) return json({ error: 'too_big', bytes: buf.byteLength }, 413);
    const size = pngSize(buf);
    if (!size) return json({ error: 'not_png' }, 400);
    const allowed = Object.values(PRODUCTS).flatMap((p) => Object.values(p.sizes)).concat([[2700, 1140]]);
    if (!allowed.some(([w, h]) => w === size[0] && h === size[1])) return json({ error: 'bad_size', size }, 400);
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.LIMITS.put(`pf:${id}`, buf, { expirationTtl: FILE_TTL });
    return json({ url: `${url.origin}/f/${id}.png`, width: size[0], height: size[1], bytes: buf.byteLength });
  }

  // ---- Printful's own mockups ----
  if (pathname === '/printful/mockups' && req.method === 'POST') {
    const o = checkOrder(await readBody(req), url.origin);
    if (!o) return json({ error: 'bad_request' }, 400);
    const r = await printful(env, `/mockup-generator/create-task/${o.product}`, {
      method: 'POST',
      body: JSON.stringify({
        variant_ids: [o.variant],
        format: 'jpg',
        files: o.files.map((f) => ({ placement: f.placement, image_url: f.url, position: position(o.product, o.variant, f.placement) })),
      }),
    });
    if (!r.ok) return json({ error: 'printful', status: r.status, message: r.body?.error?.message ?? r.body?.result }, r.status === 429 ? 429 : 502);
    return json({ task: (r.body?.result as { task_key: string }).task_key });
  }
  if (pathname === '/printful/mockups' && req.method === 'GET') {
    const task = url.searchParams.get('task') ?? '';
    if (!/^[\w-]{1,80}$/.test(task)) return json({ error: 'bad_request' }, 400);
    const r = await printful(env, `/mockup-generator/task?task_key=${encodeURIComponent(task)}`);
    if (!r.ok) return json({ error: 'printful', status: r.status, message: r.body?.error?.message }, 502);
    const res = r.body?.result as {
      status: string;
      error?: string;
      mockups?: { placement: string; mockup_url: string; extra?: { title: string; option: string; url: string }[] }[];
    };
    const mockups = (res.mockups ?? []).flatMap((m) => [
      { title: m.placement, url: m.mockup_url },
      ...(m.extra ?? []).map((e) => ({ title: e.title || e.option, url: e.url })),
    ]);
    return json({ status: res.status, error: res.error, mockups });
  }

  // ---- draft order ----
  if (pathname === '/printful/draft' && req.method === 'POST') {
    const body = await readBody(req);
    const o = checkOrder(body, url.origin);
    if (!o) return json({ error: 'bad_request' }, 400);
    const recipient = recipientOf(body.recipient);
    if (body.recipient && !recipient) return json({ error: 'bad_address' }, 400);
    const r = await printful(env, '/orders', {
      method: 'POST', // no ?confirm=1 → stays a draft
      body: JSON.stringify({
        external_id: `test-${Date.now()}`,
        recipient: recipient ?? TEST_RECIPIENT,
        items: [
          {
            variant_id: o.variant,
            quantity: 1,
            name: `TEST ${PRODUCTS[o.product].name}${typeof body.label === 'string' ? ` – ${body.label.slice(0, 60)}` : ''}`,
            files: o.files.map((f) => ({ type: f.placement, url: f.url, position: position(o.product, o.variant, f.placement) })),
            ...(PRODUCTS[o.product].options && { options: PRODUCTS[o.product].options }),
          },
        ],
      }),
    });
    if (!r.ok) return json({ error: 'printful', status: r.status, message: r.body?.error?.message ?? r.body?.result }, 502);
    const order = r.body?.result as { id: number; status: string; costs: Record<string, string>; dashboard_url: string };
    return json({ id: order.id, status: order.status, costs: order.costs, dashboard: order.dashboard_url });
  }

  return json({ error: 'not_found' }, 404);
}
