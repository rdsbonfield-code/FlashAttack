// Flash Attack — canvas renderer: chunky cartoon world, fog of war, HUD
import { TILE, WEAPONS, RULES } from './config.js';
import { planLabel } from './strategy.js';
import { PERSONAS } from './bots.js';
import { MODES, ARMS } from './modes.js';
import { MW, MH, currentMap, tileAt, raycast, los, SITES, siteAt, rand, newNade, stepNade, unstickNade, wallTier } from './game.js';
import { analyze, tileTex, texColor, STYLE, K_WILD, K_ROOF, K_WALL, K_PILLAR, containerLayout, containerTile, hedgeFace, lavaCrack, house, facadeTile, wallCap, fence, faceDetail, facePlan, faceTop, snowCap, hazard, parapet, deco, decoNames, drawDeco, hash } from './levelart.js';
import { paintHalf } from './px.js';
import { PX, loadPx, item, itemSize, gunCanvas, fxSprite, fxFrames, trooperFrame, paintTiles, hasAnim, animLen, wallTex, armedFrame, muzzleOf, skinFrame, hasSkin, skinReady } from './px.js';

const INK = '#1a1333';
export const TEAM = [
  { main: '#3aa8ff', dark: '#1f6fd1', light: '#9fdcff', shot: '#c9f1ff', name: 'BLUE' },
  { main: '#ff4d6a', dark: '#c4264a', light: '#ffa3b1', shot: '#ffd0c2', name: 'RED' },
];
const FONT = '"Titan One","Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif';
const GRAD_WRAPS = new Set(['gold', 'rainbow', 'aurora', 'master', 'chrome', 'sunset']);
const WALL_H = 18;   // classic look: how far a wall top is lifted   // how far a block's top is lifted above its tile (= how much it hides behind it)
const WALL_LIFT = 44;  // pixel mode: how far a wall top is lifted (= how much it hides of whoever stands just behind)
const DUCT_H = 40;  // pixel mode: how tall a vent duct stands
const WALL_FACE = 96; // pixel mode: the wall's front face height; the extra over WALL_H comes out of the wall's own tile, so it looks taller without hiding more
// isometric camera: one world unit along x / y moves ISO_K px across and ISO_K / 2 px down (2:1 diamonds); heights
// rise ISO_Z px per unit. Characters and effects stay upright (billboards), drawn ISO_SPR as big as top-down.
const ISO_K = .75, ISO_Z = ISO_K * 1.15, ISO_SPR = .85, ISO_GUN = 34;
const ISO_H = { '#': 94, c: 46, p: 40, d: 44 }; // block heights: walls, crates, planks, closed doors
const ISO_WALL = [62, 94, 140];   // wall heights by tier (game.js wallTier): low cover wall, wall, tall building
const ISO_NZ = 1.45;
const CAM_ZOOM = 1.12;             // the match camera, a little closer than the fitted view (the Longshot scope eases out past it)              // game grenade height -> iso height (so a grenade clears a wall where it looks like it does)
const blockH = (t, x, y) => t === '#' ? ISO_WALL[wallTier(x, y)] : ISO_H[t];
const UPRIGHT = new Set(['square', 'star', 'heart', 'sprite', 'coin', 'flake', 'ghost', 'skull', 'muzzle']); // particles drawn standing up in iso
const KICK = w => w === 'hammer' || w === 'thumper' || w === 'longshot' ? 6 : w === 'pip' || w === 'whisper' ? 2.5 : 3.5;
const GUN_TINT = { pip: '#ff9d2e', whisper: '#2fc4b2', buzzer: '#ffd23f', thumper: '#c07a3a', triad: '#9b5de5', lancer: '#3aa8ff', hammer: '#ff7a1a', longshot: '#5cf08a' };

function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
// PixelLab duct art (deco 'all'): a side panel (two sections wide, one used per tile) and the grated top, whose gaps
// are see-through. along: the duct runs east-west (rails top and bottom); otherwise the grate is turned.
function ductSide(k, x, y, w, h) {
  const d = deco('all', 'duct_side'); if (!d) return false;
  k.imageSmoothingEnabled = false; k.drawImage(d.img, d.x, d.y, d.w / 2, d.h, x, y, w, h); return true;
}
function ductGrate(k, x, y, w, h, along) {
  const d = deco('all', 'duct_grate'); if (!d) return false;
  k.save(); k.imageSmoothingEnabled = false; k.translate(x + w / 2, y + h / 2); if (!along) k.rotate(Math.PI / 2);
  const W = along ? w : h, H = along ? h : w; k.drawImage(d.img, d.x, d.y, d.w, d.h, -W / 2, -H / 2, W, H); k.restore(); return true;
}
function seeded(s) { return () => (s = (s * 16807 + 11) % 2147483647) / 2147483647; }

export class Renderer {
  constructor(canvas) {
    this.cv = canvas; this.c = canvas.getContext('2d');
    this.fog = document.createElement('canvas'); this.fc = this.fog.getContext('2d');
    this.fx = []; this.decals = []; this.marks = []; this.arcs = []; this.zoom = 1; this.shakeOn = true; this.mvp = null; this.shake = 0; this.cam = { x: MW * TILE / 2, y: MH * TILE / 2 };
    this.vis = new Map(); this.thr = new WeakMap(); this.bodies = []; this.lastArmed = new WeakMap(); this.lastShot = new WeakMap(); this.banner = null; this.hurtT = 0; this.whiteT = 0; this.t = 0;
    this.iso = true; this.vw = { cx: 0, cy: 0, sx: 0, sy: 0 };
    this.resize(); this.loadMap();
    this.pxWanted = true; this.pxOn = false;
    loadPx().then(ok => { if (ok) this.setPixel(this.pxWanted); });
  }
  // Pixel graphics (the PixelLab art pack) or the classic vector look
  setPixel(on) {
    this.pxWanted = on; const now = !!(on && PX.ready);
    if (now !== this.pxOn) { this.pxOn = now; this.buildMap(); }
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr; this.W = window.innerWidth; this.H = window.innerHeight;
    for (const cv of [this.cv, this.fog]) { cv.width = Math.round(this.W * dpr); cv.height = Math.round(this.H * dpr); }
    this.scale = Math.min(this.H / 760, this.W / 1050);
    this.u = Math.max(.7, Math.min(this.W / 820, this.H / 400, 1.7));
  }

