// Flash Attack — level dressing for the pixel art. Purely visual: nothing here changes where anyone can walk,
// see or shoot. It works out what each block of wall "is" from the map's shape, which floor is paved, and draws the
// small details on top:
//   wild      walls that run unbroken to the map edge: the ground outside the arena (rock, deep snow, jungle, sea,
//             slag) with scenery on it (cacti, pines, trees, boats...)
//   roof      thick blocks inside the arena, cut into separate buildings, each with its own roof, a parapet,
//             rooftop clutter, and windows / doors / pipes on the face you see
//   wall      one-tile-thick walls and the thin bits left over: the map's own wall texture with a capstone
//   pillar    small blocks (up to 4 tiles)
// Paved floor: corridors (narrow runs of floor), the sites and the spawns get the map's paving, blended into the
// ground with the wang tiles.
import { PX } from './px.js';

export const K_NONE = 0, K_WILD = 1, K_ROOF = 2, K_WALL = 3, K_PILLAR = 4;
const MAX_B = 8;  // longest building side, in tiles (longer blocks are split into a row of buildings)

// per map: what the windows / doors look like and which extra touches it gets
export const STYLE = {
  dustbowl: { glass: '#2a1a14', glassHi: '#5b3a28', frame: '#e8c48c', door: '#6b3f22', awning: ['#d9483b', '#f3e4c4'], sign: '#2f8fb0', wildFace: true },
  frostbite: { glass: '#ffd98a', glassHi: '#fff4cf', frame: '#dfe9f5', door: '#5a3a2a', snow: true, lit: true, wildFace: true },
  ruins: { glass: '#14200f', glassHi: '#2c3d22', frame: '#a99d7d', door: '#1a1410', arch: true, vines: true, wildFace: true },
  docks: { glass: '#ffcf6b', glassHi: '#fff0c0', frame: '#3b4666', door: '#2a3048', lit: true, pipes: true, lamp: true, wildFace: false },
  foundry: { glass: '#ff9a3c', glassHi: '#ffd08a', frame: '#4a4752', door: '#2d2b33', lit: true, pipes: true, hazard: true, wildFace: true },
};

function rng(s) { return () => (s = (s * 16807 + 11) % 2147483647) / 2147483647; }
const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;

