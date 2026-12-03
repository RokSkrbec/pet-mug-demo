// Procedurally generated SVG artwork so the demo has zero external assets.
// In production these would be designer-made PNG/SVG files referenced by URL in the template JSON.
// Style: soft pastel, sparse patterns, no glossy effects.

const svgUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function star(x: number, y: number, s: number, color: string, rot: number) {
  // 6-point star made of 3 thin rhombi (like printed festive confetti)
  let out = '';
  for (let a = 0; a < 3; a++) {
    out += `<path transform="rotate(${rot + a * 60} ${x} ${y})" d="M${x} ${y - s} L${x + s * 0.28} ${y} L${x} ${y + s} L${x - s * 0.28} ${y} Z" fill="${color}"/>`;
  }
  return out;
}

function crystal(x: number, y: number, s: number, color: string) {
  let arms = '';
  for (let a = 0; a < 6; a++) {
    arms += `<g transform="rotate(${a * 60})"><line x1="0" y1="0" x2="0" y2="${-s}"/><line x1="0" y1="${-s * 0.6}" x2="${s * 0.25}" y2="${-s * 0.85}"/><line x1="0" y1="${-s * 0.6}" x2="${-s * 0.25}" y2="${-s * 0.85}"/></g>`;
  }
  return `<g transform="translate(${x} ${y})" stroke="${color}" stroke-width="${s * 0.1}" stroke-linecap="round" fill="none">${arms}</g>`;
}

function dots(w: number, h: number, n: number, colors: string[], seed: number, maxR = 5) {
  const r = rng(seed);
  let out = '';
  for (let i = 0; i < n; i++) {
    out += `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h).toFixed(0)}" r="${((2 * maxR) / 5 + r() * maxR).toFixed(1)}" fill="${colors[i % colors.length]}" opacity="${(0.5 + r() * 0.4).toFixed(2)}"/>`;
  }
  return out;
}

function tree(x: number, y: number, h: number, color: string) {
  const w = h * 0.6;
  return `<polygon points="${x},${y - h} ${x - w / 2},${y} ${x + w / 2},${y}" fill="${color}"/><rect x="${x - h * 0.05}" y="${y}" width="${h * 0.1}" height="${h * 0.15}" fill="#c9ad94"/>`;
}

/** Scatter about n items over the canvas on a jittered grid that follows the canvas' aspect ratio. */
function scatter(w: number, h: number, n: number, seed: number, draw: (x: number, y: number, i: number, r: () => number) => string) {
  const cols = Math.max(1, Math.round(Math.sqrt((n * w) / h)));
  const rows = Math.max(1, Math.round(n / cols));
  const r = rng(seed);
  let out = '';
  let i = 0;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const x = ((cx + 0.15 + r() * 0.7) / cols) * w;
      const y = ((cy + 0.15 + r() * 0.7) / rows) * h;
      out += draw(x, y, i++, r);
    }
  }
  return out;
}

// Background patterns. `u` = size unit: 1 on the mug (300 DPI), larger on products whose design is scaled up,
// so the pattern keeps the same look relative to the design. Counts scale with area so density stays constant.
type Bg = (w: number, h: number, u?: number) => string;
const count = (w: number, h: number, u: number, perMug: number) => Math.round((perMug * (w * h)) / (2475 * 1050 * u * u));
const svg = (w: number, h: number, body: string) =>
  svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

export const backgroundStars: Bg = (w, h, u = 1) => {
  const colors = ['#d99a9a', '#9dbfa6', '#dcc38a', '#a9bfd6'];
  return svg(w, h, `<rect width="${w}" height="${h}" fill="#fcfaf6"/>
${dots(w, h, count(w, h, u, 120), ['#c9c2b8', '#e2b4b4', '#b8cfbe'], 4, 3 * u)}
${scatter(w, h, count(w, h, u, 60), 9, (x, y, i, r) => star(x, y, (14 + r() * 12) * u, colors[i % colors.length], r() * 60))}`);
};

export const backgroundSnow: Bg = (w, h, u = 1) =>
  svg(w, h, `<rect width="${w}" height="${h}" fill="#f1f6f9"/>
${dots(w, h, count(w, h, u, 140), ['#ffffff', '#d6e4ee'], 12, 5 * u)}
${scatter(w, h, count(w, h, u, 40), 21, (x, y, _i, r) => crystal(x, y, (16 + r() * 16) * u, '#b7cfe0'))}`);

