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

// Each map is a place. Thick blocks inside the arena become one of these features, picked per block with the map's
// weights (a block too big for a house becomes a hall); every feature has its top texture (a tileset in the pack),
// whether its face is the map's wall or its own texture, and the scenery sprites that go on it.
//   house      pitched roof with a ridge and eaves, a chimney, windows and a door
//   hall       big flat roof with a parapet, skylights / vents / tanks (warehouse, temple, factory)
//   grove      trees and bushes on a raised bed (hedge face)
//   rocks      a rock outcrop with boulders (cliff face)
//   containers stacked shipping containers (drawn, no texture)
// per map also: what windows / doors look like and extra touches
export const STYLE = {
  dustbowl: { scene: 'desert village', maxB: 5, weights: { house: 6, grove: 2, rocks: 2 },
    tex: { house: [], hall: ['dustbowl_roof'], grove: 'ruins_wild', rocks: 'dustbowl_wild' },
    props: { house: [], hall: ['water_tank', 'chimney'], grove: ['palm_tree', 'acacia', 'palm_small', 'olive_tree', 'dry_bush', 'palm_tree'], rocks: ['boulder', 'sandstone', 'dry_bush', 'cactus', 'agave'], wild: ['boulder', 'sandstone', 'dry_bush', 'palm_small', 'cactus', 'acacia'] }, scatter: ['dry_grass', 'agave', 'dry_bush', 'dry_grass'],
    glass: '#2a1a14', glassHi: '#5b3a28', frame: '#e8c48c', door: '#6b3f22', awning: ['#d9483b', '#f3e4c4'], sign: '#2f8fb0', wildFace: true, fence: 'adobe' },
  frostbite: { scene: 'alpine village', maxB: 5, weights: { house: 6, grove: 3, rocks: 1 },
    tex: { house: [], hall: ['frostbite_roof'], grove: 'frostbite_wild', rocks: 'frostbite_wild' },
    props: { house: [], hall: ['chimney'], grove: ['pine', 'spruce', 'pine_small', 'birch', 'pine', 'snow_bush'], rocks: ['snow_boulder', 'rock_pile', 'pine_small', 'stump'], wild: ['pine', 'spruce', 'pine_small', 'snow_boulder', 'rock_pile', 'birch'] }, scatter: ['snow_bush', 'stump', 'snow_bush'],
    glass: '#ffd98a', glassHi: '#fff4cf', frame: '#dfe9f5', door: '#5a3a2a', snow: true, lit: true, wildFace: true, fence: 'wood' },
  ruins: { scene: 'jungle temple', maxB: 6, weights: { hall: 3, house: 3, grove: 4 },
    tex: { house: [], hall: ['ruins_roof'], grove: 'ruins_wild', rocks: 'ruins_wild' },
    props: { house: [], hall: ['fern'], grove: ['jungle_tree', 'broadleaf', 'palm', 'fern', 'bamboo'], rocks: ['mossy_boulder', 'rubble', 'broken_pillar', 'fern'], wild: ['jungle_tree', 'broadleaf', 'palm', 'fern', 'mossy_boulder', 'rubble'] }, scatter: ['fern', 'bamboo', 'fern'],
    glass: '#14200f', glassHi: '#2c3d22', frame: '#a99d7d', door: '#1a1410', arch: true, vines: true, wildFace: true, fence: 'stone' },
  docks: { scene: 'harbour industrial estate', maxB: 7, weights: { hall: 4, containers: 4, house: 1 },
    tex: { house: [], hall: ['docks_roof', 'docks_roof2'], grove: 'docks_roof2', rocks: 'docks_roof2' },
    props: { house: [], hall: ['skylight', 'roof_vent', 'water_tank', 'skylight'], containers: [], wild: [] },
    glass: '#ffcf6b', glassHi: '#fff0c0', frame: '#3b4666', door: '#2a3048', lit: true, pipes: true, lamp: true, wildFace: false, quay: true },
  foundry: { scene: 'volcano forge', maxB: 6, weights: { hall: 4, rocks: 5 },
    tex: { house: [], hall: ['foundry_roof', 'foundry_roof2'], grove: 'foundry_wild', rocks: 'foundry_wild' },
    props: { house: [], hall: ['smokestack'], rocks: ['basalt', 'slag_heap', 'lava_spire', 'dead_tree', 'basalt', 'steam_vent', 'charred_stump'], wild: ['basalt', 'lava_spire', 'dead_tree', 'slag_heap', 'lava_spire', 'steam_vent'] }, 
    glass: '#ff9a3c', glassHi: '#ffd08a', frame: '#4a4752', door: '#2d2b33', lit: true, pipes: true, hazard: true, wildFace: true, lavaCracks: true },
};
const pickW = (w, r) => { const e = Object.entries(w), tot = e.reduce((a, [, v]) => a + v, 0); let x = r() * tot; for (const [k, v] of e) { if ((x -= v) < 0) return k; } return e[0][0]; };

function rng(s) { return () => (s = (s * 16807 + 11) % 2147483647) / 2147483647; }
const hash = (x, y) => ((x * 73856093) ^ (y * 19349663)) >>> 0;

