// Flash Attack — the Pixel graphics pack (art made with PixelLab): loads www/assets/px and draws with it
const BASE = 'assets/px/';
export const PX = { ready: false, pack: null, img: {}, white: {}, mask: {}, gun: {}, gunMask: {}, head: {} };

function load(src) { return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }); }
// a white silhouette of an image, for hit flashes
function silhouette(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const k = c.getContext('2d');
  k.drawImage(img, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = '#fff'; k.fillRect(0, 0, c.width, c.height); return c;
}
// the team-coloured armour pixels of a trooper atlas, so suits can be painted onto just those
function teamMask(img, red) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const k = c.getContext('2d');
  k.drawImage(img, 0, 0); const d = k.getImageData(0, 0, c.width, c.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i], g = a[i + 1], b = a[i + 2], on = a[i + 3] > 0 && (red ? r > 120 && g < r * .5 && b < r * .6 : b > 110 && r < b * .62 && g < b * .95);
    a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = on ? 255 : 0;
  }
  k.putImageData(d, 0, 0); return c;
}
// armed troopers hold a lime-green key-coloured gun: recolour it to gunmetal, and keep a mask of it for tints and skins
// where the top of the helmet is in every frame of an atlas (so hats ride on the head as it bobs and turns):
// per cell, [centre x, top y] in sprite pixels
function headAnchors(img, S) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const k = c.getContext('2d'); k.drawImage(img, 0, 0);
  const d = k.getImageData(0, 0, c.width, c.height).data, cols = img.width / S, rows = img.height / S, out = new Float32Array(cols * rows * 2);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    let top = -1, sx = 0, n = 0;
    for (let y = 0; y < S && top < 0; y++) { let cnt = 0; for (let x = 0; x < S; x++) if (d[((r * S + y) * c.width + q * S + x) * 4 + 3] > 0) cnt++; if (cnt >= 4) top = y; }
    if (top < 0) top = 8;
    for (let y = top; y < Math.min(S, top + 7); y++) for (let x = 0; x < S; x++) if (d[((r * S + y) * c.width + q * S + x) * 4 + 3] > 0) { sx += x; n++; }
    const i = (r * cols + q) * 2; out[i] = n ? sx / n : S / 2; out[i + 1] = top;
  }
  return out;
}
function keyGun(img) {
  const mk = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; return c; };
  const out = mk(), mask = mk(), k = out.getContext('2d'), m = mask.getContext('2d');
  k.drawImage(img, 0, 0); const d = k.getImageData(0, 0, out.width, out.height), md = m.createImageData(out.width, out.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i], g = a[i + 1], b = a[i + 2];
    if (a[i + 3] && g > 80 && g > r * 1.15 && g > b * 1.35) {
      const v = Math.min(255, (r * .3 + g * .59 + b * .11) * .62);
      a[i] = v; a[i + 1] = v; a[i + 2] = Math.min(255, v * 1.12 + 10); md.data[i] = md.data[i + 1] = md.data[i + 2] = md.data[i + 3] = 255;
    }
  }
  k.putImageData(d, 0, 0); m.putImageData(md, 0, 0); return [out, mask];
}
export const GUN_POSE = { pip: 'pistol', whisper: 'pistol', buzzer: 'smg', thumper: 'shotgun', longshot: 'sniper', hammer: 'heavy' }; // lancer and triad: rifle (also the fallback)
export async function loadPx() {
  try {
    const pack = await (await fetch(BASE + 'pack.json?t=' + Date.now(), { cache: 'no-store' })).json();
    const files = new Set(['items.png']);
    for (const ch of Object.values(pack.chars)) files.add(ch.file);
    for (const t of Object.values(pack.tiles)) files.add(t.file);
    for (const team of Object.values(pack.armed || {})) for (const a of Object.values(team)) files.add(a.file);
    for (const f of Object.values(pack.fx || {})) files.add(f.file);
    if (pack.deco) files.add('deco.png');
    let done = 0; const prog = () => document.documentElement.style.setProperty('--load', (.1 + .9 * done / files.size).toFixed(3));   // the splash's loading bar
    await Promise.all([...files].map(async f => { PX.img[f] = await load(BASE + f + '?v=' + (pack.v || '')); done++; prog(); }));
    for (const [team, ch] of Object.entries(pack.chars)) { PX.white[ch.file] = silhouette(PX.img[ch.file]); PX.mask[ch.file] = teamMask(PX.img[ch.file], team === 'red'); }
    for (const [team, guns] of Object.entries(pack.armed || {})) for (const a of Object.values(guns)) {
      const [img, mask] = keyGun(PX.img[a.file]); PX.gun[a.file] = img; PX.gunMask[a.file] = mask;
      PX.white[a.file] = silhouette(img); PX.mask[a.file] = teamMask(img, team === 'red');
    }
    for (const ch of Object.values(pack.chars)) PX.head[ch.file] = headAnchors(PX.img[ch.file], ch.size);
    for (const team of Object.values(pack.armed || {})) for (const a of Object.values(team)) PX.head[a.file] = headAnchors(PX.img[a.file], a.size);
    PX.pack = pack; PX.ready = true;
    if (pack.skins && pack.skins.trooper) warmSkin('trooper', Object.keys(pack.skins.trooper.parts)); // the default character: ready before the first match
  } catch (e) { console.warn('pixel pack unavailable, using classic graphics', e); }
  const sp = document.getElementById('splash'); if (sp) { document.documentElement.style.setProperty('--load', 1); setTimeout(() => sp.classList.add('out'), 350); setTimeout(() => sp.remove(), 1000); }
  return PX.ready;
}