// ---------- what is what ----------
export function analyze(tileAt, MW, MH, isSite) {
  const N = MW * MH, at = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH ? '#' : tileAt(x, y), isW = (x, y) => at(x, y) === '#';
  const kind = new Uint8Array(N), rect = new Int16Array(N).fill(-1), rects = [];
  // 1. wild: from this wall tile, a straight line of wall reaches the map edge
  const ray = (x, y, dx, dy) => { for (;;) { x += dx; y += dy; if (x < 0 || y < 0 || x >= MW || y >= MH) return true; if (!isW(x, y)) return false; } };
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++)
    if (isW(x, y) && (ray(x, y, 1, 0) || ray(x, y, -1, 0) || ray(x, y, 0, 1) || ray(x, y, 0, -1))) kind[y * MW + x] = K_WILD;
  const inner = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && isW(x, y) && kind[y * MW + x] !== K_WILD;
  // 2. the rest, by connected block: small ones are pillars; tiles inside a 2x2 of wall can be roof, the rest is wall
  const seen = new Uint8Array(N), cand = new Uint8Array(N);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!inner(x, y) || seen[y * MW + x]) continue;
    const q = [[x, y]], tiles = []; seen[y * MW + x] = 1;
    while (q.length) { const [a, b] = q.pop(); tiles.push([a, b]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = a + dx, ny = b + dy; if (inner(nx, ny) && !seen[ny * MW + nx]) { seen[ny * MW + nx] = 1; q.push([nx, ny]); } } }
    for (const [a, b] of tiles) {
      const thick = tiles.length > 4 && [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([dx, dy]) => inner(a + dx, b + dy) && inner(a + dx + 1, b + dy) && inner(a + dx, b + dy + 1) && inner(a + dx + 1, b + dy + 1));
      kind[b * MW + a] = tiles.length <= 4 ? K_PILLAR : K_WALL; if (thick) cand[b * MW + a] = 1;
    }
  }
  // 3. cut the roof tiles into rectangles: one building each (greedy, longest runs split evenly)
  const free = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && cand[y * MW + x] && rect[y * MW + x] < 0;
  const split = n => n > MAX_B + 1 ? Math.ceil(n / Math.ceil(n / MAX_B)) : n;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!free(x, y)) continue;
    let w = 0; while (free(x + w, y)) w++; w = split(w);
    let h = 1; while ([...Array(w).keys()].every(i => free(x + i, y + h))) h++; h = split(h);
    if (w < 2 || h < 2) { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) cand[(y + j) * MW + x + i] = 0; continue; } // too thin: stays wall
    const id = rects.length, hs = hash(x, y);
    rects.push({ id, x0: x, y0: y, x1: x + w - 1, y1: y + h - 1, roof: hs % 3 === 0 ? 1 : 0, seed: hs % 2147483646 + 1 });
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { rect[(y + j) * MW + x + i] = id; kind[(y + j) * MW + x + i] = K_ROOF; }
  }
  // neighbouring buildings never share a roof
  for (const r of rects) {
    const touching = new Set();
    for (let y = r.y0 - 1; y <= r.y1 + 1; y++) for (let x = r.x0 - 1; x <= r.x1 + 1; x++) { const o = x >= 0 && y >= 0 && x < MW && y < MH ? rect[y * MW + x] : -1; if (o >= 0 && o !== r.id && o < r.id) touching.add(rects[o].roof); }
    if (touching.has(r.roof) && touching.size < 2) r.roof = 1 - r.roof;
  }
  // 4. paved floor: narrow runs of open floor (streets, corridors, doorways), the sites and the spawns
  const open = (x, y) => !isW(x, y), run = (x, y, dx, dy) => { let n = 0; while (open(x, y)) { n++; x += dx; y += dy; } return n; };
  const paved = new Uint8Array(N);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = at(x, y); if (!open(x, y) || t === 'w') continue;
    const h = run(x, y, 1, 0) + run(x, y, -1, 0) - 1, v = run(x, y, 0, 1) + run(x, y, 0, -1) - 1;
    if (Math.min(h, v) <= 3 || t === 'T' || t === 'D' || isSite(x, y)) paved[y * MW + x] = 1;
  }
  // drop specks: paved patches under 5 tiles
  const pseen = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!paved[i] || pseen[i]) continue;
    const q = [i], all = []; pseen[i] = 1;
    while (q.length) { const j = q.pop(); all.push(j); const x = j % MW, y = (j / MW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy, k = ny * MW + nx; if (nx >= 0 && ny >= 0 && nx < MW && ny < MH && paved[k] && !pseen[k]) { pseen[k] = 1; q.push(k); } } }
    if (all.length < 5) for (const j of all) paved[j] = 0;
  }
  const K = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH ? K_WILD : kind[y * MW + x];
  return { kind, rect, rects, paved, K, R: (x, y) => x < 0 || y < 0 || x >= MW || y >= MH ? -1 : rect[y * MW + x], pv: (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && !!paved[y * MW + x] };
}

// the plain (all-upper) tile of a tileset in the pack, for big flat areas
export function tileTex(name) {
  const t = PX.pack && PX.pack.tiles[name]; if (!t || !t.idx[15]) return null;
  return { img: PX.img[t.file], x: t.idx[15][0], y: t.idx[15][1], s: t.size };
}
// a decoration sprite for this map: { img, x, y, w, h } or null
export function deco(mapId, name) {
  const d = PX.pack && PX.pack.deco && PX.pack.deco[mapId], r = d && d[name]; if (!r || !PX.img['deco.png']) return null;
  return { img: PX.img['deco.png'], x: r[0], y: r[1], w: r[2], h: r[3] };
}
export function decoNames(mapId, where) {
  const d = PX.pack && PX.pack.deco && PX.pack.deco[mapId]; if (!d) return [];
  return Object.keys(d).filter(k => d[k][4] === where);
}

// ---------- drawing (onto the raised-walls canvas; the caller has translated it by the wall lift) ----------
const P = 2; // one art pixel of the 32px tiles drawn at 64px
const px = (k, x, y, w, h, col) => { k.fillStyle = col; k.fillRect(Math.round(x / P) * P, Math.round(y / P) * P, w * P, h * P); };

// a parapet along the open sides of one building tile's roof: a lit rim on top/left, a shadow on bottom/right,
// and the roof itself sunk a little inside it
export function parapet(k, sides, x, y, w, h, roofed) {
  const B = 6;
  k.fillStyle = 'rgba(20,10,35,.28)';                       // the roof sits lower than its rim: inner shadow
  if (sides.n) k.fillRect(x, y + B, w, 6); if (sides.w) k.fillRect(x + B, y, 6, h);
  k.fillStyle = roofed; // the rim, in the building's wall colour
  if (sides.n) k.fillRect(x, y, w, B); if (sides.s) k.fillRect(x, y + h - B, w, B); if (sides.w) k.fillRect(x, y, B, h); if (sides.e) k.fillRect(x + w - B, y, B, h);
  k.fillStyle = 'rgba(255,255,255,.28)';
  if (sides.n) k.fillRect(x, y, w, 2); if (sides.w) k.fillRect(x, y, 2, h); if (sides.s) k.fillRect(x, y + h - B, w, 2); if (sides.e) k.fillRect(x + w - B, y, 2, h);
  k.fillStyle = 'rgba(20,10,35,.35)';
  if (sides.s) k.fillRect(x, y + h - 2, w, 2); if (sides.e) k.fillRect(x + w - 2, y, 2, h);
}

