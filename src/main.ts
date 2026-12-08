import './style.css';
import { mountSite } from './site';
import { mountCustomizer, type Checkout, type Personalization } from './customizer';
import { christmasPet, TEMPLATES } from './template';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const params = new URLSearchParams(location.search);
const testMode = params.has('printful');
// The landing page's themes lead (via collection.html) to the builder with ?theme=: pets (Christmas), love and kids have their own design.
const template = TEMPLATES[params.get('theme') ?? ''] ?? christmasPet;
mountSite();

// In the standalone demo, "Pay" takes no payment: the thank-you screen shows what the shop would receive.
// In Shopify this becomes: upload printBlob -> POST /cart/add.js with line item properties -> Shopify checkout.
function demoOrder(p: Personalization, c: Checkout) {
  const props = {
    ...p.options,
    _template: p.templateId,
    _preview_url: '(uploaded preview URL in production)',
    _print_file_url: `(uploaded ${(p.printBlob.size / 1024 / 1024).toFixed(1)} MB PNG in production)`,
    _printful: `product ${p.printful.product}, variant ${p.printful.variant}, ${p.printful.files.map((f) => `${f.placement} ${f.width}×${f.height}`).join(' + ')}`,
  };
  const order = { line_item: { id: 'VARIANT_ID', quantity: 1, properties: props }, checkout: c };
  return {
    html: `<details class="mb-demo"><summary>What the shop receives (demo)</summary>
      <img src="${p.previewDataUrl}" alt="Print preview"><pre>${esc(JSON.stringify(order, null, 2))}</pre></details>`,
  };
}

// On the ?printful page, "Pay" creates a real Printful DRAFT order (to a test address): it shows up in the Printful
// dashboard with real costs, but is never produced or charged unless it's confirmed there.
let check: Awaited<ReturnType<typeof import('./printfulCheck')['mountPrintfulCheck']>> | undefined;
let summary: ((o: import('./printfulCheck').DraftOrder) => string) | undefined;

void mountCustomizer(document.querySelector('#customizer')!, template, {
  payLabel: testMode ? 'Create test order' : undefined,
  // A product card on collection.html opens the builder with that product already picked.
  product: params.get('product') ?? undefined,
  payNote: testMode
    ? 'Test mode: creates a Printful draft order to the address above. It is not produced or charged unless you confirm it in Printful.'
    : 'This is a demo: no payment is taken and nothing is shipped.',
  onCheckout: async (p, c, progress) => {
    if (!testMode) return demoOrder(p, c);
    if (!check || !summary) throw new Error('The Printful check is still loading. Try again in a moment.');
    const order = await check.draft(p, progress, c);
    return { html: `<p class="mb-demo">${summary(order)}</p>` };
  },
}).then(async (customizer) => {
  // Shop-owner tool: open the page with ?printful to check designs against Printful's own mockups / draft orders.
  if (!testMode) return;
  const { mountPrintfulCheck, draftSummary } = await import('./printfulCheck');
  const host = document.createElement('div');
  document.querySelector('#customizer')!.after(host);
  check = mountPrintfulCheck(host, customizer);
  summary = draftSummary;
});
