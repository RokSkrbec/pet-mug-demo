// Renders the product photos on collection.html: each theme's example design on each product, taken from the
// builder's own live preview (default texts, first background, default style), as public/products/card-<theme>-<family>.webp.
// Run again when a template's look changes. Needs the dev server and Chrome:
//   npm run dev  →  npm i --no-save puppeteer-core && node scripts/card-images.mjs [http://localhost:5173]
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'fs';
const out = new URL('../public/products', import.meta.url).pathname;
const site = process.argv[2] ?? 'http://localhost:5173';
const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
for (const t of ['pets', 'kids', 'love']) for (const f of ['mug', 'pillow', 'tshirt']) {
  await p.goto(`${site}/builder.html?theme=${t}&product=${f}`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 2500));
  const url = await p.evaluate(() => {
    const cs = [...document.querySelectorAll('.pc-stage canvas')];
    const src = cs[1]; // photo layer: the product photo with the print on it
    const s = Math.min(src.width, src.height), S = 800;
    const c = document.createElement('canvas'); c.width = c.height = S;
    c.getContext('2d').drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, S, S);
    return c.toDataURL('image/webp', 0.86);
  });
  const buf = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(`${out}/card-${t}-${f}.webp`, buf);
  console.log(t, f, (buf.length / 1024).toFixed(0) + ' KB');
}
await b.close();
