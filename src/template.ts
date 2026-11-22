// A template is pure data. In the Shopify app this JSON lives in the DB / a metafield
// and is assigned to products from the admin. Adding a new design = new JSON + images.
//
// One template = one design (pet illustration + name + greeting) that can be shown on several products.
// The AI illustration is generated once and reused on every product (no extra cost per product).
// Products are printed by Printful: print sizes, placements and variant ids come from Printful's API.
import { backgroundStars, backgroundSnow, backgroundBlush, backgroundPlain } from './assets';
import type { PhotoMockupDef } from './photoMockup';

const examples = `${import.meta.env.BASE_URL}examples/`;
const mockups = `${import.meta.env.BASE_URL}mockups/`;

export type MockupKind = 'mug' | 'pillow' | 'tshirt';

/** Printful catalogue product this product is printed with (ids from https://api.printful.com/products). */
export interface PrintfulDef {
  product: number;
  /** Printful placement of our print file ("default" on the mug, "front" elsewhere). */
  placement: string;
  /** Printful variant id: one per product, or per shirt colour → size. */
  variant?: number;
  variants?: Record<string, Record<string, number>>;
  /** Also print the back (pillow): the background pattern alone. */
  back?: boolean;
}

export interface ProductDef {
  id: string;
  /** Products of one family (11 oz + 15 oz mug) share one tab and are picked with "Size". */
  family: string;
  label: string;
  /** Shown in the size picker when a family has several products. */
  sizeLabel?: string;
  /** Icon / product kind. */
  mockup: MockupKind;
  /** Real product photo + geometry for the realistic preview (see photoMockup.ts). */
  photo: PhotoMockupDef;
  /** Print file in px. Exactly Printful's print file (GET /mockup-generator/printfiles/{product}). */
  print: { width: number; height: number; dpi: number };
  /** Printful's minimum print resolution for this product: the pet can't be zoomed so far that it drops below it. */
  minDpi: number;
  /**
   * Design faces on the print: each face carries the same design. `x` = left edge of each face, `width` = face width.
   * The mug has two, centred where Printful's template says each side faces you (handle on the left / right).
   */
  faces: { width: number; x: number[] };
  /** Keep important things at least this far from the print edge (px): on the pillow the edges disappear in the seam. */
  safe?: number;
  /** Full-bleed background pattern (mug, pillow) or none (t-shirt: transparent print on fabric). */
  background: boolean;
  /** Garment colors (t-shirt), with Printful's colour name. */
  colors?: { id: string; label: string; hex: string; printful: string }[];
  /** Garment sizes (t-shirt). The print file is the same for every size. */
  sizes?: string[];
  /** Default position (face px, centre of the design) and scale (design units → face px). */
  design: { x: number; y: number; scale: number };
  /** Fixed greeting text on this product, face px. */
  greeting: { y: number; fontSize: number };
  printful: PrintfulDef;
}

export interface Template {
  id: string;
  name: string;
  products: ProductDef[];
  defaultProduct: string;
  /** `render(w, h, unit)` draws the pattern for a print of w×h px; unit scales the pattern's elements. */
  backgrounds: { id: string; label: string; render: (w: number, h: number, unit?: number) => string; textColor: string }[];
  fonts: string[];
  textColors: string[];
  /** Pet in design units, relative to the design centre: x = centre, y = bottom of pet, h = max height. */
  pet: { x: number; y: number; h: number };
  petName: { default: string; fontSize: number; gap: number };
  greetingDefault: string;
  /** Allowed zoom, relative to each product's default scale. */
  zoom: { min: number; max: number };
  /** AI illustration styles. `id` must match a prompt in worker/src/index.ts. `example` is shown before upload. */
  styles: { id: string; label: string; example: string }[];
  defaultStyle: string;
  /** AI tries per uploaded photo (the worker also enforces per-visitor/day limits). */
  ai: { triesPerPhoto: number };
}