// ---------- what is what ----------
export function analyze(tileAt, MW, MH, isSite, mapId) {
  const ST = STYLE[mapId] || STYLE.dustbowl, MAX_B = ST.maxB || 6;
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
    const fr = rng(hs % 2147483646 + 1); let feat = pickW(ST.weights, fr);
    // a house is at most three tiles deep (a bigger roof is out of scale); bigger blocks become halls or greenery
    if (feat === 'house' && (h > 3 || w > 6)) feat = ST.weights.hall && (h > 3 ? fr() < .5 : true) ? 'hall' : ST.weights.grove ? 'grove' : ST.weights.rocks ? 'rocks' : 'hall';
    rects.push({ id, x0: x, y0: y, x1: x + w - 1, y1: y + h - 1, roof: hs % 3 === 0 ? 1 : 0, seed: hs % 2147483646 + 1, feat });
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
  // ground-level scenery: the wild ground, groves and outcrops aren't raised blocks, just ground with trees and rocks
  // standing on it (still solid: an invisible fence)
  const nat = (x, y) => { const k = K(x, y); if (k === K_WILD) return true; if (k !== K_ROOF) return false; const f = rects[rect[y * MW + x]].feat; return f === 'grove' || f === 'rocks'; };
  return { nat, kind, rect, rects, paved, K, R: (x, y) => x < 0 || y < 0 || x >= MW || y >= MH ? -1 : rect[y * MW + x], pv: (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && !!paved[y * MW + x] };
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
// cover the world rect x, y, w, h with a deco texture at 2x, repeating it from (x, y) and cutting it off at the edges
function tileDeco(k, d, x, y, w, h) {
  const tw = d.w * P, th = d.h * P;
  for (let yy = 0; yy < h; yy += th) for (let xx = 0; xx < w; xx += tw) {
    const cw = Math.min(tw, w - xx), ch = Math.min(th, h - yy);
    k.drawImage(d.img, d.x, d.y, cw / P, ch / P, x + xx, y + yy, cw, ch);
  }
}

// a parapet along the open sides of one building tile's roof: a lit rim on top/left, a shadow on bottom/right,
// and the roof itself sunk a little inside it
export function parapet(k, sides, x, y, w, h, roofed, cap) {
  const B = 6;
  k.fillStyle = 'rgba(20,10,35,.28)';                       // the roof sits lower than its rim: inner shadow
  if (sides.n) k.fillRect(x, y + B, w, 6); if (sides.w) k.fillRect(x + B, y, 6, h);
  // the rim: the map's PixelLab wall-cap stone, or the building's wall colour
  const rim = cap ? (rx, ry, rw, rh) => tileDeco(k, cap, rx, ry, rw, rh) : (rx, ry, rw, rh) => { k.fillStyle = roofed; k.fillRect(rx, ry, rw, rh); };
  if (sides.n) rim(x, y, w, B); if (sides.s) rim(x, y + h - B, w, B); if (sides.w) rim(x, y, B, h); if (sides.e) rim(x + w - B, y, B, h);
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
// the map a style belongs to (its PixelLab door / window sprites are in that map's deco)
const styleMap = st => Object.keys(STYLE).find(m => STYLE[m] === st);
// a deco sprite at 2x (one art pixel = P), its top-left at x, y
const spr = (k, d, x, y) => k.drawImage(d.img, d.x, d.y, d.w, d.h, Math.round(x / P) * P, Math.round(y / P) * P, d.w * P, d.h * P);
export function faceDetail(k, st, x, y0, y1, tx, plan, r, door) {
  const F = y1 - y0, cx = x + 32, map = styleMap(st);
  const dDoor = deco(map, 'door'), dWin = deco(map, 'window');
  if (door && dDoor) {
    // a PixelLab door standing on the ground line, with a step in front of it
    spr(k, dDoor, cx - dDoor.w * P / 2, y1 - 2 - dDoor.h * P);
    px(k, cx - dDoor.w * P / 2 - 4, y1 - 4, (dDoor.w * P + 8) / P, 2, 'rgba(255,255,255,.2)');
    if (st.awning) awning(k, st, cx - dDoor.w * P / 2 - 6, y1 - 12 - dDoor.h * P, dDoor.w * P + 12);
    return;
  }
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
  const dSign = tx === plan.sign && deco(map, 'sign');
  if (dSign) {
    // the map's PixelLab sign (a jug, a beer mug, an anchor, a hazard plate, a carved tablet), high on the face
    const sx = cx - dSign.w * P / 2, sy = y0 + 10;
    px(k, sx + 2, sy + dSign.h * P, (dSign.w * P - 4) / P, 1, 'rgba(0,0,0,.3)');
    spr(k, dSign, sx, sy);
    return;
  }
  if (tx === plan.sign && st.sign) {
    const sw = 52, sx = cx - sw / 2, sy = y0 + 16; px(k, sx - 2, sy - 2, sw / P + 2, 11, 'rgba(0,0,0,.35)'); px(k, sx, sy, sw / P, 9, st.sign); px(k, sx, sy, sw / P, 1, 'rgba(255,255,255,.35)');
    for (let j = 0; j < 6; j++) px(k, sx + 5 + j * 8, sy + 6, 2, 3, '#f3e4c4');
    return;
  }
  if ((tx + plan.off) % plan.step === 0 && dWin) {
    // a PixelLab window high on the face; on lit maps some are dark (nobody home)
    const lit = st.lit && r() < .7, d = !st.lit || lit ? dWin : deco(map, 'window_dark') || dWin, ww = d.w * P, wh = d.h * P, wx = cx - ww / 2, wy = y0 + 10;
    if (plan.shut && !st.lit && !st.arch) { px(k, wx - 10, wy, 4, wh / P, st.door); px(k, wx + ww + 2, wy, 4, wh / P, st.door); }
    spr(k, d, wx, wy);
    px(k, wx, wy + wh + 2, ww / P, 1, 'rgba(0,0,0,.3)');                // sill shadow
    if (st.awning && plan.awn) awning(k, st, wx - 6, wy - 10, ww + 12);
  } else if ((tx + plan.off) % plan.step === 0) {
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
  } else if (st.pipes && r() < .5 && deco('all', 'pipe')) {
    // a PixelLab wall pipe with its brackets, run from the top of the face to the ground
    const d = deco('all', 'pipe'), pxx = Math.round((x + 4 + r() * 24) / P) * P; tileDeco(k, d, pxx, y0, d.w * P, F);
  } else if (st.pipes && r() < .5) {
    const pxx = x + 10 + ((r() * 40) | 0); px(k, pxx, y0, 3, F / P, '#5d6475'); px(k, pxx, y0, 1, F / P, '#9aa2b4');
    for (let yy = y0 + 14; yy < y1 - 8; yy += 26) px(k, pxx - 2, yy, 5, 2, '#3b404d');
  } else if (r() < .3) {
    // a PixelLab AC unit or louvre vent on the wall (not on the temple ruins), with a drip stain under the AC
    const ac = r() < .6, d = !st.arch && deco('all', ac ? 'ac_unit' : 'wall_vent');
    if (d) {
      const vx = cx - d.w * P / 2 + (ac ? ((r() * 9) | 0) - 4 : 0), vy = y0 + (ac ? 22 : 16);
      if (ac) px(k, vx + d.w * P / 2, vy + d.h * P, 1, 6, 'rgba(0,0,0,.18)');
      spr(k, d, vx, vy);
    } else if (!st.arch) {
    const vx = cx - 16, vy = y0 + 20; px(k, vx, vy, 16, 13, '#8d93a0'); px(k, vx, vy, 16, 1, '#c4c9d4');
    for (let j = 0; j < 4; j++) px(k, vx + 4, vy + 5 + j * 5, 12, 1, '#4b505c');
    }
  }
  // cracks and grime low on the wall
  if (r() < .35) { const gx = x + 6 + r() * 44, gy = y1 - 20 - r() * 20; for (let j = 0; j < 4; j++) px(k, gx + j * 2, gy + ((j * 7) % 3) * 2, 1, 1, 'rgba(0,0,0,.35)'); }
}
function awning(k, st, x, y, w) {
  const d = deco(styleMap(st), 'awning');
  if (d) {
    // the PixelLab canopy: its two end columns either side, the striped middle repeated to the width wanted
    const n = Math.max(4, Math.round(w / P)), mid = d.w - 4, X = Math.round(x / P) * P, Y = Math.round(y / P) * P;
    k.drawImage(d.img, d.x, d.y, 2, d.h, X, Y, 2 * P, d.h * P);
    for (let i = 2; i < n - 2; i += mid) { const c = Math.min(mid, n - 2 - i); k.drawImage(d.img, d.x + 2, d.y, c, d.h, X + i * P, Y, c * P, d.h * P); }
    k.drawImage(d.img, d.x + d.w - 2, d.y, 2, d.h, X + (n - 2) * P, Y, 2 * P, d.h * P);
    return;
  }
  const [a, b] = st.awning; for (let i = 0; i < w; i += 8) px(k, x + i, y, 4, 5, (i / 8) % 2 ? b : a);
  px(k, x, y + 10, w / P, 1, 'rgba(0,0,0,.3)');
}
// hanging vines from the top edge of a face (jungle), icicles (snow)
export function faceTop(k, st, x, y0, r) {
  const map = styleMap(st), dv = st.vines && deco(map, 'vines'), di = st.snow && deco(map, 'icicles');
  if (dv) { if (r() < .6) { const fl = r() < .5, vx = x + ((r() * (64 - dv.w * P)) | 0); k.save(); k.translate(vx + (fl ? dv.w * P : 0), y0); k.scale(fl ? -1 : 1, 1); k.drawImage(dv.img, dv.x, dv.y, dv.w, dv.h, 0, 0, dv.w * P, dv.h * P); k.restore(); } }
  else if (st.vines) for (let i = 0; i < 3; i++) { if (r() < .45) continue; const vx = x + 6 + r() * 50, len = 6 + ((r() * 14) | 0);
    for (let j = 0; j < len; j++) px(k, vx + (j % 3 === 1 ? 2 : 0), y0 + j * 2, 1, 1, j % 4 ? '#3f7d2a' : '#5fae3a'); px(k, vx, y0 + len * 2, 2, 2, '#6cc24a'); }
  if (di) tileDeco(k, di, x, y0, 64, di.h * P); // a lip of snow with icicles along the whole top edge
  else if (st.snow) { px(k, x, y0, 32, 2, '#f4f9ff'); for (let i = 0; i < 4; i++) if (r() < .6) { const ix = x + 4 + r() * 54, l = 2 + ((r() * 4) | 0); for (let j = 0; j < l; j++) px(k, ix, y0 + 4 + j * 2, 1, 1, j < 2 ? '#e6f2ff' : '#b8d8f5'); } }
}
// a cap on the top of a snowy roof edge or wall
export function snowCap(k, x, y, w, d) { if (d) { tileDeco(k, d, x, y, w, d.h * P); return; } k.fillStyle = '#f4f9ff'; k.fillRect(x, y, w, 6); k.fillStyle = '#c9dcf2'; k.fillRect(x, y + 6, w, 2); }
// hazard stripes along a thin foundry wall's face
export function hazard(k, x, y, w, h, d) {
  if (d) { tileDeco(k, d, x, y, w, Math.min(h, d.h * P)); k.fillStyle = 'rgba(0,0,0,.25)'; k.fillRect(x, y, w, 2); return; }
  k.save(); k.beginPath(); k.rect(x, y, w, h); k.clip();
  for (let i = -h; i < w; i += 16) { k.fillStyle = '#f2c230'; k.beginPath(); k.moveTo(x + i, y + h); k.lineTo(x + i + 8, y + h); k.lineTo(x + i + 8 + h, y); k.lineTo(x + i + h, y); k.fill(); }
  k.restore(); k.fillStyle = 'rgba(0,0,0,.25)'; k.fillRect(x, y, w, 2);
}
// draw a deco sprite at 2x with its bottom-centre at (x, y), and a soft contact shadow under it
// tint: 0 as drawn, 1 sunlit / warm, 2 shaded / cool, 3 drier / faded (cached per sprite), flip mirrors it
const TINTS = [null, ['#ffd27a', .16, 'soft-light'], ['#203a6a', .22, 'source-atop'], ['#c8b48a', .2, 'color']], tinted = new Map();
function tintOf(d, t) {
  if (!t || typeof document === 'undefined') return null;
  const key = d.x + ',' + d.y + ',' + t; let c = tinted.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = d.w; c.height = d.h; const k = c.getContext('2d');
  k.drawImage(d.img, d.x, d.y, d.w, d.h, 0, 0, d.w, d.h);
  const [col, a, op] = TINTS[t]; k.globalCompositeOperation = op; k.globalAlpha = a; k.fillStyle = col; k.fillRect(0, 0, d.w, d.h);
  k.globalCompositeOperation = 'destination-in'; k.globalAlpha = 1; k.drawImage(d.img, d.x, d.y, d.w, d.h, 0, 0, d.w, d.h);
  tinted.set(key, c); return c;
}
export function drawDeco(k, d, x, y, scale = 2, flip = false, tint = 0, shadow = true) {
  const w = Math.round(d.w * scale), h = Math.round(d.h * scale), t = tintOf(d, tint);
  k.save();
  if (shadow) { k.fillStyle = 'rgba(20,10,35,.3)'; k.beginPath(); k.ellipse(x + 3, y - 3, w * .38, Math.max(4, h * .12), 0, 0, 7); k.fill(); }
  k.imageSmoothingEnabled = false; k.translate(Math.round(x), Math.round(y - h)); if (flip) k.scale(-1, 1);
  if (t) k.drawImage(t, 0, 0, d.w, d.h, Math.round(-w / 2), 0, w, h); else k.drawImage(d.img, d.x, d.y, d.w, d.h, Math.round(-w / 2), 0, w, h);
  k.restore();
}
export { rng, hash };

// ---------- features ----------
// Stacked shipping containers: each container block is laid out along its long side in boxes of 2-3 tiles, one
// colour each. Returns a map tile -> { col, start, end, along } for the drawing.
const BOX = ['#b8402f', '#2f6db3', '#3f8a4a', '#c9862c', '#6d7280', '#8a3b6b', '#2f8f8a'];
export function containerLayout(L) {
  const out = new Map();
  for (const rc of L.rects) {
    if (rc.feat !== 'containers') continue;
    const r = rng(rc.seed + 3), horiz = rc.x1 - rc.x0 >= rc.y1 - rc.y0;
    const lines = horiz ? [rc.y0, rc.y1] : [rc.x0, rc.x1], span = horiz ? [rc.x0, rc.x1] : [rc.y0, rc.y1];
    for (let l = lines[0]; l <= lines[1]; l++) {
      for (let a = span[0]; a <= span[1];) {
        const len = Math.min(span[1] - a + 1, r() < .5 ? 2 : 3), col = BOX[(r() * BOX.length) | 0];
        for (let i = 0; i < len; i++) out.set(horiz ? (a + i) + ',' + l : l + ',' + (a + i), { col, start: i === 0, end: i === len - 1, horiz });
        a += len;
      }
    }
  }
  return out;
}
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = v => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`; };
// the PixelLab container art (docks deco: container_roof / _side / _door), painted light grey: tinted to each box's
// colour (greys take the colour, rust and outlines keep theirs) and, for boxes running north-south, turned
const ctCache = new Map();
function ctTex(name, col, rot = false) {
  const key = name + col + rot; if (ctCache.has(key)) return ctCache.get(key);
  const d = deco('docks', name); let cv = null;
  if (d) {
    cv = document.createElement('canvas'); cv.width = rot ? d.h : d.w; cv.height = rot ? d.w : d.h; const k = cv.getContext('2d');
    if (rot) { k.translate(d.h, 0); k.rotate(Math.PI / 2); }
    k.drawImage(d.img, d.x, d.y, d.w, d.h, 0, 0, d.w, d.h); k.setTransform(1, 0, 0, 1, 0, 0);
    const id = k.getImageData(0, 0, cv.width, cv.height), a = id.data, n = parseInt(col.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
    for (let i = 0; i < a.length; i += 4) {
      if (!a[i + 3]) continue;
      const mx = Math.max(a[i], a[i + 1], a[i + 2]), mn = Math.min(a[i], a[i + 1], a[i + 2]); if (mx - mn > 40 || mx < 60) continue;
      const l = Math.min(1.35, (a[i] + a[i + 1] + a[i + 2]) / 3 / 190);
      for (let j = 0; j < 3; j++) a[i + j] = Math.min(255, c[j] * l);
    }
    k.putImageData(id, 0, 0);
  }
  ctCache.set(key, cv); return cv;
}
// one tile of a box's art: the two halves of the tile take the matching bits of a 3-tile-long texture (an end bit at
// the box's ends, a middle bit between), stretched across the box's depth
function ctHalves(k, img, b, x0, x1, y0, y1, mid) {
  const along = b.horiz ? img.width : img.height, s = along / 6;
  const parts = [[b.start ? 0 : 2, b.horiz ? x0 : y0, mid], [b.end ? 5 : 3, mid, b.horiz ? x1 : y1]];
  for (const [i, d0, d1] of parts) {
    if (d1 <= d0) continue;
    if (b.horiz) k.drawImage(img, i * s, 0, s, img.height, d0, y0, d1 - d0, y1 - y0);
    else k.drawImage(img, 0, i * s, img.width, s, x0, d0, x1 - x0, d1 - d0);
  }
}
export function containerTile(k, boxes, x, y, px, T0, TH, faceTop, B) {
  const b = boxes.get(x + ',' + y); if (!b) return;
  const T = 64, gapA = b.start ? 3 : 0, gapB = b.end ? 3 : 0, roof = ctTex('container_roof', b.col, !b.horiz);
  k.fillStyle = '#15131c'; k.fillRect(px, T0, T, TH);
  const x0 = b.horiz ? px + gapA : px + 3, x1 = b.horiz ? px + T - gapB : px + T - 3, y0 = b.horiz ? T0 + 3 : T0 + gapA, y1 = b.horiz ? T0 + TH - 3 : T0 + TH - gapB;
  if (roof) ctHalves(k, roof, b, x0, x1, y0, y1, b.horiz ? px + T / 2 : T0 + TH / 2);
  else { k.fillStyle = b.col; k.fillRect(x0, y0, x1 - x0, y1 - y0); }
  if (faceTop == null) return;
  // the side you see: the long ribbed side, or the doors on the end of a box running north-south
  const f0 = faceTop, f1 = B;
  k.fillStyle = '#15131c'; k.fillRect(px, f0, T, f1 - f0);
  const face = b.horiz ? ctTex('container_side', b.col) : ctTex('container_door', b.col);
  if (face && b.horiz) ctHalves(k, face, b, px + gapA, px + T - gapB, f0 + 2, f1 - 2, px + T / 2);
  else if (face) k.drawImage(face, px + 3, f0 + 2, T - 6, f1 - f0 - 4);
  else { k.fillStyle = shade(b.col, .8); k.fillRect(px + gapA, f0 + 2, T - gapA - gapB, f1 - f0 - 4); }
  k.fillStyle = 'rgba(0,0,0,.35)'; k.fillRect(px, f1 - 8, T, 8);
}
// the front of a grove: a garden wall with the planting spilling over its top edge
export function hedgeFace(k, x, y0, y1, r, leaf) {
  const col = texColor(leaf, 1), dk = texColor(leaf, .6);
  for (let i = 0; i < 64; i += 4) { const h = 6 + ((r() * 4) | 0) * 2 + (i % 12 === 0 ? 8 : 0); k.fillStyle = dk; k.fillRect(x + i, y0, 4, h + 2); k.fillStyle = col; k.fillRect(x + i, y0, 4, h); }
  k.fillStyle = 'rgba(0,0,0,.25)'; k.fillRect(x, y0 + 16, 64, 3);
}
// a glowing seam of lava in volcanic rock
export function lavaCrack(k, x, y, h, r, top = false, d = null) {
  if (d) { // the PixelLab glowing seam, cut to the height (short on the ground, longer down a cliff)
    const hh = Math.min(d.h, Math.max(6, Math.floor((top ? Math.min(h, 24) : h) / P)));
    k.drawImage(d.img, d.x, d.y, d.w, hh, Math.round(x / P) * P, Math.round(y / P) * P, d.w * P, hh * P); return;
  }
  let cx = x, cy = y; const n = top ? 5 : 6 + ((r() * 6) | 0);
  for (let i = 0; i < n && cy < y + h; i++) {
    k.fillStyle = 'rgba(255,120,30,.35)'; k.fillRect(cx - 2, cy - 2, 6, 8);
    k.fillStyle = i % 3 ? '#ff7a1a' : '#ffd23f'; k.fillRect(cx, cy, 2, 4);
    cx += (r() < .5 ? -2 : 2); cy += 4;
  }
}
// A pitched (hip) roof over a whole house: the ridge along the long side, the slope facing the light brighter, hip
// lines down to the corners, a ridge cap, and eaves that throw a shadow on the wall below.
export function pitchedRoof(k, rc, tex, isW, T, LIFT, FACE, st) {
  const xL = rc.x0 * T, xR = (rc.x1 + 1) * T, yT = rc.y0 * T - LIFT;
  let yB = Infinity; for (let x = rc.x0; x <= rc.x1; x++) yB = Math.min(yB, rc.y1 * T + T - LIFT - (!isW(x, rc.y1 + 1) ? FACE - LIFT : 0));
  const W = xR - xL, H = yB - yT, horiz = W >= H;
  k.save(); k.beginPath(); k.rect(xL, yT, W, H); k.clip();
  const cap = texColor(tex, 1.18), dark = 'rgba(20,10,35,.26)', lit = 'rgba(255,250,230,.13)';
  const poly = (pts, fill) => { k.beginPath(); k.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) k.lineTo(p[0], p[1]); k.closePath(); k.fillStyle = fill; k.fill(); };
  let r0, r1; // ridge ends
  if (horiz) {
    const my = yT + H / 2, inset = Math.min(H / 2, W / 2); r0 = [xL + inset, my]; r1 = [xR - inset, my];
    poly([[xL, yT], [xR, yT], r1, r0], lit);                              // north slope: lit
    poly([[xL, yB], [xR, yB], r1, r0], dark);                             // south slope: toward us, in shade
    poly([[xL, yT], r0, [xL, yB]], 'rgba(255,250,230,.06)');              // west hip
    poly([[xR, yT], r1, [xR, yB]], 'rgba(20,10,35,.34)');                 // east hip
  } else {
    const mx = xL + W / 2, inset = Math.min(W / 2, H / 2); r0 = [mx, yT + inset]; r1 = [mx, yB - inset];
    poly([[xL, yT], [xL, yB], r1, r0], lit);
    poly([[xR, yT], [xR, yB], r1, r0], 'rgba(20,10,35,.3)');
    poly([[xL, yT], [xR, yT], r0], 'rgba(255,250,230,.06)');
    poly([[xL, yB], [xR, yB], r1], dark);
  }
  // hip lines and the ridge cap
  k.lineCap = 'square'; k.strokeStyle = 'rgba(20,10,35,.45)'; k.lineWidth = 3; k.beginPath();
  for (const [a, b] of [[[xL, yT], r0], [[xL, yB], r0], [[xR, yT], r1], [[xR, yB], r1]]) { k.moveTo(a[0], a[1]); k.lineTo(b[0], b[1]); } k.stroke();
  k.strokeStyle = cap; k.lineWidth = 7; k.beginPath(); k.moveTo(r0[0], r0[1]); k.lineTo(r1[0], r1[1]); k.stroke();
  k.strokeStyle = 'rgba(255,255,255,.35)'; k.lineWidth = 2; k.beginPath(); k.moveTo(r0[0], r0[1] - 2); k.lineTo(r1[0], r1[1] - 2); k.stroke();
  if (st.snow) { k.strokeStyle = 'rgba(244,249,255,.9)'; k.lineWidth = 10; k.beginPath(); k.moveTo(r0[0], r0[1]); k.lineTo(r1[0], r1[1]); k.stroke();
    k.fillStyle = 'rgba(244,249,255,.55)'; k.fillRect(xL, yT, W, 6); }
  // eaves: a dark lip along the bottom edge and a light one on top
  k.fillStyle = 'rgba(20,10,35,.5)'; k.fillRect(xL, yB - 4, W, 4); k.fillStyle = 'rgba(255,255,255,.25)'; k.fillRect(xL, yT, W, 3);
  k.restore();
  // the overhang's shadow on the front wall
  for (let x = rc.x0; x <= rc.x1; x++) if (!isW(x, rc.y1 + 1)) { k.fillStyle = 'rgba(20,10,35,.4)'; k.fillRect(x * T, yB, T, 7); }
}

// ---------- 3/4 houses ----------
// Everything is drawn in the same oblique view as the troopers: we look at the south side of things from above.
// A house's footprint shows its roof (a thin strip of the back slope, the ridge, then the big front slope down to
// the eaves); its front wall (the face below) shows the facade. Narrow deep houses turn their ridge north-south and
// show a gable end on the front instead.
export const HOUSE = {
  dustbowl: { roof: ['#c4643e', '#b8573a', '#cf7448'], roofKind: 'tile', wall: { kind: 'plaster', base: '#e9cfa3', dark: '#cfae7c', trim: '#8a5a33', plinth: '#a8825a' } },
  frostbite: { roof: ['#4f6f9c', '#5c5f78', '#6b4a3a'], roofKind: 'slate', snow: true, wall: { kind: 'timber', base: '#efe3c8', dark: '#d8c8a6', trim: '#4f3322', plinth: '#7c7f8c' }, thin: { kind: 'stone', base: '#8f95a3', dark: '#6b7180', trim: '#4a4f5c', plinth: '#5a5f6c' } },
  ruins: { roof: ['#c9a04a', '#b88f3e'], roofKind: 'thatch', wall: { kind: 'stone', base: '#9e9a86', dark: '#7d7a68', trim: '#5e5a4a', plinth: '#5a5848' } },
  docks: { roof: ['#3d5878', '#58466a', '#4a5a4a'], roofKind: 'metal', wall: { kind: 'metal', base: '#46526e', dark: '#343d55', trim: '#252b3d', plinth: '#22232c' } },
  foundry: { roof: ['#7a4a32', '#5e5d66', '#6b3d30'], roofKind: 'metal', wall: { kind: 'brick', base: '#6e3d30', dark: '#4f2b22', trim: '#2d2b33', plinth: '#252226' } },
};
// The front wall of a building tile, y0..y1, in the map's material. first / last: the building's corner tiles.
export function facadeTile(k, mapId, x, y0, y1, first, last, r, thin = false) {
  const H0 = HOUSE[mapId] || HOUSE.dustbowl, w = thin ? H0.thin || H0.wall : H0.wall, F = y1 - y0, T = 64;
  const tex = (thin && deco(mapId, 'facade_thin')) || deco(mapId, 'facade');
  if (tex) facadeTex(k, tex, x, y0, y1, last && w.kind === 'timber');
  else { k.fillStyle = w.base; k.fillRect(x, y0, T, F); }
  if (tex) { /* the PixelLab wall carries its own material and plinth */ }
  else if (w.kind === 'plaster') {
    for (let i = 0; i < 14; i++) { k.fillStyle = i % 2 ? w.dark : 'rgba(255,255,255,.25)'; k.fillRect(x + ((r() * 30) | 0) * 2, y0 + ((r() * (F / 2 - 2)) | 0) * 2, 4, 2); }
    if (first) { k.fillStyle = w.dark; for (let y = y0 + 6; y < y1 - 14; y += 16) k.fillRect(x, y, (y / 16) % 2 ? 10 : 6, 12); }
    if (last) { k.fillStyle = w.dark; for (let y = y0 + 6; y < y1 - 14; y += 16) k.fillRect(x + T - ((y / 16) % 2 ? 10 : 6), y, (y / 16) % 2 ? 10 : 6, 12); }
  } else if (w.kind === 'timber') {
    k.fillStyle = w.trim; k.fillRect(x, y0, T, 6); k.fillRect(x, y0 + F * .52, T, 5);
    k.fillRect(x, y0, 6, F); if (last) k.fillRect(x + T - 6, y0, 6, F);
    if (r() < .5) { k.save(); k.strokeStyle = w.trim; k.lineWidth = 5; k.beginPath(); k.moveTo(x + 6, y0 + F * .52); k.lineTo(x + 30, y0 + 6); k.stroke(); k.restore(); }
  } else if (w.kind === 'stone') {
    for (let y = y0; y < y1; y += 14) for (let xx = x - ((y / 14) % 2) * 14; xx < x + T; xx += 28) { k.fillStyle = w.dark; k.fillRect(Math.max(x, xx), y + 12, Math.min(28, x + T - Math.max(x, xx)), 2); k.fillRect(Math.max(x, xx), y, 2, 14); }
    k.fillStyle = 'rgba(70,120,50,.35)'; for (let i = 0; i < 4; i++) k.fillRect(x + r() * 56, y0 + r() * F, 6, 4);
  } else if (w.kind === 'metal') {
    for (let xx = x; xx < x + T; xx += 8) { k.fillStyle = w.dark; k.fillRect(xx + 5, y0, 3, F); k.fillStyle = 'rgba(255,255,255,.08)'; k.fillRect(xx, y0, 2, F); }
    k.fillStyle = 'rgba(160,80,40,.25)'; for (let i = 0; i < 3; i++) k.fillRect(x + r() * 56, y0 + F * .6 + r() * F * .3, 4, 10);
  } else if (w.kind === 'brick') {
    for (let y = y0, row = 0; y < y1; y += 8, row++) { k.fillStyle = w.dark; k.fillRect(x, y + 6, T, 2); for (let xx = x + (row % 2) * 8; xx < x + T; xx += 16) k.fillRect(xx, y, 2, 6); }
  }
  // plinth along the ground (the PixelLab walls have their own) and the shadow of the eaves at the top
  if (!tex) { k.fillStyle = w.plinth; k.fillRect(x, y1 - 12, T, 12); k.fillStyle = 'rgba(255,255,255,.15)'; k.fillRect(x, y1 - 12, T, 2); }
  k.fillStyle = 'rgba(20,10,35,.35)'; k.fillRect(x, y0, T, 10);
  if (first) { k.fillStyle = 'rgba(255,255,255,.12)'; k.fillRect(x, y0, 3, F); }
  if (last) { k.fillStyle = 'rgba(20,10,35,.25)'; k.fillRect(x + T - 4, y0, 4, F); }
}

// a PixelLab wall texture (32 x 48 art px, plinth at the bottom) over one 64-wide face from y0 down to the ground y1 at
// 2x: it stands on the ground; a shorter face shows its bottom, a taller one repeats the wall above the plinth upward.
// post: copy its left edge (a timber post) onto the right, closing off a building's last tile
const PLINTH = 12; // art px of plinth (and a little wall) kept at the bottom when the face is taller than the art
function facadeTex(k, d, x, y0, y1, post) {
  const F = y1 - y0, H = d.h * P;
  const put = (sy, sh, dy) => k.drawImage(d.img, d.x, d.y + sy, d.w, sh, x, dy, d.w * P, sh * P);
  if (F <= H) put(d.h - F / P, F / P, y0);
  else {
    put(0, d.h, y1 - H);
    const up = d.h - PLINTH; // the wall part above the plinth, repeated upward
    for (let top = y1 - H; top > y0; top -= up * P) { const h = Math.min(up * P, top - y0); put(up - h / P, h / P, top - h); }
  }
  if (post) k.drawImage(d.img, d.x, d.y + Math.max(0, d.h - F / P), 3, Math.min(d.h, F / P), x + 64 - 3 * P, Math.max(y0, y1 - H), 3 * P, Math.min(H, F));
}

// roof covering, finely: courses of small tiles / slates (each one a touch lighter or darker, a lit top edge and a
// shadowed lip), thatch strands or ribbed metal, lighter toward the ridge and darker toward the eaves
function covering(k, kind, col, x0, y0, x1, y1, r, d) {
  const W = x1 - x0, H = y1 - y0;
  if (d) { // the map's PixelLab roof, lighter toward the ridge and darker toward the eaves
    tileDeco(k, d, x0, y0, W, H);
    const g = k.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(255,245,225,.1)'); g.addColorStop(1, 'rgba(20,10,35,.22)'); k.fillStyle = g; k.fillRect(x0, y0, W, H);
    return;
  }
  k.fillStyle = col; k.fillRect(x0, y0, W, H);
  if (kind === 'metal') {
    for (let x = x0; x < x1; x += 8) { k.fillStyle = shade(col, 1.25); k.fillRect(x, y0, 2, H); k.fillStyle = shade(col, .7); k.fillRect(x + 5, y0, 3, H); }
    for (let y = y0 + 22; y < y1; y += 24) { k.fillStyle = shade(col, .6); k.fillRect(x0, y, W, 2); }
    for (let i = 0; i < W * H / 2500; i++) { k.fillStyle = 'rgba(150,70,30,.3)'; k.fillRect(x0 + r() * W, y0 + r() * H, 4, 6 + r() * 10); }
  } else if (kind === 'thatch') {
    for (let y = y0; y < y1; y += 6) for (let x = x0 + ((y - y0) / 6 % 2) * 2; x < x1; x += 4) { k.fillStyle = shade(col, .75 + r() * .45); k.fillRect(x, y, 2, 5); }
    for (let y = y0 + 11; y < y1; y += 12) { k.fillStyle = shade(col, .62); k.fillRect(x0, y, W, 1); }
  } else {
    const rh = 6, bw = kind === 'slate' ? 10 : 8;
    for (let y = y0, row = 0; y < y1; y += rh, row++) for (let x = x0 - (row % 2) * (bw / 2); x < x1; x += bw) {
      k.fillStyle = shade(col, .9 + r() * .2); k.fillRect(x, y, bw, rh);
      k.fillStyle = shade(col, 1.25); k.fillRect(x + 1, y, bw - 2, 1);
      k.fillStyle = shade(col, .62); k.fillRect(x, y + rh - 2, bw, 2); k.fillRect(x, y, 1, rh);
      if (kind === 'tile') { k.fillStyle = shade(col, 1.12); k.fillRect(x + 2, y + 1, 2, rh - 3); }
    }
  }
  const g = k.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(255,245,225,.12)'); g.addColorStop(1, 'rgba(20,10,35,.2)'); k.fillStyle = g; k.fillRect(x0, y0, W, H);
  for (let i = 0; i < W * H / 9000; i++) { k.fillStyle = kind === 'slate' ? 'rgba(255,255,255,.1)' : 'rgba(60,90,40,.22)'; k.fillRect(x0 + r() * W, y0 + r() * H, 6 + r() * 10, 3 + r() * 4); } // weathering
}
export function house(k, rc, mapId, isW, T, LIFT, FACE) {
  const H0 = HOUSE[mapId] || HOUSE.dustbowl, r = rng(rc.seed + 11), col = H0.roof[(r() * H0.roof.length) | 0];
  const xL = rc.x0 * T, xR = (rc.x1 + 1) * T, yT = rc.y0 * T - LIFT;
  let yB = Infinity; for (let x = rc.x0; x <= rc.x1; x++) yB = Math.min(yB, rc.y1 * T + T - LIFT - (!isW(x, rc.y1 + 1) ? FACE - LIFT : 0));
  const W = xR - xL, H = yB - yT, w = rc.x1 - rc.x0 + 1, frontGable = w <= 3 && rc.y1 - rc.y0 + 1 >= w;
  const rt = deco(mapId, 'roof');
  k.save(); k.beginPath(); k.rect(xL, yT, W, H); k.clip();
  const ink = '#1a1333';
  if (!frontGable && rt) {
    // the PixelLab roof: a narrow band of the back slope (lit by the sky), the ridge, the front slope to the eaves
    const bh = Math.max(8, Math.min(14, H * .14)), yr = yT + bh;
    tileDeco(k, rt, xL, yT, W, bh); k.fillStyle = 'rgba(255,245,225,.18)'; k.fillRect(xL, yT, W, bh);
    covering(k, H0.roofKind, col, xL, yr, xR, yB, r, rt);
    k.fillStyle = 'rgba(20,10,35,.45)'; k.fillRect(xL, yr - 2, W, 4); k.fillStyle = 'rgba(255,245,225,.25)'; k.fillRect(xL, yr - 4, W, 2); // the ridge
    if (W >= 3 * T && yB - yr > 50) for (let x = xL + T; x < xR - T / 2; x += 2 * T) dormer(k, x + (r() * 16 | 0), yr + (yB - yr) * .4, col, H0, mapId);
    chimney(k, xL + 20 + r() * (W - 60), yr - 24, H0, mapId);
    k.fillStyle = 'rgba(20,10,35,.4)'; k.fillRect(xL, yB - 5, W, 5);  // eaves lip
  } else if (!frontGable) {
    // back slope (a narrow band, lit by the sky), ridge cap, front slope down to the eaves
    const bh = Math.max(8, Math.min(14, H * .14)), yr = yT + bh;
    k.fillStyle = shade(col, 1.2); k.fillRect(xL, yT, W, bh); k.fillStyle = shade(col, 1.05); for (let x = xL; x < xR; x += 8) k.fillRect(x, yT, 2, bh);
    covering(k, H0.roofKind, col, xL, yr, xR, yB, r);
    k.fillStyle = shade(col, .5); k.fillRect(xL, yr - 1, W, 3);                           // ridge: rounded cap tiles
    for (let x = xL; x < xR; x += 8) { k.fillStyle = shade(col, .78); k.fillRect(x, yr - 5, 8, 6); k.fillStyle = shade(col, 1.3); k.fillRect(x + 2, yr - 5, 4, 2); k.fillStyle = shade(col, .5); k.fillRect(x, yr - 5, 1, 6); }
    if (W >= 3 * T && yB - yr > 50) for (let x = xL + T; x < xR - T / 2; x += 2 * T) dormer(k, x + (r() * 16 | 0), yr + (yB - yr) * .4, col, H0, mapId);
    chimney(k, xL + 20 + r() * (W - 60), yr - 24, H0, mapId);
    if (H0.snow) { k.fillStyle = 'rgba(245,250,255,.95)'; k.fillRect(xL, yT, W, bh + 2); for (let x = xL; x < xR; x += 4) k.fillRect(x, yr, 4, 2 + ((r() * 4) | 0) * 2);
      for (let x = xL; x < xR; x += 4) if (r() < .35) k.fillRect(x, yr + 8 + r() * (yB - yr - 16), 4 + ((r() * 3) | 0) * 4, 2); }
    k.fillStyle = shade(col, .55); k.fillRect(xL, yB - 5, W, 5); k.fillStyle = shade(col, 1.15); k.fillRect(xL, yB - 5, W, 1);   // eaves lip
    // bargeboards at the gable ends and the eaves
    k.fillStyle = shade(col, 1.15); k.fillRect(xL, yT, 3, H); k.fillStyle = shade(col, .5); k.fillRect(xR - 3, yT, 3, H);
  } else {
    // ridge runs north-south: two slopes either side, and a gable end over the front wall
    const cx = xL + W / 2, gh = Math.min(W * .42, H * .55), yA = yB - gh;
    k.save(); k.beginPath(); k.moveTo(xL, yT); k.lineTo(cx, yT); k.lineTo(cx, yA); k.lineTo(xL, yB); k.closePath(); k.clip(); covering(k, H0.roofKind, shade(col, 1.08), xL, yT, cx, yB, r, rt); k.restore();
    k.save(); k.beginPath(); k.moveTo(cx, yT); k.lineTo(xR, yT); k.lineTo(xR, yB); k.lineTo(cx, yA); k.closePath(); k.clip(); covering(k, H0.roofKind, shade(col, .82), cx, yT, xR, yB, r, rt); if (rt) { k.fillStyle = 'rgba(20,10,35,.25)'; k.fillRect(cx, yT, xR - cx, yB - yT); } k.restore();
    if (rt) { k.fillStyle = 'rgba(255,245,225,.3)'; k.fillRect(cx - 3, yT, 6, yA - yT); } else { k.fillStyle = shade(col, 1.3); k.fillRect(cx - 3, yT, 6, yA - yT); }
    // the gable: facade material in a triangle, a round attic window, bargeboards along its slopes
    k.save(); k.beginPath(); k.moveTo(xL + 6, yB); k.lineTo(cx, yA + 8); k.lineTo(xR - 6, yB); k.closePath(); k.clip();
    for (let x = rc.x0; x <= rc.x1; x++) facadeTile(k, mapId, x * T, yA, yB + 12, x === rc.x0, x === rc.x1, r);
    k.restore();
    const ay = yB - gh * .42, aw = rt && deco(mapId, 'window');
    if (aw) spr(k, aw, cx - aw.w * P / 2, ay - aw.h * P / 2); // the attic window
    else { k.fillStyle = H0.wall.trim; k.beginPath(); k.arc(cx, ay, 9, 0, 7); k.fill(); k.fillStyle = '#2a2030'; k.beginPath(); k.arc(cx, ay, 6, 0, 7); k.fill(); }
    k.strokeStyle = rt ? ink : shade(col, .45); k.lineWidth = rt ? 4 : 6; k.beginPath(); k.moveTo(xL, yB + 2); k.lineTo(cx, yA); k.lineTo(xR, yB + 2); k.stroke();
    if (H0.snow && !rt) { k.strokeStyle = 'rgba(245,250,255,.9)'; k.lineWidth = 8; k.beginPath(); k.moveTo(xL + 4, yB - 4); k.lineTo(cx, yA - 4); k.lineTo(xR - 4, yB - 4); k.stroke(); }
    chimney(k, xL + 10 + r() * (W / 2 - 30), yT + 10, H0, mapId);
  }
  k.restore();
  // outline and the eaves' shadow on the front wall
  k.strokeStyle = ink; k.lineWidth = 3; k.strokeRect(xL + .5, yT + .5, W - 1, H - 1);
  for (let x = rc.x0; x <= rc.x1; x++) if (!isW(x, rc.y1 + 1)) { k.fillStyle = 'rgba(20,10,35,.45)'; k.fillRect(x * T, yB, T, 8); }
}
function dormer(k, x, y, col, H0, mapId) {
  const w = 40, h = 28, wall = H0.wall, dm = deco(mapId, 'roof') && deco(mapId, 'dormer');
  if (dm) { k.fillStyle = 'rgba(20,10,35,.3)'; k.fillRect(x + 4, y + h - 2, w, 6); drawDeco(k, dm, x + w / 2, y + h, 1.6, false, 0, false); return; }
  k.fillStyle = 'rgba(20,10,35,.3)'; k.fillRect(x + 4, y + h - 2, w, 6);
  k.fillStyle = wall.base; k.fillRect(x, y, w, h); k.fillStyle = '#2a2030'; k.fillRect(x + 10, y + 6, 20, 18);
  k.fillStyle = mapId === 'docks' || mapId === 'frostbite' || mapId === 'foundry' ? '#ffcf6b' : '#3b2a24'; k.fillRect(x + 12, y + 8, 16, 14);
  k.fillStyle = wall.trim; k.fillRect(x + 19, y + 6, 2, 18); k.fillRect(x + 10, y + 14, 20, 2);
  k.fillStyle = shade(col, .85); k.beginPath(); k.moveTo(x - 5, y + 3); k.lineTo(x + w / 2, y - 16); k.lineTo(x + w + 5, y + 3); k.closePath(); k.fill();
  k.strokeStyle = shade(col, .45); k.lineWidth = 3; k.stroke();
  if (H0.snow) { k.fillStyle = 'rgba(245,250,255,.9)'; k.beginPath(); k.moveTo(x - 3, y + 1); k.lineTo(x + w / 2, y - 16); k.lineTo(x + w + 3, y + 1); k.lineTo(x + w / 2, y - 9); k.closePath(); k.fill(); }
}
function chimney(k, x, y, H0, mapId) {
  const w = 20, h = 34;
  if (deco(mapId, 'roof')) { const ch = deco(mapId, 'chimney'); if (ch) drawDeco(k, ch, x + w / 2, y + h, 1.6, false, 0, true); return; } // a PixelLab chimney, or none
  k.fillStyle = 'rgba(20,10,35,.3)'; k.fillRect(x + 6, y + h - 4, w, 8);
  k.fillStyle = '#7d5a4a'; k.fillRect(x, y, w, h); k.fillStyle = '#5b3f34'; for (let yy = y + 6; yy < y + h; yy += 6) k.fillRect(x, yy, w, 2);
  k.fillStyle = '#9a7464'; k.fillRect(x - 2, y - 4, w + 4, 6); k.fillStyle = '#1a1418'; k.fillRect(x + 2, y - 3, w - 4, 3);
  if (H0.snow) { k.fillStyle = '#f4f9ff'; k.fillRect(x - 2, y - 7, w + 4, 4); }
  k.strokeStyle = '#1a1333'; k.lineWidth = 2; k.strokeRect(x - 2, y - 4, w + 4, h + 4);
}

// the top of a free-standing wall or pillar: its material's capstone
export function wallCap(k, mapId, x, y, w, h, sides) {
  const H0 = HOUSE[mapId] || HOUSE.dustbowl, m = H0.thin || H0.wall, cap = deco(mapId, 'cap');
  if (cap) tileDeco(k, cap, x, y, w, h); // the map's PixelLab capstones
  else { k.fillStyle = m.base; k.fillRect(x, y, w, h); }
  k.fillStyle = m.dark;
  if (cap) { /* the texture has its own joints */ }
  else if (m.kind === 'stone' || m.kind === 'plaster') for (let yy = y + 10; yy < y + h; yy += 16) k.fillRect(x, yy, w, 2);
  if (!cap && m.kind === 'brick') for (let yy = y + 6; yy < y + h; yy += 8) k.fillRect(x, yy, w, 2);
  if (!cap && (m.kind === 'metal' || m.kind === 'timber')) for (let xx = x + 6; xx < x + w; xx += 10) k.fillRect(xx, y, 3, h);
  k.fillStyle = 'rgba(255,255,255,.3)'; if (sides.n) k.fillRect(x, y, w, 4); if (sides.w) k.fillRect(x, y, 4, h);
  k.fillStyle = 'rgba(20,10,35,.3)'; if (sides.s) k.fillRect(x, y + h - 4, w, 4); if (sides.e) k.fillRect(x + w - 4, y, 4, h);
}

// a low garden fence from (x0,y0) to (x1,y1), standing on that line: wooden rails, an adobe wall or dry stone
const FENCE_MAP = { adobe: 'dustbowl', wood: 'frostbite', stone: 'ruins' };
export function fence(k, kind, x0, y0, x1, y1) {
  const H = kind === 'wood' ? 22 : 16, horiz = y0 === y1, d = deco(FENCE_MAP[kind], 'fence');
  if (d) {
    const fh = d.h * P;
    if (horiz) { k.fillStyle = 'rgba(20,10,35,.28)'; k.fillRect(x0 + 2, y0 - 2, x1 - x0, 5); tileDeco(k, d, x0, y0 - fh, x1 - x0, fh); return; }
    if (kind === 'wood') { // posts standing along the line (the rails run away from the camera)
      const pw = 6; for (let y = y0; y <= y1; y += 16) { k.fillStyle = 'rgba(20,10,35,.25)'; k.fillRect(x0 - 3, y - 2, pw * P, 4); k.drawImage(d.img, d.x + (d.w - pw) / 2, d.y, pw, d.h, x0 - pw, y - fh, pw * P, fh); }
      return;
    }
    // a low wall running north-south: its top seen from above, in the map's capstone (or the fence's own stone)
    const cap = deco(FENCE_MAP[kind], 'cap') || d; k.fillStyle = 'rgba(20,10,35,.3)'; k.fillRect(x0 + 4, y0 - H, 4, y1 - y0 + H);
    tileDeco(k, { ...cap, w: 4 }, x0 - 4, y0 - H, 8, y1 - y0 + 6); return;
  }
  if (kind === 'wood') {
    k.fillStyle = 'rgba(20,10,35,.25)'; horiz ? k.fillRect(x0, y0 - 2, x1 - x0, 4) : k.fillRect(x0 - 2, y0, 4, y1 - y0);
    const post = (px, py) => { k.fillStyle = '#5b3a24'; k.fillRect(px - 2, py - H, 5, H); k.fillStyle = '#8a5e3a'; k.fillRect(px - 2, py - H, 2, H); k.fillStyle = '#f4f9ff'; k.fillRect(px - 2, py - H - 2, 5, 3); };
    if (horiz) { k.fillStyle = '#7a5032'; k.fillRect(x0, y0 - H + 4, x1 - x0, 4); k.fillRect(x0, y0 - 10, x1 - x0, 4); k.fillStyle = '#9c6c44'; k.fillRect(x0, y0 - H + 4, x1 - x0, 1); for (let x = x0 + 4; x < x1; x += 20) post(x, y0); }
    else { for (let y = y0; y <= y1; y += 14) post(x0, y); k.fillStyle = '#7a5032'; k.fillRect(x0 - 1, y0 - H + 4, 3, y1 - y0); }
    return;
  }
  const top = kind === 'adobe' ? '#ecd3a8' : '#a8a48e', face = kind === 'adobe' ? '#cfae7c' : '#7d7a68', ln = kind === 'adobe' ? '#b8915e' : '#5e5a4a';
  if (horiz) {
    k.fillStyle = 'rgba(20,10,35,.3)'; k.fillRect(x0 + 4, y0, x1 - x0, 5);
    k.fillStyle = face; k.fillRect(x0, y0 - H + 6, x1 - x0, H - 6); k.fillStyle = top; k.fillRect(x0, y0 - H, x1 - x0, 7);
    k.fillStyle = ln; for (let x = x0 + (kind === 'adobe' ? 30 : 10); x < x1; x += kind === 'adobe' ? 32 : 14) k.fillRect(x, y0 - H + 7, 2, H - 7);
    if (kind === 'stone') { k.fillStyle = 'rgba(80,140,60,.6)'; k.fillRect(x0 + 6, y0 - H, 10, 3); k.fillRect(x0 + 40, y0 - H, 8, 3); }
  } else {
    k.fillStyle = face; k.fillRect(x0 - 4, y0 - H, 8, y1 - y0 + 6); k.fillStyle = top; k.fillRect(x0 - 4, y0 - H, 8, y1 - y0);
    k.fillStyle = ln; for (let y = y0 - H + 12; y < y1 - H; y += 14) k.fillRect(x0 - 4, y, 8, 2);
  }
}
