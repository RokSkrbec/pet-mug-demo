import './style.css';
import { mountCustomizer, type Personalization } from './customizer';
import { christmasPet } from './template';

const dialog = document.querySelector<HTMLDialogElement>('#cart-dialog')!;
const title = dialog.querySelector('h2')!;
const msg = dialog.querySelector<HTMLElement>('.cart-msg')!;
const pre = dialog.querySelector('pre')!;
const testMode = new URLSearchParams(location.search).has('printful');

// In the standalone demo, "Add to cart" just shows what would be attached to the order.
// In Shopify this becomes: upload printBlob -> POST /cart/add.js with line item properties.
function showCart(p: Personalization) {
  const props = {
    ...p.options,
    _template: p.templateId,
    _preview_url: '(uploaded preview URL in production)',
    _print_file_url: `(uploaded ${(p.printBlob.size / 1024 / 1024).toFixed(1)} MB PNG in production)`,
    _printful: `product ${p.printful.product}, variant ${p.printful.variant}, ${p.printful.files.map((f) => `${f.placement} ${f.width}×${f.height}`).join(' + ')}`,
  };
  dialog.querySelector('img')!.src = p.previewDataUrl;
  pre.textContent = JSON.stringify({ id: 'VARIANT_ID', quantity: 1, properties: props }, null, 2);
  dialog.showModal();
}

// On the ?printful page, "Buy" creates a real Printful DRAFT order (to a test address): it shows up in the Printful
// dashboard with real costs, but is never produced or charged unless it's confirmed there.
let buyTest: ((p: Personalization) => Promise<void>) | undefined;

void mountCustomizer(document.querySelector('#customizer')!, christmasPet, {
  onAddToCart: (p) => (buyTest ? buyTest(p) : showCart(p)),
}).then(async (customizer) => {
  // Shop-owner tool: open the page with ?printful to check designs against Printful's own mockups / draft orders.
  if (!testMode) return;
  const { mountPrintfulCheck, draftSummary } = await import('./printfulCheck');
  const host = document.createElement('div');
  document.querySelector('#customizer')!.after(host);
  const check = mountPrintfulCheck(host, customizer);

  const cartBtn = document.querySelector<HTMLButtonElement>('[data-action=cart]')!;
  cartBtn.textContent = 'Buy (test order)';
  buyTest = async (p) => {
    if (cartBtn.disabled) return;
    cartBtn.disabled = true;
    title.textContent = 'Test order (Printful draft)';
    dialog.querySelector('img')!.src = p.previewDataUrl;
    pre.hidden = true;
    msg.classList.remove('is-error');
    msg.textContent = 'Preparing print files…';
    dialog.showModal();
    try {
      const order = await check.draft(p, (t) => (msg.textContent = t));
      msg.innerHTML = draftSummary(order);
    } catch (err) {
      msg.classList.add('is-error');
      msg.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      cartBtn.disabled = false;
    }
  };
});
