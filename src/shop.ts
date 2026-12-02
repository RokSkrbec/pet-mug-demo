// Shop details. Everything in [BRACKETS] is a placeholder that isn't decided yet: replace it here (later: from
// Shopify) and it changes everywhere (landing page header/footer and the builder).

export const SHOP = {
  name: 'glimmory',
  email: '[contact email]',
  /** Order value from which shipping is free (announcement bar, builder). */
  freeShippingFrom: '[AMOUNT]',
  /** Last order date for delivery before Christmas (announcement bar). */
  christmasBy: '[DATE]',
  /** Retail price per product id (template.ts), shown on the gift cards and in the checkout summary. */
  prices: { mug: '[PRICE]', mug15: '[PRICE]', pillow: '[PRICE]', tshirt: '[PRICE]' } as Record<string, string>,
  total: '[TOTAL]',
  delivery: [
    { id: 'standard', title: 'Standard', text: 'Arrives in [DAYS] days', price: '[SHIPPING]' },
    { id: 'christmas', title: 'Before Christmas', text: 'Guaranteed by [DATE]', price: '[EXPRESS]' },
  ],
};

/**
 * The themes on the landing page ("What memories do you want to make?"). For now every theme opens the same
 * builder (the pet one); `?theme=` is passed along so a theme can get its own builder later.
 */
export const THEMES = [
  { id: 'pets', name: 'Pets', text: 'For the ones with paws, whiskers and the biggest hearts.', cta: 'Start with your pet' },
  { id: 'kids', name: 'Kids', text: 'First steps, gap-toothed smiles, and a childhood to remember.', cta: 'Start with your little one' },
  { id: 'friends', name: 'Friends', text: 'The ones who knew you before you knew yourself.', cta: 'Start with your friends' },
  { id: 'love', name: 'Love', text: 'Your person, your story, your song.', cta: 'Start with your person' },
  { id: 'family', name: 'Family', text: 'Everyone around the table, all at once.', cta: 'Start with your family' },
];

/** How each product family is presented in the "Gift" step and the product picker under the preview. */
export const GIFTS: Record<string, { name: string; desc: string; photo: string }> = {
  mug: { name: 'The morning mug', desc: '11 or 15 oz, dishwasher safe', photo: 'products/mug.jpg' },
  pillow: { name: 'The sofa pillow', desc: '18″ × 18″, printed on both sides', photo: 'products/pillow.jpg' },
  tshirt: { name: 'The tee they’ll borrow', desc: 'Soft cotton, 6 colours, S–2XL', photo: 'products/tshirt.jpg' },
};

/** Names for the mug sizes in the size picker. */
export const SIZE_NAMES: Record<string, string> = { mug: 'Classic', mug15: 'Large' };

/** Ready-made lines for the text above the pet. */
export const LINE_SUGGESTIONS = ['Merry Christmas', 'Our first Christmas', 'Best friend since 2019', 'Always in our hearts'];
