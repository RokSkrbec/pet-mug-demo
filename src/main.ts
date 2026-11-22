import './style.css';
import { mountCustomizer, type Personalization } from './customizer';
import { christmasPet } from './template';

const dialog = document.querySelector<HTMLDialogElement>('#cart-dialog')!;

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
  dialog.querySelector('pre')!.textContent = JSON.stringify({ id: 'VARIANT_ID', quantity: 1, properties: props }, null, 2);
  dialog.showModal();
}

void mountCustomizer(document.querySelector('#customizer')!, christmasPet, { onAddToCart: showCart }).then(async (customizer) => {
  // Shop-owner tool: open the page with ?printful to check designs against Printful's own mockups / draft orders.
  if (!new URLSearchParams(location.search).has('printful')) return;
  const { mountPrintfulCheck } = await import('./printfulCheck');
  const host = document.createElement('div');
  document.querySelector('#customizer')!.after(host);
  mountPrintfulCheck(host, customizer);
});