export const christmasPet: Template = {
  id: 'christmas-pet',
  name: 'Christmas pet',
  products: [
    // Mug: Printful "White Glossy Mug" (sublimation, made in the EU and US). Print 9″ × 3.5″ / 3.8″ at 300 DPI.
    // Printful's template: the side you see with the handle on the left is centred 21.8 % from the left edge of the
    // file, the other side 21.8 % from the right edge → two faces of 1176 px with a 348 px strip between them.
    {
      id: 'mug',
      family: 'mug',
      label: 'Mug',
      sizeLabel: '11 oz',
      mockup: 'mug',
      print: { width: 2700, height: 1050, dpi: 300 },
      minDpi: 150,
      faces: { width: 1176, x: [0, 1524] },
      background: true,
      design: { x: 588, y: 630, scale: 1 },
      greeting: { y: 105, fontSize: 130 },
      // Photo 1400 px: body x 401–948 (r 273.5 px ≈ 1.57"), rim at y 398 (curve 31 px), base at 1060 (curve 65 px)
      // → 174 px/in; 3.5" print centred → 424–1034; one face = 3.92" of arc = 2.49 rad.
      photo: {
        photo: `${mockups}mug.jpg`,
        mask: `${mockups}mug-mask.webp`,
        size: 1400,
        crop: { x: 330, y: 250, w: 950, h: 1000 },
        warp: { kind: 'cylinder', cx: 674.5, r: 273.5, top: 424, bottom: 1034, ryTop: 32, ryBottom: 64, arc: 2.49 },
      },
      printful: { product: 19, placement: 'default', variant: 1320 },
    },
    {
      id: 'mug15',
      family: 'mug',
      label: 'Mug',
      sizeLabel: '15 oz',
      mockup: 'mug',
      print: { width: 2700, height: 1140, dpi: 300 },
      minDpi: 150,
      faces: { width: 1176, x: [0, 1524] },
      background: true,
      design: { x: 588, y: 675, scale: 1.05 },
      greeting: { y: 120, fontSize: 135 },
      // Same photo (an 11 oz mug); the taller 3.8" print fills more of its height, at the same px/in both ways.
      photo: {
        photo: `${mockups}mug.jpg`,
        mask: `${mockups}mug-mask.webp`,
        size: 1400,
        crop: { x: 330, y: 250, w: 950, h: 1000 },
        warp: { kind: 'cylinder', cx: 674.5, r: 273.5, top: 404, bottom: 1050, ryTop: 32, ryBottom: 64, arc: 2.44 },
      },
      printful: { product: 19, placement: 'default', variant: 4830 },
    },
    // Pillow: Printful "All-Over Print Premium Pillow" 18″ × 18″ (cut & sew, made in Latvia). The 2850 px file is 19″:
    // 0.5″ per side goes into the seam, and Printful's safe area is ~1″ (156 px) in from the edge.
    {
      id: 'pillow',
      family: 'pillow',
      label: 'Pillow',
      mockup: 'pillow',
      print: { width: 2850, height: 2850, dpi: 150 },
      minDpi: 75,
      faces: { width: 2850, x: [0] },
      safe: 156,
      background: true,
      design: { x: 1425, y: 1595, scale: 2.4 },
      greeting: { y: 400, fontSize: 300 },
      // Full-bleed print onto the pillow front; edges bow inwards (Coons patch through corners + edge mid-points).
      photo: {
        photo: `${mockups}pillow.jpg`,
        mask: `${mockups}pillow-mask.webp`,
        size: 1400,
        crop: { x: 130, y: 160, w: 1140, h: 1100 },
        inset: 75 / 2850,
        warp: {
          kind: 'patch',
          tl: [240, 259], tr: [1163, 258], br: [1171, 1152], bl: [236, 1153],
          top: [700, 324], right: [1097, 705], bottom: [700, 1145], left: [322, 705],
        },
      },
      printful: { product: 214, placement: 'front', variant: 9515, back: true },
    },
    // T-shirt: Printful "Unisex Staple T-Shirt | Bella + Canvas 3001" (DTG). Front print 12″ × 16″ at 150 DPI, the
    // same file for every size. Colours and sizes below are all in stock in Printful's EU warehouses.
    {
      id: 'tshirt',
      family: 'tshirt',
      label: 'T-shirt',
      mockup: 'tshirt',
      print: { width: 1800, height: 2400, dpi: 150 },
      minDpi: 75,
      faces: { width: 1800, x: [0] },
      background: false,
      colors: [
        { id: 'white', label: 'White', hex: '#f8f7f4', printful: 'White' },
        { id: 'cream', label: 'Natural', hex: '#f3e8cc', printful: 'Natural' },
        { id: 'grey', label: 'Athletic heather', hex: '#cececc', printful: 'Athletic Heather' },
        { id: 'sage', label: 'Sage', hex: '#a3b09b', printful: 'Sage' },
        { id: 'blush', label: 'Soft pink', hex: '#f6d3da', printful: 'Soft Pink' },
        { id: 'navy', label: 'Navy', hex: '#262b45', printful: 'Navy' },
      ],
      sizes: ['S', 'M', 'L', 'XL', '2XL'],
      design: { x: 900, y: 1300, scale: 2.2 },
      greeting: { y: 120, fontSize: 250 },
      // Flat-lay photo: body ≈ 691 px ≈ 20" (size M) → 34.5 px/in; 12" × 16" print, ~3" below the collar.
      photo: {
        photo: `${mockups}tshirt.jpg`,
        mask: `${mockups}tshirt-mask.webp`,
        size: 1400,
        crop: { x: 60, y: 100, w: 1280, h: 1200 },
        warp: { kind: 'rect', x: 493, y: 365, w: 414, h: 552 },
        recolor: true,
      },
      printful: {
        product: 71,
        placement: 'front',
        variants: {
          white: { S: 4011, M: 4012, L: 4013, XL: 4014, '2XL': 4015 },
          cream: { S: 14682, M: 14683, L: 14684, XL: 14685, '2XL': 14686 },
          grey: { S: 6948, M: 6949, L: 6950, XL: 6951, '2XL': 6952 },
          sage: { S: 22050, M: 22051, L: 22052, XL: 22053, '2XL': 22054 },
          blush: { S: 20680, M: 20678, L: 20676, XL: 20674, '2XL': 20672 },
          navy: { S: 4111, M: 4112, L: 4113, XL: 4114, '2XL': 4115 },
        },
      },
    },
  ],
  defaultProduct: 'mug',
  backgrounds: [
    { id: 'stars', label: 'Festive stars', render: backgroundStars, textColor: '#3f3f46' },
    { id: 'snow', label: 'Soft snow', render: backgroundSnow, textColor: '#5f7a96' },
    { id: 'blush', label: 'Blush', render: backgroundBlush, textColor: '#a8646c' },
    { id: 'plain', label: 'Plain white', render: backgroundPlain, textColor: '#3f3f46' },
  ],
  // Script fonts only, all with č/š/ž (latin-ext) for the Slovenian version. Loaded in index.html.
  fonts: ['Parisienne', 'Pinyon Script', 'Imperial Script', 'Alex Brush', 'Style Script', 'Yellowtail'],
  textColors: ['#3f3f46', '#a8646c', '#6f8f76', '#5f7a96', '#b8953f', '#ffffff'],
  pet: { x: 0, y: 220, h: 560 },
  petName: { default: 'Luna', fontSize: 140, gap: -10 },
  greetingDefault: 'Merry Christmas',
  zoom: { min: 0.3, max: 2.5 },
  styles: [
    { id: 'hat-scarf', label: 'Santa hat + scarf', example: `${examples}example-hat-scarf.webp` },
    { id: 'hat-lights', label: 'Santa hat + lights', example: `${examples}example-hat-lights.webp` },
    { id: 'none', label: 'No accessories', example: `${examples}example-none.webp` },
  ],
  defaultStyle: 'hat-scarf',
  ai: { triesPerPhoto: 10 },
};