  // ---------- the camera: top-down or isometric ----------
  // world (x, y, height z) -> screen (CSS px) for this frame's camera
  toScreen(x, y, z = 0) {
    const s = this.scale, v = this.vw, dx = x - v.cx, dy = y - v.cy;
    if (this.iso) return [this.W / 2 + v.sx + (dx - dy) * ISO_K * s, this.H / 2 + v.sy + (dx + dy) * ISO_K * .5 * s - z * ISO_Z * s];
    return [this.W / 2 + v.sx + dx * s, this.H / 2 + v.sy + dy * s - z * .55 * s];
  }
  // screen (CSS px) -> the world point on the plane at height z
  toWorld(X, Y, z = 0) {
    const s = this.scale, v = this.vw, u = X - this.W / 2 - v.sx, w = Y - this.H / 2 - v.sy + z * (this.iso ? ISO_Z : .55) * s;
    if (!this.iso) return [v.cx + u / s, v.cy + w / s];
    const a = u / (ISO_K * s), b = w / (ISO_K * .5 * s); return [v.cx + (a + b) / 2, v.cy + (b - a) / 2];
  }
  // a direction on screen (stick, keys, mouse offset) -> the world direction that looks the same, same length
  dirToWorld(sx, sy) {
    if (!this.iso) return [sx, sy];
    const m = Math.hypot(sx, sy); if (!m) return [0, 0];
    const x = sx + 2 * sy, y = 2 * sy - sx, l = Math.hypot(x, y); return [x / l * m, y / l * m];
  }
  // a screen offset -> the world distance it covers on the ground
  distToWorld(sx, sy) { const [ax, ay] = this.toWorld(0, 0), [bx, by] = this.toWorld(sx, sy); return Math.hypot(bx - ax, by - ay); }
  // a world direction as an angle on screen (HUD arrows, muzzle flashes)
  scrAng(a) { return this.iso ? Math.atan2((Math.cos(a) + Math.sin(a)) * .5, Math.cos(a) - Math.sin(a)) : a; }
  // the 8-direction sprite for a world facing: the iso camera looks down the world's diagonal
  sprAng(a) { return this.iso ? a + Math.PI / 4 : a; }
  // draw world coordinates flat on the ground (or on a plane lifted to height z)
  worldXf(c, z = 0) {
    const s = this.scale, d = this.dpr, [X, Y] = this.toScreen(0, 0, z);
    if (this.iso) c.setTransform(d * ISO_K * s, d * ISO_K * .5 * s, -d * ISO_K * s, d * ISO_K * .5 * s, d * X, d * Y);
    else c.setTransform(d * s, 0, 0, d * s, d * X, d * Y);
  }
  // draw upright, unskewed art: world-space point (ax, ay) lands on the ground spot (x, y) lifted by z, scaled by k
  billboard(c, x, y, z = 0, ax = x, ay = y, k = 1) {
    const [X, Y] = this.toScreen(x, y, z), m = this.scale * k, d = this.dpr;
    c.setTransform(d * m, 0, 0, d * m, d * (X - ax * m), d * (Y - ay * m));
  }
  // one side of a block: an image stretched over the plane through three world points (its top-left, top-right, bottom-left)
  face(img, p0, p1, p2) {
    const [src, sx, sy, w, h] = Array.isArray(img) ? img : [img, 0, 0, img.width, img.height];
    const c = this.c, d = this.dpr, [ax, ay] = this.toScreen(...p0), [bx, by] = this.toScreen(...p1), [qx, qy] = this.toScreen(...p2);
    c.setTransform(d * (bx - ax) / w, d * (by - ay) / w, d * (qx - ax) / h, d * (qy - ay) / h, d * ax, d * ay);
    c.drawImage(src, sx, sy, w, h, -.35 * w / 32, -.35 * h / 32, w * (1 + .7 / 32), h * (1 + .7 / 32)); // a hair of overlap hides seams between sides
  }
  // the textures for iso blocks (each side shaded) and the list of blocks that can ever be seen
  buildIso() {
    const th = currentMap.theme, mk = (w, h) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const k = t.getContext('2d'); k.imageSmoothingEnabled = false; return [t, k]; };
    const shade = (src, wash, washA, dark) => {
      const [t, k] = mk(src.w, src.h);
      if (src.img) k.drawImage(src.img, src.x, src.y, src.w, src.h, 0, 0, src.w, src.h); else { k.fillStyle = src.col; k.fillRect(0, 0, src.w, src.h); }
      k.globalCompositeOperation = 'source-atop';
      if (wash) { k.globalAlpha = washA; k.fillStyle = wash; k.fillRect(0, 0, src.w, src.h); k.globalAlpha = 1; }
      if (dark) { k.fillStyle = `rgba(20,8,40,${dark})`; k.fillRect(0, 0, src.w, src.h); }
      return t;
    };
    const set = (src, wash, washA = .3) => ({ top: shade(src, wash, washA * .8, 0), s: shade(src, wash, washA, .3), e: shade(src, wash, washA, .5) });
    const it = key => { const r = this.pxOn && PX.pack.items[key]; return r ? { img: PX.img['items.png'], x: r[0], y: r[1], w: r[2], h: r[3] } : null; };
    const wt = this.pxOn && wallTex(currentMap.id);
    this.isoTex = {
      '#': wt ? set({ img: wt.img, x: wt.x, y: wt.y, w: wt.s, h: wt.s }, th.wallHi || th.wallTop, .32) : { top: shade({ w: 4, h: 4, col: th.wallTop }), s: shade({ w: 4, h: 4, col: th.wallFace }), e: shade({ w: 4, h: 4, col: th.wallFace }, 0, 0, .25) },
      c: set(it('crate_' + currentMap.id) || { w: 4, h: 4, col: th.crate }, null),
      p: set(it('planks') || { w: 4, h: 4, col: '#c98a4b' }, null),
      d: set(it('door') || { w: 4, h: 4, col: '#a8692f' }, null),
    };
    // sheet-metal duct sides (plain, and with the open mouth) and its see-through grated top
    const steel = (mouth) => { const [t, k] = mk(TILE, DUCT_H);
      k.fillStyle = '#8a94a8'; k.fillRect(0, 0, TILE, DUCT_H); k.fillStyle = '#c3cbdb'; k.fillRect(0, 0, TILE, 2); k.fillStyle = 'rgba(0,0,0,.25)'; k.fillRect(0, DUCT_H - 10, TILE, 10);
      if (this.pxOn && ductSide(k, 0, 0, TILE, DUCT_H)) { if (mouth) { k.fillStyle = '#0d0c14'; k.fillRect(10, 6, TILE - 20, DUCT_H - 6); } return t; }
      if (mouth) { k.fillStyle = '#0d0c14'; k.fillRect(10, 6, TILE - 20, DUCT_H - 6); }
      else { k.fillStyle = '#4a5262'; for (let i = 6; i < TILE; i += 16) k.fillRect(i, 6, 2, DUCT_H - 14); }
      return t; };
    const grate = (along) => { const [t, k] = mk(TILE, TILE);
      if (this.pxOn && ductGrate(k, 0, 0, TILE, TILE, along)) return t;
      for (let i = 4; i < TILE; i += 9) { k.fillStyle = 'rgba(150,160,182,.82)'; along ? k.fillRect(i, 10, 4, TILE - 20) : k.fillRect(10, i, TILE - 20, 4); }
      k.fillStyle = '#8a94a8'; if (along) { k.fillRect(0, 0, TILE, 10); k.fillRect(0, TILE - 10, TILE, 10); } else { k.fillRect(0, 0, 10, TILE); k.fillRect(TILE - 10, 0, 10, TILE); }
      return t; };
    const dk = (src, a) => shade({ img: src, x: 0, y: 0, w: src.width, h: src.height }, null, 0, a);
    this.isoDuctTex = { s: dk(steel(false), .1), sm: dk(steel(true), .1), e: dk(steel(false), .3), em: dk(steel(true), .3), ga: grate(true), gv: grate(false) };
    this.isoArt = new Map();
    // walls buried deep in the border never show next to a floor: skip them. Trees and rocks stay flat ground
    // (their sprites stand on it)
    this.isoBlocks = [];
    const L = this.level;
    // pitched roofs over houses: the ridge along the long side, rising above the walls; each house tile draws its slice
    this.isoRoof = new Map();
    const rtex = this.pxOn && deco(currentMap.id, 'roof'), gtex = this.pxOn && deco(currentMap.id, 'facade');
    if (L && rtex) {
      const src = { img: rtex.img, x: rtex.x, y: rtex.y, w: rtex.w, h: rtex.h };
      // the slope facing the camera lit, the one facing away and the gable in shade
      const tx = { front: shade(src, null, 0, 0), back: shade(src, null, 0, .38) };
      if (gtex) { const g = { img: gtex.img, x: gtex.x, y: gtex.y, w: gtex.w, h: gtex.h - 12 }; tx.gs = shade(g, null, 0, .3); tx.ge = shade(g, null, 0, .5); }
      for (const rc of L.rects) {
        if (rc.feat !== 'house') continue;
        const alongX = rc.x1 - rc.x0 >= rc.y1 - rc.y0;
        let h = 0; for (let y = rc.y0; y <= rc.y1; y++) for (let x = rc.x0; x <= rc.x1; x++) h = Math.max(h, blockH('#', x, y));
        const span = (alongX ? rc.y1 - rc.y0 + 1 : rc.x1 - rc.x0 + 1) * TILE / 2;
        const roof = { rc, alongX, h, span, rise: Math.min(84, span * .72), mid: alongX ? (rc.y0 + rc.y1 + 1) * TILE / 2 : (rc.x0 + rc.x1 + 1) * TILE / 2, tx, stand: new Map() };
        // dormers along the front slope (every other tile on a long house) and a chimney behind the ridge, each drawn
        // with the roof slice of the tile it stands on
        if (alongX) {
          const dm = deco(currentMap.id, 'dormer'), ch = deco(currentMap.id, 'chimney'), at = (wx, u, d, sc) => {
            const k = Math.floor(u / TILE) * MW + Math.floor(wx / TILE); (roof.stand.get(k) || roof.stand.set(k, []).get(k)).push({ wx, u, d, sc }); };
          if (dm && rc.x1 - rc.x0 >= 2) for (let x = rc.x0 + 1; x < rc.x1; x += 2) at((x + .5) * TILE, roof.mid + span * .45, dm, 1.8);
          if (ch) at((rc.x0 + .5 + rc.seed % (rc.x1 - rc.x0 + 1)) * TILE, roof.mid - span * .3, ch, 1.7);
        }
        for (let y = rc.y0; y <= rc.y1; y++) for (let x = rc.x0; x <= rc.x1; x++) if (tileAt(x, y) === '#') this.isoRoof.set(y * MW + x, roof);
      }
    }
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const t = tileAt(x, y); if (t !== '#' && t !== 'c' && t !== 'p' && t !== 'd') continue;
      if (t === '#' && L && L.nat(x, y)) continue;
      if (t === '#' && !this.isoRoof.has(y * MW + x)) { let near = false; for (let oy = -3; oy <= 3 && !near; oy++) for (let ox = -3; ox <= 3; ox++) { const q = tileAt(x + ox, y + oy); if (q && (q !== '#' || (L && L.nat(x + ox, y + oy)))) { near = true; break; } } if (!near) continue; }
      this.isoBlocks.push({ x, y });
    }
  }
  // one raised block (wall, crate, planks, closed door): the sides you can see, the top, and an ink rim on open edges
  isoBlock(x, y, t, alpha, g) {
    const c = this.c, T = TILE, x0 = x * T, y0 = y * T, h = blockH(t, x, y), ins = t === 'c' ? 5 : t === 'p' ? 2 : 0, wall = t === '#';
    const art = wall && this.isoArt.get(y * MW + x), tex = art || this.isoTex[t], L = this.level;
    const W = (xx, yy) => tileAt(xx, yy) === '#' && !(L && L.nat(xx, yy));
    const WH = (xx, yy) => W(xx, yy) ? blockH('#', xx, yy) : 0;   // a neighbouring wall's height (0: none)
    const ax = x0 + ins, ay = y0 + ins, bx = x0 + T - ins, by = y0 + T - ins;
    const openS = !wall || WH(x, y + 1) < h, openE = !wall || WH(x + 1, y) < h;
    c.globalAlpha = alpha;
    // a wall face keeps the art's scale: a low wall shows the bottom of it, a tall one adds the top of it again above
    const side = (tx, p, q) => {
      if (!wall || h === ISO_WALL[1]) { this.face(tx, [...p, h], [...q, h], [...p, 0]); return; }
      const [src, sx, sy, sw, sh] = Array.isArray(tx) ? tx : [tx, 0, 0, tx.width, tx.height], H0 = ISO_WALL[1];
      if (h < H0) { const k = h / H0; this.face([src, sx, sy + sh * (1 - k), sw, sh * k], [...p, h], [...q, h], [...p, 0]); return; }
      this.face(tx, [...p, H0], [...q, H0], [...p, 0]);
      const k = (h - H0) / H0; this.face([src, sx, sy, sw, sh * k], [...p, h], [...q, h], [...p, H0]);
    };
    if (openS) side(tex.s, [ax, by], [bx, by]);
    if (openE) side(tex.e, [bx, by], [bx, ay]);
    const roof = wall && this.isoRoof && this.isoRoof.get(y * MW + x);
    if (roof) this.isoRoofSlice(roof, x, y, alpha); else this.face(tex.top, [ax, ay, h], [bx, ay, h], [ax, by, h]);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const line = (p, q) => { const [px, py] = this.toScreen(...p), [qx, qy] = this.toScreen(...q); c.moveTo(px, py); c.lineTo(qx, qy); };
    c.beginPath(); c.strokeStyle = INK; c.lineCap = 'round'; c.lineWidth = Math.max(1, 2.4 * this.scale); c.globalAlpha = alpha * .6;
    if (roof) { // the eaves along open sides and the walls' corners; the roof outlines itself
      if (openS) { line([ax, by, h], [bx, by, h]); line([ax, by, h], [ax, by, 0]); }
      if (openE) { line([bx, ay, h], [bx, by, h]); line([bx, ay, h], [bx, ay, 0]); }
      if (openS && openE) line([bx, by, h], [bx, by, 0]);
      c.stroke(); c.globalAlpha = 1; return;
    }
    if (openS) { line([ax, by, h], [bx, by, h]); line([ax, by, h], [ax, by, 0]); }
    if (openE) { line([bx, ay, h], [bx, by, h]); line([bx, ay, h], [bx, ay, 0]); }
    if (openS && openE) line([bx, by, h], [bx, by, 0]);
    if (!wall || WH(x, y - 1) !== h) line([ax, ay, h], [bx, ay, h]);
    if (!wall || WH(x - 1, y) !== h) line([ax, ay, h], [ax, by, h]);
    c.stroke();
    // planks crack as they take damage
    const hp = t === 'p' && g.tileHp && g.tileHp.has(x + ',' + y) ? g.tileHp.get(x + ',' + y) / RULES.plankHp : 1;
    if (hp < .99) {
      this.worldXf(c, h); c.globalAlpha = alpha; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath();
      const n = hp < .35 ? 4 : hp < .7 ? 2 : 1;
      for (let i = 0; i < n; i++) { const sx = x0 + 12 + ((x * 17 + i * 23) % 40), sy = y0 + 8 + ((y * 13 + i * 19) % 36); c.moveTo(sx, sy); c.lineTo(sx + 10, sy + 9); c.lineTo(sx + 4, sy + 18); }
      c.stroke(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
    c.globalAlpha = 1;
  }
  // the roof's height at a world point
  roofZ(r, wx, wy) { return r.h + r.rise * Math.max(0, 1 - Math.abs((r.alongX ? wy : wx) - r.mid) / r.span); }
  // one house tile's slice of its pitched roof: the slope(s) over it (split at the ridge), the gable end if the tile is
  // at the visible end of the ridge, and ink along the ridge and the gable's edges
  isoRoofSlice(r, x, y, alpha) {
    const c = this.c, T = TILE, ax = x * T, ay = y * T, bx = ax + T, by = ay + T, top = r.h + r.rise, rc = r.rc;
    const a0 = r.alongX ? ay : ax, a1 = a0 + T, cuts = r.mid > a0 && r.mid < a1 ? [a0, r.mid, a1] : [a0, a1];
    const z = v => r.h + r.rise * Math.max(0, 1 - Math.abs(v - r.mid) / r.span);
    c.globalAlpha = alpha;
    for (let i = 0; i < cuts.length - 1; i++) {
      const u0 = cuts[i], u1 = cuts[i + 1], img = u1 <= r.mid ? r.tx.back : r.tx.front, ih = img.height, sy = (u0 - a0) / T * ih, sh = (u1 - u0) / T * ih;
      if (r.alongX) this.face([img, 0, sy, img.width, sh], [ax, u0, z(u0)], [bx, u0, z(u0)], [ax, u1, z(u1)]);
      else this.face([img, 0, sy, img.width, sh], [u0, ay, z(u0)], [u0, by, z(u0)], [u1, ay, z(u1)]);
    }
    for (const st of r.stand.get(y * MW + x) || []) { this.billboard(c, st.wx, st.u, z(st.u)); drawDeco(c, st.d, st.wx, st.u, st.sc, false, 0, false); }
    // the gable: wall material in the triangle under the roof at the end facing the camera (east, or south)
    const gable = r.alongX ? x === rc.x1 : y === rc.y1, pts = [];
    if (gable) {
      if (r.alongX) { pts.push([bx, ay, r.h], [bx, by, r.h], [bx, by, z(by)]); if (cuts.length > 2) pts.push([bx, r.mid, top]); pts.push([bx, ay, z(ay)]); }
      else { pts.push([ax, by, r.h], [bx, by, r.h], [bx, by, z(bx)]); if (cuts.length > 2) pts.push([r.mid, by, top]); pts.push([ax, by, z(ax)]); }
      const g = r.alongX ? r.tx.ge : r.tx.gs;
      if (g) {
        c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.beginPath(); pts.forEach((p, i) => { const [X, Y] = this.toScreen(...p); i ? c.lineTo(X, Y) : c.moveTo(X, Y); }); c.closePath(); c.clip();
        // the wall texture at its own scale, stacked up from the eaves
        for (let zz = r.h; zz < top; zz += T * g.height / g.width) {
          if (r.alongX) this.face(g, [bx, by, zz + T * g.height / g.width], [bx, ay, zz + T * g.height / g.width], [bx, by, zz]);
          else this.face(g, [ax, by, zz + T * g.height / g.width], [bx, by, zz + T * g.height / g.width], [ax, by, zz]);
        }
        c.restore();
      }
    }
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const line = (p, q) => { const [px, py] = this.toScreen(...p), [qx, qy] = this.toScreen(...q); c.moveTo(px, py); c.lineTo(qx, qy); };
    c.beginPath(); c.strokeStyle = INK; c.lineCap = 'round'; c.lineWidth = Math.max(1, 2.4 * this.scale); c.globalAlpha = alpha * .7;
    if (cuts.length > 2 || r.mid === a1) { if (r.alongX) line([ax, r.mid, top], [bx, r.mid, top]); else line([r.mid, ay, top], [r.mid, by, top]); } // the ridge
    if (gable) for (let i = 2; i < pts.length; i++) line(pts[i], pts[(i + 1) % pts.length] && i + 1 < pts.length ? pts[i + 1] : pts[0]);
    // the eave along the roof's front edge, where the slope meets the wall
    if (r.alongX ? y === rc.y1 : x === rc.x1) { if (r.alongX) line([ax, by, r.h], [bx, by, r.h]); else line([bx, ay, r.h], [bx, by, r.h]); }
    c.stroke();
  }
  // a trooper standing up in the iso view (classic graphics stay flat, top-down)
  isoTrooper(e, g, a, mine, bare = false) {
    const c = this.c;
    if (!this.pxOn) { this.trooper(e, g, a, mine, bare); return; }
    const a0 = e.ang; e.ang = this.sprAng(a0);
    try { c.save(); this.billboard(c, e.x, e.y, 0, e.x, e.y + 35, ISO_SPR); this.trooper(e, g, a, mine, bare); c.restore(); }
    finally { e.ang = a0; }
  }
  // iso: walls, crates, planks, doors, vent grates, troopers, bodies, the charge and grenades, back to front
  isoPass(g, items, v) {
    const c = this.c, T = TILE, W = this.W, H = this.H, sc = this.scale;
    for (const b of this.isoBlocks) {
      const t = tileAt(b.x, b.y); if (!ISO_H[t]) continue; // planks get broken, doors opened
      const [X, Y] = this.toScreen((b.x + .5) * T, (b.y + .5) * T);
      if (X < -160 * sc || X > W + 160 * sc || Y < -160 * sc || Y > H + 260 * sc) continue;
      items.push({ d: (b.x + b.y + 1.5) * T, b, t, X, Y });
    }
    if (this.dyn) for (const d of this.dyn) if (tileAt(d.x, d.y) === 'v') items.push({ d: (d.x + d.y + 2) * T - 2, f: () => { if (this.pxOn) this.isoDuct(d.x, d.y); else { this.worldXf(c, 22); this.drawDynamic(g, d.y, true, d); } } });
    // trees and rocks stand up; roof clutter sits on its building's top
    const prop = (s, z, dep) => {
      const [X, Y] = this.toScreen(s.x, s.y, z), w = s.d.w * s.sc * sc, h = s.d.h * s.sc * sc;
      if (X < -w || X > W + w || Y < 0 || Y > H + h) return;
      items.push({ d: dep, X, Y, w, h, f: () => {
        if (!z) { this.worldXf(c); c.fillStyle = 'rgba(20,10,35,.3)'; c.beginPath(); c.ellipse(s.x + 3, s.y - 3, s.d.w * s.sc * .38, s.d.w * s.sc * .38, 0, 0, 7); c.fill(); }
        this.billboard(c, s.x, s.y, z); drawDeco(c, s.d, s.x, s.y, s.sc, s.flip, s.tint, false);
      } });
    };
    if (this.pxOn) {
      for (const s of this.decoStands || []) prop(s, 0, s.x + s.y);
      for (const s of this.roofProps || []) prop(s, blockH('#', Math.floor(s.x / T), Math.floor(s.y / T)), (Math.floor(s.x / T) + Math.floor(s.y / T) + 1.5) * T + 1);
    }
    items.sort((p, q) => p.d - q.d);
    // blocks in front of the viewer that would hide them fade out
    let box = null, vd = 0;
    if (v && v.alive) { const [X, Y] = this.toScreen(v.x, v.y); box = [X - 36 * sc, Y - 120 * sc, X + 36 * sc, Y + 8 * sc]; vd = v.x + v.y; }
    const half = ISO_K * T * sc;
    for (const it of items) {
      if (it.b) {
        let a = 1;
        if (box && it.d > vd + 10) {
          const rf = this.isoRoof && this.isoRoof.get(it.b.y * MW + it.b.x), top = it.Y - (rf ? rf.h + rf.rise : blockH(it.t, it.b.x, it.b.y)) * ISO_Z * sc;
          if (it.X + half > box[0] && it.X - half < box[2] && it.Y + half * .5 > box[1] && top - half * .5 < box[3]) a = .32;
        }
        this.isoBlock(it.b.x, it.b.y, it.t, a, g);
      } else {
        c.save(); this.worldXf(c);
        // tall scenery in front of the viewer fades too
        if (it.w && box && it.d > vd + 10 && it.X + it.w / 2 > box[0] && it.X - it.w / 2 < box[2] && it.Y > box[1] && it.Y - it.h < box[3]) c.globalAlpha = .32;
        it.f(); c.restore();
      }
    }
  }

  // ---------- static map art ----------
  loadMap() {
    this.buildMap(); this.buildMini();
    this.dyn = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const o = currentMap.rows[y][x]; if (o === 'p' || o === 'd' || o === 'v') this.dyn.push({ x, y, o }); }
    this.cam.x = MW * TILE / 2; this.cam.y = MH * TILE / 2;
    this.fx.length = 0; this.decals.length = 0; this.vis.clear(); this.bodies = [];
  }
  buildMap() {
    const w = MW * TILE, h = MH * TILE, th = currentMap.theme;
    // reuse the two big canvases between maps to keep mobile memory flat
    const fl = this.floor || (this.floor = document.createElement('canvas')); fl.width = w; fl.height = h;
    const wl = this.walls || (this.walls = document.createElement('canvas')); wl.width = w; wl.height = h + Math.max(WALL_H, WALL_LIFT);
    const c = fl.getContext('2d'), rnd = seeded(7);
    c.clearRect(0, 0, w, h);
    this.level = this.pxOn ? analyze(tileAt, MW, MH, (x, y) => { const t = tileAt(x, y); return (t === 'A' || t === 'B') && !!SITES[t]; }, currentMap.id) : null;
    this.buildIso();
    const pix = this.pxOn && paintTiles(c, currentMap.id, MW, MH, TILE, tileAt, false, 2);
    if (pix) {
      paintHalf(c, currentMap.id + '_path', MW, MH, TILE, this.level.pv, (x, y) => tileAt(x, y) === 'w');
      this.natureGround(c);
    }
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const t = tileAt(x, y), px = x * TILE, py = y * TILE;
      if (pix) { if (t === 'T' || t === 'D') { c.fillStyle = t === 'T' ? 'rgba(255,140,60,.16)' : 'rgba(60,200,190,.18)'; c.fillRect(px, py, TILE, TILE); } continue; }
      c.fillStyle = th.floor[(x + y) % 2]; c.fillRect(px, py, TILE, TILE);
      if (t === 'T' || t === 'D') { c.fillStyle = t === 'T' ? 'rgba(255,140,60,.16)' : 'rgba(60,200,190,.18)'; c.fillRect(px, py, TILE, TILE); }
      if (t === '.' && rnd() < .16) {
        c.fillStyle = th.speck;
        for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(px + 8 + rnd() * 48, py + 8 + rnd() * 48, 2 + rnd() * 3, 0, 7); c.fill(); }
      }
    }
    // vent floors and one-way drops
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const t = tileAt(x, y), px = x * TILE, py = y * TILE;
      if (t === 'v' && pix) { this.ductBase(c, x, y); continue; }
      if (t === 'v') { c.fillStyle = '#2b2740'; c.fillRect(px, py, TILE, TILE); }
      if ((t === 'n' || t === 's') && pix) { this.stairs(c, x, y, t === 'n'); continue; }
      if (t === 'n' || t === 's') {
        const up = t === 'n';
        c.fillStyle = 'rgba(26,19,51,.22)'; c.fillRect(px, up ? py : py + TILE - 12, TILE, 12); // the lip of the drop
        c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round';
        for (const off of [-10, 10]) { const cy = py + TILE / 2 + off; c.beginPath(); c.moveTo(px + 18, cy + (up ? 7 : -7)); c.lineTo(px + TILE / 2, cy + (up ? -7 : 7)); c.lineTo(px + TILE - 18, cy + (up ? 7 : -7)); c.stroke(); }
      }
    }
    if (pix) this.floorDetail(c, th);
    // sites
    for (const s of Object.values(SITES)) {
      const x = s.x0 * TILE, y = s.y0 * TILE, sw = (s.x1 - s.x0 + 1) * TILE, sh = (s.y1 - s.y0 + 1) * TILE;
      if (pix) { this.siteDecal(c, s, x, y, sw, sh, th); continue; }
      c.save(); rr(c, x + 6, y + 6, sw - 12, sh - 12, 22); c.clip();
      if (pix) c.globalAlpha = .38;
      c.fillStyle = th.site; c.fillRect(x, y, sw, sh); c.globalAlpha = 1;
      c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 16;
      for (let i = -sh; i < sw; i += 46) { c.beginPath(); c.moveTo(x + i, y + sh); c.lineTo(x + i + sh, y); c.stroke(); }
      c.restore();
      rr(c, x + 6, y + 6, sw - 12, sh - 12, 22); c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
      c.font = `150px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 14; c.strokeStyle = INK; c.lineJoin = 'round'; c.strokeText(s.id, s.cx, s.cy + 8);
      c.fillStyle = '#fff6dc'; c.fillText(s.id, s.cx, s.cy + 8);
    }
    // lava glows onto the floor around it
    if (th.lava) for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (tileAt(x, y) !== 'w') continue;
      const px = (x + .5) * TILE, py = (y + .5) * TILE, gr = c.createRadialGradient(px, py, 10, px, py, 110);
      gr.addColorStop(0, 'rgba(255,120,40,.22)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
      c.fillStyle = gr; c.fillRect(px - 110, py - 110, 220, 220);
    }
    // night maps: pools of lamp light along the walls
    if (th.lamps) {
      const lr = seeded(31); let placed = 0;
      for (let tries = 0; tries < 4000 && placed < 22; tries++) {
        const x = 1 + Math.floor(lr() * (MW - 2)), y = 1 + Math.floor(lr() * (MH - 2));
        if (tileAt(x, y) !== '.' || !(tileAt(x, y - 1) === '#' || tileAt(x - 1, y) === '#' || tileAt(x + 1, y) === '#')) continue;
        placed++;
        const px = (x + .5) * TILE, py = (y + .5) * TILE, gr = c.createRadialGradient(px, py, 6, px, py, 170);
        gr.addColorStop(0, 'rgba(255,214,130,.32)'); gr.addColorStop(.5, 'rgba(255,200,110,.12)'); gr.addColorStop(1, 'rgba(255,200,110,0)');
        c.fillStyle = gr; c.fillRect(px - 170, py - 170, 340, 340);
        c.fillStyle = '#fff3c4'; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(px, py, 6, 0, 7); c.fill(); c.stroke();
      }
    }
    // water
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (pix || tileAt(x, y) !== 'w') continue;
      const px = x * TILE, py = y * TILE, n = (dx, dy) => tileAt(x + dx, y + dy) === 'w';
      c.fillStyle = th.water; c.fillRect(px, py, TILE, TILE);
      c.fillStyle = th.waterHi || 'rgba(255,255,255,.5)'; rr(c, px + 12 + rnd() * 20, py + 14 + rnd() * 30, 18, 5, 2.5); c.fill();
      c.strokeStyle = INK; c.lineWidth = 5; c.beginPath();
      if (!n(0, -1)) { c.moveTo(px, py); c.lineTo(px + TILE, py); } if (!n(0, 1)) { c.moveTo(px, py + TILE); c.lineTo(px + TILE, py + TILE); }
      if (!n(-1, 0)) { c.moveTo(px, py); c.lineTo(px, py + TILE); } if (!n(1, 0)) { c.moveTo(px + TILE, py); c.lineTo(px + TILE, py + TILE); }
      c.stroke();
    }
    // cast shadows
    if (pix) {
      // long shadows: the sun is up and to the left, so every block throws a shadow down and to the right. Drawn as
      // one mask so overlapping shadows don't stack up darker.
      const m = this.shadowMask || (this.shadowMask = document.createElement('canvas')); m.width = w; m.height = h;
      const q = m.getContext('2d'); q.fillStyle = '#000';
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        const t = tileAt(x, y); if ((t !== '#' && t !== 'c') || (t === '#' && this.level.nat(x, y))) continue;
        const px = x * TILE, py = y * TILE, L0 = t === 'c' ? 16 : 44;
        q.beginPath(); q.moveTo(px, py); q.lineTo(px + TILE, py); q.lineTo(px + TILE + L0, py + L0 * .45); q.lineTo(px + TILE + L0, py + TILE + L0 * .45); q.lineTo(px + L0, py + TILE + L0 * .45); q.lineTo(px, py + TILE); q.closePath(); q.fill();
      }
      c.save(); c.globalAlpha = .26; c.globalCompositeOperation = 'source-atop'; c.drawImage(m, 0, 0); c.restore();
    } else {
      c.fillStyle = 'rgba(60,30,90,.22)';
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const t = tileAt(x, y); if (t === '#' || t === 'c') c.fillRect(x * TILE + 12, y * TILE + 14, TILE, TILE); }
    }
    if (pix) {
      // Brawl Stars style blocks: the wall texture as a lit top lifted by WALL_H, a darker front face below it,
      // and ink outlines on the open edges. Drawn a row at a time later so troopers stand in front of / behind them.
      const k = wl.getContext('2d'); k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, wl.width, wl.height); k.translate(0, WALL_LIFT); this.wallLift = WALL_LIFT;
      k.imageSmoothingEnabled = false; k.lineJoin = 'round'; k.lineCap = 'round';
      const id = currentMap.id, L = this.level, st = STYLE[id] || STYLE.dustbowl, wr = seeded(97), jit = () => (wr() - .5) * .08;
      const wallT = wallTex(id), wildT = tileTex(id + '_wild') || wallT, isW = (x, y) => tileAt(x, y) === '#' && !L.nat(x, y), rimCol = texColor(wallT, .85);
      const T_ = n => tileTex(n) || wallT, featOf = (x, y) => { const r = L.R(x, y); return r >= 0 ? L.rects[r].feat : null; };
      const roofTex = rc => { const l = st.tex[rc.feat] || st.tex.house; return T_(Array.isArray(l) ? l[rc.roof % l.length] : l); };
      const NATURAL = new Set(['grove', 'rocks']);
      const topTex = (x, y) => { const kd = L.K(x, y); return kd === K_WILD ? wildT : kd === K_ROOF ? roofTex(L.rects[L.R(x, y)]) : wallT; };
      // distance (in tiles, up to 4) from each wall tile to the nearest non-wall tile
      const dmap = new Map(), depth = (x, y) => { const key = x + ',' + y; if (dmap.has(key)) return dmap.get(key); let d = 4;
        for (let r = 1; r < 4 && d === 4; r++) for (let yy = y - r; yy <= y + r && d === 4; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < MW && yy < MH && !isW(xx, yy)) { d = r; break; }
        dmap.set(key, d); return d; };
      // each building's front: where its door goes (a tile of its bottom row that opens onto plain floor)
      const doors = new Set();
      for (const rc of L.rects) {
        if (rc.feat !== 'house' && rc.feat !== 'hall') continue;
        const fr = seeded(rc.seed), opts = [];
        for (let x = rc.x0 + (rc.x1 > rc.x0 + 1 ? 1 : 0); x <= rc.x1 - (rc.x1 > rc.x0 + 1 ? 1 : 0); x++) { const below = tileAt(x, rc.y1 + 1); if (!isW(x, rc.y1 + 1) && '.ABTD'.includes(below)) opts.push(x); }
        if (opts.length && fr() < .85) doors.add(opts[(fr() * opts.length) | 0] + ',' + rc.y1);
      }
      const boxes = containerLayout(L);
      // one wall tile's art: its top (T0, TH tall) and, on an edge, its front face (F tall, ending at B). door: whether
      // a building's door may go on this face (the iso view also bakes east faces, which never get the door)
      const art = (k, x, y, px, T0, TH, edge, B, F, door = true) => {
          const kd = L.K(x, y), ft = kd === K_ROOF ? featOf(x, y) : null, nat = NATURAL.has(ft), tx = topTex(x, y);
          // which neighbours count as the same block: natural features merge with their own kind, buildings don't
          const same = (xx, yy) => L.K(xx, yy) === kd && (kd !== K_ROOF || (nat ? featOf(xx, yy) === ft : L.R(xx, yy) === L.R(x, y)));
          if (ft === 'containers') { containerTile(k, boxes, x, y, px, T0, TH, edge ? B - F : null, B); }
          else {
            { const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0, fx = hsh & 1 ? -1 : 1; // mirror by position so the repeat doesn't line up
              k.save(); k.translate(px + TILE / 2, 0); k.scale(fx, 1); k.drawImage(tx.img, tx.x, tx.y, tx.s, tx.s * Math.min(1, TH / TILE), -TILE / 2, T0, TILE, TH); k.restore(); }
            if (edge) {
              // the face is taller than one texture tile: stack it from the ground up. Wild ground and natural features
              // show their own rock / snow / foliage as a cliff or hedge; buildings and walls show the map's wall
              const fT = (kd === K_WILD && st.wildFace) || nat ? tx : wallT;
              const bld = ft === 'house' || ft === 'hall' || kd === K_WALL || kd === K_PILLAR;
              if (ft === 'house' || ft === 'hall') { const rc = L.rects[L.R(x, y)]; facadeTile(k, id, px, B - F, B, x === rc.x0, x === rc.x1, seeded(hash(x, y) % 9973 + 1)); }
              else if (kd === K_WALL || kd === K_PILLAR) facadeTile(k, id, px, B - F, B, !isW(x - 1, y), !isW(x + 1, y), seeded(hash(x, y) % 9973 + 1), true);
              else for (let yy = B; yy > B - F; yy -= TILE) { const hh = Math.min(TILE, yy - (B - F)); k.drawImage(fT.img, fT.x, fT.y + fT.s * (1 - hh / TILE), fT.s, fT.s * hh / TILE, px, yy - hh, TILE, hh); }
              { const gr = k.createLinearGradient(0, B - F, 0, B); gr.addColorStop(0, `rgba(26,14,48,${bld ? 0 : ft === 'grove' ? .6 : kd === K_WILD || nat ? .35 : .22})`); gr.addColorStop(1, `rgba(26,14,48,${bld ? .3 : ft === 'grove' ? .8 : .55})`); k.fillStyle = gr; k.fillRect(px, B - F, TILE, F); }
              k.fillStyle = 'rgba(26,14,48,.25)'; k.fillRect(px, B - 6, TILE, 6); // a little darker where it meets the ground
              const fr = seeded(hash(x, y) % 2147483646 + 1);
              if (ft === 'house' || ft === 'hall') { const rc = L.rects[L.R(x, y)]; faceDetail(k, st, px, B - F, B, x, rc.plan || (rc.plan = facePlan(rc, seeded(rc.seed + 7))), fr, door && doors.has(x + ',' + y)); }
              else if (kd === K_WALL && st.hazard && fr() < .5) hazard(k, px, B - 22, TILE, 12, deco(id, 'hazard'));
              else if (ft === 'grove') { /* the trees standing on the ground line cover it */ }
              else if (kd === K_WILD || nat) { // cracks and strata in the cliff; glowing seams on the volcano
                k.fillStyle = 'rgba(10,5,25,.22)'; for (let i = 0; i < 3; i++) k.fillRect(px + 6 + fr() * 50, B - F + 10 + fr() * (F - 30), 2 + fr() * 14, 2);
                if (st.lavaCracks) lavaCrack(k, px + 8 + fr() * 44, B - F + 14, F - 24, fr, false, deco(id, 'lava')); }
              if (ft !== 'grove') faceTop(k, st, px, B - F, fr);
            }
          }
          // depth: the wild ground darkens the further it is from the arena; each tile a touch lighter or darker
          if (kd === K_WILD) { const dist = depth(x, y); if (dist > 1) { k.fillStyle = `rgba(14,8,30,${Math.min(.3, .06 + dist * .06)})`; k.fillRect(px, T0, TILE, TH); } }
          if (ft === 'grove') { k.fillStyle = 'rgba(8,24,16,.5)'; k.fillRect(px, T0, TILE, TH); } // the shade under the trees
          if (ft !== 'containers') { const j = jit(); k.fillStyle = j > 0 ? `rgba(255,255,255,${j})` : `rgba(10,5,25,${-j})`; k.fillRect(px, T0, TILE, TH); }
          if ((kd === K_WILD || nat) && st.lavaCracks && (hash(x, y) & 7) === 0) lavaCrack(k, px + 10 + (hash(y, x) % 40), T0 + 8, TH - 16, seeded(hash(x, y) % 9999 + 1), true, deco(id, 'lava'));
          // flat roofs: a parapet round the building; walls and pillars: a lighter capstone (houses get their pitched
          // roof shading afterwards, across the whole building)
          const sides = { n: !same(x, y - 1), s: !same(x, y + 1), w: !same(x - 1, y), e: !same(x + 1, y) };
          if (ft === 'hall') parapet(k, sides, px, T0, TILE, TH, rimCol, deco(id, 'cap'));
          else if (kd === K_WALL || kd === K_PILLAR) wallCap(k, id, px, T0, TILE, TH, sides);
          else if (nat || kd === K_WILD) { k.fillStyle = 'rgba(20,10,35,.32)'; // a seam where a grove / outcrop meets a building or the wild
            if (sides.n && isW(x, y - 1)) k.fillRect(px, T0, TILE, 3); if (sides.w && isW(x - 1, y)) k.fillRect(px, T0, 3, TH); if (sides.e && isW(x + 1, y)) k.fillRect(px + TILE - 3, T0, 3, TH); }
          if (st.snow && kd !== K_WILD && ft !== 'house' && !isW(x, y - 1)) snowCap(k, px, T0, TILE, deco(id, 'snow'));
          k.fillStyle = 'rgba(255,255,255,.2)';
          if (!isW(x, y - 1)) k.fillRect(px, T0, TILE, 5);
          if (!isW(x - 1, y)) k.fillRect(px, T0, 4, TH);
          if (!isW(x + 1, y)) { k.fillStyle = 'rgba(14,8,30,.25)'; k.fillRect(px + TILE - 4, T0, 4, TH); }
          k.strokeStyle = INK; k.lineWidth = 4; k.beginPath();
          if (!isW(x, y - 1)) { k.moveTo(px, T0); k.lineTo(px + TILE, T0); }
          if (edge) { k.moveTo(px, B - F); k.lineTo(px + TILE, B - F); k.moveTo(px, B); k.lineTo(px + TILE, B); }
          if (!isW(x - 1, y)) { k.moveTo(px, T0); k.lineTo(px, !edge ? B - WALL_LIFT : B); }
          if (!isW(x + 1, y)) { k.moveTo(px + TILE, T0); k.lineTo(px + TILE, !edge ? B - WALL_LIFT : B); }
          k.stroke();
      };
      for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        const t = tileAt(x, y), px = x * TILE, py = y * TILE;
        if (t === '#' && L.nat(x, y)) continue; // ground-level scenery: trees and rocks are planted later
        if (t === '#') {
          const edge = !isW(x, y + 1), F = edge ? WALL_FACE : WALL_LIFT; // the front edge's top is shorter: its face is taller
          art(k, x, y, px, py - WALL_LIFT, edge ? TILE + WALL_LIFT - F : TILE, edge, py + TILE, F);
        } else if (t === 'c') this.pxBlock(k, 'crate_' + currentMap.id, px, py, 4, 14, 'rgba(26,14,48,.45)', 0, (TILE - 8 + 14) / 2); // a cube: front as tall as the top
      }
      for (const rc of L.rects) if (rc.feat === 'house') house(k, rc, id, isW, TILE, WALL_LIFT, WALL_FACE);
      this.dressWalls(k, L, id, isW);
      // iso: bake each visible block's top, south face and east face (same art, a square face) at the art's own
      // 32px resolution: [top | south | east] side by side
      // the face is baked as tall as the top-down art's own front face (WALL_FACE), and ISO_H['#'] matches it on screen
      const S = 64, FH = WALL_FACE, fo = FH / 2, half = document.createElement('canvas'); half.width = S; half.height = S + FH; const hk = half.getContext('2d');
      for (const b of this.isoBlocks) {
        if (tileAt(b.x, b.y) !== '#') continue;
        const out = document.createElement('canvas'); out.width = 96; out.height = Math.max(32, fo); const ok = out.getContext('2d'); ok.imageSmoothingEnabled = false;
        for (const [i, door] of [[0, true], [1, false]]) {
          hk.setTransform(1, 0, 0, 1, 0, 0); hk.clearRect(0, 0, S, S + FH); hk.imageSmoothingEnabled = false; hk.lineJoin = 'round'; hk.lineCap = 'round';
          art(hk, b.x, b.y, 0, 0, S, true, S + FH, FH, door);
          if (!i) ok.drawImage(half, 0, 0, S, S, 0, 0, 32, 32);
          ok.drawImage(half, 0, S, S, FH, 32 + i * 32, 0, 32, fo);
        }
        ok.globalCompositeOperation = 'source-atop'; ok.fillStyle = 'rgba(20,8,40,.08)'; ok.fillRect(32, 0, 32, fo); ok.fillStyle = 'rgba(20,8,40,.28)'; ok.fillRect(64, 0, 32, fo);
        this.isoArt.set(b.y * MW + b.x, { top: [out, 0, 0, 32, 32], s: [out, 32, 0, 32, fo], e: [out, 64, 0, 32, fo] });
      }
      this.wallsEmpty = true; return;
    }
    this.wallsEmpty = false; this.wallLift = WALL_H;

    // walls + crates (drawn above characters for a little depth)
    const k = wl.getContext('2d'); k.clearRect(0, 0, wl.width, wl.height); k.translate(0, WALL_H); k.lineJoin = 'round'; k.lineCap = 'round';
    const isW = (x, y) => tileAt(x, y) === '#';
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const t = tileAt(x, y), px = x * TILE, py = y * TILE;
      if (t === '#') {
        if (!isW(x, y + 1)) { k.fillStyle = th.wallFace; k.fillRect(px, py + TILE - WALL_H, TILE, WALL_H); }
        k.fillStyle = th.wallTop; k.fillRect(px, py - WALL_H, TILE, TILE);
        k.fillStyle = th.wallHi;
        if (!isW(x, y - 1)) k.fillRect(px, py - WALL_H, TILE, 7);
        if (rnd() < .3) { k.fillStyle = 'rgba(255,255,255,.1)'; rr(k, px + 10 + rnd() * 20, py - WALL_H + 14 + rnd() * 20, 22, 10, 5); k.fill(); }
        k.strokeStyle = INK; k.lineWidth = 5; k.beginPath();
        const T0 = py - WALL_H, B = py + TILE;
        if (!isW(x, y - 1)) { k.moveTo(px, T0); k.lineTo(px + TILE, T0); }
        if (!isW(x, y + 1)) { k.moveTo(px, B - WALL_H); k.lineTo(px + TILE, B - WALL_H); k.moveTo(px, B); k.lineTo(px + TILE, B); }
        if (!isW(x - 1, y)) { k.moveTo(px, T0); k.lineTo(px, isW(x, y + 1) ? B - WALL_H : B); }
        if (!isW(x + 1, y)) { k.moveTo(px + TILE, T0); k.lineTo(px + TILE, isW(x, y + 1) ? B - WALL_H : B); }
        k.stroke();
      } else if (t === 'c') {
        const i = 4, s = TILE - i * 2, ch = 14;
        k.fillStyle = th.crateDark; rr(k, px + i, py + i, s, s, 8); k.fill();
        k.fillStyle = th.crate; rr(k, px + i, py + i - ch, s, s, 8); k.fill();
        k.strokeStyle = th.crateMark; k.lineWidth = 6; k.beginPath();
        k.moveTo(px + i + 10, py + i - ch + 10); k.lineTo(px + i + s - 10, py + i - ch + s - 10); k.moveTo(px + i + s - 10, py + i - ch + 10); k.lineTo(px + i + 10, py + i - ch + s - 10); k.stroke();
        k.strokeStyle = INK; k.lineWidth = 5; rr(k, px + i, py + i - ch, s, s, 8); k.stroke();
        k.beginPath(); k.moveTo(px + i, py + i - ch + s - 8); k.lineTo(px + i, py + i + s - 8); k.arcTo(px + i, py + i + s, px + i + 8, py + i + s, 8);
        k.lineTo(px + i + s - 8, py + i + s); k.arcTo(px + i + s, py + i + s, px + i + s, py + i + s - 8, 8); k.lineTo(px + i + s, py + i - ch + s - 8); k.stroke();
      }
    }
  }




  // pixel layer: effects drawn onto a small canvas where 1 pixel = 1 art pixel (2.3 world units), locked to the world
  // grid, then scaled up with hard edges - so smoke, fire, sparks and kill FX come out in the same chunky pixels as the art
  pxBegin(ox, oy, sc) {
    const A = 2.3, P = A * sc, cv = this.fxl || (this.fxl = document.createElement('canvas'));
    const wx0 = Math.floor(-ox / sc / A) * A - A, wy0 = Math.floor(-oy / sc / A) * A - A;
    const lw = Math.ceil(this.W / P) + 4, lh = Math.ceil(this.H / P) + 4;
    if (cv.width < lw || cv.height < lh) { cv.width = lw; cv.height = lh; }
    const k = cv.getContext('2d'); k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, cv.width, cv.height);
    k.setTransform(1 / A, 0, 0, 1 / A, -wx0 / A, -wy0 / A); k.imageSmoothingEnabled = false;
    this.fxState = { old: this.c, wx0, wy0, lw, lh, A }; this.c = k;
    return k;
  }
  pxEnd(alpha = 1) {
    const st = this.fxState, c = st.old; this.c = c;
    c.save(); c.imageSmoothingEnabled = false; c.globalAlpha = alpha; c.drawImage(this.fxl, 0, 0, st.lw, st.lh, st.wx0, st.wy0, st.lw * st.A, st.lh * st.A); c.restore();
  }

  // ---------- vents and one-way drops (pixel mode) ----------
  // A vent is a raised sheet-metal duct, DUCT_H tall, running through the gap in the wall. The floor canvas has its
  // dark inside; in the row pass the far wall's inner face goes behind whoever is crawling in it (ductBack) and the
  // grated top, the near side and the open mouths go in front (ductTop), so a crawler shows through the grate.
  ductBase(c, x, y) {
    const px = x * TILE, py = y * TILE, along = this.ductAlong(x, y), inside = '#15141e';
    c.fillStyle = inside; c.fillRect(px, py, TILE, TILE);
    c.fillStyle = 'rgba(120,130,160,.16)';
    for (let i = 6; i < TILE; i += 16) along ? c.fillRect(px + i, py + 6, 3, TILE - 12) : c.fillRect(px + 6, py + i, TILE - 12, 3);
  }
  // iso: the duct as a low steel box; its grated top lets a crawler show through
  isoDuct(x, y) {
    const c = this.c, T = TILE, x0 = x * T, y0 = y * T, h = DUCT_H, tx = this.isoDuctTex, along = this.ductAlong(x, y), V = (dx, dy) => tileAt(x + dx, y + dy) === 'v';
    if (!V(0, 1)) this.face(along ? tx.s : tx.sm, [x0, y0 + T, h], [x0 + T, y0 + T, h], [x0, y0 + T, 0]);
    if (!V(1, 0)) this.face(along ? tx.em : tx.e, [x0 + T, y0 + T, h], [x0 + T, y0, h], [x0 + T, y0 + T, 0]);
    this.face(along ? tx.ga : tx.gv, [x0, y0, h], [x0 + T, y0, h], [x0, y0 + T, h]);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const line = (p, q) => { const [px, py] = this.toScreen(...p), [qx, qy] = this.toScreen(...q); c.moveTo(px, py); c.lineTo(qx, qy); };
    c.beginPath(); c.strokeStyle = INK; c.lineCap = 'round'; c.lineWidth = Math.max(1, 2 * this.scale); c.globalAlpha = .6;
    if (!V(0, 1)) { line([x0, y0 + T, h], [x0 + T, y0 + T, h]); line([x0, y0 + T, h], [x0, y0 + T, 0]); }
    if (!V(1, 0)) { line([x0 + T, y0, h], [x0 + T, y0 + T, h]); line([x0 + T, y0, h], [x0 + T, y0, 0]); }
    if (!V(0, 1) && !V(1, 0)) line([x0 + T, y0 + T, h], [x0 + T, y0 + T, 0]);
    c.stroke(); c.globalAlpha = 1;
  }
  ductAlong(x, y) { const V = (dx, dy) => tileAt(x + dx, y + dy) === 'v'; return V(-1, 0) || V(1, 0) || !(V(0, -1) || V(0, 1)); }
  ductBack(c, x, y) {
    const px = x * TILE, py = y * TILE, H = DUCT_H;
    if (this.ductAlong(x, y)) { c.fillStyle = '#3a4150'; c.fillRect(px, py - H, TILE, H + 6); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(px, py, TILE, 6); }
    else { c.fillStyle = '#2f3542'; c.fillRect(px, py - H, 8, TILE); c.fillRect(px + TILE - 8, py - H, 8, TILE); }
  }
  ductTop(c, x, y) {
    const px = x * TILE, py = y * TILE, H = DUCT_H, V = (dx, dy) => tileAt(x + dx, y + dy) === 'v', along = this.ductAlong(x, y);
    const steel = '#8a94a8', hi = '#c3cbdb', lo = '#4a5262', R = 10, top = py - H;
    // the near side (a horizontal duct's south side; a vertical one's open south end)
    const face = (fx, fw, mouth) => {
      if (this.pxOn && ductSide(c, fx, py + TILE - H, fw, H)) {
        c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(fx, py + TILE - 8, fw, 8);
        if (mouth) { c.fillStyle = '#0d0c14'; c.fillRect(fx + R, py + TILE - H + 6, fw - R * 2, H - 6); }
        return;
      }
      c.fillStyle = steel; c.fillRect(fx, py + TILE - H, fw, H);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(fx, py + TILE - 10, fw, 10);
      c.fillStyle = hi; c.fillRect(fx, py + TILE - H, fw, 2);
      if (mouth) { c.fillStyle = '#0d0c14'; c.fillRect(fx + R, py + TILE - H + 6, fw - R * 2, H - 6); c.fillStyle = lo; c.fillRect(fx + R - 3, py + TILE - H + 4, fw - R * 2 + 6, 3); }
      else { c.fillStyle = lo; for (let i = fx + 6; i < fx + fw; i += 16) c.fillRect(i, py + TILE - H + 6, 2, H - 14); c.fillStyle = '#2a2f3a'; c.fillRect(fx + 8, py + TILE - H + 8, 3, 3); c.fillRect(fx + fw - 11, py + TILE - H + 8, 3, 3); }
    };
    if (along) face(px, TILE, false); else if (!V(0, 1)) face(px, TILE, true);
    // the grated top, with solid rails along its sides
    if (this.pxOn && ductGrate(c, px, top, TILE, TILE, along)) { /* PixelLab grate: rails included */ }
    else for (let i = 4; i < TILE; i += 9) {
      c.fillStyle = 'rgba(150,160,182,.82)'; along ? c.fillRect(px + i, top + R, 4, TILE - R * 2) : c.fillRect(px + R, top + i, TILE - R * 2, 4);
      c.fillStyle = 'rgba(30,34,46,.7)'; along ? c.fillRect(px + i + 3, top + R, 1, TILE - R * 2) : c.fillRect(px + R, top + i + 3, TILE - R * 2, 1);
    }
    const rail = (rx, ry, rw, rh) => { c.fillStyle = steel; c.fillRect(rx, ry, rw, rh); c.fillStyle = hi; c.fillRect(rx, ry, along ? rw : 2, along ? 2 : rh); c.fillStyle = lo; along ? c.fillRect(rx, ry + rh - 2, rw, 2) : c.fillRect(rx + rw - 2, ry, 2, rh); };
    if (!(this.pxOn && deco('all', 'duct_grate'))) { if (along) { rail(px, top, TILE, R); rail(px, top + TILE - R, TILE, R); } else { rail(px, top, R, TILE); rail(px + TILE - R, top, R, TILE); } }
    // flanges where the duct sections join and at the open ends
    c.fillStyle = lo;
    if (along) { c.fillRect(px, top, 3, TILE); if (!V(-1, 0)) { c.fillStyle = steel; c.fillRect(px, top - 3, 7, TILE + H + 3); c.fillStyle = hi; c.fillRect(px, top - 3, 2, TILE + H + 3); } if (!V(1, 0)) { c.fillStyle = steel; c.fillRect(px + TILE - 7, top - 3, 7, TILE + H + 3); c.fillStyle = lo; c.fillRect(px + TILE - 2, top - 3, 2, TILE + H + 3); } }
    else { c.fillRect(px, top, TILE, 3); if (!V(0, -1)) { c.fillStyle = steel; c.fillRect(px - 3, top, TILE + 6, 7); c.fillStyle = hi; c.fillRect(px - 3, top, TILE + 6, 2); } }
    c.strokeStyle = INK; c.lineWidth = 3; c.beginPath();
    if (along) { c.moveTo(px, top); c.lineTo(px + TILE, top); c.moveTo(px, py + TILE); c.lineTo(px + TILE, py + TILE); }
    else { c.moveTo(px, top); c.lineTo(px, py + TILE - (V(0, 1) ? H : 0)); c.moveTo(px + TILE, top); c.lineTo(px + TILE, py + TILE - (V(0, 1) ? H : 0)); if (!V(0, 1)) { c.moveTo(px, py + TILE); c.lineTo(px + TILE, py + TILE); } }
    c.stroke();
  }
  // a one-way drop as a short flight of stone steps going down the way you can cross, with a faint arrow
  stairs(c, x, y, north) {
    const px = x * TILE, py = y * TILE, N = 4, h = TILE / N, art = this.pxOn && deco(currentMap.id, 'stairs');
    if (art) {
      // the PixelLab flight goes down towards the bottom of the picture: flipped for a drop to the north
      c.save(); c.imageSmoothingEnabled = false; c.translate(px, py + (north ? TILE : 0)); c.scale(1, north ? -1 : 1);
      c.drawImage(art.img, art.x, art.y, art.w, art.h, 0, 0, TILE, TILE); c.restore();
    } else for (let i = 0; i < N; i++) {
      const k = north ? N - 1 - i : i, sy = py + i * h;   // k = how far down this step is
      c.fillStyle = `rgba(20,10,35,${.06 + k * .11})`; c.fillRect(px, sy, TILE, h);
      // tread edge (lit) and riser (shadow), the riser on the low side of each step
      c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(px, north ? sy + h - 3 : sy, TILE, 3);
      c.fillStyle = 'rgba(20,10,35,.32)'; c.fillRect(px, north ? sy : sy + h - 4, TILE, 4);
    }
    // side walls only at the ends of the flight
    const st = (dx) => { const q = tileAt(x + dx, y); return q === 'n' || q === 's'; };
    c.fillStyle = 'rgba(20,10,35,.32)'; if (!st(-1)) c.fillRect(px, py, 6, TILE); if (!st(1)) c.fillRect(px + TILE - 6, py, 6, TILE);
    // faint arrow so the one-way rule still reads
    c.save(); c.globalAlpha = .38; c.strokeStyle = '#fff'; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
    const cy = py + TILE / 2, d = north ? -1 : 1; c.beginPath(); c.moveTo(px + TILE / 2 - 10, cy - d * 5); c.lineTo(px + TILE / 2, cy + d * 5); c.lineTo(px + TILE / 2 + 10, cy - d * 5); c.stroke(); c.restore();
  }

  // ---------- pixel map dressing (drawn over the PixelLab tiles) ----------
  // soft light / dark patches so the repeating tile stops showing, contact shadow where floor meets a wall or
  // crate, and a scatter of small pixel-art details in the map's own style
  floorDetail(c, th) {
    const id = currentMap.id, rnd = seeded(41 + id.length * 7), floor = (x, y) => { const t = tileAt(x, y); return t !== '#' && t !== 'c' && t !== 'w' && t !== 'v'; };
    const W = MW * TILE, H = MH * TILE;
    // 1. large patches
    c.save();
    for (let i = 0; i < MW * MH / 10; i++) {
      const x = rnd() * W, y = rnd() * H, r = 60 + rnd() * 150, dark = rnd() < .55, g = c.createRadialGradient(x, y, 0, x, y, r);
      const col = dark ? (id === 'frostbite' ? '70,110,170' : id === 'ruins' ? '20,60,30' : '30,15,40') : '255,250,225';
      const a = dark ? (id === 'frostbite' ? .06 : .09) : (id === 'docks' || id === 'foundry' ? .035 : .07);
      g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.restore();
    // 2. contact shadow along the base of walls and crates (soft, all round)
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (!floor(x, y)) continue;
      const px = x * TILE, py = y * TILE;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        if (floor(x + dx, y + dy)) continue;
        const ax = dx > 0 ? px + TILE : px, ay = dy > 0 ? py + TILE : py, L = dy < 0 ? 22 : 12;
        const g = dx ? c.createLinearGradient(ax, 0, ax - dx * L, 0) : c.createLinearGradient(0, ay, 0, ay - dy * L);
        g.addColorStop(0, 'rgba(20,10,35,.30)'); g.addColorStop(1, 'rgba(20,10,35,0)'); c.fillStyle = g;
        if (dx) c.fillRect(Math.min(ax, ax - dx * L), py, L, TILE); else c.fillRect(px, Math.min(ay, ay - dy * L), TILE, L);
      }
    }
    // 3. details, on a 3px pixel grid so they match the art
    const P = 3, dot = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(Math.round(x / P) * P, Math.round(y / P) * P, w * P, h * P); };
    const D = {
      dustbowl: [
        (x, y) => { dot(x, y, 2, 1, '#b98a4c'); dot(x + 6, y + 3, 1, 1, '#b98a4c'); dot(x + 3, y - 4, 1, 1, '#c99a5a'); },                         // pebbles
        (x, y) => { for (let i = 0; i < 6; i++) dot(x + i * P, y + Math.round(Math.sin(i * 1.7) * 2) * P, 1, 1, 'rgba(120,80,40,.55)'); },        // crack
        (x, y) => { dot(x, y, 1, 2, '#9c8a3a'); dot(x + P, y - P, 1, 3, '#b8a24a'); dot(x + 2 * P, y, 1, 2, '#9c8a3a'); },                       // dry tuft
        (x, y) => { dot(x, y, 4, 3, 'rgba(255,240,200,.35)'); dot(x + P, y + P, 2, 1, 'rgba(255,240,200,.4)'); },                                 // sun-bleached patch
      ],
      frostbite: [
        (x, y) => { dot(x, y, 5, 2, 'rgba(255,255,255,.85)'); dot(x + P, y - P, 3, 1, 'rgba(255,255,255,.85)'); dot(x, y + 2 * P, 5, 1, 'rgba(150,180,220,.5)'); }, // drift
        (x, y) => { for (let i = 0; i < 5; i++) dot(x + i * P, y + (i % 2) * P, 1, 1, 'rgba(120,170,230,.6)'); dot(x + 2 * P, y + 2 * P, 1, 1, 'rgba(120,170,230,.6)'); }, // ice crack
        (x, y) => { dot(x, y, 1, 1, 'rgba(110,140,190,.5)'); dot(x + 2 * P, y + 3 * P, 1, 1, 'rgba(110,140,190,.5)'); dot(x, y + 6 * P, 1, 1, 'rgba(110,140,190,.5)'); }, // footprints
        (x, y) => { dot(x, y, 2, 1, '#8b97ad'); dot(x + P, y - P, 1, 1, '#aab4c6'); },                                                             // stone
      ],
      ruins: [
        (x, y) => { dot(x, y, 1, 1, '#ff6b9a'); dot(x + P, y + P, 1, 1, '#ffd23f'); dot(x + 2 * P, y, 1, 1, '#ff6b9a'); dot(x + P, y - P, 1, 1, '#ff6b9a'); }, // flowers
        (x, y) => { dot(x, y, 3, 2, '#8a8a7a'); dot(x + P, y - P, 2, 1, '#a6a690'); dot(x, y + 2 * P, 3, 1, '#5e5e50'); },                       // stone
        (x, y) => { dot(x, y, 4, 3, 'rgba(10,50,20,.22)'); dot(x - P, y + P, 6, 1, 'rgba(10,50,20,.18)'); },                                       // dark grass
        (x, y) => { dot(x, y, 2, 1, '#c9a24a'); dot(x + 4 * P, y + 2 * P, 2, 1, '#b5862e'); },                                                     // fallen leaves
      ],
      docks: [
        (x, y) => { dot(x, y, 5, 3, 'rgba(10,8,20,.35)'); dot(x + P, y + P, 3, 1, 'rgba(60,90,140,.35)'); },                                       // oil / puddle
        (x, y) => { dot(x, y, 1, 1, '#9aa3b5'); dot(x + 8 * P, y, 1, 1, '#9aa3b5'); },                                                             // nails
        (x, y) => { for (let i = 0; i < 4; i++) dot(x + i * P, y + (i % 2) * P, 1, 1, 'rgba(10,8,20,.45)'); },                                       // plank crack
        (x, y) => { dot(x, y, 3, 3, 'rgba(200,170,110,.35)'); dot(x + P, y + P, 1, 1, 'rgba(10,8,20,.4)'); },                                       // rope / coil
      ],
      foundry: [
        (x, y) => { dot(x, y, 5, 3, 'rgba(5,5,10,.45)'); dot(x + P, y + P, 2, 1, 'rgba(120,120,160,.25)'); },                                       // oil
        (x, y) => { dot(x, y, 3, 2, 'rgba(170,80,30,.45)'); dot(x + P, y + 2 * P, 2, 1, 'rgba(170,80,30,.35)'); },                                  // rust
        (x, y) => { dot(x, y, 4, 1, 'rgba(255,200,40,.35)'); dot(x, y + 2 * P, 4, 1, 'rgba(255,200,40,.35)'); },                                    // worn hazard paint
        (x, y) => { dot(x, y, 1, 1, 'rgba(255,140,40,.6)'); dot(x + 2 * P, y + P, 1, 1, 'rgba(255,90,30,.5)'); },                                     // embers
      ],
    }[id];
    if (!D) return;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (!floor(x, y) || siteAt((x + .5) * TILE, (y + .5) * TILE) || tileAt(x, y) === 'n' || tileAt(x, y) === 's') continue;
      if (this.level && this.level.pv(x, y)) { this.pavedDetail(c, x, y, rnd, dot, P); continue; }
      const n = rnd() < .5 ? 0 : rnd() < .7 ? 1 : 2;
      for (let k = 0; k < n; k++) D[(rnd() * D.length) | 0](x * TILE + 8 + rnd() * 40, y * TILE + 10 + rnd() * 40);
    }
  }
  // small things on paved ground: cracks, a stain, now and then a drain or a manhole cover
  pavedDetail(c, x, y, rnd, dot, P) {
    const px = x * TILE, py = y * TILE, v = rnd();
    if (v < .05) { // manhole cover
      const cx = px + 20 + rnd() * 24, cy = py + 20 + rnd() * 24;
      c.fillStyle = 'rgba(15,10,25,.45)'; c.beginPath(); c.arc(cx + 2, cy + 2, 13, 0, 7); c.fill();
      c.fillStyle = '#5d5f6b'; c.beginPath(); c.arc(cx, cy, 12, 0, 7); c.fill();
      c.fillStyle = '#7c7f8c'; for (let i = -9; i <= 9; i += 6) c.fillRect(cx - 9, cy + i - 1, 18, 2);
      c.strokeStyle = '#3a3b45'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, 12, 0, 7); c.stroke();
    } else if (v < .1) { // drain grate
      const gx = px + 14 + rnd() * 30, gy = py + 14 + rnd() * 30;
      dot(gx, gy, 6, 4, '#3d3f4a'); for (let i = 0; i < 3; i++) dot(gx + P + i * 2 * P, gy + P, 1, 2, '#15141c');
    } else if (v < .4) { // a crack
      const cx = px + 8 + rnd() * 40, cy = py + 8 + rnd() * 40; let dx = 0, dy = 0;
      for (let i = 0; i < 7; i++) { dot(cx + dx, cy + dy, 1, 1, 'rgba(20,12,30,.35)'); dx += P; dy += (rnd() < .5 ? -1 : 1) * (rnd() < .5 ? P : 0); }
    } else if (v < .5) dot(px + 10 + rnd() * 36, py + 10 + rnd() * 36, 4, 3, 'rgba(20,12,30,.12)'); // a stain
  }
  // a site, painted on the ground: a light tint, a dashed painted border with corner brackets, and the letter
  // stencilled faintly on the floor (was: loud stripes and a giant outlined letter)
  siteDecal(c, s, x, y, sw, sh, th) {
    const m = 10, x0 = x + m, y0 = y + m, w = sw - m * 2, h = sh - m * 2;
    c.save();
    c.globalAlpha = .16; c.fillStyle = th.site; c.fillRect(x0, y0, w, h); c.globalAlpha = 1;
    // dashed border
    c.strokeStyle = th.site; c.lineWidth = 6; c.setLineDash([18, 14]); c.globalAlpha = .75; c.strokeRect(x0, y0, w, h); c.setLineDash([]);
    // corner brackets
    c.globalAlpha = .95; c.lineWidth = 8; c.lineCap = 'square'; const L = 34;
    for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x0 + w, y0, -1, 1], [x0, y0 + h, 1, -1], [x0 + w, y0 + h, -1, -1]]) { c.beginPath(); c.moveTo(cx + sx * L, cy); c.lineTo(cx, cy); c.lineTo(cx, cy + sy * L); c.stroke(); }
    // the letter painted on the ground in chunky pixels (5x7 glyph), with a darker drop under it
    const G = { A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'] }[s.id];
    const LT = this.pxOn && deco('all', 'letter_' + s.id);
    if (LT) {
      // the PixelLab stencil letter, painted in the site colour, with a darker drop under it
      const u = Math.max(10, Math.min(18, Math.floor(h * .5 / 7))), lh = 7 * u, lw = lh * LT.w / LT.h, gx = s.cx - lw / 2, gy = s.cy - lh / 2;
      const key = s.id + th.site; this.letterTint = this.letterTint || new Map();
      let t = this.letterTint.get(key);
      if (!t) { t = document.createElement('canvas'); t.width = LT.w; t.height = LT.h; const k = t.getContext('2d'); k.drawImage(LT.img, LT.x, LT.y, LT.w, LT.h, 0, 0, LT.w, LT.h); k.globalCompositeOperation = 'multiply'; k.fillStyle = th.site; k.fillRect(0, 0, LT.w, LT.h); k.globalCompositeOperation = 'destination-in'; k.drawImage(LT.img, LT.x, LT.y, LT.w, LT.h, 0, 0, LT.w, LT.h); this.letterTint.set(key, t); }
      c.imageSmoothingEnabled = false;
      c.globalAlpha = .22; c.filter = 'brightness(0)'; c.drawImage(t, gx + 4, gy + 4, lw, lh); c.filter = 'none';
      c.globalAlpha = .6; c.drawImage(t, gx, gy, lw, lh);
    } else if (G) {
      const u = Math.max(10, Math.min(18, Math.floor(h * .5 / 7))), gx = s.cx - 2.5 * u, gy = s.cy - 3.5 * u;
      for (const [off, col, al] of [[4, '#1a1333', .22], [0, th.site, .55]]) {
        c.globalAlpha = al; c.fillStyle = col;
        G.forEach((row, yy) => [...row].forEach((v, xx) => { if (v === '1') c.fillRect(gx + xx * u + off, gy + yy * u + off, u, u); }));
      }
    }
    c.restore();
  }

  // scenery on the raised blocks: clutter on building roofs and trees / rocks / boats on the wild ground outside the
  // arena. Each sprite has to sit wholly on top surfaces of its kind, so nothing pokes out over the floor.
  // The ground of the wild edge, groves and outcrops (flat, on the floor canvas): the wild blends in with its own
  // wang tiles, gardens keep the map's floor with a little shade, the sea at the docks gets a stone quay edge
  natureGround(c) {
    const L = this.level, id = currentMap.id, st = STYLE[id] || STYLE.dustbowl;
    const wild = (x, y) => L.K(x, y) === K_WILD, feat = (x, y) => { const r = L.R(x, y); return r >= 0 ? L.rects[r].feat : null; };
    paintHalf(c, id + '_wild', MW, MH, TILE, wild, (x, y) => tileAt(x, y) === 'w');
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (!L.nat(x, y) || wild(x, y)) continue;
      const g = c.createRadialGradient((x + .5) * TILE, (y + .5) * TILE, 4, (x + .5) * TILE, (y + .5) * TILE, TILE * .8);
      g.addColorStop(0, feat(x, y) === 'grove' ? 'rgba(10,30,10,.28)' : 'rgba(30,20,10,.12)'); g.addColorStop(1, 'rgba(10,30,10,0)'); c.fillStyle = g; c.fillRect(x * TILE - 20, y * TILE - 20, TILE + 40, TILE + 40);
    }
    // small plants and stones scattered on the open ground, thickest beside the scenery (flat: troopers walk over them)
    const sc = (st.scatter || []).filter(n => deco(id, n)), r = seeded(777 + id.length * 13);
    if (sc.length) for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if ('.ATD'.indexOf(tileAt(x, y)) < 0 || L.pv(x, y)) continue;
      const near = [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([dx, dy]) => L.nat(x + dx, y + dy));
      for (let n = near ? 2 : 1; n > 0; n--) {
        if (r() > (near ? .4 : st.scatterFar ?? .07)) continue;
        const nm = sc[(r() * sc.length) | 0], d = deco(id, nm);
        drawDeco(c, d, (x + .15 + r() * .7) * TILE, (y + .35 + r() * .6) * TILE, 1.2 + r() * .5, r() < .5, (r() * 4) | 0, false);
      }
    }
    if (st.quay) for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (!wild(x, y)) continue; const px = x * TILE, py = y * TILE;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || L.nat(nx, ny) || tileAt(nx, ny) === '#') continue;
        // a stone kerb on the floor side, with a shadow falling onto the water
        const ex = dx > 0 ? px + TILE : dx < 0 ? px - 10 : px, ey = dy > 0 ? py + TILE : dy < 0 ? py - 10 : py, ew = dx ? 10 : TILE, eh = dy ? 10 : TILE;
        c.fillStyle = '#5d6478'; c.fillRect(ex, ey, ew, eh); c.fillStyle = '#8a92a8'; c.fillRect(ex, ey, dx ? 3 : ew, dy ? 3 : eh);
        c.fillStyle = 'rgba(0,0,10,.4)'; c.fillRect(dx > 0 ? px + TILE - 8 : dx < 0 ? px : px, dy > 0 ? py + TILE - 8 : dy < 0 ? py : py, dx ? 8 : TILE, dy ? 8 : TILE);
        if (((x * 7 + y * 3) & 3) === 0) { c.fillStyle = '#2b2f3a'; const bx = ex + (dx ? ew / 2 : TILE / 2) - 5, by = ey + (dy ? eh / 2 : TILE / 2) - 5; c.fillRect(bx, by, 10, 10); c.fillStyle = '#4a5060'; c.fillRect(bx + 2, by + 2, 6, 3); } // bollard
      }
    }
  }
  dressWalls(k, L, id, isW) {
    this.roofProps = []; this.decoStands = [];
    // trees and big rocks stand taller than a trooper; rooftop clutter stays small
    const decoScale = n => /tree|pine$|^palm$|jungle|spire|basalt|smokestack|acacia|birch|spruce|broadleaf/.test(n) ? 3 : /boulder|palm_small|pine_small|barrels|sandstone|rock_pile|rubble|pillar|slag|cactus/.test(n) ? 2.5 : 2;
    const T = TILE, st = STYLE[id] || STYLE.dustbowl, featOf = (x, y) => { const r = L.R(x, y); return r >= 0 ? L.rects[r].feat : null; };
    const tileOk = (X, Y, match) => { const x = Math.floor(X / T), y = Math.floor(Y / T); return x >= 0 && y >= 0 && x < MW && y < MH && tileAt(x, y) === '#' && match(x, y); };
    // 1. flat roofs: clutter on the top surface only, inside its own building, not overlapping
    const onTop = (X, Y, rect) => { const x = Math.floor(X / T), y = Math.floor((Y + WALL_LIFT) / T); if (x < 0 || y < 0 || x >= MW || y >= MH || !isW(x, y) || L.R(x, y) !== rect) return false;
      const edge = !isW(x, y + 1); return !edge || (Y + WALL_LIFT) - y * T < T + WALL_LIFT - WALL_FACE - 4; };
    const boxes = [], free = b => boxes.every(o => b[0] > o[2] || b[2] < o[0] || b[1] > o[3] || b[3] < o[1]);
    for (const rc of L.rects) {
      if (rc.feat !== 'hall') continue;
      const names = ((st.props || {}).hall || []).filter(n => deco(id, n)); if (!names.length) continue;
      const r = seeded(rc.seed), area = (rc.x1 - rc.x0 + 1) * (rc.y1 - rc.y0 + 1), want = id === 'foundry' ? 1 : Math.min(4, Math.max(1, Math.floor(area / 5)));
      for (let n = 0, tries = 0; n < want && tries < want * 25; tries++) {
        const nm = names[(r() * names.length) | 0], d = deco(id, nm), sc = 2, w = d.w * sc, h = d.h * sc;
        const x = (rc.x0 + .5 + r() * (rc.x1 - rc.x0)) * T, y = (rc.y0 + r() * (rc.y1 - rc.y0 + 1)) * T - WALL_LIFT + h, bx = [x - w / 2 - 6, y - h - 6, x + w / 2 + 6, y + 6];
        if (![[bx[0], bx[1]], [bx[2], bx[1]], [bx[0], bx[3]], [bx[2], bx[3]]].every(([X, Y]) => onTop(X, Y, rc.id)) || !free(bx)) continue;
        boxes.push(bx); drawDeco(k, d, x, y, sc); n++; this.roofProps.push({ d, x, y: y + WALL_LIFT, sc });
      }
    }
    // 2. groves, outcrops and the wild ground: trees and rocks stand at ground level inside the block (which stays
    // solid: an invisible fence). A sprite may rise above the block's north edge only as far as a wall top would.
    const stands = [];
    const plant = (names, match, step, prob, seed, x0, y0, x1, y1) => {
      const r = seeded(seed);
      for (let gy = y0; gy < y1; gy += step) for (let gx = x0; gx < x1; gx += step) {
        if (r() > prob) continue;
        const nm = names[(r() * names.length) | 0], d = deco(id, nm); if (!d) continue;
        const j = .82 + r() * .36; // size varies plant to plant
        for (const sc of [decoScale(nm) * j, decoScale(nm) * .75 * j, 2]) {
          const w = d.w * sc, h = d.h * sc, x = gx + r() * step, base = gy + 8 + r() * (step - 8);
          if (!tileOk(x - w * .3, base - 2, match) || !tileOk(x + w * .3, base - 2, match)) continue;
          const ty = Math.min(base - 2, base - h + WALL_LIFT);
          if (![x - w * .4, x, x + w * .4].every(X => tileOk(X, ty, match) && tileOk(X, base - 2, match))) continue;
          if (stands.some(o => o.d && Math.abs(o.x - x) < w * .3 && Math.abs(o.y - base) < 14)) continue;
          stands.push({ d, x, y: base, sc, flip: r() < .5, tint: r() < .45 ? 0 : 1 + ((r() * 3) | 0) }); break;
        }
      }
    };
    const P = st.props || {}, names = a => (a || []).filter(n => deco(id, n));
    for (const rc of L.rects) {
      if (rc.feat !== 'grove' && rc.feat !== 'rocks') continue;
      const ft = rc.feat, match = (x, y) => L.K(x, y) === K_ROOF && featOf(x, y) === ft;
      plant(names(P[ft]), match, ft === 'grove' ? 34 : 40, ft === 'grove' ? 1 : id === 'foundry' ? .6 : 1, rc.seed, rc.x0 * T, rc.y0 * T, (rc.x1 + 1) * T, (rc.y1 + 1) * T);
      // a low fence round village gardens, on the sides that face open ground
      if (ft === 'grove' && st.fence) for (let y = rc.y0; y <= rc.y1; y++) for (let x = rc.x0; x <= rc.x1; x++) {
        const open = (xx, yy) => !L.nat(xx, yy) && tileAt(xx, yy) !== '#' ? true : false;
        if (open(x, y - 1)) stands.push({ fence: [x * T, y * T + 6, (x + 1) * T, y * T + 6], y: y * T + 6 });
        if (open(x, y + 1)) stands.push({ fence: [x * T, (y + 1) * T - 4, (x + 1) * T, (y + 1) * T - 4], y: (y + 1) * T - 4 });
        if (open(x - 1, y)) stands.push({ fence: [x * T + 4, y * T + 6, x * T + 4, (y + 1) * T - 4], y: (y + 1) * T - 4 });
        if (open(x + 1, y)) stands.push({ fence: [(x + 1) * T - 4, y * T + 6, (x + 1) * T - 4, (y + 1) * T - 4], y: (y + 1) * T - 4 });
      }
    }
    plant(names(P.wild), (x, y) => L.K(x, y) === K_WILD, 46, id === 'foundry' ? .4 : .85, 4242 + id.length * 31, 0, 0, MW * T, MH * T);
    stands.sort((a, b) => a.y - b.y);
    this.decoStands = stands.filter(s => !s.fence);
    for (const s of stands) s.fence ? fence(k, st.fence, ...s.fence) : drawDeco(k, s.d, s.x, s.y, s.sc, s.flip, s.tint);
  }



  // a raised pixel prop: its sprite as the top, lifted by h, and a darkened slice of it as the front face
  // face (optional): a taller front face than the lift, taken out of the block's own tile (the top is squashed to fit),
  // so it looks taller without covering any more of what's behind it
  pxBlock(k, key, px, py, i, h, shade, rot = 0, face = h) {
    const s = TILE - i * 2, r = PX.pack.items[key]; if (!r) return;
    const F = face, topH = s + h - F;
    k.save(); k.imageSmoothingEnabled = false;
    k.drawImage(PX.img['items.png'], r[0], r[1] + r[3] * (1 - Math.min(.6, F / s)), r[2], r[3] * Math.min(.6, F / s), px + i, py + i + s - F, s, F);
    k.fillStyle = shade; k.fillRect(px + i, py + i + s - F, s, F);
    if (F === h) { k.translate(px + TILE / 2, py + TILE / 2 - h); if (rot) k.rotate(rot); k.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], -s / 2, -s / 2, s, s); }
    else k.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], px + i, py + i - h, s, topH);
    k.restore();
    k.strokeStyle = INK; k.lineWidth = 4; k.strokeRect(px + i, py + i - h, s, s + h); k.beginPath(); k.moveTo(px + i, py + i + s - F); k.lineTo(px + i + s, py + i + s - F); k.stroke();
  }
  drawDynamic(g, row = null, vents = false, only = null, flat = false) {
    const c = this.c, th = currentMap.theme;
    for (const d of this.dyn) {
      if (only && d !== only) continue;
      if (flat) { const t = tileAt(d.x, d.y); if (t !== ',' && t !== 'o') continue; } // iso: only what lies on the floor; blocks and ducts are drawn in the depth pass
      if (row !== null && (d.y !== row || ((tileAt(d.x, d.y) === 'v') !== vents && !(this.pxOn && !vents && tileAt(d.x, d.y) === 'v')))) continue;
      const t = tileAt(d.x, d.y), px = d.x * TILE, py = d.y * TILE;
      if (t === 'p' && this.pxOn) {
        const hp = g.tileHp && g.tileHp.has(d.x + ',' + d.y) ? g.tileHp.get(d.x + ',' + d.y) / RULES.plankHp : 1;
        this.pxBlock(c, 'planks', px, py, 0, 16, 'rgba(40,20,10,.5)');
        if (hp < .99) {
          c.strokeStyle = INK; c.lineWidth = 3; c.beginPath();
          const n = hp < .35 ? 4 : hp < .7 ? 2 : 1;
          for (let i = 0; i < n; i++) { const sx = px + 12 + ((d.x * 17 + i * 23) % 40), sy = py + 8 + ((d.y * 13 + i * 19) % 36); c.moveTo(sx, sy); c.lineTo(sx + 10, sy + 9); c.lineTo(sx + 4, sy + 18); }
          c.stroke();
        }
      } else if (t === 'p') {
        // wooden planks: a low wall of boards, cracking as it takes damage
        const hp = g.tileHp && g.tileHp.has(d.x + ',' + d.y) ? g.tileHp.get(d.x + ',' + d.y) / RULES.plankHp : 1, h = 16;
        c.fillStyle = '#7a4a24'; c.fillRect(px, py + TILE - h, TILE, h);
        c.fillStyle = '#c98a4b'; c.fillRect(px, py - h, TILE, TILE);
        c.strokeStyle = '#8f5a2c'; c.lineWidth = 4;
        for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(px + 3, py - h + i * TILE / 4); c.lineTo(px + TILE - 3, py - h + i * TILE / 4); c.stroke(); }
        c.fillStyle = '#5b3418'; for (const [nx, ny] of [[10, 8], [TILE - 10, 8], [10, TILE - 24], [TILE - 10, TILE - 24]]) { c.beginPath(); c.arc(px + nx, py - h + ny, 2.5, 0, 7); c.fill(); }
        if (hp < .99) {
          c.strokeStyle = INK; c.lineWidth = 3; c.beginPath();
          const n = hp < .35 ? 4 : hp < .7 ? 2 : 1;
          for (let i = 0; i < n; i++) { const sx = px + 12 + ((d.x * 17 + i * 23) % 40), sy = py - h + 8 + ((d.y * 13 + i * 19) % 36); c.moveTo(sx, sy); c.lineTo(sx + 10, sy + 9); c.lineTo(sx + 4, sy + 18); }
          c.stroke();
        }
        c.strokeStyle = INK; c.lineWidth = 4; c.strokeRect(px + 2, py - h + 2, TILE - 4, TILE - 4);
      } else if (t === ',') {
        // what's left of the planks
        c.fillStyle = '#9a6332';
        for (let i = 0; i < 6; i++) { const sx = px + 6 + ((d.x * 31 + i * 17) % 50), sy = py + 6 + ((d.y * 23 + i * 29) % 50); c.save(); c.translate(sx, sy); c.rotate(i * 1.3 + d.x); c.fillRect(-9, -2.5, 18, 5); c.restore(); }
      } else if (t === 'd' || t === 'o') {
        const open = t === 'o', vertical = tileAt(d.x, d.y - 1) === 'd' || tileAt(d.x, d.y + 1) === 'd' || tileAt(d.x, d.y - 1) === 'o' || tileAt(d.x, d.y + 1) === 'o';
        c.fillStyle = '#a8692f'; c.strokeStyle = INK; c.lineWidth = 4;
        if (!open && this.pxOn) {
          this.pxBlock(c, 'door', px, py, 0, 12, 'rgba(40,20,10,.5)', vertical ? Math.PI / 2 : 0);
        } else if (!open) {
          c.fillRect(px, py - 10, TILE, TILE); c.strokeRect(px + 2, py - 8, TILE - 4, TILE - 4);
          c.fillStyle = '#7a4a24'; c.fillRect(px, py + TILE - 10, TILE, 10);
          c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(px + TILE / 2 + (vertical ? 0 : 18), py + TILE / 2 - 10 + (vertical ? 18 : 0), 4, 0, 7); c.fill();
        } else {
          // swung open against the side of the doorway
          if (vertical) { c.fillRect(px + 2, py + 4, 10, TILE - 8); c.strokeRect(px + 2, py + 4, 10, TILE - 8); }
          else { c.fillRect(px + 4, py + 2, TILE - 8, 10); c.strokeRect(px + 4, py + 2, TILE - 8, 10); }
        }
      } else if (t === 'v' && this.pxOn) {
        if (vents || row === null) this.ductTop(c, d.x, d.y); else this.ductBack(c, d.x, d.y);
      } else if (t === 'v') {
        // vent grate over anyone crawling inside
        c.fillStyle = 'rgba(60,58,82,.62)'; c.fillRect(px, py, TILE, TILE);
        c.strokeStyle = 'rgba(160,156,190,.75)'; c.lineWidth = 3;
        const along = tileAt(d.x - 1, d.y) === 'v' || tileAt(d.x + 1, d.y) === 'v';
        c.beginPath();
        for (let i = 8; i < TILE; i += 11) { if (along) { c.moveTo(px + i, py + 3); c.lineTo(px + i, py + TILE - 3); } else { c.moveTo(px + 3, py + i); c.lineTo(px + TILE - 3, py + i); } }
        c.stroke();
      }
    }
  }

  buildMini() {
    const s = 4, m = this.mini || (this.mini = document.createElement('canvas')); m.width = MW * s; m.height = MH * s;
    const c = m.getContext('2d'), th = currentMap.theme;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const t = tileAt(x, y);
      c.fillStyle = t === '#' ? th.wallFace : t === 'c' || t === 'p' ? th.crateDark : t === 'd' ? '#8a5a2b' : t === 'v' ? '#2b2740' : t === 'w' ? th.water : (t === 'A' || t === 'B') ? th.site : th.floor[1];
      c.fillRect(x * s, y * s, s, s);
    }
  }

  // ---------- effects ----------
  add(p) { this.fx.push(Object.assign({ vx: 0, vy: 0, life: .4, size: 6, color: '#fff', kind: 'dot', drag: 3, grow: 0 }, p, { max: p.life || .4, x0: p.x, y0: p.y })); }
  burst(x, y, n, color, speed = 220, size = 6, life = .4) { for (let i = 0; i < n; i++) { const a = Math.random() * 7, s = rand(.3, 1) * speed; this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color, size: size * rand(.6, 1.2), life: life * rand(.6, 1.2) }); } }
  ring(x, y, r, color, life = .4, width = 10) { this.add({ kind: 'ring', x, y, size: r, color, life, width }); }
  text(x, y, text, color, size = 26) { this.add({ kind: 'text', x, y, vy: -70, text, color, size, life: .8, drag: 1.5 }); }
  say(text, color = '#fff36b', size = 30, dur = 1.8) { this.callout = { text: text.toUpperCase(), color, size, t: dur, max: dur }; }
  showBanner(text, sub, color, dur = 2.4) { this.banner = { text, sub, color, t: 0, dur }; }

  txt(str, x, y, size, fill = '#fff', align = 'center', sw = .22) {
    const c = this.c; c.font = `${size}px ${FONT}`; c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.lineWidth = Math.max(3, size * sw); c.strokeStyle = INK; c.strokeText(str, x, y + size * .06); c.strokeText(str, x, y);
    c.fillStyle = fill; c.fillText(str, x, y);
  }

  // ---------- characters ----------
  trooper(e, g, alpha, mine, bare = false) {
    if (this.pxOn) return this.pxTrooper(e, g, alpha, mine, bare);
    const c = this.c, tc = TEAM[e.team], w = WEAPONS[e.slots[e.cur].id];
    c.save(); c.translate(e.x, e.y); c.globalAlpha = alpha;
    c.fillStyle = 'rgba(40,20,70,.28)'; c.beginPath(); c.ellipse(4, 12, 22, 15, 0, 0, 7); c.fill();
    c.save(); c.rotate(e.ang);
    const sw = Math.sin(e.walk * 6) * 7, moving = Math.hypot(e.vx, e.vy) > 30 ? 1 : 0;
    c.lineWidth = 4; c.strokeStyle = INK; c.lineJoin = 'round';
    // boots
    c.fillStyle = '#3b2f5c';
    for (const s of [-1, 1]) { c.beginPath(); c.ellipse(sw * s * moving - 2, s * 11, 9, 6.5, 0, 0, 7); c.fill(); c.stroke(); }
    // weapon
    const rc = e.recoil * 6, gl = w.len, big = gl > 30;
    this.wrapFill((e.gunSkins && e.gunSkins[e.slots[e.cur].id]) || e.wrap, 12 - rc, 3, gl + 6); rr(c, 12 - rc, 3, gl + 6, big ? 9 : 8, 3); c.fill(); c.stroke(); c.shadowBlur = 0;
    c.fillStyle = tc.light; c.fillRect(18 - rc, 5, Math.min(12, gl * .4), 3);
    if (w.pellets > 1) { c.fillStyle = '#39344f'; rr(c, gl + 8 - rc, 1, 9, 13, 3); c.fill(); c.stroke(); }
    if (gl > 44) { c.fillStyle = '#86e9ff'; c.beginPath(); c.arc(26 - rc, 7.5, 5, 0, 7); c.fill(); c.stroke(); }
    // gloves
    c.fillStyle = '#ffe2b8';
    c.beginPath(); c.arc(18 - rc, 9, 6.5, 0, 7); c.fill(); c.stroke();
    if (big) { c.beginPath(); c.arc(32 - rc, 5, 6, 0, 7); c.fill(); c.stroke(); }
    // pack
    const carrying = g.bomb.state === 'carried' && g.bomb.carrier === e;
    c.fillStyle = carrying ? '#ffd23f' : tc.dark; rr(c, -27, -10, 13, 20, 5); c.fill(); c.stroke();
    if (carrying) { c.fillStyle = Math.sin(this.t * 10) > 0 ? '#ff3b3b' : '#7a1d1d'; c.beginPath(); c.arc(-21, 0, 3.5, 0, 7); c.fill(); }
    // body
    c.fillStyle = tc.main; c.beginPath(); c.arc(0, 0, 20, 0, 7); c.fill(); c.stroke();
    this.suit(e.suit, tc, e.id || 0);
    // visor
    c.fillStyle = INK; rr(c, 6, -10, 10, 20, 5); c.fill();
    c.fillStyle = mine ? '#fff36b' : '#eafcff'; rr(c, 9, -7, 4.5, 14, 2.2); c.fill();
    this.skin(e.skin, alpha);
    if (e.hitT > 0) { c.globalAlpha = alpha * .8; c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 22, 0, 7); c.fill(); c.globalAlpha = alpha; }
    c.restore();
    if (bare) { c.restore(); return; }
    this.overhead(e, g, alpha, mine, -42);
    c.restore();
  }
  // pixel-art trooper: an 8-direction animated sprite, with the gun as its own sprite turned to the exact aim
  pxTrooper(e, g, alpha, mine, bare) {
    const c = this.c, wid = e.slots[e.cur].id, w = WEAPONS[wid], S = 2.3; // 1 art pixel = 2.3 world units
    const spd = Math.hypot(e.vx, e.vy), moving = spd > 30, crouch = !!e.acting, thr = this.thr.has(e) ? (this.t - this.thr.get(e)) / .45 : 9;
    let anim = 'idle', f = this.t * 5 + (e.id || 0);
    if (crouch) { anim = 'crouch'; f = Math.min(3, (e.actT || 0) * 4); }
    else if (thr >= 0 && thr < 1 && hasAnim(e.team, 'throw')) { anim = 'throw'; f = thr * animLen(e.team, 'throw'); }
    else if (moving && spd < RULES.quietSpeed && hasAnim(e.team, 'sneak')) { anim = 'sneak'; f = e.walk * .7; }
    else if (moving) { anim = 'walk'; f = e.walk * .9; }
    // held weapons: the gun is part of the armed sprites; planting, throwing and the unarmed fallback use the plain ones
    // firing: the aiming pose (gun raised along the facing), played through on each shot and held briefly after the last one
    const since = this.lastShot.has(e) ? this.t - this.lastShot.get(e) : 9;
    let af = null, sf0 = null;
    const sk = hasSkin(e.char || 'trooper') ? (e.char || 'trooper') : null, held = anim === 'idle' || anim === 'walk' || anim === 'sneak';
    if (sk) {
      // character skin: the same character in every pose; falls back to the older art while its sprites load
      // firing on the move: the walk-and-fire clip, legs in step with the walk; standing still: the firing clip
      if (since < .5 && held && (anim === 'walk' || anim === 'sneak')) af = skinFrame(sk, wid, e.team, e.ang, 'walkshoot', e.walk * (anim === 'sneak' ? .6 : .9));
      if (!af && since < .5 && held) { const t0 = skinFrame(sk, wid, e.team, e.ang, 'shoot', 0); if (t0) af = skinFrame(sk, wid, e.team, e.ang, 'shoot', since < .16 ? 1 + since / .16 * (t0.n - 1) : 1); }
      if (!af && held) af = skinFrame(sk, wid, e.team, e.ang, anim === 'sneak' ? 'walk' : anim, anim === 'idle' ? f : e.walk * (anim === 'sneak' ? .6 : .9));
      if (!held) sf0 = skinFrame(sk, wid, e.team, e.ang, anim, f) || skinFrame(sk, 'base', e.team, e.ang, anim, f);   // crouch / throw with the gun he's holding
    }
    if (!af && !sf0 && since < .5 && held) { const sf = armedFrame(e.team, wid, e.ang, 'shoot', 0, true); if (sf) af = armedFrame(e.team, wid, e.ang, 'shoot', since < .16 ? 1 + since / .16 * (sf.n - 1) : 1, true); }
    if (!af && !sf0) af = held && armedFrame(e.team, wid, e.ang, anim === 'sneak' ? 'walk' : anim, anim === 'idle' ? f : e.walk * (anim === 'sneak' ? .6 : .9));
    const fr = af || sf0 || trooperFrame(e.team, e.ang, anim, f), size = fr.s * S, oy = -10;
    c.save(); c.translate(e.x, e.y); c.globalAlpha = alpha; c.imageSmoothingEnabled = false;
    // shadow and rings on the ground at the boots (the sprite's feet sit ~36 units below the trooper's centre), under the sprite
    const fy = 35;
    c.fillStyle = 'rgba(40,20,70,.32)'; c.beginPath(); c.ellipse(0, fy, 20, 8, 0, 0, 7); c.fill();
    if (!bare) {
      c.lineWidth = 3; c.globalAlpha = alpha * .85; c.strokeStyle = TEAM[e.team].main; c.beginPath(); c.ellipse(0, fy, 19, 7.5, 0, 0, 7); c.stroke();
      if (mine) { c.strokeStyle = '#fff36b'; c.globalAlpha = alpha * .95; c.beginPath(); c.ellipse(0, fy, 24, 10, 0, 0, 7); c.stroke(); }
      c.globalAlpha = alpha;
    }
    // the gun: side-view sprite rotated to the aim, flipped when aiming left, behind the body when aiming away
    // firing: the trooper kicks back a little against the facing direction (heavier guns kick harder)
    const kick = (e.recoil || 0) * KICK(wid), fa0 = fr.dir * Math.PI / 4;
    c.translate(-Math.cos(fa0) * kick, -Math.sin(fa0) * kick * .6);
    if (af) this.lastArmed.set(e, { fr, S, oy, kick, x: e.x, y: e.y });
    // the gun is held in the hands: it pivots at its grip on a hand point that follows the body's facing,
    // and turns at most ~23 degrees off that facing so it never floats away from the sprite
    const key = 'gun_' + wid, GS = 1.3, fa = fr.dir * Math.PI / 4;
    let da = e.ang - fa; da = Math.atan2(Math.sin(da), Math.cos(da));
    const ga = fa + Math.max(-.4, Math.min(.4, da)), hx = Math.cos(fa) * 13, hy = oy + 21 + Math.sin(fa) * 7;
    const hasArmed = !!sk || !!armedFrame(e.team, wid, 0, 'idle', 0);
    const gun = () => {
      if (anim === 'throw' || hasArmed) return; // held-gun art: the gun is in the sprite (or put away while planting) // that hand is busy with the grenade
      const cv = gunCanvas(key, (e.gunSkins && e.gunSkins[wid]) || e.wrap, (k, id, x, y, len) => { const o = this.c; this.c = k; this.wrapFill(id, x, y, len); this.c = o; });
      const gw = cv.width * GS, gh = cv.height * GS, rc = (e.recoil || 0) * 5;
      c.save(); c.translate(hx, hy); c.rotate(ga); if (Math.cos(ga) < 0) c.scale(1, -1);
      c.drawImage(cv, -gw * .3 - rc, -gh * .55, gw, gh); c.restore();
    };
    const away = fr.dir >= 5 && fr.dir <= 7;
    if (af) {} else if (away) gun();
    // the charge strapped to his back: behind the sprite when he faces the camera (his back is turned away), on top otherwise
    const carrying = g.bomb.state === 'carried' && g.bomb.carrier === e, backAway = Math.sin(e.ang) > .25;
    if (carrying && backAway) this.backCharge(e, oy, true);
    c.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, -size / 2, -size / 2 + oy, size, size);
    if (af || (sf0 && fr.gun)) this.gunOver(fr, wid, (e.gunSkins && e.gunSkins[wid]) || e.wrap, size, oy, alpha, af ? e.recoil || 0 : 0); // crouch / throw keep their gun skin too
    if (e.hitT > 0) { c.globalAlpha = alpha * .75; c.drawImage(fr.white || this.whiteOf(fr), fr.white ? fr.sx : 0, fr.white ? fr.sy : 0, fr.s, fr.s, -size / 2, -size / 2 + oy, size, size); c.globalAlpha = alpha; }
    if (!af && !away) gun();
    // (hats and suits are retired until they're remade for this art)
    // the charge on your back
    if (carrying && !backAway) this.backCharge(e, oy, false);
    if (bare) { c.restore(); return; }
    if (this.ohq) this.ohq.push([e, alpha, mine]); else this.overhead(e, g, alpha, mine, -58);
    c.restore();
  }
  // a trooper went down: play the fall, then leave the body there for the rest of the round
  // a suit painted onto the armour of a pixel trooper (only the team-coloured pixels, so sides stay readable)
  suitOver(fr, e, size, oy, alpha) {
    const sc = this.suitScratch || (this.suitScratch = document.createElement('canvas')); sc.width = sc.height = fr.s;
    const k = sc.getContext('2d'), pats = this.suitPats || (this.suitPats = {}), key = e.suit + e.team;
    if (!pats[key]) {
      const t = document.createElement('canvas'); t.width = t.height = 12; const o = this.c; this.c = t.getContext('2d');
      this.c.translate(6, 6); this.c.scale(.5, .5); this.c.fillStyle = TEAM[e.team].main; this.c.fillRect(-14, -14, 28, 28); this.suit(e.suit, TEAM[e.team], 3); this.c = o;
      pats[key] = k.createPattern(t, 'repeat');
    }
    k.drawImage(fr.mask, fr.sx, fr.sy, fr.s, fr.s, 0, 0, fr.s, fr.s);
    k.globalCompositeOperation = 'source-in'; k.fillStyle = pats[key]; k.fillRect(0, 0, fr.s, fr.s);
    const c = this.c; c.globalAlpha = alpha * .6; c.drawImage(sc, -size / 2, -size / 2 + oy, size, size); c.globalAlpha = alpha;
  }
  // a white silhouette of one frame (hit flash) for art without a prebuilt one
  whiteOf(fr) {
    const sc = this.whiteScratch || (this.whiteScratch = document.createElement('canvas')); sc.width = sc.height = fr.s;
    const k = sc.getContext('2d'); k.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, 0, 0, fr.s, fr.s); k.globalCompositeOperation = 'source-in'; k.fillStyle = '#fff'; k.fillRect(0, 0, fr.s, fr.s); return sc;
  }
  // colour the held gun: each weapon's accent colour, or the player's gun skin
  // the gun's bounding box inside one sprite frame (from its mask), cached per frame
  gunBox(fr) {
    const cache = this.gunBoxes || (this.gunBoxes = new Map()), key = (fr.gun.src || fr.file || '') + ':' + fr.sx + ',' + fr.sy;
    let bb = cache.get(key);
    if (!bb) {
      const t = this.boxScratch || (this.boxScratch = document.createElement('canvas')); t.width = t.height = fr.s;
      const k = t.getContext('2d', { willReadFrequently: true }); k.clearRect(0, 0, fr.s, fr.s); k.drawImage(fr.gun, fr.sx, fr.sy, fr.s, fr.s, 0, 0, fr.s, fr.s);
      const d = k.getImageData(0, 0, fr.s, fr.s).data; let x0 = fr.s, y0 = fr.s, x1 = -1, y1 = -1;
      for (let y = 0; y < fr.s; y++) for (let x = 0; x < fr.s; x++) if (d[(y * fr.s + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      bb = x1 < 0 ? [0, 0, fr.s, fr.s] : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]; cache.set(key, bb);
    }
    return bb;
  }
  gunOver(fr, wid, wrap, size, oy, alpha, flash = 0) {
    const sc = this.gunScratch || (this.gunScratch = document.createElement('canvas')); sc.width = sc.height = fr.s;
    const k = sc.getContext('2d'), skin = wrap && wrap !== 'none', c = this.c;
    if (!fr.gun) return;
    k.drawImage(fr.gun, fr.sx, fr.sy, fr.s, fr.s, 0, 0, fr.s, fr.s); k.globalCompositeOperation = 'source-in';
    // guns drawn in their real colours only need painting for a gun skin; key-coloured ones get their accent tint
    if (skin || !fr.real) {
      if (skin) {
        // fit the skin to this frame's gun (its box in the sprite), not the whole frame: otherwise a gradient or pattern
        // lands differently on the gun in every direction and pose and the colours seem to change
        const bb = this.gunBox(fr), o = this.c; this.c = k;
        k.save(); k.translate(bb[0], bb[1]);
        if (GRAD_WRAPS.has(wrap)) { k.scale(Math.max(bb[2], bb[3]) / 40, bb[3] / 30); this.wrapFill(wrap, 0, 0, 40); k.fillRect(0, 0, 40, 30); } // gradients: stretched over the gun in the shop icon's proportions
        else { this.wrapFill(wrap, 0, 0, bb[2]); k.fillRect(0, 0, bb[2], bb[3]); }                                                       // patterns: same size, anchored to the gun
        k.restore();
        this.c = o; k.shadowBlur = 0;
      } else { k.fillStyle = GUN_TINT[wid] || '#8a90a8'; k.fillRect(0, 0, fr.s, fr.s); }
      c.globalAlpha = alpha * (skin ? .78 : .45); c.drawImage(sc, -size / 2, -size / 2 + oy, size, size);
    }
    if (flash > .55) { // the gun lights up for a moment as it fires
      k.globalCompositeOperation = 'source-in'; k.fillStyle = '#fff6a8'; k.fillRect(0, 0, fr.s, fr.s);
      c.globalAlpha = alpha * (flash - .55) * 1.6; c.drawImage(sc, -size / 2, -size / 2 + oy, size, size);
    }
    c.globalAlpha = alpha;
  }
  // where to put the muzzle flash for a shot: the barrel tip of the held-gun sprite (null in classic graphics)
  shot(e) { this.lastShot.set(e, this.t); }
  muzzleAt(e) {
    const l = this.pxOn && this.lastArmed.get(e); if (!l) return null;
    const [mx, my] = muzzleOf(l.fr), fa = l.fr.dir * Math.PI / 4, dx = (mx - l.fr.s / 2) * l.S, dy = (my - l.fr.s / 2) * l.S + l.oy;
    const ang = this.iso ? this.sprAng(e.ang) : e.ang, a = fa + Math.max(-.4, Math.min(.4, Math.atan2(Math.sin(ang - fa), Math.cos(ang - fa))));
    // iso: the trooper is a billboard (isoTrooper), so the gun tip is an offset in its picture, not a point on the floor;
    // the flash is drawn in that same billboard (off) and turned in picture space (a is already a screen angle)
    if (this.iso) return { x: e.x, y: e.y, a, off: [dx, dy - 35] };
    return { x: e.x + dx, y: e.y + dy, a };
  }
  thrown(e) { this.thr.set(e, this.t); }
  body(e) { if (this.pxOn) this.bodies.push({ e, team: e.team, x: e.x, y: e.y, ang: e.ang, t0: this.t, wid: e.slots && e.slots[e.cur] && e.slots[e.cur].id, sk: hasSkin(e.char || 'trooper') ? (e.char || 'trooper') : null }); }
  drawBodies(g) {
    const c = this.c; c.imageSmoothingEnabled = false;
    this.bodies = this.bodies.filter(b => !b.e.alive);
    for (const b of this.bodies) this.drawBody(b);
  }
  drawBody(b) {
    const c = this.c; c.imageSmoothingEnabled = false;
    {
      if (b.e.alive) return;
      const S = 2.3, real = hasAnim(b.team, 'death'), n = real ? animLen(b.team, 'death') : 1, f = Math.min(n - 1, (this.t - b.t0) * 12);
      const ang = this.sprAng(b.ang), sfr = b.sk && (skinFrame(b.sk, b.wid, b.team, ang, 'death', Math.min(6, (this.t - b.t0) * 12)) || skinFrame(b.sk, 'base', b.team, ang, 'death', Math.min(6, (this.t - b.t0) * 12)));
      const fr = sfr || trooperFrame(b.team, ang, real ? 'death' : 'idle', f), size = fr.s * S;
      c.save(); if (this.iso) this.billboard(c, b.x, b.y, 0, b.x, b.y + 35, ISO_SPR); c.translate(b.x, b.y); c.globalAlpha = .9;
      if (!real && !sfr) { c.rotate(Math.PI / 2); c.globalAlpha = .6; }
      c.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, -size / 2, -size / 2 - 10, size, size);
      c.restore();
    }
  }
  // name, health and armour above a trooper, plus flash stars and the plant / defuse ring
  overhead(e, g, alpha, mine, by) {
    const c = this.c, bw = 46, bh = 9;
    c.fillStyle = INK; rr(c, -bw / 2 - 3, by - 3, bw + 6, bh + 6, 6); c.fill();
    c.fillStyle = '#463a66'; rr(c, -bw / 2, by, bw, bh, 4); c.fill();
    c.fillStyle = e.hp > 35 ? (e.team === 0 ? '#5cf08a' : '#ff6b7f') : '#ffb020'; rr(c, -bw / 2, by, Math.max(4, bw * e.hp / 100), bh, 4); c.fill();
    if (e.armor > 0) { c.fillStyle = '#bfe8ff'; c.fillRect(-bw / 2 + 2, by + bh - 3, (bw - 4) * e.armor / 50, 2.5); }
    this.txt(e.isPlayer ? 'YOU' : e.name, 0, by - 13, 13, mine ? '#fff36b' : '#fff', 'center', .32);
    if (e.blindT > .2) for (let i = 0; i < 3; i++) { const a = this.t * 5 + i * 2.1; this.star(Math.cos(a) * 20, -30 + Math.sin(a) * 6, 6, '#fff36b'); }
    if (e.acting) {
      c.lineWidth = 7; c.strokeStyle = INK; c.beginPath(); c.arc(0, 0, 31, 0, 7); c.stroke();
      c.lineWidth = 4; c.strokeStyle = '#ffd23f'; c.beginPath(); c.arc(0, 0, 31, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e.actT / (e.actNeed || 3)); c.stroke();
    }
  }
  // hats and accessories, drawn in the trooper's rotated frame (facing +x)
  skin(id, alpha) {
    const c = this.c;
    if (!id || id === 'none') return;
    c.lineWidth = 3.5; c.strokeStyle = INK; c.lineJoin = 'round';
    if (id === 'cap') {
      c.fillStyle = '#ff7a1a'; c.beginPath(); c.arc(-3, 0, 14, 0, 7); c.fill(); c.stroke();
      rr(c, 7, -11, 11, 22, 6); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(-3, 0, 3.5, 0, 7); c.fill();
    } else if (id === 'shades') {
      c.fillStyle = '#16121f'; rr(c, 4, -13, 12, 26, 5); c.fill(); c.stroke();
      c.fillStyle = '#7ad7ff'; c.fillRect(9, -9, 3, 5); c.fillRect(9, 3, 3, 5);
    } else if (id === 'bandana') {
      c.fillStyle = '#e83f6f'; c.beginPath(); c.arc(0, 0, 19, -1.25, 1.25); c.arc(0, 0, 12, 1.25, -1.25, true); c.closePath(); c.fill(); c.stroke();
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-17, s * 3); c.lineTo(-30, s * 10); c.lineTo(-25, s * 2); c.closePath(); c.fill(); c.stroke(); }
    } else if (id === 'crown') {
      c.fillStyle = '#ffd23f'; c.beginPath();
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 9 : 15; c.lineTo(-2 + Math.cos(a) * r, Math.sin(a) * r); }
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(-2, 0, 3.5, 0, 7); c.fill();
    } else if (id === 'horns') {
      c.fillStyle = '#fff6dc';
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-4, s * 12); c.quadraticCurveTo(2, s * 30, 12, s * 26); c.lineTo(4, s * 14); c.closePath(); c.fill(); c.stroke(); }
    } else if (id === 'mohawk') {
      c.fillStyle = '#3aff9e'; c.beginPath(); c.moveTo(-18, 0);
      for (let i = 0; i <= 5; i++) { const x = -16 + i * 5.5; c.lineTo(x, -5); c.lineTo(x + 2.75, 0); } c.lineTo(12, 5);
      for (let i = 5; i >= 0; i--) { const x = -16 + i * 5.5; c.lineTo(x + 2.75, 0); c.lineTo(x, 5); }
      c.closePath(); c.fill(); c.stroke();
    } else if (id === 'antenna') {
      c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.moveTo(-4, 0); c.lineTo(-20, -16); c.stroke();
      c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(-21, -17, 5.5, 0, 7); c.fill(); c.lineWidth = 3; c.stroke();
    } else if (id === 'beanie') {
      c.fillStyle = '#5cf08a'; c.beginPath(); c.arc(-2, 0, 15, 0, 7); c.fill(); c.stroke();
      c.strokeStyle = '#2f8f4a'; c.lineWidth = 3; for (const r of [6, 11]) { c.beginPath(); c.arc(-2, 0, r, 0, 7); c.stroke(); }
      c.fillStyle = '#fff'; c.strokeStyle = INK; c.lineWidth = 3; c.beginPath(); c.arc(-2, 0, 4.5, 0, 7); c.fill(); c.stroke();
    } else if (id === 'headphones') {
      c.strokeStyle = INK; c.lineWidth = 7; c.beginPath(); c.arc(-1, 0, 17, -1.6 - .2, 1.6 + .2, true); c.stroke();
      c.strokeStyle = '#ff4d6a'; c.lineWidth = 4; c.beginPath(); c.arc(-1, 0, 17, -1.6 - .2, 1.6 + .2, true); c.stroke();
      c.fillStyle = '#39344f'; c.strokeStyle = INK; c.lineWidth = 3; for (const s of [-1, 1]) { rr(c, -6, s * 19 - 6, 12, 12, 4); c.fill(); c.stroke(); }
    } else if (id === 'party') {
      c.fillStyle = '#b388ff'; c.beginPath(); c.arc(-2, 0, 11, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#ffd23f'; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; c.beginPath(); c.arc(-2 + Math.cos(a) * 7, Math.sin(a) * 7, 2, 0, 7); c.fill(); }
      c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(-2, 0, 3.5, 0, 7); c.fill(); c.stroke();
    } else if (id === 'tophat') {
      c.fillStyle = '#1d1b24'; c.beginPath(); c.arc(-2, 0, 17, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(-2, 0, 11, 0, 7); c.fill();
      c.fillStyle = '#2b2833'; c.beginPath(); c.arc(-2, 0, 9, 0, 7); c.fill(); c.stroke();
    } else if (id === 'viking') {
      c.fillStyle = '#b9c3d6'; c.beginPath(); c.arc(-2, 0, 14, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#fff6dc'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(-6, s * 11); c.quadraticCurveTo(-4, s * 28, -16, s * 30); c.lineTo(-8, s * 13); c.closePath(); c.fill(); c.stroke(); }
      c.strokeStyle = '#8a92a6'; c.lineWidth = 3; c.beginPath(); c.moveTo(-2, -13); c.lineTo(-2, 13); c.stroke();
    } else if (id === 'laurel') {
      c.strokeStyle = '#3d8a3a'; c.lineWidth = 3; c.beginPath(); c.arc(-2, 0, 14, .5, 5.8); c.stroke();
      c.fillStyle = '#5cf08a';
      for (let i = 0; i < 9; i++) { const a = .7 + i * .6, px = -2 + Math.cos(a) * 14, py = Math.sin(a) * 14; c.save(); c.translate(px, py); c.rotate(a + 1.2); c.beginPath(); c.ellipse(0, 0, 5.5, 2.6, 0, 0, 7); c.fill(); c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke(); c.restore(); }
      c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(-2 + 14, 0, 3.2, 0, 7); c.fill(); c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
    } else if (id === 'halo') {
      c.globalAlpha = alpha * (.75 + .25 * Math.sin(this.t * 4)); c.strokeStyle = '#fff36b'; c.lineWidth = 5;
      c.beginPath(); c.arc(-2, 0, 13, 0, 7); c.stroke(); c.globalAlpha = alpha;
    }
  }
  // suits: a pattern on the body, always inside a ring of team colour so sides stay readable
  suit(id, tc, seed) {
    const c = this.c;
    c.save(); c.beginPath(); c.arc(0, 0, 17.5, 0, 7); c.clip();
    if (!id || id === 'none') {
      c.fillStyle = tc.dark; c.beginPath(); c.arc(-2, 0, 13.5, 0, 7); c.fill();
    } else if (id === 'stripes') {
      c.fillStyle = tc.dark; for (let x = -26; x < 26; x += 9) { c.beginPath(); c.moveTo(x, -20); c.lineTo(x + 4, -20); c.lineTo(x + 14, 20); c.lineTo(x + 10, 20); c.fill(); }
    } else if (id === 'dots') {
      c.fillStyle = tc.dark; for (let y = -16; y <= 16; y += 8) for (let x = -16 + (y / 8 % 2 ? 4 : 0); x <= 16; x += 8) { c.beginPath(); c.arc(x, y, 2.4, 0, 7); c.fill(); }
    } else if (id === 'camo') {
      for (const [x, y, r, col] of [[-8, -6, 7, tc.dark], [6, 7, 6, '#3b2f5c'], [7, -9, 5, tc.dark], [-6, 9, 5, tc.light], [-13, 2, 4, '#3b2f5c'], [12, 0, 4, tc.light]]) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r, r * .7, x * .1, 0, 7); c.fill(); }
    } else if (id === 'checker') {
      c.fillStyle = tc.dark; for (let y = -18; y < 18; y += 6) for (let x = -18; x < 18; x += 6) if (((x + y) / 6 & 1) === 0) c.fillRect(x, y, 6, 6);
    } else if (id === 'flames') {
      c.fillStyle = tc.dark; c.fillRect(-20, -20, 40, 40);
      for (const [y, col] of [[-8, '#ff4d1a'], [0, '#ffb020'], [8, '#ff4d1a']]) { c.fillStyle = col; c.beginPath(); c.moveTo(-20, y - 5); c.quadraticCurveTo(2, y - 7, 12, y); c.quadraticCurveTo(2, y + 7, -20, y + 5); c.fill(); }
    } else if (id === 'neon') {
      c.fillStyle = '#140f2a'; c.fillRect(-20, -20, 40, 40);
      c.strokeStyle = tc.light; c.lineWidth = 2.5; c.shadowColor = tc.light; c.shadowBlur = 8;
      c.beginPath(); c.arc(0, 0, 12, 0, 7); c.stroke(); c.beginPath(); c.moveTo(-12, 0); c.lineTo(12, 0); c.stroke(); c.shadowBlur = 0;
    } else if (id === 'gold') {
      const gr = c.createLinearGradient(-15, -15, 15, 15); gr.addColorStop(0, '#fff0a0'); gr.addColorStop(.5, '#ffcf3f'); gr.addColorStop(1, '#c98a10');
      c.fillStyle = gr; c.fillRect(-20, -20, 40, 40);
    } else if (id === 'galaxy') {
      c.fillStyle = '#1b1440'; c.fillRect(-20, -20, 40, 40);
      c.globalAlpha *= .55; c.fillStyle = tc.main; c.beginPath(); c.ellipse(-3, 2, 13, 6, -.5, 0, 7); c.fill(); c.globalAlpha /= .55;
      c.fillStyle = '#fff'; for (let i = 0; i < 9; i++) { const a = (i * 2.4 + seed) % 6.28, r = 3 + (i * 37 % 13); c.fillRect(Math.cos(a) * r - .8, Math.sin(a) * r - .8, 1.8, 1.8); }
    }
    c.restore();
    // team ring + shine on top of every suit
    c.strokeStyle = tc.main; c.lineWidth = 3.5; c.beginPath(); c.arc(0, 0, 17.6, 0, 7); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(-5, -6, 4, 0, 7); c.fill();
  }
  // weapon wraps: sets the fill for the gun body
  wrapFill(id, x, y, len) {
    const c = this.c;
    if (!id || id === 'none') { c.fillStyle = '#39344f'; return; }
    if (id === 'gold') { const g = c.createLinearGradient(x, y, x, y + 9); g.addColorStop(0, '#fff0a0'); g.addColorStop(1, '#c98a10'); c.fillStyle = g; return; }
    if (id === 'rainbow') { const g = c.createLinearGradient(x, 0, x + len, 0); ['#ff4d6a', '#ffb020', '#ffd23f', '#5cf08a', '#3aa8ff', '#b388ff'].forEach((col, i) => g.addColorStop(i / 5, col)); c.fillStyle = g; return; }
    if (id === 'chrome') { const g = c.createLinearGradient(x, y, x, y + 9); [['#fbfdff', 0], ['#a3afc2', .35], ['#eef3fa', .55], ['#5c667a', 1]].forEach(([col, t]) => g.addColorStop(t, col)); c.fillStyle = g; return; }
    if (id === 'sunset') { const g = c.createLinearGradient(x, 0, x + len, 0); ['#ffc23a', '#ff6a5c', '#d8408c', '#6a36c8'].forEach((col, i) => g.addColorStop(i / 3, col)); c.fillStyle = g; return; }
    if (id === 'neon') { c.fillStyle = '#3aff9e'; c.shadowColor = '#3aff9e'; c.shadowBlur = 10; return; }
    if (id === 'aurora') { const s = Math.sin(this.t * 1.5) * len * .3, g = c.createLinearGradient(x + s, y, x + len + s, y + 9); ['#3affc4', '#3aa8ff', '#b388ff', '#ff6bd6'].forEach((col, i) => g.addColorStop(i / 3, col)); c.fillStyle = g; c.shadowColor = '#7af0ff'; c.shadowBlur = 8; return; }
    if (id === 'master') { const g = c.createLinearGradient(x, y, x + len, y + 9); g.addColorStop(0, '#14102a'); g.addColorStop(.45, '#3b2f5c'); g.addColorStop(.5, '#ffd23f'); g.addColorStop(.55, '#3b2f5c'); g.addColorStop(1, '#14102a'); c.fillStyle = g; c.shadowColor = '#ffd23f'; c.shadowBlur = 6 + 4 * Math.sin(this.t * 3); return; }
    const pat = this.wrapPatterns || (this.wrapPatterns = {});
    if (!pat[id]) {
      const t = document.createElement('canvas'); t.width = t.height = 12; const k = t.getContext('2d');
      const draw = { camo: () => { k.fillStyle = '#5b6b3a'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#2f3a1e'; k.fillRect(1, 2, 5, 3); k.fillRect(7, 7, 4, 4); k.fillStyle = '#8a7a4a'; k.fillRect(6, 1, 4, 3); },
        ice: () => { k.fillStyle = '#9fe8ff'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#e8fbff'; k.fillRect(0, 0, 12, 3); k.fillRect(3, 7, 4, 2); },
        candy: () => { k.fillStyle = '#fff'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#ff4d6a'; k.beginPath(); k.moveTo(0, 0); k.lineTo(5, 0); k.lineTo(12, 7); k.lineTo(12, 12); k.closePath(); k.fill(); },
        carbon: () => { k.fillStyle = '#1d1b24'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#34313f'; k.fillRect(0, 0, 6, 6); k.fillRect(6, 6, 6, 6); },
        tiger: () => { k.fillStyle = '#ff9d2e'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#1a1333'; k.beginPath(); k.moveTo(2, 0); k.lineTo(5, 0); k.lineTo(3, 12); k.lineTo(1, 12); k.fill(); k.beginPath(); k.moveTo(8, 0); k.lineTo(10, 0); k.lineTo(9, 7); k.lineTo(7, 7); k.fill(); },
        digital: () => { k.fillStyle = '#5a8fd6'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#2c4f8a'; k.fillRect(0, 0, 4, 4); k.fillRect(6, 4, 4, 4); k.fillRect(2, 8, 4, 4); k.fillStyle = '#a8d0ff'; k.fillRect(8, 0, 4, 2); k.fillRect(0, 6, 2, 2); },
        royal: () => { k.fillStyle = '#5b2a9e'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#ffd23f'; k.fillRect(0, 5, 12, 2); k.fillStyle = '#7d4bd0'; k.fillRect(0, 0, 12, 2); },
        bubble: () => { k.fillStyle = '#ff9ab1'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#fff'; k.beginPath(); k.arc(3, 3, 1.6, 0, 7); k.arc(9, 8, 1.6, 0, 7); k.fill(); },
        veteran: () => { k.fillStyle = '#4a5560'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#c0c8d2'; k.fillRect(0, 0, 12, 2); k.fillStyle = '#2a3038'; k.fillRect(0, 6, 12, 1); k.fillRect(5, 0, 1, 12); k.fillStyle = '#ffd23f'; k.fillRect(8, 8, 2, 2); },
        sakura: () => { k.fillStyle = '#ffc6dc'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#ff6fa3'; for (const [px, py] of [[2, 2], [8, 7]]) { k.fillRect(px, py - 1, 1, 3); k.fillRect(px - 1, py, 3, 1); } k.fillStyle = '#fff'; k.fillRect(5, 9, 1, 1); k.fillRect(10, 2, 1, 1); },
        zebra: () => { k.fillStyle = '#f2f2f2'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#16141c'; k.beginPath(); k.moveTo(0, 2); k.lineTo(6, 0); k.lineTo(8, 0); k.lineTo(0, 5); k.fill(); k.beginPath(); k.moveTo(3, 12); k.lineTo(12, 5); k.lineTo(12, 8); k.lineTo(6, 12); k.fill(); },
        hazard: () => { k.fillStyle = '#ffd23f'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#16141c'; k.beginPath(); k.moveTo(0, 0); k.lineTo(4, 0); k.lineTo(12, 8); k.lineTo(12, 12); k.closePath(); k.fill(); k.beginPath(); k.moveTo(0, 8); k.lineTo(4, 12); k.lineTo(0, 12); k.fill(); },
        dragon: () => { k.fillStyle = '#6e1212'; k.fillRect(0, 0, 12, 12); k.strokeStyle = '#c8302a'; k.lineWidth = 1.5; for (const [px, py] of [[3, 3], [9, 3], [6, 9], [0, 9], [12, 9]]) { k.beginPath(); k.arc(px, py, 3, 0, Math.PI); k.stroke(); } k.fillStyle = '#ff7a3d'; k.fillRect(3, 5, 1, 1); k.fillRect(9, 5, 1, 1); },
        galaxy: () => { k.fillStyle = '#1a1040'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#3d2a86'; k.fillRect(1, 6, 6, 4); k.fillRect(7, 1, 4, 3); k.fillStyle = '#ff6bd6'; k.fillRect(3, 7, 2, 1); k.fillStyle = '#fff'; k.fillRect(2, 2, 1, 1); k.fillRect(9, 8, 1, 1); k.fillStyle = '#9fe8ff'; k.fillRect(6, 4, 1, 1); },
        circuit: () => { k.fillStyle = '#0f2a1e'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#2fd47a'; k.fillRect(0, 3, 7, 1); k.fillRect(6, 3, 1, 6); k.fillRect(6, 8, 6, 1); k.fillRect(2, 6, 1, 6); k.fillStyle = '#b8ffd9'; k.fillRect(1, 2, 2, 2); k.fillRect(10, 7, 2, 2); },
        arctic: () => { k.fillStyle = '#e9f1f7'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#b9c9d8'; k.fillRect(0, 0, 4, 4); k.fillRect(6, 4, 4, 4); k.fillRect(2, 8, 4, 4); k.fillStyle = '#8297ad'; k.fillRect(8, 0, 2, 2); k.fillRect(0, 6, 2, 2); k.fillRect(10, 10, 2, 2); },
        ocean: () => { k.fillStyle = '#1e6aa4'; k.fillRect(0, 0, 12, 12); k.strokeStyle = '#4fb6ea'; k.lineWidth = 1.5; for (const py of [3, 9]) { k.beginPath(); k.moveTo(0, py); k.quadraticCurveTo(3, py - 3, 6, py); k.quadraticCurveTo(9, py + 3, 12, py); k.stroke(); } k.fillStyle = '#d4f4ff'; k.fillRect(5, 2, 2, 1); k.fillRect(11, 8, 1, 1); },
        lava: () => { k.fillStyle = '#3a1a14'; k.fillRect(0, 0, 12, 12); k.fillStyle = '#ff5a1f'; k.fillRect(2, 3, 6, 3); k.fillStyle = '#ffd23f'; k.fillRect(4, 4, 2, 1); k.fillStyle = '#ff5a1f'; k.fillRect(8, 8, 3, 3); } };
      (draw[id] || draw.carbon)(); pat[id] = c.createPattern(t, 'repeat');
    }
    c.fillStyle = pat[id];
  }
  // a player portrait (the PixelLab avatars), fitted to the canvas; falls back to the trooper if the art isn't there
  get PORTRAITS() { return 6; }   // fx_portrait_0..5 in assets/px
  portrait(canvas, idx, look) {
    const k = canvas.getContext('2d'); k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, canvas.width, canvas.height); k.imageSmoothingEnabled = false;
    if (!fxSprite(k, 'portrait_' + ((idx % this.PORTRAITS) + this.PORTRAITS) % this.PORTRAITS, canvas.width / 2, canvas.height / 2, canvas.width * .96)) this.preview(canvas, look || {}, 0);
  }
  // PixelLab hit spark where a bullet lands, and the flashbang's pop; false when the art isn't there (the caller
  // falls back to its rings and bursts)
  impactFx(x, y) { const n = fxFrames('impact'); if (n) this.add({ kind: 'sprite', key: 'impact', n, x, y, size: 58, life: .3, drag: 0 }); return !!n; }
  flashFx(x, y) { const n = fxFrames('flashpop'); if (n) this.add({ kind: 'sprite', key: 'flashpop', n, x, y, size: 560, life: .55, drag: 0 }); return !!n; }
  // a PixelLab explosion played once at x,y (falls back to nothing: the rings and bursts still play)
  explosion(x, y, size) { const n = fxFrames('explosion'); if (n) this.add({ kind: 'sprite', key: 'explosion', n, x, y, size, life: .7, drag: 0 }); }
  // kill effects: extra flourish when this player gets a kill
  killFx(id, x, y) {
    // PixelLab strips: [art px -> world scale, play time in s]
    const KFX = { confetti: [2.3, 1.07], stars: [2.3, .8], hearts: [2.3, .8], pixels: [2.3, .8], lightning: [1.4, .7], coins: [2.3, .94], frost: [2.3, .83], nova: [2.6, .44], ghost: [2.3, .8], skull: [2.3, .8], vortex: [2.3, 1.4], fireworks: [2.3, 1.14] };
    const sk = 'kill_' + id, n = this.pxOn && KFX[id] && fxFrames(sk);
    if (n) { const s = PX.pack.fx[sk]; this.add({ kind: 'sprite', key: sk, n, x, y, size: s.w * KFX[id][0], life: KFX[id][1] / .75, drag: 0 }); if (id === 'coins') this.add({ kind: 'text', x, y: y - 40, vy: -40, text: '+$', color: '#8dffb0', size: 22, life: .9, drag: 1 }); return; }
    const rnd = (a, b) => a + Math.random() * (b - a);
    const cols = ['#ff4d6a', '#ffd23f', '#5cf08a', '#3aa8ff', '#b388ff', '#ff9d2e'];
    if (id === 'confetti') for (let i = 0; i < 26; i++) { const a = rnd(0, 7), s = rnd(120, 420); this.add({ kind: 'square', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, color: cols[i % 6], size: rnd(5, 9), life: rnd(.6, 1), drag: 2.2, spin: rnd(-12, 12) }); }
    else if (id === 'stars') for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28, s = rnd(160, 260); this.add({ kind: 'star', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: '#ffd23f', size: rnd(8, 12), life: .8, drag: 3 }); }
    else if (id === 'hearts') for (let i = 0; i < 9; i++) { const a = rnd(0, 7), s = rnd(80, 220); this.add({ kind: 'heart', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 90, color: i % 2 ? '#ff4d6a' : '#ff9ab1', size: rnd(9, 13), life: .9, drag: 2.5 }); }
    else if (id === 'pixels') for (let i = 0; i < 22; i++) { const a = rnd(0, 7), s = rnd(60, 300); this.add({ kind: 'square', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: i % 3 ? '#3aff9e' : '#14102a', size: rnd(6, 12), life: rnd(.4, .8), drag: 4, spin: 0 }); }
    else if (id === 'lightning') {
      for (let k = 0; k < 3; k++) { let px = x + rnd(-30, 30), py = y - 220; const pts = [[px, py]]; while (py < y) { py += rnd(25, 45); px += rnd(-22, 22); pts.push([px, Math.min(py, y)]); }
        this.add({ kind: 'bolt', x: 0, y: 0, pts, color: k ? '#9fe8ff' : '#fff36b', size: 6, life: .35, drag: 0 }); }
      this.ring(x, y, 120, '#9fe8ff', .45, 10); this.burst(x, y, 14, '#fff36b', 380, 6, .45);
    }
    else if (id === 'coins') {
      for (let i = 0; i < 14; i++) { const a = -Math.PI / 2 + rnd(-1.1, 1.1), s = rnd(220, 420); this.add({ kind: 'coin', x, y: y - 10, vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav: 900, color: '#ffd23f', size: rnd(9, 12), life: rnd(.8, 1.1), drag: .8, spin: rnd(8, 16) }); }
      this.add({ kind: 'text', x, y: y - 40, vy: -40, text: '+$', color: '#8dffb0', size: 22, life: .9, drag: 1 });
    }
    else if (id === 'frost') {
      this.ring(x, y, 110, '#bff4ff', .5, 9); this.ring(x, y, 70, '#ffffff', .35, 5);
      for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28, s = rnd(90, 200); this.add({ kind: 'flake', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s + 20, grav: 60, color: i % 2 ? '#ffffff' : '#7fd8ff', size: rnd(10, 14), life: rnd(.9, 1.3), drag: 2.2, spin: rnd(-3, 3) }); }
    }
    else if (id === 'nova') {
      this.ring(x, y, 150, '#ffffff', .4, 12); this.ring(x, y, 110, '#b388ff', .6, 8); this.ring(x, y, 60, '#ff6bd6', .3, 6);
      for (let i = 0; i < 24; i++) { const a = i / 24 * 6.28, s = rnd(380, 520); this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: i % 2 ? '#fff' : '#b388ff', size: 4, life: .45, drag: 4 }); }
    }
    else if (id === 'ghost') {
      this.add({ kind: 'ghost', x, y: y - 10, vy: -70, color: '#f2f0ff', size: 44, life: 1.4, drag: .6, wob: rnd(0, 6) });
      for (let i = 0; i < 8; i++) { const a = rnd(0, 7), s = rnd(40, 110); this.add({ kind: 'star', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, color: '#d6ccff', size: rnd(4, 6), life: .9, drag: 2 }); }
    }
    else if (id === 'skull') {
      this.add({ kind: 'skull', x, y: y - 24, vy: -50, color: '#f4f0e8', size: 48, life: 1.1, drag: 1.5 });
      for (let i = 0; i < 14; i++) { const a = rnd(0, 7), s = rnd(120, 300); this.add({ kind: 'square', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: i % 2 ? '#b388ff' : '#3a2a5c', size: rnd(4, 7), life: rnd(.4, .7), drag: 3, spin: rnd(-8, 8) }); }
    }
    else if (id === 'vortex') {
      this.add({ kind: 'hole', x, y, size: 34, life: 1.1, drag: 0 });
      for (let i = 0; i < 26; i++) this.add({ kind: 'orbit', x, y, cx: x, cy: y, r0: rnd(70, 150), a0: rnd(0, 7), turn: rnd(5, 8), color: ['#b388ff', '#ff6bd6', '#3aa8ff', '#ffffff'][i % 4], size: rnd(3, 6), life: rnd(.7, 1.1), drag: 0 });
    }
    else if (id === 'fireworks') {
      for (let k = 0; k < 3; k++) { const cx = x + rnd(-50, 50), cy = y + rnd(-60, 10), col = cols[(Math.random() * 6) | 0];
        this.ring(cx, cy, 90, col, .5, 8);
        for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28, s = rnd(220, 320); this.add({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: col, size: 5, life: .7, drag: 3 }); } }
    }
  }
  // a small pixel-art icon (buy menu); hidden in classic graphics
  icon(cv, key) {
    const on = this.pxOn && PX.pack.items[key]; cv.style.display = on ? '' : 'none';
    if (!on || cv.dataset.done) return; cv.dataset.done = 1;
    const k = cv.getContext('2d'), [w, h] = itemSize(key), s = Math.min(cv.width / w, cv.height / h);
    k.imageSmoothingEnabled = false; k.translate(cv.width / 2, cv.height / 2); item(k, key, w * s);
  }
  // a big close-up of one gun in a given skin (shop / collection cards for gun skins)
  gunPreview(canvas, wid, style) {
    const old = this.c; this.c = canvas.getContext('2d');
    const c = this.c, w = WEAPONS[wid] || WEAPONS.lancer, L = w.len + 10;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
    if (this.pxOn && PX.pack.items['gun_' + wid]) {
      const cv = gunCanvas('gun_' + wid, style, (k, id, x, y, len) => { this.c = k; this.wrapFill(id, x, y, len); this.c = c; }), k = Math.min(canvas.width * .8 / cv.width, canvas.height * .7 / cv.height);
      c.imageSmoothingEnabled = false; c.translate(canvas.width / 2, canvas.height / 2); c.rotate(-.25); c.drawImage(cv, -cv.width * k / 2, -cv.height * k / 2, cv.width * k, cv.height * k);
      this.c = old; return;
    }
    const k = canvas.width * .78 / L; c.translate(canvas.width / 2, canvas.height / 2); c.rotate(-.35); c.scale(k, k);
    c.lineWidth = 3.2; c.strokeStyle = INK; c.lineJoin = 'round';
    this.wrapFill(style, -L / 2, -6, L); rr(c, -L / 2, -6, L, 12, 4); c.fill(); c.stroke(); c.shadowBlur = 0;
    c.fillStyle = '#39344f'; rr(c, -L / 2 + 4, 4, 9, 10, 3); c.fill(); c.stroke(); // grip
    if (w.pellets > 1) { c.fillStyle = '#39344f'; rr(c, L / 2 - 6, -8, 9, 16, 3); c.fill(); c.stroke(); }
    if (w.len > 44) { c.fillStyle = '#86e9ff'; c.beginPath(); c.arc(-2, -9, 5, 0, 7); c.fill(); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(-L / 2 + 3, -4, L - 6, 2);
    this.c = old;
  }
  // draw a trooper into another canvas (menus, shop, collection)
  // a character in a menu: faces the viewer (a little to the right), holding the gun you last put a skin on
  preview(canvas, look, team = 0, ang = .65, wid) {
    if (typeof look === 'string') look = { hat: look };
    wid = wid || Object.keys(look.guns || {}).pop() || 'lancer';
    // its art loads on first use: draw again once it's in (shop cards for characters you haven't worn yet)
    if (look.char && !skinReady(look.char, wid, team)) { const n = (canvas._pv || 0) + 1; canvas._pv = n; if (n < 60) setTimeout(() => { if (canvas._pv === n) this.preview(canvas, look, team, ang, wid); }, 120); }
    else canvas._pv = 0;
    const old = this.c; this.c = canvas.getContext('2d');
    const c = this.c; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas.width, canvas.height);
    c.translate(canvas.width / 2, canvas.height / 2 + (this.pxOn ? canvas.height * .06 : 0)); const k0 = canvas.width / (this.pxOn ? 128 : 118); c.scale(k0, k0); // room for the gun as it turns
    const e = { x: 0, y: 0, ang, vx: 0, vy: 0, walk: 0, recoil: 0, hitT: 0, team, char: look.char, skin: look.hat, suit: look.suit, wrap: look.wrap, gunSkins: look.guns || {}, slots: [{ id: wid }], cur: 0 };
    this.trooper(e, { bomb: {} }, 1, true, true);
    this.c = old;
  }
  star(x, y, r, color) {
    const c = this.c; c.beginPath();
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rad = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
    c.closePath(); c.fillStyle = color; c.strokeStyle = INK; c.lineWidth = 2.5; c.fill(); c.stroke();
  }
  // the charge worn on the back: a small brick at torso height, shifted away from where he's facing
  backCharge(e, oy, behind) {
    const c = this.c, bx = -Math.cos(e.ang) * 13, by = oy - 4 - (behind ? 16 : 0) - Math.sin(e.ang) * 6;
    c.save(); c.imageSmoothingEnabled = false;
    if (!fxSprite(c, 'charge', bx, by, 30)) { c.translate(bx, by); item(c, 'charge', 24); c.translate(-bx, -by); }
    if (Math.sin(this.t * 9) > .2) { c.fillStyle = '#ff3b3b'; c.fillRect(bx + 7, by - 11, 4, 4); }
    c.restore();
  }
  charge(x, y, pulse, armed) {
    const c = this.c; c.save(); c.translate(x, y);
    if (armed) { c.globalAlpha = Math.max(0, pulse) * .5; c.fillStyle = '#ff3b3b'; c.beginPath(); c.arc(0, 0, 26 + (1 - pulse) * 40, 0, 7); c.fill(); c.globalAlpha = 1; }
    c.fillStyle = 'rgba(40,20,70,.28)'; c.beginPath(); c.ellipse(3, 8, 17, 10, 0, 0, 7); c.fill();
    if (this.pxOn) {
      c.imageSmoothingEnabled = false; if (!fxSprite(c, 'charge', 0, 0, 48)) item(c, 'charge', 40);
      if (armed && pulse > .4) { c.fillStyle = '#ff3b3b'; c.beginPath(); c.arc(0, -4, 4, 0, 7); c.fill(); }
      c.restore(); return;
    }
    c.lineWidth = 4; c.strokeStyle = INK; c.fillStyle = '#ffd23f'; rr(c, -14, -11, 28, 22, 6); c.fill(); c.stroke();
    c.fillStyle = '#39344f'; rr(c, -8, -6, 16, 8, 2); c.fill();
    c.fillStyle = armed && pulse > .4 ? '#ff3b3b' : '#7a1d1d'; c.beginPath(); c.arc(0, 6, 3, 0, 7); c.fill();
    c.restore();
  }

  // ---------- frame ----------
  draw(g, ui, dt) {
    this.t += dt;
    // zoom (kill cam) works by scaling this.scale for the whole frame
    const base = this.scale; this.zoom += ((ui.killcam ? 1.45 : ui.camZoom || CAM_ZOOM) - this.zoom) * Math.min(1, dt * (ui.camZoom ? 2.5 : 5)); this.scale = base * this.zoom;
    const c = this.c, W = this.W, H = this.H, sc = this.scale, v = ui.viewer;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = INK; c.fillRect(0, 0, W, H);

    // camera
    let tx = this.cam.x, ty = this.cam.y;
    const ct = ui.camTarget || v; // replays can follow someone with the fog off
    if (ui.camPoint) { tx = ui.camPoint.x; ty = ui.camPoint.y; }
    else if (ct) { tx = ct.x + Math.cos(ct.ang) * 90; ty = ct.y + Math.sin(ct.ang) * 90; }
    else if (g.bomb.state === 'planted') { tx = g.bomb.x; ty = g.bomb.y; }
    const k = Math.min(1, dt * (ui.camSnap ? 30 : ui.camPoint ? 3.2 : 6)); this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    this.shake = Math.max(0, this.shake - dt * 30);
    const shk = this.shakeOn ? this.shake : 0;
    const shx = rand(-1, 1) * shk, shy = rand(-1, 1) * shk, iso = this.iso, SPR = iso ? ISO_SPR : 1;
    this.vw = { cx: this.cam.x, cy: this.cam.y, sx: shx, sy: shy };
    const ox = W / 2 - this.cam.x * sc + shx, oy = H / 2 - this.cam.y * sc + shy;
    const items = []; // iso: things drawn in the depth-sorted pass with the walls

    c.save(); this.worldXf(c);
    c.imageSmoothingEnabled = !this.pxOn; // crisp pixels for the pixel art
    c.drawImage(this.floor, 0, 0);

    { // ground effects (scorch marks, molotov fire): pixelated on the art grid in pixel mode
      const pxl = this.pxOn && !iso, k = pxl ? this.pxBegin(ox, oy, sc) : c;
    for (const d of this.decals) {
      if (!this.pxOn) { k.globalAlpha = .5; k.fillStyle = d.color; k.beginPath(); k.ellipse(d.x, d.y, d.r, d.r * .8, d.a, 0, 7); k.fill(); continue; }
      if (d.scorch && fxFrames('scorch')) { k.globalAlpha = .85; fxSprite(k, 'scorch', d.x, d.y, d.r * 2.2); continue; }
      // pixel mode: a ragged blotch with a darker middle and a few flecks
      const sd = seeded(Math.floor(d.x * 7 + d.y * 13) + 1);
      k.globalAlpha = .42; k.fillStyle = d.color; k.beginPath();
      for (let n = 0; n < 7; n++) { const a = sd() * 6.28, rr0 = d.r * .45 * sd(), r = d.r * (.45 + sd() * .4); k.moveTo(d.x + Math.cos(a) * rr0 + r, d.y + Math.sin(a) * rr0 * .8); k.arc(d.x + Math.cos(a) * rr0, d.y + Math.sin(a) * rr0 * .8, r, 0, 7); }
      k.fill(); k.globalAlpha = .35; k.beginPath(); k.arc(d.x, d.y, d.r * .38, 0, 7); k.fill();
      k.globalAlpha = .5; for (let n = 0; n < 6; n++) { const a = sd() * 6.28, r = d.r * (1 + sd() * .5); k.fillRect(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r * .8, 4.6, 4.6); }
    }
    k.globalAlpha = 1;

    // molotov fire: one continuous glowing patch, then teardrop flames that flicker on every burning tile
    for (const f of g.fires) {
      const life = Math.max(0, Math.min(1, f.t / .7, (f.max - f.t) / .2));
      if (this.pxOn && fxFrames('fire')) {
        // a soft glow under PixelLab flames on every burning tile
        k.globalAlpha = .35 * life; k.fillStyle = '#ff6a1a'; k.beginPath();
        for (const cell of f.list) { const cx = (cell.x + .5) * TILE, cy = (cell.y + .5) * TILE; k.moveTo(cx + TILE * .62, cy); k.arc(cx, cy, TILE * .62, 0, 7); } k.fill();
        k.globalAlpha = life;
        for (const cell of f.list) {
          const h = (cell.x * 31 + cell.y * 17 + f.seed) % 7, fx = (cell.x + .5) * TILE + (h - 3) * 3, fy = (cell.y + .5) * TILE;
          if (iso) { k.save(); this.billboard(k, fx, fy, 0, fx, fy + TILE * .45, ISO_SPR); }
          fxSprite(k, 'fire', fx, fy - 6, TILE * 1.25, this.t * 10 + h);
          if (iso) k.restore();
        }
        k.globalAlpha = 1; continue;
      } else if (this.pxOn) {
        // one ragged burning patch: dark red edge, orange body, yellow hot spots (bands, not soft blur)
        const blob = (m, col, al) => { k.globalAlpha = al * life; k.fillStyle = col; k.beginPath();
          for (const cell of f.list) { const h = (cell.x * 31 + cell.y * 17 + f.seed) % 7, cx = (cell.x + .5) * TILE + (h - 3) * 3, cy = (cell.y + .5) * TILE + ((h * 5) % 7 - 3) * 3, r = TILE * m * (1 + .06 * Math.sin(this.t * 5 + h)); k.moveTo(cx + r, cy); k.arc(cx, cy, r, 0, 7); }
          k.fill(); };
        blob(.66, '#8a2a10', .55); blob(.52, '#ff6a1a', .55); blob(.26, '#ffb020', .5);
      } else {
        k.globalAlpha = .42 * life; k.fillStyle = '#ff6a1a';
        for (const cell of f.list) { rr(k, cell.x * TILE - 4, cell.y * TILE - 4, TILE + 8, TILE + 8, 22); k.fill(); }
        k.globalAlpha = .3 * life; k.fillStyle = '#ffb020';
        for (const cell of f.list) { rr(k, cell.x * TILE + 10, cell.y * TILE + 10, TILE - 20, TILE - 20, 14); k.fill(); }
      }
      const flame = (x, y, w, h, col) => {
        k.fillStyle = col; k.beginPath(); k.moveTo(x, y - h);
        k.bezierCurveTo(x + w * .9, y - h * .45, x + w, y, x, y);
        k.bezierCurveTo(x - w, y, x - w * .9, y - h * .45, x, y - h); k.fill();
      };
      for (const cell of f.list) {
        const px = cell.x * TILE, py = cell.y * TILE, h0 = (cell.x * 7 + cell.y * 13 + f.seed) % 10;
        for (let n = 0; n < 2; n++) {
          const s = (h0 + n * 4.7) % 10, fl = .7 + .3 * Math.sin(this.t * 11 + s * 2.3 + n * 1.7);
          const fx = px + 16 + (s * 37 + n * 17) % 32, fy = py + 34 + (s * 23) % 22;
          k.globalAlpha = .95 * life; k.lineWidth = 3; k.strokeStyle = 'rgba(122,29,10,.55)';
          flame(fx, fy, 10 * fl + 3, 30 * fl + 6, '#ff4d1a'); k.stroke();
          flame(fx, fy - 1, 6 * fl + 2, 19 * fl + 4, '#ffb020');
          flame(fx, fy - 2, 3 * fl + 1, 9 * fl + 2, '#fff6a8');
        }
      }
      k.globalAlpha = 1;
    }

      if (pxl) this.pxEnd();
    }
    if (iso && this.dyn && this.dyn.length) this.drawDynamic(g, null, false, null, true); // open doors and broken planks lie on the floor

    // guns lying on the floor, gently pulsing so they're easy to spot
    for (const d of g.drops) {
      const w = WEAPONS[d.id], pulse = .5 + .5 * Math.sin(this.t * 4 + d.ang * 3);
      c.save(); c.translate(d.x, d.y); c.rotate(d.ang);
      c.globalAlpha = .35 + .3 * pulse; c.fillStyle = '#fff36b'; rr(c, -w.len / 2 - 8, -10, w.len + 16, 20, 10); c.fill();
      c.globalAlpha = 1; c.lineWidth = 4; c.strokeStyle = INK; c.fillStyle = '#39344f';
      if (this.pxOn) { c.imageSmoothingEnabled = false; item(c, 'gun_' + d.id, Math.max(34, w.len * 1.15 + 22)); }
      else {
      rr(c, -w.len / 2, -5, w.len, 10, 3); c.fill(); c.stroke();
      c.fillStyle = '#d9d0ff'; c.fillRect(-w.len / 2 + 5, -2, Math.min(12, w.len * .4), 3);
      }
      c.restore();
      if (g.player.alive && Math.hypot(d.x - g.player.x, d.y - g.player.y) < 200) { c.save(); this.billboard(c, d.x, d.y, 0, d.x, d.y, SPR); this.txt(w.name.toUpperCase(), d.x, d.y - 24, 13, '#fff36b', 'center', .3); c.restore(); }
    }

    const b = g.bomb, put = (d, f) => iso ? items.push({ d, f }) : f();
    const upCharge = (x, y, z, pulse, armed) => { c.save(); this.billboard(c, x, y, z, 0, 0, SPR); this.charge(0, 0, pulse, armed); c.restore(); };
    if (b.state === 'dropped') put(b.x + b.y, () => upCharge(b.x, b.y, iso ? 4 + Math.sin(this.t * 4) * 3 : -Math.sin(this.t * 4) * 5.5, 0, false));
    if (b.state === 'planted' || b.state === 'defused') put(b.x + b.y, () => upCharge(b.x, b.y, 0, b.pulse || 0, b.state === 'planted'));

    // grenades
    for (const n of g.nades) put(n.x + n.y, () => {
      // in the air: a shadow on the floor, and the grenade drawn higher up and a little bigger the higher it flies
      const z = n.z || 0;
      if (z > 1) { c.save(); c.globalAlpha = Math.max(.12, .35 - z / 400); c.fillStyle = INK; c.beginPath(); c.ellipse(n.x, n.y + 4, 9, 4.5, 0, 0, 7); c.fill(); c.restore(); }
      c.save(); this.billboard(c, n.x, n.y, iso ? z * ISO_NZ + 8 : z, 0, 0, SPR); c.scale(1 + z / 260, 1 + z / 260); c.rotate(n.spin);
      if (this.pxOn && item(c, 'nade_' + n.type, 26)) { c.restore(); return; }
      c.lineWidth = 3.5; c.strokeStyle = INK; c.fillStyle = n.type === 'flash' ? '#eafcff' : n.type === 'molly' ? '#b5651d' : n.type === 'smoke' ? '#9aa3b5' : '#5fd068';
      rr(c, -7, -9, 14, 18, 5); c.fill(); c.stroke(); c.fillStyle = '#39344f'; c.fillRect(-4, -12, 8, 4);
      c.restore();
    });

    if (this.pxOn && this.bodies.length) { if (iso) { this.bodies = this.bodies.filter(b => !b.e.alive); for (const bd of this.bodies) items.push({ d: bd.x + bd.y - 30, f: () => this.drawBody(bd) }); } else this.drawBodies(g); }
    const rows = this.pxOn && !iso ? new Map() : null;
    // characters (enemies only when the viewer can actually see them)
    for (const e of g.ents) {
      if (!e.alive) { this.vis.delete(e.id); continue; }
      let a = 1;
      if (v && e.team !== v.team) {
        const seen = g.canSee(v.x, v.y, e.x, e.y) && Math.hypot(e.x - v.x, e.y - v.y) < Math.min(1300, (currentMap.theme.vision || 1500) - 60);
        a = Math.max(0, Math.min(1, (this.vis.get(e.id) || 0) + (seen ? dt * 10 : -dt * 5)));
        this.vis.set(e.id, a);
      } else this.vis.set(e.id, 1);
      if (a > .02) {
        if (iso) items.push({ d: e.x + e.y, f: () => this.isoTrooper(e, g, a, e === g.player) });
        else if (rows) { const r = Math.floor(e.y / TILE); if (!rows.has(r)) rows.set(r, []); rows.get(r).push([e, a]); }
        else this.trooper(e, g, a, e === g.player);
      }
    }
    if (rows) {
      // depth: a row of walls / crates / doors at a time, then whoever stands in that row, so troopers overlap the
      // blocks behind them and the blocks in front hide only their feet. Names and health bars go on top of it all.
      const vx0 = Math.max(0, Math.floor(-ox / sc) - 8), vx1 = Math.min(MW * TILE, Math.ceil((W - ox) / sc) + 8);
      const r0 = Math.max(0, Math.floor(-oy / sc / TILE) - 1), r1 = Math.min(MH - 1, Math.ceil((H - oy) / sc / TILE) + 2);
      this.ohq = [];
      for (let r = r0; r <= r1; r++) {
        c.imageSmoothingEnabled = false;
        const L = this.wallLift || WALL_H; if (vx1 > vx0) c.drawImage(this.walls, vx0, r * TILE, vx1 - vx0, TILE + L, vx0, r * TILE - L, vx1 - vx0, TILE + L);
        if (this.dyn && this.dyn.length) this.drawDynamic(g, r);
        const list = rows.get(r); if (list) { list.sort((p, q) => p[0].y - q[0].y); for (const [e, a] of list) this.trooper(e, g, a, e === g.player); }
        if (this.dyn && this.dyn.length) this.drawDynamic(g, r, true); // vent grates over anyone crawling inside
      }
      for (const [e, a, mine] of this.ohq) { c.save(); c.translate(e.x, e.y); c.globalAlpha = a; this.overhead(e, g, a, mine, -58); c.restore(); }
      this.ohq = null; c.globalAlpha = 1;
    }
    if (iso) {
      this.ohq = [];
      c.save(); this.isoPass(g, items, v); c.restore();
      // you show faintly through anything in front of you
      if (v && v.alive && this.pxOn) { c.save(); this.isoTrooper(v, g, .22, false, true); c.restore(); }
      c.save();
      for (const [e, a, mine] of this.ohq) { this.billboard(c, e.x, e.y, 0, e.x, e.y + 35, ISO_SPR); c.translate(e.x, e.y); c.globalAlpha = a; this.overhead(e, g, a, mine, -58); }
      c.restore(); this.ohq = null; c.globalAlpha = 1;
    }

    // bullets
    c.lineCap = 'round';
    if (iso) this.worldXf(c, ISO_GUN);
    for (const bl of g.bullets) {
      const l = Math.hypot(bl.vx, bl.vy), nx = bl.vx / l, ny = bl.vy / l, len = bl.wid === 'longshot' ? 70 : 34;
      c.strokeStyle = INK; c.lineWidth = 9; c.beginPath(); c.moveTo(bl.x - nx * len, bl.y - ny * len); c.lineTo(bl.x, bl.y); c.stroke();
      c.strokeStyle = TEAM[bl.team].shot; c.lineWidth = 5; c.stroke();
    }
    if (iso) this.worldXf(c);

    // aim previews (under the walls so they tuck behind them)
    const pv = g.player;
    if (pv && pv.alive && ui.aimLine) {
      // aim cone: as wide as the gun's current spread, so you can see spraying open it up. It comes from the trooper
      // (not the gun sprite: that only turns in 8 directions), the same line the bullets fly along
      const a = ui.aimLine, dx = Math.cos(a.ang), dy = Math.sin(a.ang), len = raycast(pv.x, pv.y, dx, dy, a.len);
      const sp = Math.max(.012, a.spread || 0), col = this.aimColor === 'team' ? TEAM[pv.team].light : this.aimColor || '#fff';
      c.save(); c.translate(pv.x, pv.y); c.rotate(a.ang);
      c.globalAlpha = a.firing ? .2 : .13; c.fillStyle = col;
      c.beginPath(); c.moveTo(26, 0); c.lineTo(len, -Math.tan(sp) * len); c.lineTo(len, Math.tan(sp) * len); c.closePath(); c.fill();
      c.globalAlpha = a.firing ? .45 : .3; c.fillRect(26, -1.5, Math.max(0, len - 26), 3);
      c.restore(); c.globalAlpha = 1;
    }
    if (pv && pv.alive && ui.nadeAim) {
      // run the grenade's real flight (game.js stepNade: the arc over crates, bounces off walls, the fuse) so the
      // dots trace exactly where it will go, raised by its height like a flying grenade is drawn, and the ring
      // sits where it will go off
      const n = ui.nadeAim, col = n.type === 'flash' ? '#eafcff' : n.type === 'molly' ? '#ffb020' : n.type === 'smoke' ? '#d9d0ff' : '#8dffb0';
      const fly = newNade(pv, n.type, n.power, n.ang), dots = [];
      let walked = 0, px = fly.x, py = fly.y;
      while (fly.t > 0) {
        stepNade(fly, 1 / 60);
        walked += Math.hypot(fly.x - px, fly.y - py); px = fly.x; py = fly.y;
        if (walked >= 26) { walked = 0; dots.push({ x: fly.x, y: fly.y, z: fly.z }); }
      }
      unstickNade(fly);
      const lx = fly.x, ly = fly.y;
      c.fillStyle = col; c.globalAlpha = .85;
      for (const p of dots) if (Math.hypot(p.x - pv.x, p.y - pv.y) > 30 && Math.hypot(p.x - lx, p.y - ly) > 12) { c.save(); this.billboard(c, p.x, p.y, p.z, p.x, p.y); c.beginPath(); c.arc(p.x, p.y, 5, 0, 7); c.fill(); c.restore(); }
      c.globalAlpha = .25; c.beginPath(); c.arc(lx, ly, n.type === 'flash' ? 110 : n.type === 'molly' ? RULES.fireRadius : n.type === 'smoke' ? RULES.smokeRadius : 150, 0, 7); c.fill();
      c.globalAlpha = .9; c.lineWidth = 5; c.strokeStyle = col; c.setLineDash([14, 10]); c.stroke(); c.setLineDash([]);
      c.globalAlpha = 1;
    }

    // planks, doors and vent grates: they change during a round, so they're drawn live
    if (!this.pxOn && !iso && this.dyn && this.dyn.length) this.drawDynamic(g);
    if (!this.wallsEmpty && !iso) c.drawImage(this.walls, 0, -(this.wallLift || WALL_H));

    const texts = [];
    // smoke clouds sit on top of the world: solid pixel-art puffs (dark rim, light body, bright tops), faded as a
    // whole so the bands stay crisp
    if (this.pxOn && g.smokes.length && fxFrames('smoke')) {
      // PixelLab smoke puffs, each billowing on its own beat, filling the cloud
      for (const s of g.smokes) {
        const R = g.smokeR(s), fade = Math.min(1, s.t / 1.5); c.save(); c.imageSmoothingEnabled = false; c.globalAlpha = .96 * fade;
        const puffs = [];
        // big overlapping puffs so they read as one dense cloud filling the smoke's radius
        for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + s.seed, rr0 = (i % 3 === 0 ? .3 : .6) * R; puffs.push([s.x + Math.cos(a + this.t * .07) * rr0, s.y + Math.sin(a + this.t * .07) * rr0 * .9, R * (i % 3 === 0 ? 1.25 : 1.05), i]); }
        puffs.push([s.x, s.y - R * .1, R * 1.5, 12]); puffs.sort((p, q) => iso ? p[0] + p[1] - q[0] - q[1] : p[1] - q[1]);
        for (const [px, py, w, i] of puffs) {
          if (iso) { c.save(); this.billboard(c, px, py, R * .35, px, py, 1); }
          fxSprite(c, 'smoke', px, py, w, this.t * 6 + i * 1.7);
          if (iso) c.restore();
        }
        c.restore();
      }
    } else if (this.pxOn && !iso && g.smokes.length) {
      for (const s of g.smokes) {
        const R = g.smokeR(s), fade = Math.min(1, s.t / 1.5), sk = this.pxBegin(ox, oy, sc), puffs = [];
        for (let i = 0; i < 14; i++) {
          const a = i / 14 * Math.PI * 2 + s.seed, rr0 = (i % 3 === 0 ? .25 : .62) * R;
          puffs.push([s.x + Math.cos(a + this.t * .07) * rr0, s.y + Math.sin(a + this.t * .07) * rr0 * .9, R * (i % 3 === 0 ? .62 : .48) * (1 + .05 * Math.sin(this.t * 1.3 + i))]);
        }
        puffs.push([s.x, s.y - 4, R * .55]);
        for (const [col, dx, dy, m] of [['#5e5780', 0, 6, 1.06], ['#bdb6d6', 0, 0, 1], ['#e2deef', -4, -6, .78], ['#f6f4fb', -7, -10, .45]]) {
          sk.fillStyle = col; sk.beginPath(); for (const [px, py, pr] of puffs) { sk.moveTo(px + dx + pr * m, py + dy); sk.arc(px + dx, py + dy, pr * m, 0, 7); } sk.fill();
        }
        this.pxEnd(.94 * fade);
      }
    } else for (const s of g.smokes) {
      const R = g.smokeR(s), fade = Math.min(1, s.t / 1.5);
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2 + s.seed, rr0 = (i % 3 === 0 ? .25 : .62) * R;
        const px = s.x + Math.cos(a + this.t * .07) * rr0, py = s.y + Math.sin(a + this.t * .07) * rr0 * .9;
        const pr = R * (i % 3 === 0 ? .62 : .48) * (1 + .05 * Math.sin(this.t * 1.3 + i));
        c.globalAlpha = (pass ? .9 : .55) * fade; c.fillStyle = pass ? '#dcd8ec' : '#8f88b0';
        c.beginPath(); c.arc(px, py + (pass ? 0 : 8), pr * (pass ? 1 : 1.05), 0, 7); c.fill();
      }
      c.globalAlpha = .9 * fade; c.fillStyle = '#ebe8f6'; c.beginPath(); c.arc(s.x, s.y - 4, R * .55, 0, 7); c.fill(); c.globalAlpha = 1;
    }
    { // particles: pixelated on the art grid in pixel mode
      const pxl = this.pxOn && !iso, k = pxl ? this.pxBegin(ox, oy, sc) : c;
    // particles
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const p = this.fx[i]; p.life -= dt;
      if (p.life <= 0) { this.fx.splice(i, 1); continue; }
      const f = p.life / p.max, dr = Math.exp(-p.drag * dt);
      if (p.grav) p.vy += p.grav * dt;
      p.vx *= dr; p.vy *= dr; p.x += p.vx * dt; p.y += p.vy * dt;
      const up = iso && UPRIGHT.has(p.kind);
      if (up) { k.save(); if (p.off) this.billboard(k, p.x0, p.y0, 0, p.x0 - p.off[0], p.y0 - p.off[1], ISO_SPR); else this.billboard(k, p.x0, p.y0, p.kind === 'muzzle' ? ISO_GUN : 26, p.x0, p.y0, ISO_SPR); }
      if (p.kind === 'orbit') { const t = 1 - f, r = p.r0 * f; p.x = p.cx + Math.cos(p.a0 + p.turn * t * t) * r; p.y = p.cy + Math.sin(p.a0 + p.turn * t * t) * r * .8; }
      if (p.kind === 'ring') {
        const r = p.size * (1 - f * f); k.globalAlpha = f; k.lineWidth = p.width * f + 2; k.strokeStyle = p.color; k.beginPath(); k.arc(p.x, p.y, r, 0, 7); k.stroke();
      } else if (p.kind === 'bolt') {
        k.globalAlpha = f; k.lineJoin = 'round'; k.lineCap = 'round';
        for (const [lw, col] of [[p.size + 5, INK], [p.size, p.color]]) { k.strokeStyle = col; k.lineWidth = lw; k.beginPath(); p.pts.forEach(([px, py], i) => i ? k.lineTo(px, py) : k.moveTo(px, py)); k.stroke(); }
      } else if (p.kind === 'text') {
        texts.push(p); // crisp, on the real canvas after the pixel layer
      } else if (p.kind === 'square' || p.kind === 'star' || p.kind === 'heart') {
        k.globalAlpha = Math.min(1, f * 2); k.save(); k.translate(p.x, p.y); k.rotate((p.spin || 0) * (p.max - p.life));
        if (p.kind === 'square') { k.fillStyle = p.color; k.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); }
        else if (p.kind === 'star') this.star(0, 0, p.size, p.color);
        else { const s = p.size / 10; k.fillStyle = p.color; k.strokeStyle = INK; k.lineWidth = 2; k.beginPath(); k.moveTo(0, 4 * s); k.bezierCurveTo(-12 * s, -4 * s, -5 * s, -12 * s, 0, -5 * s); k.bezierCurveTo(5 * s, -12 * s, 12 * s, -4 * s, 0, 4 * s); k.fill(); k.stroke(); }
        k.restore();
      } else if (p.kind === 'sprite') {
        k.globalAlpha = Math.min(1, f / .3); fxSprite(k, p.key, p.x, p.y, p.size, Math.min(p.n - 1, (1 - f) / .75 * p.n)); // play through, hold the last frame and fade
      } else if (p.kind === 'coin') {
        k.globalAlpha = Math.min(1, f * 3); const sq = Math.abs(Math.cos((p.spin || 10) * (p.max - p.life)));
        k.save(); k.translate(p.x, p.y); k.scale(Math.max(.15, sq), 1); k.fillStyle = '#ffd23f'; k.strokeStyle = INK; k.lineWidth = 2.5; k.beginPath(); k.arc(0, 0, p.size, 0, 7); k.fill(); k.stroke();
        k.fillStyle = '#fff6b8'; k.fillRect(-p.size * .35, -p.size * .5, p.size * .3, p.size * .5); k.restore();
      } else if (p.kind === 'flake') {
        k.globalAlpha = Math.min(1, f * 2); k.save(); k.translate(p.x, p.y); k.rotate((p.spin || 0) * (p.max - p.life)); k.strokeStyle = p.color; k.lineWidth = 2.5; k.lineCap = 'round';
        k.beginPath(); for (let n = 0; n < 3; n++) { const a = n * Math.PI / 3; k.moveTo(Math.cos(a) * p.size, Math.sin(a) * p.size); k.lineTo(-Math.cos(a) * p.size, -Math.sin(a) * p.size); } k.stroke(); k.restore();
      } else if (p.kind === 'ghost') {
        const s = p.size, wx = Math.sin(this.t * 6 + p.wob) * 6; k.globalAlpha = Math.min(.9, f * 1.6); k.save(); k.translate(p.x + wx, p.y);
        k.fillStyle = p.color; k.strokeStyle = INK; k.lineWidth = 3; k.beginPath(); k.arc(0, -s * .2, s * .6, Math.PI, 0); k.lineTo(s * .6, s * .55);
        for (let n = 0; n < 4; n++) k.lineTo(s * .6 - (n + .5) * s * .3, s * (n % 2 ? .55 : .35)); k.lineTo(-s * .6, s * .55); k.closePath(); k.fill(); k.stroke();
        k.fillStyle = INK; k.beginPath(); k.arc(-s * .2, -s * .2, s * .1, 0, 7); k.arc(s * .2, -s * .2, s * .1, 0, 7); k.fill(); k.beginPath(); k.ellipse(0, s * .08, s * .1, s * .14, 0, 0, 7); k.fill(); k.restore();
      } else if (p.kind === 'skull') {
        const s = p.size * (1 + Math.max(0, f - .8) * 1.5); k.globalAlpha = Math.min(1, f * 2.5); k.save(); k.translate(p.x, p.y);
        k.fillStyle = p.color; k.strokeStyle = INK; k.lineWidth = 3; k.beginPath(); k.arc(0, -s * .1, s * .5, Math.PI * .85, Math.PI * .15); k.lineTo(s * .3, s * .45); k.lineTo(-s * .3, s * .45); k.closePath(); k.fill(); k.stroke();
        k.fillStyle = INK; k.beginPath(); k.arc(-s * .2, -s * .08, s * .13, 0, 7); k.arc(s * .2, -s * .08, s * .13, 0, 7); k.fill();
        k.beginPath(); k.moveTo(0, s * .08); k.lineTo(-s * .07, s * .2); k.lineTo(s * .07, s * .2); k.fill(); k.fillRect(-s * .15, s * .32, s * .06, s * .13); k.fillRect(s * .09, s * .32, s * .06, s * .13); k.restore();
      } else if (p.kind === 'hole') {
        const r = p.size * Math.sin(Math.min(1, (1 - f) * 3) * Math.PI / 2) * Math.min(1, f * 4); k.globalAlpha = 1;
        k.fillStyle = '#0c0820'; k.strokeStyle = '#b388ff'; k.lineWidth = 4; k.beginPath(); k.arc(p.x, p.y, Math.max(1, r), 0, 7); k.fill(); k.stroke();
      } else if (p.kind === 'slash') {
        k.globalAlpha = f; k.strokeStyle = p.color; k.lineWidth = 7 * f + 2; k.lineCap = 'round';
        k.beginPath(); k.arc(p.x, p.y, p.size, p.a - .9 + (1 - f) * .4, p.a + .9 - (1 - f) * .4); k.stroke();
      } else if (p.kind === 'muzzle' && fxFrames('muzzle')) {
        // PixelLab muzzle flash: centred on the muzzle (its frames are padded so the barrel end is the middle),
        // turned to the shot; size is how far the flame reaches
        k.save(); k.translate(p.x, p.y); k.rotate(p.off ? p.a : this.scrAng(p.a)); fxSprite(k, 'muzzle', 0, 0, p.size * 4.5, f > .5 ? 0 : 1); k.restore();
      } else if (p.kind === 'muzzle') {
        k.globalAlpha = f; k.save(); k.translate(p.x, p.y); k.rotate(p.off ? p.a : this.scrAng(p.a)); k.fillStyle = '#fff6a8'; k.strokeStyle = '#ff9d2e'; k.lineWidth = 3;
        k.beginPath(); k.moveTo(0, -7); k.lineTo(p.size, 0); k.lineTo(0, 7); k.lineTo(6, 0); k.closePath(); k.fill(); k.stroke(); k.restore();
      } else {
        k.globalAlpha = Math.min(1, f * 2); k.fillStyle = p.color; k.beginPath(); k.arc(p.x, p.y, p.size * (p.grow ? 1 + (1 - f) * p.grow : f), 0, 7); k.fill();
      }
      if (up) k.restore();
      k.globalAlpha = 1;
    }
      if (pxl) this.pxEnd();
    }
    for (const p of texts) { const f = p.life / p.max; c.globalAlpha = Math.min(1, f * 3); const sz = p.size * (1 + Math.max(0, f - .8) * 2); c.save(); this.billboard(c, p.x0, p.y0, 0, p.x0, p.y0, SPR); this.txt(p.text, p.x, p.y, sz, p.color); c.restore(); c.globalAlpha = 1; }
    c.restore();

    if (v) this.drawFog(v, ox, oy);
    if (this.botDebug) { c.save(); this.worldXf(c); this.drawBotDebug(g); c.restore(); } // after the fog so every bot shows
    this.drawHud(g, ui, ox, oy, dt);
    if (this.botDebug) this.drawBotDebugPanel(g, ui);
    this.scale = base;
  }

  drawFog(v, ox, oy) {
    const f = this.fc, sc = this.scale, W = this.W, H = this.H;
    f.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, W, H);
    f.fillStyle = currentMap.theme.fog || 'rgba(22,14,48,.62)'; f.fillRect(0, 0, W, H);
    f.globalCompositeOperation = 'destination-out';
    f.beginPath();
    const N = 540, max = currentMap.theme.vision || 1500;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      const d = Math.min(max, raycast(v.x, v.y, dx, dy, max) + 30);
      const [X, Y] = this.toScreen(v.x + dx * d, v.y + dy * d); f.lineTo(X, Y);
    }
    f.closePath(); f.fillStyle = '#000'; f.fill();
    f.lineJoin = 'round'; f.lineWidth = 14 * sc; f.strokeStyle = 'rgba(0,0,0,.5)'; f.stroke();
    this.c.drawImage(this.fog, 0, 0, W, H);
  }

  edgeArrow(wx, wy, ox, oy, label, color) {
    const c = this.c, W = this.W, H = this.H, u = this.u;
    const [sx, sy] = this.toScreen(wx, wy), m = 54 * u;
    if (sx > m && sx < W - m && sy > m + 30 * u && sy < H - m) return;
    const a = Math.atan2(sy - H / 2, sx - W / 2);
    const t = Math.min((W / 2 - m) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - m - 16 * u) / Math.abs(Math.sin(a) || 1e-6));
    let x = W / 2 + Math.cos(a) * t;
    let y = H / 2 + Math.sin(a) * t + 8 * u;
    const fh = this.fireHome; // keep arrows clear of the right-thumb buttons
    if (fh && fh.x > W / 2 && x > fh.x - 200 * u && y > fh.y - 232 * u) x = fh.x - 215 * u; // slide out of the button cluster
    if (fh && fh.x < W / 2 && x < fh.x + 200 * u && y > fh.y - 232 * u) x = fh.x + 215 * u;
    c.save(); c.translate(x, y);
    c.save(); c.rotate(a); c.fillStyle = color; c.strokeStyle = INK; c.lineWidth = 3 * u; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(30 * u, 0); c.lineTo(16 * u, -11 * u); c.lineTo(16 * u, 11 * u); c.closePath(); c.fill(); c.stroke(); c.restore();
    c.beginPath(); c.arc(0, 0, 15 * u, 0, 7); c.fillStyle = color; c.fill(); c.lineWidth = 3 * u; c.strokeStyle = INK; c.stroke();
    this.txt(label, 0, 1 * u, 17 * u, '#fff');
    c.restore();
  }

  // developer-only bot overlay (?botdebug / F9): world-space part, called inside the camera transform
  drawBotDebug(g) {
    if (!this.botDebug || !g || !g.ents) return;
    const c = this.c, sc = this.scale || 1, px = n => n / sc;
    c.save(); c.globalAlpha = 1; c.lineCap = 'butt'; c.textAlign = 'center'; c.textBaseline = 'bottom';
    for (const e of g.ents) {
      const ai = e.ai; if (!ai || !e.alive) continue;
      const col = (TEAM[e.team] || TEAM[0]).main, goal = ai.goal;
      c.lineWidth = px(1.5); c.strokeStyle = col; c.fillStyle = col;
      if (goal && isFinite(goal.x) && isFinite(goal.y)) { c.globalAlpha = .8; c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(goal.x, goal.y); c.stroke(); c.beginPath(); c.arc(goal.x, goal.y, px(3), 0, 7); c.fill(); }
      c.globalAlpha = .9;
      const hs = ai.holdSpot, wa = ai.watch;
      if (hs) { c.strokeRect(hs.x - px(4), hs.y - px(4), px(8), px(8)); }
      if (wa) { const r = px(4); c.beginPath(); c.moveTo(wa.x - r, wa.y - r); c.lineTo(wa.x + r, wa.y + r); c.moveTo(wa.x + r, wa.y - r); c.lineTo(wa.x - r, wa.y + r); c.stroke(); }
      if (hs && wa) { c.globalAlpha = .3; c.lineWidth = px(1); c.beginPath(); c.moveTo(hs.x, hs.y); c.lineTo(wa.x, wa.y); c.stroke(); }
      const t = ai.target;
      if (t && t.alive !== false && isFinite(t.x)) { c.globalAlpha = .9; c.strokeStyle = '#ff2020'; c.lineWidth = px(1.5); c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(t.x, t.y); c.stroke(); }
      if (ai.lastSeenT > 0 && ai.lastSeen) { c.globalAlpha = .8; c.strokeStyle = '#ffd23f'; c.lineWidth = px(1.5); c.beginPath(); c.arc(ai.lastSeen.x, ai.lastSeen.y, px(7), 0, 7); c.stroke(); }
      const path = ai.path;
      if (path && path.length) { c.globalAlpha = .7; c.strokeStyle = col; c.lineWidth = px(1.5); c.setLineDash([px(3), px(4)]); c.beginPath(); c.moveTo(e.x, e.y); for (const q of path) c.lineTo(q.x, q.y); c.stroke(); c.setLineDash([]); }
      c.globalAlpha = 1; c.font = 'bold ' + px(11) + 'px monospace';
      const txt = (e.persona || '?') + ' ' + (goal?.mode || '-') + (ai.stand ? ' [' + ai.stand + ']' : '');
      const tx = e.x, ty = e.y - 46;
      c.lineWidth = px(3); c.strokeStyle = 'rgba(0,0,0,.85)'; c.lineJoin = 'round'; c.strokeText(txt, tx, ty); c.fillStyle = '#fff'; c.fillText(txt, tx, ty);
    }
    // each team's knowledge board: what it thinks it knows about each enemy (faded by confidence, ? = heard)
    if (g.know) for (const team of [0, 1]) for (const tr of g.know[team].tracks.values()) {
      if (!tr.e.alive) continue;
      const a = Math.max(.15, Math.min(1, Math.exp(-(g.time - tr.t) / 7))), r = px(6), col = (TEAM[team] || TEAM[0]).main;
      c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = px(2);
      c.beginPath(); c.moveTo(tr.x, tr.y - r); c.lineTo(tr.x + r, tr.y); c.lineTo(tr.x, tr.y + r); c.lineTo(tr.x - r, tr.y); c.closePath(); c.stroke();
      if (tr.src !== 'seen' && tr.src !== 'callout') { c.fillStyle = col; c.font = 'bold ' + px(10) + 'px monospace'; c.textBaseline = 'middle'; c.fillText('?', tr.x, tr.y); }
    }
    c.restore();
  }

  // screen-space text panel for the bot overlay (top-left, below the HUD)
  drawBotDebugPanel(g, ui) {
    if (!this.botDebug || !g || !g.ents || !g.ents.some(e => e.ai)) return;
    const c = this.c, P = g.plan || {}, b = g.bomb || {}, f = n => n == null ? '-' : (typeof n === 'number' ? +n.toFixed(1) : n);
    const money = [0, 1].map(t => { const l = g.ents.filter(e => e.team === t); return l.length ? Math.round(l.reduce((a, e) => a + (e.money || 0), 0) / l.length) : 0; });
    const j = o => { try { return JSON.stringify(o) ?? '-'; } catch { return '?'; } };
    const lines = [
      'plan site=' + f(P.site) + ' tac=' + f(P.tac) + ' fakeOn=' + f(P.fakeOn) + ' go=' + f(P.go) + ' rush=' + f(P.rush),
      'intel=' + j(g.intel) + ' soft=' + j(g.intelSoft) + ' retake=' + f(g.retake),
      'teamPlan=' + j(g.teamPlan),
      'bomb ' + f(b.state) + ' site=' + f(b.site) + ' t=' + f(b.t),
      'avg $  ' + (TEAM[0].name) + ' ' + money[0] + '   ' + (TEAM[1].name) + ' ' + money[1],
    ];
    const lh = 15, y0 = (ui && ui.safeTop || 0) + 140; // top-right, below the round banner (the top-left is the minimap)
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.font = '12px monospace'; c.textAlign = 'left'; c.textBaseline = 'top';
    let w = 0; for (const l of lines) w = Math.max(w, c.measureText(l).width);
    const x = this.W - w - 12;
    c.fillStyle = 'rgba(10,8,25,.72)'; c.fillRect(x - 6, y0 - 5, w + 12, lines.length * lh + 8);
    c.fillStyle = '#e8f6ff'; lines.forEach((l, i) => c.fillText(l, x, y0 + i * lh));
    c.restore();
  }

  drawHud(g, ui, ox, oy, dt) {
    const c = this.c, W = this.W, H = this.H, u = this.u, p = g.player, v = ui.viewer;
    this.fireHome = ui.touch ? ui.fireHome : null;
    const sat = ui.safeTop || 0;

    // objective pointers
    const myRole = g.role(p), b = g.bomb;
    if (g.phase !== 'end' && g.cfg.bomb) {
      if (b.state === 'planted') this.edgeArrow(b.x, b.y, ox, oy, '!', '#ff3b3b');
      else if (b.state === 'dropped' && myRole === 'atk') this.edgeArrow(b.x, b.y, ox, oy, '!', '#ffb020');
      else for (const s of Object.values(SITES)) this.edgeArrow(s.cx, s.cy, ox, oy, s.id, '#ff9d2e');
    }

    // hurt vignette + flash white-out
    this.hurtT = Math.max(0, this.hurtT - dt * 2.2);
    if (this.hurtT > 0) {
      const gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.max(W, H) * .7);
      gr.addColorStop(0, 'rgba(255,40,70,0)'); gr.addColorStop(1, `rgba(255,40,70,${this.hurtT * .55})`);
      c.fillStyle = gr; c.fillRect(0, 0, W, H);
    }
    const blind = v && v.blindT > 0 ? Math.min(1, v.blindT / Math.min(1.1, v.blindMax)) : 0;
    this.whiteT = Math.max(blind, this.whiteT - dt * 3);
    if (this.whiteT > 0) { c.fillStyle = `rgba(255,255,255,${this.whiteT * .97})`; c.fillRect(0, 0, W, H); }

    const cx = W / 2, y0 = 8 * u + sat;
    if (!ui.spectator) { // the spectator overlay has its own scoreboard
    // scoreboard
    const armed = b.state === 'planted' && g.phase === 'live';
    // layout: [score | alive dots] [timer] [alive dots | score]
    c.fillStyle = INK; rr(c, cx - 150 * u, y0, 300 * u, 42 * u, 16 * u); c.fill();
    c.fillStyle = TEAM[0].main; rr(c, cx - 146 * u, y0 + 4 * u, 100 * u, 34 * u, 12 * u); c.fill();
    c.fillStyle = TEAM[1].main; rr(c, cx + 46 * u, y0 + 4 * u, 100 * u, 34 * u, 12 * u); c.fill();
    c.fillStyle = armed ? (Math.sin(this.t * 10) > 0 ? '#ff3b3b' : '#a01f2e') : '#2e2550'; rr(c, cx - 42 * u, y0 + 4 * u, 84 * u, 34 * u, 12 * u); c.fill();
    this.txt(String(g.score[0]), cx - 128 * u, y0 + 22 * u, 24 * u);
    this.txt(String(g.score[1]), cx + 128 * u, y0 + 22 * u, 24 * u);
    const tm = Math.max(0, Math.ceil(g.timer));
    const label = g.tutorial ? 'TRAINING' : g.phase === 'vote' ? 'VOTE ' + tm : g.phase === 'buy' ? 'BUY ' + tm : g.phase === 'end' ? '—' : Math.floor(tm / 60) + ':' + String(tm % 60).padStart(2, '0');
    this.txt(label, cx, y0 + 22 * u, 20 * u, g.phase === 'buy' ? '#8dffb0' : g.phase === 'vote' ? '#ffd23f' : '#fff');
    for (let t = 0; t < 2; t++) {
      const es = g.ents.filter(e => e.team === t);
      es.forEach((e, i) => {
        const px = t === 0 ? cx - 103 * u + i * 13 * u : cx + 103 * u - i * 13 * u; // fill inward from beside the score
        c.beginPath(); c.arc(px, y0 + 22 * u, 5 * u, 0, 7); c.fillStyle = e.alive ? '#fff' : 'rgba(26,19,51,.55)'; c.fill();
      });
    }
    let topLine;
    if (g.cfg.respawn) {
      const lvl = (p.armsLvl || 0);
      topLine = g.cfg.arms ? `ARMS RACE  ·  YOUR LEVEL ${lvl + 1}/${ARMS.length}  ·  NEXT: ${lvl + 1 < ARMS.length ? (ARMS[lvl + 1] === 'knife' ? 'KNIFE' : WEAPONS[ARMS[lvl + 1]].name.toUpperCase()) : 'WIN'}` : `DEATHMATCH  ·  FIRST TO ${g.cfg.killTarget}  ·  ${currentMap.name.toUpperCase()}`;
    } else if (!g.cfg.bomb) topLine = `ROUND ${g.round}  ·  1v1 DUEL  ·  FIRST TO ${g.cfg.winScore}  ·  ${g.duelGun ? WEAPONS[g.duelGun].name.toUpperCase() : ''}`;
    else if (g.mode === 'retake') topLine = `ROUND ${g.round}  ·  RETAKES  ·  ${myRole === 'atk' ? 'HOLD' : 'RETAKE'} ${b.site || ''}  ·  ${currentMap.name.toUpperCase()}`;
    else topLine = `${g.ot ? 'OVERTIME · ' : ''}ROUND ${g.round}  ·  ${(myRole === 'atk' ? 'RAIDERS' : 'GUARDS') + '  ·  ' + planLabel(g, p.team) + '  ·  ' + currentMap.name.toUpperCase()}`;
    this.txt(topLine, cx, y0 + 54 * u, 11 * u, '#fff', 'center', .3);
    }
    // announcer callout: big slanted text under the scoreboard
    if (this.callout) {
      const co = this.callout; co.t -= dt;
      if (co.t <= 0) this.callout = null;
      else {
        const age = co.max - co.t, pop = Math.min(1, age / .12), fade = Math.min(1, co.t / .35);
        c.save(); c.globalAlpha = fade; c.translate(cx, y0 + 92 * u); c.rotate(-.04); c.scale(.6 + .4 * pop, .6 + .4 * pop);
        this.txt(co.text, 0, 0, co.size * u, co.color, 'center', .26);
        c.restore();
      }
    }
    // respawn countdown
    if (g.cfg.respawn && !p.alive && p.respawnAt != null && !g.over) this.txt(`RESPAWN IN ${Math.max(1, Math.ceil(p.respawnAt - g.time))}`, cx, H * .62, 26 * u, '#fff36b');

    // minimap (hidden under the spectator overlay)
    if (!ui.spectator) {
    const ms = Math.min(150 * u / MW, 3.2 * u), mx = 10 * u + (ui.safeLeft || 0), my = 10 * u + sat, mw = MW * ms, mh = MH * ms;
    this.miniRect = { x: mx, y: my, w: mw, h: mh, ms };
    c.fillStyle = INK; rr(c, mx - 4 * u, my - 4 * u, mw + 8 * u, mh + 8 * u, 8 * u); c.fill();
    c.globalAlpha = .92; c.drawImage(this.mini, mx, my, mw, mh); c.globalAlpha = 1;
    const dot = (e, col, r) => { c.beginPath(); c.arc(mx + e.x / TILE * ms, my + e.y / TILE * ms, r * u, 0, 7); c.fillStyle = col; c.fill(); c.lineWidth = 1.5 * u; c.strokeStyle = INK; c.stroke(); };
    for (const s of Object.values(SITES)) this.txt(s.id, mx + s.cx / TILE * ms, my + s.cy / TILE * ms, 11 * u, '#fff', 'center', .3);
    if (b.state === 'planted' || b.state === 'dropped') dot(b, Math.sin(this.t * 8) > 0 ? '#ff3b3b' : '#ffd23f', 4);
    for (const e of g.ents) {
      if (!e.alive) continue;
      if (e.team === p.team) dot(e, e === p ? '#fff36b' : TEAM[0].main, e === p ? 4 : 3);
      else if ((this.vis.get(e.id) || 0) > .5) dot(e, TEAM[1].main, 3);
    }
    for (const pg of g.pings) if (pg.team === p.team && Math.sin(this.t * 10) > -.3) dot(pg, pg.type === 'enemy' ? '#ff4d6a' : pg.type === 'site' ? '#ffb020' : '#3fd0ff', 4.5);

    }
    // kill feed (centred under the overlay's top bar when spectating)
    let fy = ui.spectator ? 66 * u + sat : 14 * u + sat;
    for (const f of g.feed) {
      const a = Math.min(1, f.t); c.globalAlpha = a;
      const wn = f.wid === 'frag' ? 'Frag' : f.wid === 'molly' ? 'Fire' : f.wid === 'knife' ? 'Knife' : f.wid === 'charge' ? 'Charge' : (WEAPONS[f.wid] ? WEAPONS[f.wid].name : '');
      c.font = `${13 * u}px ${FONT}`;
      const wb = c.measureText(f.b).width, ww = c.measureText(` ▸ ${wn} ▸ `).width, wa = c.measureText(f.a).width;
      const right = ui.spectator ? cx + (wb + ww + wa) / 2 : W - 12 * u - (ui.safeRight || 0);
      c.fillStyle = 'rgba(26,19,51,.7)'; rr(c, right - wb - ww - wa - 10 * u, fy - 11 * u, wb + ww + wa + 20 * u, 22 * u, 8 * u); c.fill();
      this.txt(f.b, right, fy, 13 * u, TEAM[f.bt].light, 'right', .3);
      this.txt(` ▸ ${wn} ▸ `, right - wb, fy, 13 * u, '#fff', 'right', .3);
      if (f.a) this.txt(f.a, right - wb - ww, fy, 13 * u, f.at >= 0 ? TEAM[f.at].light : '#fff', 'right', .3);
      fy += 26 * u; c.globalAlpha = 1;
    }

    // team radio: what your bots are saying, under the PING button
    if (ui.radio && g.radio && g.radio.length && !ui.spectator) {
      let ry = ui.radio.y; const right = ui.radio.right, x0 = ui.radio.x;
      const team = (v || p).team;
      for (const r of g.radio) {
        if (r.team !== team && !r.all) continue;
        const a = Math.min(1, r.t / .6, (5 - r.t) / .15); c.globalAlpha = a;
        c.font = `${11.5 * u}px ${FONT}`;
        const nm = (r.all ? '[ALL] ' : '') + r.e.name + ':', tw = c.measureText(nm + ' ' + r.text).width + 14 * u, bx = right ? x0 - tw : x0;
        c.fillStyle = r.all ? 'rgba(60,20,40,.7)' : 'rgba(26,19,51,.66)'; rr(c, bx, ry - 10 * u, tw, 20 * u, 7 * u); c.fill();
        const pc = r.all ? (r.team === team ? '#9fdcff' : '#ff9aa8') : r.e.persona && PERSONAS[r.e.persona] ? PERSONAS[r.e.persona].color : TEAM[r.team].light;
        this.txt(nm, bx + 7 * u, ry, 11.5 * u, pc, 'left', .25);
        c.font = `${11.5 * u}px ${FONT}`;
        this.txt(r.text, bx + 7 * u + c.measureText(nm + ' ').width, ry, 11.5 * u, r.e.alive ? '#fff' : '#b8b0dc', 'left', .25);
        ry += 23 * u; c.globalAlpha = 1;
      }
    }

    // player status (bottom centre)
    const e = v || p;
    if (e && e.alive && !ui.replay) {
      const bw = 190 * u, bx = cx - bw / 2, by = H - 34 * u - (ui.safeBottom || 0);
      c.fillStyle = INK; rr(c, bx - 4 * u, by - 4 * u, bw + 8 * u, 26 * u, 10 * u); c.fill();
      c.fillStyle = '#463a66'; rr(c, bx, by, bw, 18 * u, 7 * u); c.fill();
      c.fillStyle = e.hp > 35 ? '#5cf08a' : '#ffb020'; rr(c, bx, by, Math.max(10 * u, bw * e.hp / 100), 18 * u, 7 * u); c.fill();
      c.fillStyle = 'rgba(255,255,255,.3)'; rr(c, bx + 4 * u, by + 2 * u, Math.max(4 * u, bw * e.hp / 100 - 8 * u), 5 * u, 2.5 * u); c.fill();
      this.txt(String(Math.ceil(e.hp)), cx, by + 9 * u, 15 * u);
      if (e.armor > 0) { c.fillStyle = INK; rr(c, bx - 4 * u, by + 22 * u, bw + 8 * u, 9 * u, 4 * u); c.fill(); c.fillStyle = '#9fdcff'; rr(c, bx, by + 24 * u, bw * e.armor / 50, 5 * u, 2.5 * u); c.fill(); }
      const w = WEAPONS[e.slots[e.cur].id], sl = e.slots[e.cur];
      this.txt('$' + p.money, bx - 14 * u, by + 9 * u, 18 * u, '#8dffb0', 'right');
      const empty = sl.mag === 0 && sl.res === 0;
      const am = e.reloadT > 0 ? 'RELOAD' : empty ? 'EMPTY' : sl.mag + ' / ' + sl.res;
      this.txt(am, bx + bw + 14 * u, by + 9 * u, 18 * u, empty ? '#ff4d6a' : sl.mag <= w.mag * .25 ? '#ffb020' : '#fff', 'left');
      this.txt(w.name.toUpperCase(), bx + bw + 14 * u, by - 10 * u, 10 * u, '#d9d0ff', 'left', .3);
      if (e.reloadT > 0) { c.fillStyle = '#ffd23f'; rr(c, bx, by - 9 * u, bw * (1 - e.reloadT / w.reload), 4 * u, 2 * u); c.fill(); }
      if (e.acting) {
        const pw = 220 * u, px = cx - pw / 2, py = H * .66;
        c.fillStyle = INK; rr(c, px - 4 * u, py - 4 * u, pw + 8 * u, 24 * u, 10 * u); c.fill();
        c.fillStyle = '#ffd23f'; rr(c, px, py, Math.max(8 * u, pw * e.actT / (e.actNeed || 3)), 16 * u, 6 * u); c.fill();
        this.txt(e.acting === 'plant' ? 'PLANTING…' : 'DEFUSING…', cx, py - 18 * u, 16 * u);
      }
      if (e !== p && !ui.deadcam) this.txt('SPECTATING ' + e.name.toUpperCase(), cx, H - 62 * u, 14 * u, '#fff36b'); // the ◀ name ▶ bar says it otherwise
      else if (b.carrier === p && g.phase !== 'end') this.txt('YOU HAVE THE CHARGE', cx, H - 58 * u, 13 * u, '#ffd23f', 'center', .3);
    }

    // raiders hear a defuse: flash a warning over the charge, even through fog
    if (b.state === 'planted' && v && g.role(v) === 'atk') {
      const d = g.ents.find(e => e.alive && e.acting === 'defuse');
      if (d && Math.hypot(v.x - b.x, v.y - b.y) < 900 && Math.sin(this.t * 12) > -.4) {
        const [sx, sy] = this.toScreen(b.x, b.y);
        if (sx > 0 && sy > 0 && sx < W && sy < H) this.txt('DEFUSING!', sx, sy - 44 * u, 18 * u, '#ff4d6a');
        else this.edgeArrow(b.x, b.y, ox, oy, '!', '#ff4d6a');
      }
    }

    // callouts from your team: a pin with a label, pulsing ring, and an arrow at the screen edge if it's off screen
    for (const pg of g.pings) {
      if (pg.team !== p.team) continue;
      const col = pg.type === 'enemy' ? '#ff4d6a' : pg.type === 'site' ? '#ffb020' : '#3fd0ff';
      const atk = g.role(p) === 'atk';
      const label = pg.type === 'enemy' ? 'ENEMY' : pg.type === 'site' ? (atk ? 'GO ' : 'ROTATE ') + pg.site : 'CHECK HERE';
      const [sx, sy] = this.toScreen(pg.x, pg.y), al = Math.min(1, pg.t / .5, (pg.max - pg.t) / .15);
      if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) { this.edgeArrow(pg.x, pg.y, ox, oy, pg.type === 'site' ? pg.site : '!', col); continue; }
      c.globalAlpha = al;
      const ring = ((pg.max - pg.t) * 1.6) % 1;
      c.strokeStyle = col; c.lineWidth = 4 * u * (1 - ring); c.beginPath(); c.arc(sx, sy, (10 + ring * 34) * u, 0, 7); c.stroke();
      const bob = Math.sin(this.t * 6) * 3 * u, py = sy - 30 * u + bob;
      c.fillStyle = col; c.strokeStyle = INK; c.lineWidth = 3.5 * u; c.beginPath();
      c.moveTo(sx, sy - 6 * u + bob); c.lineTo(sx - 12 * u, py); c.lineTo(sx, py - 12 * u); c.lineTo(sx + 12 * u, py); c.closePath(); c.fill(); c.stroke();
      this.txt(label, sx, py - 24 * u, 13 * u, col, 'center', .3);
      if (pg.by !== p) this.txt(pg.by.name, sx, py - 40 * u, 10 * u, '#fff', 'center', .3);
      c.globalAlpha = 1;
    }

    // quick command bubble over whoever called it (your team only)
    const of = g.orderFx;
    if (of && of.e.team === p.team) {
      of.t -= dt;
      if (of.t <= 0 || !of.e.alive) g.orderFx = null;
      else {
        const OC = { go: ['GO GO GO!', '#5cf08a'], wait: ['WAIT!', '#ffd23f'], save: ['SAVE!', '#ff9aa8'], site: [of.label, '#ff9d2e'] }[of.type];
        const [sx, sy0] = this.toScreen(of.e.x, of.e.y, this.iso ? 40 : 0), sy = sy0 - 52 * u - Math.min(1, (2.2 - of.t) * 6) * 8 * u;
        c.globalAlpha = Math.min(1, of.t / .4);
        c.font = `${15 * u}px ${FONT}`; const tw = c.measureText(OC[0]).width + 18 * u;
        c.fillStyle = OC[1]; c.strokeStyle = INK; c.lineWidth = 3 * u;
        c.beginPath(); c.roundRect(sx - tw / 2, sy - 14 * u, tw, 26 * u, 10 * u); c.moveTo(sx - 6 * u, sy + 12 * u); c.lineTo(sx, sy + 20 * u); c.lineTo(sx + 6 * u, sy + 12 * u); c.fill(); c.stroke();
        this.txt(OC[0], sx, sy, 15 * u, '#fff', 'center', .22);
        c.globalAlpha = 1;
      }
    }

    // damage direction: red arcs around you pointing at whoever hurt you
    if (v && v.alive) {
      const [vx, vy] = this.toScreen(v.x, v.y, this.iso ? 30 : 0), rad = Math.min(W, H) * .3;
      for (let i = this.arcs.length - 1; i >= 0; i--) {
        const a = this.arcs[i]; a.t -= dt; if (a.t <= 0) { this.arcs.splice(i, 1); continue; }
        const al = Math.min(1, a.t / .6), ang = this.scrAng(a.ang);
        c.globalAlpha = al; c.lineCap = 'round';
        c.strokeStyle = INK; c.lineWidth = 14 * u; c.beginPath(); c.arc(vx, vy, rad, ang - .32, ang + .32); c.stroke();
        c.strokeStyle = '#ff3b4f'; c.lineWidth = 8 * u; c.beginPath(); c.arc(vx, vy, rad, ang - .3, ang + .3); c.stroke();
        c.fillStyle = '#ff3b4f'; c.beginPath(); // arrowhead pointing outward
        c.moveTo(vx + Math.cos(ang) * (rad + 18 * u), vy + Math.sin(ang) * (rad + 18 * u));
        c.lineTo(vx + Math.cos(ang - .09) * (rad + 4 * u), vy + Math.sin(ang - .09) * (rad + 4 * u));
        c.lineTo(vx + Math.cos(ang + .09) * (rad + 4 * u), vy + Math.sin(ang + .09) * (rad + 4 * u)); c.fill();
      }
      c.globalAlpha = 1;
    } else this.arcs.length = 0;

    // hit markers: an X where your shot landed (yellow = crit, red = kill)
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]; m.t -= dt; if (m.t <= 0) { this.marks.splice(i, 1); continue; }
      const [sx, sy] = this.toScreen(m.x, m.y, this.iso ? 30 : 0), k = m.t / m.max;
      const s = (m.kill ? 15 : m.crit ? 12 : 9) * u * (1 + (1 - k) * .4), gap = 4 * u;
      c.globalAlpha = Math.min(1, k * 2); c.lineCap = 'round';
      for (const [w, col] of [[7 * u, INK], [3.5 * u, m.kill ? '#ff3b4f' : m.crit ? '#ffd23f' : '#fff']]) {
        c.strokeStyle = col; c.lineWidth = w; c.beginPath();
        for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { c.moveTo(sx + dx * gap, sy + dy * gap); c.lineTo(sx + dx * (gap + s), sy + dy * (gap + s)); }
        c.stroke();
      }
      c.globalAlpha = 1;
    }

    // kill cam: who got you, with what, and how much health they had left
    if (ui.killcam) {
      const k = ui.killcam, al = Math.min(1, k.t / .3, (k.max - k.t) / .2);
      c.globalAlpha = .35 * al; c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
      c.globalAlpha = al;
      const pw = 300 * u, ph = 64 * u, px = cx - pw / 2, py = H - ph - 18 * u - (ui.safeBottom || 0);
      c.fillStyle = INK; rr(c, px - 4 * u, py - 4 * u, pw + 8 * u, ph + 8 * u, 16 * u); c.fill();
      c.fillStyle = TEAM[k.by.team].dark; rr(c, px, py, pw, ph, 13 * u); c.fill();
      this.txt('ELIMINATED BY', cx, py + 13 * u, 11 * u, '#ffd0d6', 'center', .3);
      const wn = k.wid === 'frag' ? 'Frag' : k.wid === 'molly' ? 'Molotov' : k.wid === 'knife' ? 'Knife' : k.wid === 'charge' ? 'the Charge' : WEAPONS[k.wid] ? WEAPONS[k.wid].name : '';
      this.txt(k.by.name.toUpperCase(), cx, py + 34 * u, 22 * u, '#fff');
      this.txt(`${wn}  ·  ${k.hp} HP left`, cx, py + 54 * u, 12 * u, TEAM[k.by.team].light, 'center', .3);
      c.globalAlpha = 1;
    }

    // training hints: pulse where your thumb should go
    if (ui.hint && ui.touch) {
      const pulse = .5 + .5 * Math.sin(this.t * 6);
      c.lineWidth = 5 * u; c.strokeStyle = '#fff36b'; c.setLineDash([10 * u, 8 * u]);
      if (ui.hint === 'fire' && ui.fireHome && !(ui.fire && ui.fire.on)) { c.globalAlpha = .5 + .5 * pulse; c.beginPath(); c.arc(ui.fireHome.x, ui.fireHome.y, ui.fireHome.r + (8 + pulse * 8) * u, 0, 7); c.stroke(); }
      if (ui.hint === 'move' && !(ui.sticks && ui.sticks[0].on)) {
        const hx = ui.leftHanded ? W * .83 : W * .17, hy = H * .66; c.globalAlpha = .5 + .5 * pulse; c.beginPath(); c.arc(hx, hy, 52 * u, 0, 7); c.stroke();
        c.globalAlpha = 1; this.txt('DRAG HERE', hx, hy, 14 * u, '#fff36b', 'center', .3);
      }
      c.setLineDash([]); c.globalAlpha = 1;
    }

    if (ui.showFps && ui.fps) this.txt(ui.fps + ' FPS', cx, y0 + 72 * u, 11 * u, ui.fps < 28 ? '#ff4d6a' : '#8dffb0', 'center', .3);

    // touch sticks + fire button
    const fh = ui.fireHome;
    if (fh && ui.touch && p.alive && ui.fire && !ui.fire.on) {
      c.globalAlpha = .85; c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(fh.x, fh.y, fh.r, 0, 7); c.fill();
      c.lineWidth = 4 * u; c.strokeStyle = INK; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(fh.x, fh.y - fh.r * .25, fh.r * .6, Math.PI * 1.1, Math.PI * 1.9); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 3 * u; c.beginPath(); c.arc(fh.x, fh.y - 6 * u, 11 * u, 0, 7);
      c.moveTo(fh.x - 18 * u, fh.y - 6 * u); c.lineTo(fh.x + 18 * u, fh.y - 6 * u); c.moveTo(fh.x, fh.y - 24 * u); c.lineTo(fh.x, fh.y + 12 * u); c.stroke();
      c.globalAlpha = 1; this.txt('FIRE', fh.x, fh.y + 24 * u, 11 * u, '#fff', 'center', .3);
    }
    if (ui.nadeStick) {
      const s = ui.nadeStick;
      c.globalAlpha = .9; c.fillStyle = '#fff36b'; c.strokeStyle = INK; c.lineWidth = 3 * u;
      c.beginPath(); c.arc(s.ox + s.dx * 40 * u, s.oy + s.dy * 40 * u, 15 * u, 0, 7); c.fill(); c.stroke(); c.globalAlpha = 1;
    }
    for (const s of ui.sticks || []) {
      if (!s.on) continue;
      const sr = ui.stickR || 52 * u;
      c.globalAlpha = .35; c.fillStyle = '#fff'; c.beginPath(); c.arc(s.ox, s.oy, sr, 0, 7); c.fill();
      c.globalAlpha = .9; c.lineWidth = 4 * u; c.strokeStyle = INK; c.stroke();
      c.fillStyle = s.hot ? '#ff4d6a' : '#fff'; c.beginPath(); c.arc(s.ox + s.dx * sr, s.oy + s.dy * sr, sr * .46, 0, 7); c.fill(); c.stroke();
      c.globalAlpha = 1;
    }

    // banner
    const bn = this.banner;
    if (bn) {
      bn.t += dt;
      if (bn.t > bn.dur) this.banner = null;
      else {
        const inn = Math.min(1, bn.t / .22), out = Math.min(1, (bn.dur - bn.t) / .25);
        const s = (inn < 1 ? .4 + inn * .75 : 1 + Math.max(0, .15 - (bn.t - .22)) ) * (0.6 + .4 * out);
        c.save(); c.globalAlpha = out; c.translate(cx, H * .3); c.scale(s, s); c.rotate(-.03);
        const size = Math.min(54 * u, W / (bn.text.length * .62));
        c.font = `${size}px ${FONT}`; const tw = c.measureText(bn.text).width;
        c.fillStyle = INK; rr(c, -tw / 2 - 26 * u, -size * .72, tw + 52 * u, size * 1.44, 18 * u); c.fill();
        c.fillStyle = bn.color || '#ffd23f'; rr(c, -tw / 2 - 20 * u, -size * .72 + 6 * u, tw + 40 * u, size * 1.44 - 12 * u, 14 * u); c.fill();
        this.txt(bn.text, 0, 0, size, '#fff', 'center', .2);
        if (bn.sub) this.txt(bn.sub, 0, size * 1.05, 17 * u, '#fff', 'center', .3);
        c.restore();
        // round MVP card under the round-end banner
        if (this.mvp && bn.mvp) {
          const m = this.mvp, y = H * .3 + 98 * u, label = `★ MVP  ${m.name.toUpperCase()}`;
          c.save(); c.globalAlpha = out * Math.min(1, Math.max(0, (bn.t - .35) / .25));
          c.font = `${16 * u}px ${FONT}`; const w1 = c.measureText(label).width; c.font = `${11 * u}px ${FONT}`;
          const w = Math.max(w1, c.measureText(m.line).width) + 34 * u;
          c.fillStyle = INK; rr(c, cx - w / 2, y - 18 * u, w, 46 * u, 12 * u); c.fill();
          c.fillStyle = TEAM[m.team].dark; rr(c, cx - w / 2 + 3 * u, y - 15 * u, w - 6 * u, 40 * u, 10 * u); c.fill();
          this.txt(label, cx, y - 1 * u, 16 * u, '#ffd23f');
          this.txt(m.line, cx, y + 16 * u, 11 * u, '#fff', 'center', .3);
          c.restore();
        }
      }
    }
  }
}
