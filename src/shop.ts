// Shop details that aren't decided yet. Everything in [BRACKETS] is a placeholder: replace it here (later: from
// Shopify) and it changes everywhere in the builder.

export const SHOP = {
  name: '[your shop]',
  /** Retail price per product id (template.ts), shown on the gift cards and in the checkout summary. */
  prices: { mug: '[PRICE]', mug15: '[PRICE]', pillow: '[PRICE]', tshirt: '[PRICE]' } as Record<string, string>,
  total: '[TOTAL]',
  delivery: [
    { id: 'standard', title: 'Standard', text: 'Arrives in [DAYS] days', price: '[SHIPPING]' },
    { id: 'christmas', title: 'Before Christmas', text: 'Guaranteed by [DATE]', price: '[EXPRESS]' },
  ],
};

/** How each product family is presented in the "Gift" step. */
export const GIFTS: Record<string, { name: string; desc: string; photo: string }> = {
  mug: { name: 'The morning mug', desc: '11 or 15 oz, dishwasher safe', photo: 'products/mug.jpg' },
  pillow: { name: 'The sofa pillow', desc: '18″ × 18″, printed on both sides', photo: 'products/pillow.jpg' },
  tshirt: { name: 'The tee they’ll borrow', desc: 'Soft cotton, 6 colours, S–2XL', photo: 'products/tshirt.jpg' },
};

/** Ready-made lines for the text above the pet. */
export const LINE_SUGGESTIONS = ['Merry Christmas', 'Our first Christmas', 'Best friend since 2019', 'Always in our hearts'];