// the average colour of a texture tile (for parapets and the minimap)
const avgCache = new Map();
export function texColor(t, dark = 1) {
  if (!t) return '#555';
  const key = t.img.src + t.x + ',' + t.y + ':' + dark; if (avgCache.has(key)) return avgCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 8; const k = c.getContext('2d'); k.imageSmoothingEnabled = true;
  k.drawImage(t.img, t.x, t.y, t.s, t.s, 0, 0, 8, 8); const d = k.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  const col = n ? `rgb(${Math.round(r / n * dark)},${Math.round(g / n * dark)},${Math.round(b / n * dark)})` : '#555';
  avgCache.set(key, col); return col;
}

// how one building's front is laid out, so its windows line up: every tile or every other one, the same kind of
// window across the building, an awning or not, at most one sign
export function facePlan(rc, r) {
  const n = rc.x1 - rc.x0 + 1;
  return { step: n >= 4 && r() < .55 ? 2 : 1, off: r() < .5 ? 0 : 1, awn: r() < .5, shut: r() < .5, sign: n >= 3 && r() < .45 ? rc.x0 + 1 + ((r() * (n - 2)) | 0) : -1, wide: r() < .35 };
}
// windows, doors, signs, pipes... on one tile of a building's front face. The face runs from y0 to y1 (the ground).
export function faceDetail(k, st, x, y0, y1, tx, plan, r, door) {
  const F = y1 - y0, cx = x + 32;
  if (door) {
    // a door at the bottom of the face, with a step, a frame and (on night maps) a lamp over it
    const dw = 44, dh = 84, dx = cx - dw / 2, dy = y1 - dh - 4;
    px(k, dx - 4, dy - 4, (dw + 8) / P, (dh + 4) / P, st.frame); px(k, dx, dy, dw / P, dh / P, st.door);
    px(k, dx, dy, dw / P, 2, 'rgba(0,0,0,.35)'); px(k, dx + dw - 8, dy + dh / 2, 2, 2, '#e8c06a');
    for (let j = 1; j < 5; j++) px(k, dx + 2, dy + j * 17, (dw - 4) / P, 1, 'rgba(0,0,0,.25)');
    px(k, dx - 6, y1 - 4, (dw + 12) / P, 2, 'rgba(255,255,255,.25)');
    if (st.lamp) { px(k, dx + dw + 4, dy + 4, 3, 4, '#2a2a33'); px(k, dx + dw + 5, dy + 12, 2, 2, '#ffe9a8'); }
    if (st.awning) awning(k, st, dx - 8, dy - 10, dw + 16);
    return;
  }
  if (tx === plan.sign && st.sign) {
    const sw = 52, sx = cx - sw / 2, sy = y0 + 16; px(k, sx - 2, sy - 2, sw / P + 2, 11, 'rgba(0,0,0,.35)'); px(k, sx, sy, sw / P, 9, st.sign); px(k, sx, sy, sw / P, 1, 'rgba(255,255,255,.35)');
    for (let j = 0; j < 6; j++) px(k, sx + 5 + j * 8, sy + 6, 2, 3, '#f3e4c4');
    return;
  }
  if ((tx + plan.off) % plan.step === 0) {
    // a window, high on the face
    const ww = st.arch ? 30 : plan.wide ? 52 : 36, wh = st.arch ? 42 : 36, wx = cx - ww / 2, wy = y0 + 12;
    px(k, wx - 4, wy - 4, (ww + 8) / P, (wh + 8) / P, st.frame);
    const lit = st.lit && r() < .7;
    px(k, wx, wy, ww / P, wh / P, lit ? st.glass : (st.lit ? '#1c2030' : st.glass));
    if (st.arch) { px(k, wx, wy, 2, 2, st.frame); px(k, wx + ww - 4, wy, 2, 2, st.frame); px(k, wx + 4, wy + wh - 6, (ww - 8) / P, 3, 'rgba(0,0,0,.25)'); }
    else { px(k, cx - 1, wy, 1, wh / P, st.frame); px(k, wx, wy + wh / 2 - 1, ww / P, 1, st.frame); }
    px(k, wx + 2, wy + 2, 3, 2, lit ? st.glassHi : 'rgba(255,255,255,.18)');
    if (plan.shut && !st.lit && !st.arch) { px(k, wx - 10, wy - 2, 4, (wh + 4) / P, st.door); px(k, wx + ww + 2, wy - 2, 4, (wh + 4) / P, st.door); }
    px(k, wx - 4, wy + wh + 4, (ww + 8) / P, 2, 'rgba(0,0,0,.3)');                // sill shadow
    if (st.awning && plan.awn) awning(k, st, wx - 6, wy - 10, ww + 12);
    if (st.snow) px(k, wx - 4, wy - 6, (ww + 8) / P, 1, '#f4f9ff');
  } else if (st.pipes && r() < .5) {
    const pxx = x + 10 + ((r() * 40) | 0); px(k, pxx, y0, 3, F / P, '#5d6475'); px(k, pxx, y0, 1, F / P, '#9aa2b4');
    for (let yy = y0 + 14; yy < y1 - 8; yy += 26) px(k, pxx - 2, yy, 5, 2, '#3b404d');
  } else if (r() < .3) {
    // a vent / AC box on the wall
    const vx = cx - 16, vy = y0 + 20; px(k, vx, vy, 16, 13, '#8d93a0'); px(k, vx, vy, 16, 1, '#c4c9d4');
    for (let j = 0; j < 4; j++) px(k, vx + 4, vy + 5 + j * 5, 12, 1, '#4b505c');
  }
  // cracks and grime low on the wall
  if (r() < .35) { const gx = x + 6 + r() * 44, gy = y1 - 20 - r() * 20; for (let j = 0; j < 4; j++) px(k, gx + j * 2, gy + ((j * 7) % 3) * 2, 1, 1, 'rgba(0,0,0,.35)'); }
}
function awning(k, st, x, y, w) {
  const [a, b] = st.awning; for (let i = 0; i < w; i += 8) px(k, x + i, y, 4, 5, (i / 8) % 2 ? b : a);
  px(k, x, y + 10, w / P, 1, 'rgba(0,0,0,.3)');
}
// hanging vines from the top edge of a face (jungle), icicles (snow)
export function faceTop(k, st, x, y0, r) {
  if (st.vines) for (let i = 0; i < 3; i++) { if (r() < .45) continue; const vx = x + 6 + r() * 50, len = 6 + ((r() * 14) | 0);
    for (let j = 0; j < len; j++) px(k, vx + (j % 3 === 1 ? 2 : 0), y0 + j * 2, 1, 1, j % 4 ? '#3f7d2a' : '#5fae3a'); px(k, vx, y0 + len * 2, 2, 2, '#6cc24a'); }
  if (st.snow) { px(k, x, y0, 32, 2, '#f4f9ff'); for (let i = 0; i < 4; i++) if (r() < .6) { const ix = x + 4 + r() * 54, l = 2 + ((r() * 4) | 0); for (let j = 0; j < l; j++) px(k, ix, y0 + 4 + j * 2, 1, 1, j < 2 ? '#e6f2ff' : '#b8d8f5'); } }
}
// a cap on the top of a snowy roof edge or wall
export function snowCap(k, x, y, w) { k.fillStyle = '#f4f9ff'; k.fillRect(x, y, w, 6); k.fillStyle = '#c9dcf2'; k.fillRect(x, y + 6, w, 2); }
// hazard stripes along a thin foundry wall's face
export function hazard(k, x, y, w, h) {
  k.save(); k.beginPath(); k.rect(x, y, w, h); k.clip();
  for (let i = -h; i < w; i += 16) { k.fillStyle = '#f2c230'; k.beginPath(); k.moveTo(x + i, y + h); k.lineTo(x + i + 8, y + h); k.lineTo(x + i + 8 + h, y); k.lineTo(x + i + h, y); k.fill(); }
  k.restore(); k.fillStyle = 'rgba(0,0,0,.25)'; k.fillRect(x, y, w, 2);
}
// draw a deco sprite at 2x with its bottom-centre at (x, y), and a soft contact shadow under it
export function drawDeco(k, d, x, y, scale = 2) {
  const w = d.w * scale, h = d.h * scale;
  k.save(); k.fillStyle = 'rgba(20,10,35,.3)'; k.beginPath(); k.ellipse(x + 3, y - 3, w * .38, Math.max(4, h * .12), 0, 0, 7); k.fill();
  k.imageSmoothingEnabled = false; k.drawImage(d.img, d.x, d.y, d.w, d.h, Math.round(x - w / 2), Math.round(y - h), w, h); k.restore();
}
export { rng, hash };
