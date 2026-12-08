// "Printful check": a tool for the shop owner, not for customers. Open the page with ?printful.
//
// It sends the current design to Printful exactly as an order would (same print files, same placement) and shows
// Printful's own mockups, so you can see that the print fits the real product. It can also create a DRAFT order:
// visible in the Printful dashboard with real costs, but never produced or charged until someone confirms it.
//
// Needs the worker's DEV_KEY (asked for once, kept in this browser).
import type { Checkout, Personalization } from './customizer';

const ENDPOINT = (import.meta.env.VITE_AI_ENDPOINT ?? '').replace(/\/$/, '');
const KEY_STORE = 'pc-dev-key';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readKey = () => {
  try {
    return localStorage.getItem(KEY_STORE) ?? '';
  } catch {
    return '';
  }
};
const saveKey = (k: string) => {
  try {
    localStorage.setItem(KEY_STORE, k);
  } catch {
    /* private mode: ask again next time */
  }
};

interface Uploaded {
  product: number;
  variant: number;
  label: string;
  files: { placement: string; url: string }[];
}

export interface DraftOrder {
  id: number;
  label: string;
  costs: Record<string, string | number>;
  dashboard: string;
}

/** The order summary, as HTML: Printful's price and a link to the draft in the dashboard. */
export const draftSummary = (o: DraftOrder) => {
  const c = o.costs ?? {};
  return `Draft order #${esc(o.id)} created (${esc(o.label)}). Printful's price: product ${esc(c.subtotal ?? '?')} + shipping ${esc(c.shipping ?? '?')} + VAT ${esc(c.vat ?? '?')} = <b>${esc(c.total ?? '?')} ${esc(c.currency ?? '')}</b>. <a href="${esc(o.dashboard)}" target="_blank" rel="noopener">Open in Printful</a> (not confirmed = not charged).`;
};