// an effect sprite (smoke, fire, explosion, scorch...): frame f of its strip, centred on x,y, w wide. False when missing.
export function fxSprite(c, key, x, y, w, f = 0) {
  const s = PX.pack && PX.pack.fx && PX.pack.fx[key], img = s && PX.img[s.file]; if (!img) return false;
  const i = ((Math.floor(f) % s.n) + s.n) % s.n, h = w * s.h / s.w;
  c.drawImage(img, i * s.w, 0, s.w, s.h, x - w / 2, y - h / 2, w, h); return true;
}
export const fxFrames = key => { const s = PX.pack && PX.pack.fx && PX.pack.fx[key]; return s ? s.n : 0; };

// one item sprite (gun, grenade, prop), centred at 0,0 unless an anchor is given, scaled to width w
export function item(c, key, w, ax = .5, ay = .5) {
  const r = PX.pack && PX.pack.items[key]; if (!r) return false;
  const k = w / r[2]; c.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], -r[2] * k * ax, -r[3] * k * ay, r[2] * k, r[3] * k); return true;
}
export function itemSize(key) { const r = PX.pack && PX.pack.items[key]; return r ? [r[2], r[3]] : [1, 1]; }

// a gun wearing a wrap: the sprite with the wrap's colours laid over it, cached per gun + wrap
const wrapped = new Map();
export function gunCanvas(key, wrap, wrapFill) {
  const id = key + '|' + (wrap || ''); if (wrapped.has(id)) return wrapped.get(id);
  const r = PX.pack.items[key], cv = document.createElement('canvas'); cv.width = r[2]; cv.height = r[3];
  const k = cv.getContext('2d'); k.imageSmoothingEnabled = false;
  k.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
  if (wrap && wrap !== 'none') {
    k.globalCompositeOperation = 'source-atop'; k.globalAlpha = .62; wrapFill(k, wrap, 0, 0, r[2]); k.shadowBlur = 0; k.fillRect(0, 0, r[2], r[3]);
    // keep the black outline crisp: put back the darkest pixels of the original
    k.globalAlpha = 1; k.globalCompositeOperation = 'source-over';
    const src = document.createElement('canvas'); src.width = r[2]; src.height = r[3]; const s = src.getContext('2d');
    s.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]);
    const a = s.getImageData(0, 0, r[2], r[3]), b = k.getImageData(0, 0, r[2], r[3]);
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i + 3] > 0 && a.data[i] + a.data[i + 1] + a.data[i + 2] < 120) { b.data[i] = a.data[i]; b.data[i + 1] = a.data[i + 1]; b.data[i + 2] = a.data[i + 2]; }
    k.putImageData(b, 0, 0);
  }
  wrapped.set(id, cv); return cv;
}