export const backgroundBlush: Bg = (w, h, u = 1) =>
  svg(w, h, `<rect width="${w}" height="${h}" fill="#faefec"/>
${dots(w, h, count(w, h, u, 110), ['#ffffff', '#efd3cd'], 33, 4 * u)}
${scatter(w, h, count(w, h, u, 27), 41, (x, y, i, r) => (i % 3 === 0 ? tree(x, y, (40 + r() * 20) * u, '#a9c4ae') : star(x, y, (12 + r() * 8) * u, '#e0b98a', r() * 60)))}`);

// ---- Love ----
function heart(x: number, y: number, size: number, color: string, rot: number) {
  const k = size / 24;
  return `<path transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${rot.toFixed(0)}) scale(${k.toFixed(3)}) translate(-12 -12)" d="M12 21C5 15.5 2 12 2 8.2 2 5.3 4.3 3 7.1 3c1.9 0 3.6 1 4.9 2.6C13.3 4 15 3 16.9 3 19.7 3 22 5.3 22 8.2 22 12 19 15.5 12 21Z" fill="${color}"/>`;
}

export const backgroundHearts: Bg = (w, h, u = 1) => {
  const colors = ['#e8a5ae', '#f0c4c4', '#d98d99', '#e9bfc9'];
  return svg(w, h, `<rect width="${w}" height="${h}" fill="#fdf6f3"/>
${dots(w, h, count(w, h, u, 110), ['#f2d3d3', '#ffffff'], 7, 4 * u)}
${scatter(w, h, count(w, h, u, 50), 17, (x, y, i, r) => heart(x, y, (24 + r() * 18) * u, colors[i % colors.length], -25 + r() * 50))}`);
};

export const backgroundRosy: Bg = (w, h, u = 1) =>
  svg(w, h, `<rect width="${w}" height="${h}" fill="#f9ecea"/>
${dots(w, h, count(w, h, u, 150), ['#ffffff', '#efd3cd', '#f3dcd6'], 29, 5 * u)}
${scatter(w, h, count(w, h, u, 14), 53, (x, y, _i, r) => heart(x, y, (16 + r() * 8) * u, '#e7bcbc', -20 + r() * 40))}`);

// ---- Kids ----
const KID_COLORS = ['#f4b6c2', '#f7d98b', '#a9cfe8', '#b9dcc0', '#cdb8e6'];

export const backgroundConfetti: Bg = (w, h, u = 1) =>
  svg(w, h, `<rect width="${w}" height="${h}" fill="#fdfaf3"/>
${dots(w, h, count(w, h, u, 90), KID_COLORS, 61, 6 * u)}
${scatter(w, h, count(w, h, u, 60), 67, (x, y, i, r) =>
  i % 3 === 0
    ? star(x, y, (13 + r() * 9) * u, KID_COLORS[i % KID_COLORS.length], r() * 60)
    : `<rect x="${(x - 9 * u).toFixed(0)}" y="${(y - 4 * u).toFixed(0)}" width="${18 * u}" height="${8 * u}" rx="${4 * u}" transform="rotate(${(r() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})" fill="${KID_COLORS[i % KID_COLORS.length]}"/>`,
)}`);

function cloud(x: number, y: number, s: number) {
  return `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s.toFixed(3)})" fill="#ffffff"><circle cx="-22" cy="4" r="16"/><circle cx="0" cy="-6" r="22"/><circle cx="24" cy="4" r="15"/><rect x="-38" y="4" width="77" height="16" rx="8"/></g>`;
}

export const backgroundClouds: Bg = (w, h, u = 1) =>
  svg(w, h, `<rect width="${w}" height="${h}" fill="#eef5fa"/>
${dots(w, h, count(w, h, u, 70), ['#ffffff', '#d9e7f1'], 71, 4 * u)}
${scatter(w, h, count(w, h, u, 26), 79, (x, y, i, r) => (i % 2 ? cloud(x, y, (1.1 + r() * 0.6) * u) : star(x, y, (11 + r() * 7) * u, i % 4 ? '#f2d58f' : '#f4b6c2', r() * 60)))}`);

export const backgroundPlain: Bg = (w, h) => svg(w, h, `<rect width="${w}" height="${h}" fill="#ffffff"/>`);

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
