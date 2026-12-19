// Small HTML building blocks for the pixel-art management screens: kits instead of crests, pixel icons, badges and bars.
import { POS_GROUP, stars as starCount } from '../game/core';
import type { Club, Pos } from '../game/types';

export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ---------- pixel art ----------
/** Runs of equal colour in a pixel map become one <rect> each, which keeps the SVGs small. */
function pixelsToRects(rows: string[], palette: Record<string, string>): string {
  let out = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let n = 1;
      while (x + n < row.length && row[x + n] === ch) n++;
      const fill = palette[ch];
      if (fill) out += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${fill}"/>`;
      x += n;
    }
  });
  return out;
}

// The shirt: X = body, C = collar, S = cuff. 16 x 15 pixels.
const SHIRT = [
  '....XXXCCXXX....',
  '..XXXXXXXXXXXX..',
  '.XXXXXXXXXXXXXX.',
  'XXXXXXXXXXXXXXXX',
  'XXXXXXXXXXXXXXXX',
  'XXX.XXXXXXXX.XXX',
  'SSS.XXXXXXXX.SSS',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
  '....XXXXXXXX....',
];
/** Every empty pixel next to the shirt becomes the dark outline. */
const OUTLINE = (() => {
  const H = SHIRT.length + 2, Wd = SHIRT[0].length + 2;
  const filled = (x: number, y: number) => y >= 1 && y <= SHIRT.length && x >= 1 && x <= SHIRT[0].length && SHIRT[y - 1][x - 1] !== '.';
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let s = '';
    for (let x = 0; x < Wd; x++) s += !filled(x, y) && (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) ? 'o' : '.';
    rows.push(s);
  }
  return pixelsToRects(rows, { o: '#080b1f' });
})();
type Pattern = (x: number, y: number) => boolean;
const PATTERNS: Pattern[] = [
  () => false, // plain
  x => x >= 4 && x <= 11 && (x % 4 === 2 || x % 4 === 3), // stripes
  (x, y) => y >= 2 && y % 3 === 0, // hoops
  x => x >= 8, // halves
  (x, y) => x - y >= 1 && x - y <= 3, // sash
  x => x === 7 || x === 8, // centre stripe
  (_x, y) => y >= 3 && y <= 5, // chest band
  x => x <= 3 || x >= 12, // contrast sleeves
];
const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => c(v).toString(16).padStart(2, '0')).join('')}`;
};
function jerseyBody(c: Pick<Club, 'id' | 'colors'>): string {
  const [a, b0] = c.colors;
  const b = a.toLowerCase() === b0.toLowerCase() ? shade(a, 0.6) : b0;
  const pat = PATTERNS[c.id % PATTERNS.length];
  // a darker hem gives the shirt some shape; the map is padded by one pixel for the outline
  const rows = SHIRT.map((row, y) => `.${[...row].map((ch, x) => (ch === '.' ? '.' : ch === 'C' || ch === 'S' ? 'b' : pat(x, y) ? 'b' : y >= 12 ? 'd' : 'a')).join('')}.`);
  return pixelsToRects(['.'.repeat(18), ...rows], { a, b, d: shade(a, 0.82) });
}
const sprites = new Set<string>();
function spriteRoot(): SVGSVGElement | null {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById('pp-sprites') as SVGSVGElement | null;
  if (!el) {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.id = 'pp-sprites'; el.setAttribute('width', '0'); el.setAttribute('height', '0'); el.style.position = 'absolute';
    document.body.prepend(el);
  }
  return el;
}
/** A club's pixel kit. Each kit is drawn once into a hidden sprite sheet and reused with <use>. */
export function jersey(c: Pick<Club, 'id' | 'colors'>, size = 22): string {
  // keyed by look, not by club id, so kits stay right whichever save is loaded
  const key = `${c.colors[0]}${c.colors[1]}${c.id % PATTERNS.length}`.replace(/#/g, '');
  if (!sprites.has(key)) {
    const root = spriteRoot();
    if (root) {
      const sym = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
      sym.id = `kit${key}`; sym.setAttribute('viewBox', '0 0 18 17');
      sym.innerHTML = OUTLINE + jerseyBody(c);
      root.appendChild(sym); sprites.add(key);
    }
  }
  const h = Math.round(size * 17 / 18);
  return `<svg class="jersey" width="${size}" height="${h}" viewBox="0 0 18 17" aria-hidden="true"><use href="#kit${key}"/></svg>`;
}

// Pixel icons: each letter is a colour.
const ICON_PAL: Record<string, string> = { k: '#080b1f', y: '#ffd23f', o: '#e0a21a', w: '#fff6dc', g: '#3ddc84', r: '#ff5a5f', b: '#4fc3f7', s: '#9fb0e8', p: '#b48cff', n: '#8a5a2b' };
const ICONS: Record<string, string[]> = {
  trophy: ['.yyyyyy.', 'yyyyyyyy', 'y.yyyy.y', 'y.yyyy.y', '.yyyyyy.', '..oyyo..', '...yy...', '..oyyo..', '.yyyyyy.'],
  ball: ['..kkkk..', '.kwwwwk.', 'kwwkkwwk', 'kwkkkkwk', 'kwwkkwwk', 'kwwwwwwk', '.kwwwwk.', '..kkkk..'],
  up: ['...gg...', '..gggg..', '.gggggg.', 'gggggggg', '..gggg..', '..gggg..', '..gggg..'],
  down: ['..rrrr..', '..rrrr..', '..rrrr..', 'rrrrrrrr', '.rrrrrr.', '..rrrr..', '...rr...'],
  cross: ['..rrr..', '..rrr..', 'rrrrrrr', 'rrrrrrr', 'rrrrrrr', '..rrr..', '..rrr..'],
  red: ['rrrrr', 'rrrrr', 'rrrrr', 'rrrrr', 'rrrrr', 'rrrrr', 'rrrrr'],
  yellow: ['yyyyy', 'yyyyy', 'yyyyy', 'yyyyy', 'yyyyy', 'yyyyy', 'yyyyy'],
  eye: ['..wwww..', '.wwkkww.', 'wwkbbkww', 'wkbkkbkw', 'wwkbbkww', '.wwkkww.', '..wwww..'],
  star: ['...y...', '...y...', 'yyyyyyy', '.yyyyy.', '..yyy..', '.yy.yy.', 'yy...yy'],
  coin: ['.yyyy.', 'yyooyy', 'yoyyoy', 'yoyyoy', 'yyooyy', '.yyyy.'],
  medal: ['r....r', '.r..r.', '..rr..', '.yyyy.', 'yyooyy', 'yoyyoy', 'yyooyy', '.yyyy.'],
  globe: ['..bbbb..', '.bggbbb.', 'bgggbbgb', 'bbggbggb', 'bbbbbggb', 'bggbbbbb', '.bggbbb.', '..bbbb..'],
  boot: ['....kk..', '....kk..', '....kkk.', '...kkkkk', 'kkkkkkkk', 'wkwkwkw.'],
  grad: ['...kk...', '.kkkkkk.', 'kkkkkkkk', '.kkkkkk.', '.kkkkkky', '.ssssssy', '..ssss.y'],
  whistle: ['......s.', '.....s..', 'ssssss..', 'swwwsss.', 'swwws...', 'sssss...'],
};
export function icon(name: keyof typeof ICONS | string, size = 14): string {
  const m = ICONS[name]; if (!m) return '';
  const w = m[0].length, h = m.length;
  return `<svg class="icon" width="${Math.round(size * w / Math.max(w, h))}" height="${Math.round(size * h / Math.max(w, h))}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${pixelsToRects(m, ICON_PAL)}</svg>`;
}