export function hasAnim(team, anim) { const a = PX.pack && PX.pack.chars[team ? 'red' : 'blue'].anims[anim]; return !!(a && a.real); }
export function animLen(team, anim) { const a = PX.pack.chars[team ? 'red' : 'blue'].anims[anim]; return a ? a.n : 1; }
// trooper frame lookup: 8 directions from the aim angle, animation by state
export function trooperFrame(team, ang, anim, f) {
  const ch = PX.pack.chars[team ? 'red' : 'blue'], a = ch.anims[anim] && ch.anims[anim].real ? ch.anims[anim] : ch.anims.idle;
  const dir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  return { head: headAt(ch.file, ch.size, Math.floor(f) % a.n, a.row + dir), img: PX.img[ch.file], white: PX.white[ch.file], mask: PX.mask[ch.file], s: ch.size, sx: (Math.floor(f) % a.n) * ch.size, sy: (a.row + dir) * ch.size, dir };
}

// paint the map's ground, walls and water from the wang tilesets (a dual grid: each drawn tile sits on a
// corner where four map tiles meet, and picks its picture from which of those four are wall / water)
// paved(x, y) (optional): floor tiles that get the map's paving (its _path tileset), blended in the same way
export function paintTiles(c, mapId, MW, MH, TILE, tileAt, flatWalls = true, div = 1) {
  const P = PX.pack.tiles, wall = P[mapId + '_wall'], liq = P[mapId + '_liquid']; if (!wall) return false;
  const iw = PX.img[wall.file], il = liq && PX.img[liq.file], s = wall.size, T = TILE / div, D = div === 2 ? 1 : 0;
  c.imageSmoothingEnabled = false;
  // div 2 lays the tileset at half size (a map tile is 2x2 cells) so its pebbles / boards are in scale with the troopers
  const isWall = (x, y) => flatWalls && (x < 0 || y < 0 || x >= MW * div || y >= MH * div || tileAt(x >> D, y >> D) === '#');
  const isLiq = (x, y) => x >= 0 && y >= 0 && x < MW * div && y < MH * div && tileAt(x >> D, y >> D) === 'w';
  const code = f => (x, y) => (f(x - 1, y - 1) ? 8 : 0) | (f(x, y - 1) ? 4 : 0) | (f(x - 1, y) ? 2 : 0) | (f(x, y) ? 1 : 0);
  const wc = code(isWall), lc = code(isLiq);
  for (let y = 0; y <= MH * div; y++) for (let x = 0; x <= MW * div; x++) {
    const dx = x * T - T / 2, dy = y * T - T / 2, w = wc(x, y), l = lc(x, y);
    let set = wall, img = iw, i = w;
    if (!w && l && liq) { set = liq; img = il; i = l; }
    const p = set.idx[i]; if (!p) continue;
    // plain tiles (all floor / all wall) are the same picture everywhere: mirror / turn them by position so the
    // repeat doesn't line up into a visible grid
    if (i === 0 || i === 15) {
      const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0, fx = hsh & 1 ? -1 : 1, fy = hsh & 2 ? -1 : 1;
      c.save(); c.translate(dx + T / 2, dy + T / 2); c.scale(fx, fy); c.drawImage(img, p[0], p[1], s, s, -T / 2, -T / 2, T, T); c.restore();
    } else c.drawImage(img, p[0], p[1], s, s, dx, dy, T, T);
  }
  return true;
}

// a tileset laid at half size over a mask given at map-tile resolution (paving: so its stones are in scale with the
// troopers). Only the corners that touch the mask are drawn; skip(x, y) map tiles (water) are left alone.
export function paintHalf(c, name, MW, MH, TILE, mask, skip, div = 2) {
  const set = PX.pack.tiles[name], img = set && PX.img[set.file]; if (!img) return false;
  const h = TILE / div, D = div === 2 ? 1 : 0, M = (x, y) => x >= 0 && y >= 0 && x < MW * div && y < MH * div && mask(x >> D, y >> D);
  c.imageSmoothingEnabled = false;
  for (let y = 0; y <= MH * div; y++) for (let x = 0; x <= MW * div; x++) {
    const i = (M(x - 1, y - 1) ? 8 : 0) | (M(x, y - 1) ? 4 : 0) | (M(x - 1, y) ? 2 : 0) | (M(x, y) ? 1 : 0); if (!i) continue;
    if (skip((x - 1) >> D, (y - 1) >> D) || skip(x >> D, (y - 1) >> D) || skip((x - 1) >> D, y >> D) || skip(x >> D, y >> D)) continue;
    const p = set.idx[i]; if (!p) continue;
    c.drawImage(img, p[0], p[1], set.size, set.size, x * h - h / 2, y * h - h / 2, h, h);
  }
  return true;
}

