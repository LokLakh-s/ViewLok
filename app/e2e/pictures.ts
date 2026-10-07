// The test's pictures, drawn like photographs rather than labels: a landscape at dusk for
// a backdrop or a still (a sky, a glow, mountains, hills, a vignette), the same scene with a
// figure for a poster, a head and shoulders for a person, and a title's logo (its name as
// artwork, on transparency). Each is decided by its seed (the item and the kind), so a
// title always looks the same. No large text: screenshots show the page as it really looks.

/** A small deterministic generator (mulberry32) from a string. */
function random(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${Math.round(((h % 360) + 360) % 360)}, ${s}%, ${l}%, ${a})`;

/** A ridge across the picture, from the left edge to the right, closed at the bottom. */
function ridge(rnd: () => number, w: number, h: number, base: number, rough: number, steps: number, smooth: boolean): string {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) pts.push([(w * i) / steps, base - rnd() * rough]);
  let d = `M0 ${h} L${pts[0]![0]} ${pts[0]![1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i]!;
    if (smooth) {
      const [px, py] = pts[i - 1]!;
      d += ` Q${((px + x) / 2).toFixed(1)} ${(py - rough * 0.25).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    } else {
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  return `${d} L${w} ${h} Z`;
}

/** A landscape at dusk (wide pictures), with a figure standing in it (posters). */
export function scenePicture(seed: string, w: number, h: number, figure = false): string {
  const rnd = random(seed);
  const hue = Math.floor(rnd() * 360);
  const horizon = h * (figure ? 0.58 : 0.5 + rnd() * 0.12);
  const sunX = w * (0.25 + rnd() * 0.5);
  const sunY = horizon - h * (0.08 + rnd() * 0.16);
  const sunR = Math.max(w, h) * (0.05 + rnd() * 0.05);
  const far = ridge(rnd, w, h, horizon + h * 0.04, h * 0.22, 9, false);
  const mid = ridge(rnd, w, h, horizon + h * 0.16, h * 0.12, 6, true);
  const near = ridge(rnd, w, h, horizon + h * 0.3, h * 0.08, 4, true);
  const stars = Array.from({ length: 24 }, () => `<circle cx="${(rnd() * w).toFixed(0)}" cy="${(rnd() * horizon * 0.55).toFixed(0)}" r="${(rnd() * 1.4 + 0.3).toFixed(1)}" fill="white" opacity="${(rnd() * 0.5 + 0.15).toFixed(2)}"/>`).join('');
  const fx = w * (0.42 + rnd() * 0.16);
  const fh = h * 0.3;
  const fy = horizon + h * 0.28;
  const person = figure
    ? `<g fill="${hsl(hue + 200, 30, 6)}"><circle cx="${fx}" cy="${fy - fh}" r="${fh * 0.09}"/><path d="M${fx - fh * 0.16} ${fy} Q${fx - fh * 0.2} ${fy - fh * 0.62} ${fx} ${fy - fh * 0.84} Q${fx + fh * 0.2} ${fy - fh * 0.62} ${fx + fh * 0.16} ${fy} Z"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${hsl(hue + 220, 45, 10)}"/>
      <stop offset="0.55" stop-color="${hsl(hue + 260, 40, 28)}"/>
      <stop offset="1" stop-color="${hsl(hue + 20, 75, 62)}"/>
    </linearGradient>
    <radialGradient id="sun"><stop offset="0" stop-color="${hsl(hue + 40, 95, 88)}"/><stop offset="0.25" stop-color="${hsl(hue + 30, 90, 70, 0.75)}"/><stop offset="1" stop-color="${hsl(hue + 20, 90, 60, 0)}"/></radialGradient>
    <radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="black" stop-opacity="0"/><stop offset="1" stop-color="black" stop-opacity="0.55"/></radialGradient>
    <linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hsl(hue + 20, 70, 70, 0)}"/><stop offset="1" stop-color="${hsl(hue + 20, 70, 70, 0.35)}"/></linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#sky)"/>
  ${stars}
  <circle cx="${sunX.toFixed(0)}" cy="${sunY.toFixed(0)}" r="${(sunR * 4).toFixed(0)}" fill="url(#sun)"/>
  <circle cx="${sunX.toFixed(0)}" cy="${sunY.toFixed(0)}" r="${(sunR * 0.55).toFixed(0)}" fill="${hsl(hue + 45, 100, 92)}"/>
  <rect y="${(horizon - h * 0.2).toFixed(0)}" width="${w}" height="${(h * 0.25).toFixed(0)}" fill="url(#haze)"/>
  <path d="${far}" fill="${hsl(hue + 250, 28, 30)}"/>
  <path d="${mid}" fill="${hsl(hue + 230, 30, 18)}"/>
  <path d="${near}" fill="${hsl(hue + 210, 30, 9)}"/>
  ${person}
  <rect width="${w}" height="${h}" fill="url(#vignette)"/>
</svg>`;
}

/** A person's photo: head and shoulders against a soft studio backdrop. */
export function portraitPicture(seed: string, w = 300, h = 450): string {
  const rnd = random(seed);
  const hue = Math.floor(rnd() * 360);
  const skin = hsl(20 + rnd() * 20, 35 + rnd() * 20, 30 + rnd() * 35);
  const hair = hsl(20 + rnd() * 20, 30, 8 + rnd() * 25);
  const cx = w / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.35" r="0.8"><stop offset="0" stop-color="${hsl(hue, 30, 42)}"/><stop offset="1" stop-color="${hsl(hue + 30, 35, 12)}"/></radialGradient>
    <radialGradient id="face" cx="0.4" cy="0.35" r="0.7"><stop offset="0" stop-color="white" stop-opacity="0.25"/><stop offset="1" stop-color="black" stop-opacity="0.25"/></radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bg)"/>
  <path d="M${cx - w * 0.42} ${h} Q${cx - w * 0.4} ${h * 0.7} ${cx} ${h * 0.66} Q${cx + w * 0.4} ${h * 0.7} ${cx + w * 0.42} ${h} Z" fill="${hsl(hue + 180, 25, 18)}"/>
  <rect x="${cx - w * 0.07}" y="${h * 0.5}" width="${w * 0.14}" height="${h * 0.18}" fill="${skin}"/>
  <ellipse cx="${cx}" cy="${h * 0.4}" rx="${w * 0.2}" ry="${h * 0.17}" fill="${skin}"/>
  <ellipse cx="${cx}" cy="${h * 0.4}" rx="${w * 0.2}" ry="${h * 0.17}" fill="url(#face)"/>
  <path d="M${cx - w * 0.21} ${h * 0.38} Q${cx - w * 0.22} ${h * 0.2} ${cx} ${h * 0.21} Q${cx + w * 0.23} ${h * 0.2} ${cx + w * 0.21} ${h * 0.38} Q${cx + w * 0.1} ${h * 0.27} ${cx - w * 0.21} ${h * 0.38} Z" fill="${hair}"/>
</svg>`;
}

/** A title's logo: its name as a wordmark, white with a soft light, on transparency. */
export function logoPicture(name: string, seed: string): string {
  const rnd = random(seed);
  const label = name.replace(/[<>&"]/g, '').toUpperCase();
  const serif = rnd() < 0.5;
  const size = 120;
  const width = Math.round(label.length * size * (serif ? 0.72 : 0.66) + 80);
  const height = size + 52;
  const hue = Math.floor(rnd() * 360);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="${hsl(hue, 30, 82)}"/></linearGradient></defs>
  <text x="50%" y="${size}" fill="url(#g)" font-family="${serif ? 'DejaVu Serif, Georgia, serif' : 'DejaVu Sans, Helvetica, Arial, sans-serif'}" font-size="${size}"
    font-weight="700" letter-spacing="${serif ? 14 : 6}" text-anchor="middle">${label}</text>
  <rect x="${width * 0.3}" y="${size + 30}" width="${width * 0.4}" height="5" rx="2" fill="${hsl(hue, 70, 60)}"/>
</svg>`;
}