// ---------- badges ----------
export const ovr = (v: number) => `<span class="ovr t${v >= 85 ? 3 : v >= 78 ? 2 : v >= 70 ? 1 : 0}">${v}</span>`;
export const posTag = (p: Pos) => `<span class="pos ${POS_GROUP[p]}">${p}</span>`;
export const flag = (nat: string) => `<span class="muted">${nat}</span>`;
export const stars = (rep: number) => { const n = starCount(rep); return `<span class="stars" title="Club reputation ${Math.round(rep)}">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`; };
export const textOn = (hexc: string) => { const n = parseInt(hexc.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#080b1f' : '#ffffff'; };
/** Segmented block bar, like a pixel health bar. */
export function seg(value: number, max = 100, blocks = 20, color?: string): string {
  const on = Math.round(Math.max(0, Math.min(1, value / max)) * blocks);
  return `<div class="seg">${Array.from({ length: blocks }, (_, i) => `<i class="${i < on ? 'on' : ''}"${i < on && color ? ` style="background:${color}"` : ''}></i>`).join('')}</div>`;
}
export const attrColor = (v: number) => (v >= 80 ? 'var(--yellow)' : v >= 65 ? 'var(--green)' : v >= 45 ? 'var(--blue)' : 'var(--red)');
export const resBadge = (gf: number, ga: number) => { const r = gf > ga ? 'W' : gf < ga ? 'L' : 'D'; return `<span class="res ${r}">${r}</span>`; };