// the plain wall texture of a map (the all-wall wang tile), for raised wall blocks
export function wallTex(mapId) {
  const t = PX.pack && PX.pack.tiles[mapId + '_wall']; if (!t || !t.idx[15]) return null;
  return { img: PX.img[t.file], x: t.idx[15][0], y: t.idx[15][1], s: t.size };
}

// an armed trooper frame for this weapon (null when there's no armed art for it, or for this animation)
export function armedFrame(team, wid, ang, anim, f, strict = false) {
  const set = PX.pack && PX.pack.armed && PX.pack.armed[team ? 'red' : 'blue']; if (!set) return null;
  const a = set[GUN_POSE[wid] || 'rifle'] || set.rifle || set.pistol; if (!a) return null;
  let m = a.anims[anim]; if (!m || !m.real) { if (strict) return null; m = a.anims.idle; f = 0; } if (!m) return null;
  let dir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  if (anim === 'shoot' && dir === 2 && Math.cos(ang) < 0) dir = 3; // straight down: lean the aim to the side you're pointing
  return { n: m.n, file: a.file, head: headAt(a.file, a.size, Math.floor(f) % m.n, m.row + dir), img: PX.gun[a.file], white: PX.white[a.file], mask: PX.mask[a.file], gun: PX.gunMask[a.file], s: a.size, sx: (Math.floor(f) % m.n) * a.size, sy: (m.row + dir) * a.size, dir };
}
function headAt(file, S, col, row) {
  const h = PX.head[file], cols = PX.img[file].width / S; if (!h) return [S / 2, 8];
  const i = (row * cols + col) * 2; return [h[i], h[i + 1]];
}
// the tip of the held gun in an armed frame: the gun pixel furthest along the facing direction (cached per frame)
const muzzles = new Map(), maskData = new Map();
export function muzzleOf(fr) {
  const key = fr.file + ':' + fr.sx + ':' + fr.sy; if (muzzles.has(key)) return muzzles.get(key);
  let md = maskData.get(fr.file);
  if (!md) { const m = PX.gunMask[fr.file], k = m.getContext('2d'); md = { w: m.width, d: k.getImageData(0, 0, m.width, m.height).data }; maskData.set(fr.file, md); }
  const a = fr.dir * Math.PI / 4, dx = Math.cos(a), dy = Math.sin(a) * .6; let best = -1e9, bx = fr.s / 2 + dx * 12, by = fr.s * .6 + dy * 12;
  for (let y = 0; y < fr.s; y++) for (let x = 0; x < fr.s; x++) if (md.d[((fr.sy + y) * md.w + fr.sx + x) * 4 + 3]) { const v = x * dx + y * dy; if (v > best) { best = v; bx = x; by = y; } }
  const r = [bx, by]; muzzles.set(key, r); return r;
}