export function mountPrintfulCheck(host: HTMLElement, api: { exportPersonalization: () => Promise<Personalization>; ready: () => boolean }) {
  host.innerHTML = `
    <section class="pf-check">
      <h2>Printful check <small>(shop owner tool)</small></h2>
      <p>Sends this design to Printful exactly as an order would and shows Printful's own mockups. A draft order is
        visible in your Printful dashboard with real costs, but is never produced or charged unless you confirm it there.</p>
      <label class="pf-key">Dev key <input type="password" autocomplete="off" placeholder="DEV_KEY from worker/.dev.vars"></label>
      <div class="pf-actions">
        <button type="button" class="pc-btn" data-pf="mockups">Show Printful mockups</button>
        <button type="button" class="pc-btn pc-btn-ghost" data-pf="draft">Create draft order</button>
      </div>
      <p class="pf-status" role="status"></p>
      <div class="pf-files"></div>
      <div class="pf-mockups"></div>
    </section>`;
  const $ = <T extends HTMLElement>(s: string) => host.querySelector(s) as T;
  const keyIn = $<HTMLInputElement>('.pf-key input');
  keyIn.value = readKey();
  keyIn.addEventListener('change', () => saveKey(keyIn.value.trim()));
  const status = $('.pf-status');
  const say = (t: string, error = false) => {
    status.textContent = t;
    status.classList.toggle('is-error', error);
  };
  const buttons = host.querySelectorAll<HTMLButtonElement>('[data-pf]');

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${ENDPOINT}${path}`, { ...init, headers: { 'X-Dev-Key': keyIn.value.trim(), ...init.headers } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) throw new Error('Wrong or missing dev key.');
      if (res.status === 429) throw new Error('Printful allows only a few mockup requests per minute for new stores. Wait a minute and try again.');
      throw new Error(`${body.error ?? res.status}${body.message ? `: ${JSON.stringify(body.message)}` : ''}`);
    }
    return body as T;
  }

  // Uploading is the slow part (several MB), so the files are reused while the design hasn't changed.
  let last: { sig: string; up: Uploaded } | undefined;
  async function upload(p: Personalization, progress: (t: string) => void = say): Promise<Uploaded> {
    const sizes = await Promise.all(p.printful.files.map((f) => f.blob.arrayBuffer()));
    const sig = `${p.printful.variant}:${sizes.map((b) => b.byteLength).join(',')}:${JSON.stringify(p.options)}`;
    if (last?.sig === sig) return last.up;
    const files = [];
    for (const [i, f] of p.printful.files.entries()) {
      progress(`Uploading print file ${i + 1}/${p.printful.files.length} (${(f.blob.size / 1024 / 1024).toFixed(1)} MB, ${f.width}×${f.height})…`);
      const r = await call<{ url: string }>('/print-files', { method: 'POST', body: f.blob, headers: { 'Content-Type': 'image/png' } });
      files.push({ placement: f.placement, url: r.url });
    }
    $('.pf-files').innerHTML = `Print files: ${files.map((f) => `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.placement)}</a>`).join(' · ')}`;
    const label = Object.entries(p.options)
      .filter(([k]) => ['Product', 'Shirt color', 'Size'].includes(k))
      .map(([, v]) => v)
      .join(', ');
    const up = { product: p.printful.product, variant: p.printful.variant, label, files };
    last = { sig, up };
    return up;
  }

  /** Upload the print files and create a Printful DRAFT order (also used by "Buy" on the ?printful page). */
  async function draft(p: Personalization, progress: (t: string) => void = say, to?: Checkout): Promise<DraftOrder> {
    if (!keyIn.value.trim()) throw new Error('Enter the dev key in the "Printful check" panel below the editor first.');
    saveKey(keyIn.value.trim());
    const up = await upload(p, progress);
    progress('Creating a Printful draft order…');
    const o = await call<Omit<DraftOrder, 'label'>>('/printful/draft', {
      method: 'POST',
      // With a checkout address (the "Create test order" button) the draft goes there; without, to Printful's test address.
      body: JSON.stringify({ ...up, ...(to && { recipient: { name: to.name, address1: to.street, zip: to.postcode, city: to.city, country_code: to.country, email: to.email } }) }),
      headers: { 'Content-Type': 'application/json' },
    });
    return { ...o, label: up.label };
  }

  async function run(kind: string) {
    if (!api.ready()) return say("Upload a pet photo first (the example pet can't be printed).", true);
    if (!keyIn.value.trim()) return say('Enter the dev key first.', true);
    saveKey(keyIn.value.trim());
    buttons.forEach((b) => (b.disabled = true));
    try {
      const p = await api.exportPersonalization();
      if (kind === 'mockups') {
        const up = await upload(p);
        say('Printful is rendering mockups (usually 10–30 s)…');
        const { task } = await call<{ task: string }>('/printful/mockups', { method: 'POST', body: JSON.stringify(up), headers: { 'Content-Type': 'application/json' } });
        await sleep(8000);
        for (let i = 0; i < 30; i++) {
          const r = await call<{ status: string; error?: string; mockups: { title: string; url: string }[] }>(`/printful/mockups?task=${encodeURIComponent(task)}`);
          if (r.status === 'completed') {
            $('.pf-mockups').innerHTML = r.mockups
              .map((m) => `<figure><a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="" loading="lazy"></a><figcaption>${esc(m.title)}</figcaption></figure>`)
              .join('');
            return say(`Printful mockups for: ${up.label}. Compare them with the preview above.`);
          }
          if (r.status === 'failed') throw new Error(r.error ?? 'Printful could not render the mockups.');
          await sleep(4000);
        }
        throw new Error('Printful is taking too long. Try again in a minute.');
      }
      status.innerHTML = draftSummary(await draft(p));
    } catch (err) {
      say(err instanceof Error ? err.message : String(err), true);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  buttons.forEach((b) => b.addEventListener('click', () => void run(b.dataset.pf!)));
  return { draft };
}