// ---------------- character skins ----------------
// Atlases load only when someone in the match wears that skin with that gun. Each is baked once per team: the magenta
// key parts become the team colour (keeping their shading) and the lime gun becomes gunmetal, with a mask kept for tints.
const TEAMCOL = [[58, 168, 255], [255, 77, 106]];
const skinFiles = new Map(); // file -> { img, baked: [blue, red], gun, head, loading }
function bakeSkin(rec, team) {
  const img = rec.img, c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const k = c.getContext('2d');
  k.drawImage(img, 0, 0); const d = k.getImageData(0, 0, c.width, c.height), a = d.data, [tr, tg, tb] = TEAMCOL[team];
  let md = null, gm = null;
  if (!rec.gun) { gm = document.createElement('canvas'); gm.width = c.width; gm.height = c.height; md = gm.getContext('2d').createImageData(c.width, c.height); }
  for (let i = 0; i < a.length; i += 4) {
    if (!a[i + 3]) continue; const r = a[i], g = a[i + 1], b = a[i + 2], lum = r * .3 + g * .59 + b * .11;
    if (r > g + 40 && b > g + 20 && r > 70) { const s = Math.min(1.4, .3 + lum / 150); a[i] = Math.min(255, tr * s); a[i + 1] = Math.min(255, tg * s); a[i + 2] = Math.min(255, tb * s); }
    // green key -> grey gun, only for raw art; finished art (with a gun mask) has real greens: cloth, a green gun stock
    else if (!rec.maskImg && g > 80 && g > r * 1.15 && g > b * 1.35) { const v = Math.min(255, lum * .62); a[i] = v; a[i + 1] = v; a[i + 2] = Math.min(255, v * 1.12 + 10); if (md) md.data[i] = md.data[i + 1] = md.data[i + 2] = md.data[i + 3] = 255; }
  }
  k.putImageData(d, 0, 0);
  if (gm) { gm.getContext('2d').putImageData(md, 0, 0); rec.gun = gm; PX.gunMask[rec.file] = gm; }
  if (!rec.head) { rec.head = headAnchors(c, 48); PX.head[rec.file] = rec.head; PX.img[rec.file] = c; }
  return c;
}
function skinAtlas(file, team, maskFile) {
  let rec = skinFiles.get(file);
  if (!rec) {
    rec = { file, img: null, baked: [null, null], gun: null, head: null, maskImg: null, needMask: !!maskFile }; skinFiles.set(file, rec);
    load('assets/px/' + file + '?v=' + (PX.pack.v || '')).then(img => { rec.img = img; }).catch(() => { rec.failed = true; });
    // art with real gun colours ships its gun pixels as a separate mask (for gun skins and the firing flash)
    if (maskFile) load('assets/px/' + maskFile + '?v=' + (PX.pack.v || '')).then(img => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
      rec.maskImg = c; rec.gun = c; PX.gunMask[file] = c;
    }).catch(() => { rec.needMask = false; });
    return null;
  }
  if (!rec.img || (rec.needMask && !rec.maskImg)) return null;
  return rec.baked[team] || (rec.baked[team] = bakeSkin(rec, team));
}
export function hasSkin(sk) { return !!(PX.pack && PX.pack.skins && PX.pack.skins[sk]); }
// a frame of a skin: part 'base' (unarmed anims) or a weapon id. null while it loads, or if that art doesn't exist.
export function skinFrame(sk, part, team, ang, anim, f) {
  const s = PX.pack && PX.pack.skins && PX.pack.skins[sk], p = s && s.parts[part]; if (!p) return null;
  const m = p.anims[anim]; if (!m || (!m.real && anim !== 'idle')) return null;
  const img = skinAtlas(p.file, team, p.mask); if (!img) return null;
  let dir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
  if (anim === 'shoot' && dir === 2 && Math.cos(ang) < 0) dir = 3;
  const col = Math.floor(f) % m.n, row = m.row + dir, rec = skinFiles.get(p.file);
  return { skin: true, real: !!p.mask, n: m.n, file: p.file, img, gun: part === 'base' ? null : rec.gun, head: headAt(p.file, p.size, col, row), s: p.size, sx: col * p.size, sy: row * p.size, dir };
}
// is a skin's art for this weapon loaded (menus redraw until it is)
export function skinReady(sk, part, team = 0) {
  const s = PX.pack && PX.pack.skins && PX.pack.skins[sk], p = s && (s.parts[part] || s.parts.lancer); if (!p) return true;
  const rec = skinFiles.get(p.file); if (!rec) { skinAtlas(p.file, team, p.mask); return false; }
  return !!rec.failed || (!!rec.img && (!rec.needMask || !!rec.maskImg));
}
// start loading a skin's art ahead of time (the match's characters, the menu preview)
export function warmSkin(sk, parts, teams = [0, 1]) {
  const s = PX.pack && PX.pack.skins && PX.pack.skins[sk]; if (!s) return;
  for (const part of parts) { const p = s.parts[part]; if (p) for (const t of teams) skinAtlas(p.file, t, p.mask); }
}
