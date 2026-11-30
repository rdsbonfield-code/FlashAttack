// Flash Attack - static per-map bomb-site analysis for the bot AI (docs/AI_PLAN.md sections 5 and 6).
// Pure and deterministic: no randomness; computed lazily per site and cached per map (key = currentMap.id,
// like ai.js's coverCache). Call it after the map is loaded; tiles broken later in a round (planks) are not seen.
//
// Site area: flood fill over passable 4-neighbour steps (passable() so one-way drops and doors count) starting
// from every tile of the site, kept inside a Chebyshev box of AREA_R (4) tiles around the site tiles. The fill
// follows walkable moves, so it cannot leak through walls.
// Entrance tiles: area tiles with a passable 4-neighbour outside the area. Boundary tiles are grouped into
// 8-connected components (one per chokepoint). A component longer than MAXW tiles is an open room edge rather
// than a doorway, so it is cut into equal chunks along its long axis (each chunk is a separate "angle").
// dAtk / dDef: BFS steps from the middle tile of the spawn list to the nearest tile just outside the entrance
// (plus 1 for the step in), never walking through the site area. Entrances unreachable that way from either
// spawn are dead pockets and are dropped.
import { TILE } from './config.js';
import { currentMap, MW, MH, tileAt, solid, opaque, passable, los, SITES, SPAWNS, siteAt } from './game.js';

const AREA_R = 4, OUT_R = 3, MAXW = 6, FAR = 1e9;
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const DIRS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const wc = t => (t + .5) * TILE;
const key = (x, y) => y * 4096 + x;
const kx = kk => kk % 4096, ky = kk => (kk / 4096) | 0;
const inGrid = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH;

const cache = new Map(); // map id -> { [siteId]: info }

// BFS over passable 4-neighbour steps from start tiles; skip(x,y) tiles are never entered; stops at maxD steps.
function bfs(start, maxD, skip) {
  const d = new Map(), q = [];
  for (const s of start) if (!d.has(key(s.x, s.y))) { d.set(key(s.x, s.y), 0); q.push(s); }
  for (let i = 0; i < q.length; i++) {
    const c = q[i], dc = d.get(key(c.x, c.y));
    if (dc >= maxD) continue;
    for (const [dx, dy] of D4) {
      const nx = c.x + dx, ny = c.y + dy;
      if (!inGrid(nx, ny) || d.has(key(nx, ny)) || !passable(c.x, c.y, nx, ny) || (skip && skip(nx, ny))) continue;
      d.set(key(nx, ny), dc + 1); q.push({ x: nx, y: ny });
    }
  }
  return d;
}

const dirName = (dx, dy) => DIRS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
const midSpawn = list => list.length ? list[(list.length / 2) | 0] : null;

function analyse(siteId) {
  const s = SITES[siteId];
  // --- site area (Chebyshev box around the site tiles, flooded through passable moves)
  const inBox = (x, y) => s.tiles.some(t => Math.abs(t.x - x) <= AREA_R && Math.abs(t.y - y) <= AREA_R);
  const boxMemo = new Map();
  const box = (x, y) => { const kk = key(x, y); let v = boxMemo.get(kk); if (v === undefined) boxMemo.set(kk, v = inBox(x, y)); return v; };
  const area = bfs(s.tiles, 99, (x, y) => !box(x, y)); // depth = steps from the nearest site tile
  const inArea = (x, y) => area.has(key(x, y));

  // --- boundary tiles
  const bound = [];
  for (const kk of area.keys()) {
    const x = kx(kk), y = ky(kk), outs = [];
    for (const [dx, dy] of D4) {
      const nx = x + dx, ny = y + dy;
      if (inGrid(nx, ny) && !inArea(nx, ny) && passable(x, y, nx, ny)) outs.push({ x: nx, y: ny });
    }
    if (outs.length) bound.push({ x, y, outs });
  }
  bound.sort((a, b) => a.y - b.y || a.x - b.x);
  const bIdx = new Map(bound.map((b, i) => [key(b.x, b.y), i]));
  const seen = new Set(), comps = [];
  for (const b0 of bound) {
    if (seen.has(key(b0.x, b0.y))) continue;
    const comp = [b0]; seen.add(key(b0.x, b0.y));
    for (let i = 0; i < comp.length; i++) for (const [dx, dy] of D8) {
      const kk = key(comp[i].x + dx, comp[i].y + dy);
      if (bIdx.has(kk) && !seen.has(kk)) { seen.add(kk); comp.push(bound[bIdx.get(kk)]); }
    }
    comps.push(comp);
  }
  // --- cut long components into chunks along the long axis
  const chunks = [];
  for (const comp of comps) {
    if (comp.length <= MAXW) { chunks.push(comp); continue; }
    const xs = comp.map(t => t.x), ys = comp.map(t => t.y);
    const horiz = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    const sorted = comp.slice().sort(horiz ? (a, b) => a.x - b.x || a.y - b.y : (a, b) => a.y - b.y || a.x - b.x);
    const n = Math.ceil(sorted.length / MAXW), per = sorted.length / n;
    for (let i = 0; i < n; i++) chunks.push(sorted.slice(Math.round(i * per), Math.round((i + 1) * per)));
  }

  // --- approach distances, never through the site area
  const sp = {};
  for (const r of ['atk', 'def']) { const m = midSpawn(SPAWNS[r]); sp[r] = m ? bfs([m], FAR, inArea) : new Map(); }
  const outDist = (tiles, map) => { // nearest outside neighbour of any chunk tile, plus the step in
    let best = FAR;
    for (const t of tiles) for (const o of t.outs) { const d = map.get(key(o.x, o.y)); if (d !== undefined && d + 1 < best) best = d + 1; }
    return best;
  };

  const ents = [];
  for (const tiles of chunks) {
    const dAtk = outDist(tiles, sp.atk), dDef = outDist(tiles, sp.def);
    if (dAtk >= FAR && dDef >= FAR) continue; // dead pocket
    // centre: tile closest to the mean
    const mx = tiles.reduce((a, t) => a + t.x, 0) / tiles.length, my = tiles.reduce((a, t) => a + t.y, 0) / tiles.length;
    let c = tiles[0], cb = 1e9;
    for (const t of tiles) { const dd = (t.x - mx) ** 2 + (t.y - my) ** 2; if (dd < cb) { cb = dd; c = t; } }
    // out point: BFS outward from the outside neighbours, take the furthest within OUT_R, nearest the centre on ties
    const od = bfs(tiles.flatMap(t => t.outs), OUT_R - 1, inArea);
    let out = null, ob = -1, obd = 1e9;
    for (const [kk, d] of od) {
      const x = kx(kk), y = ky(kk), dd = (x - c.x) ** 2 + (y - c.y) ** 2;
      if (d > ob || (d === ob && dd < obd) || (d === ob && dd === obd && key(x, y) < key(out.x, out.y))) { ob = d; obd = dd; out = { x, y }; }
    }
    // the site-side step: neighbour of the centre closest (in steps) to the site tiles
    let inn = c, ib = area.get(key(c.x, c.y));
    for (const [dx, dy] of D4) { const d = area.get(key(c.x + dx, c.y + dy)); if (d !== undefined && d < ib && passable(c.x, c.y, c.x + dx, c.y + dy)) { ib = d; inn = { x: c.x + dx, y: c.y + dy }; } }
    const vent = tileAt(c.x, c.y) === 'v' || tiles.every(t => tileAt(t.x, t.y) === 'v' || t.outs.every(o => tileAt(o.x, o.y) === 'v'));
    ents.push({
      id: 0, name: '', x: wc(c.x), y: wc(c.y), tiles: tiles.map(t => ({ x: t.x, y: t.y })), width: tiles.length,
      from: dAtk < dDef * 0.8 ? 'atk' : dDef < dAtk * 0.8 ? 'def' : 'both', // unreachable side counts as 999
      
      out: { x: wc(out.x), y: wc(out.y) }, in: { x: wc(inn.x), y: wc(inn.y) }, dAtk: dAtk >= FAR ? 999 : dAtk, dDef: dDef >= FAR ? 999 : dDef, site: siteId,
      ...(vent ? { vent: true } : {}),
    });
  }
  // The raiders' quickest way in is never 'def' and the guards' quickest way back is never 'atk', even when one
  // spawn is much nearer the site than the other (every entrance would otherwise land on the nearer team's side).
  if (ents.length) {
    const ba = ents.reduce((a, e) => e.dAtk < a.dAtk ? e : a), bd = ents.reduce((a, e) => e.dDef < a.dDef ? e : a);
    if (ba.from === 'def') ba.from = 'both';
    if (bd.from === 'atk') bd.from = 'both';
  }
  // stable order: clockwise by angle from the site centre, then name
  ents.sort((a, b) => Math.atan2(a.y - s.cy, a.x - s.cx) - Math.atan2(b.y - s.cy, b.x - s.cx));
  const used = new Map();
  ents.forEach((e, i) => {
    e.id = i;
    let nm = `${siteId} ${dirName(e.x - s.cx, e.y - s.cy)}${e.vent ? ' vent' : ''}`;
    const n = (used.get(nm) || 0) + 1; used.set(nm, n);
    e.name = n > 1 ? nm + ' ' + n : nm;
  });
  return { ents, plants: null };
}

function info(siteId) {
  if (!currentMap || !SITES[siteId]) return null;
  let m = cache.get(currentMap.id);
  if (!m) cache.set(currentMap.id, m = {});
  if (!m[siteId]) {
    m[siteId] = analyse(siteId);
    m[siteId].plants = plants(siteId, m[siteId].ents);
  }
  return m[siteId];
}

// Plant spots. score = cover * 2 - seenFromRetake * 3 - distToAttackEntrance * 0.15
//   cover: solid or opaque tiles among the 8 neighbours; seenFromRetake: entrances with from 'def'/'both' whose
//   centre has line of sight to the tile; distToAttackEntrance: tiles from the tile to the nearest from 'atk'/'both'
//   entrance centre (planting deeper costs time). Vent entrances are ignored for sight and distance.
function plants(siteId, ents) {
  const s = SITES[siteId];
  const real = ents.filter(e => !e.vent), pool = real.length ? real : ents;
  const retake = pool.filter(e => e.from !== 'atk'), atk = pool.filter(e => e.from !== 'def');
  const near = atk.length ? atk : pool;
  const out = [];
  for (const t of s.tiles) {
    if (siteAt(wc(t.x), wc(t.y)) !== siteId) continue;
    let cover = 0;
    for (const [dx, dy] of D8) if (solid(t.x + dx, t.y + dy) || opaque(t.x + dx, t.y + dy)) cover++;
    const px = wc(t.x), py = wc(t.y);
    let seen = 0;
    for (const e of retake) if (los(e.x, e.y, px, py)) seen++;
    let dist = 0;
    if (near.length) dist = Math.min(...near.map(e => Math.hypot(e.x - px, e.y - py) / TILE));
    out.push({ x: px, y: py, score: cover * 2 - seen * 3 - dist * 0.15, cover, seenFromRetake: seen });
  }
  out.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  return out.slice(0, 8);
}

// Entrances of a site (see header). Arrays are shared, treat as read-only.
export function siteEntrances(siteId) { const i = info(siteId); return i ? i.ents : []; }
const byDist = (list, f) => list.slice().sort((a, b) => f(a) - f(b) || a.id - b.id);
export function retakeEntrances(siteId) { return byDist(siteEntrances(siteId), e => e.dDef); }
export function attackEntrances(siteId) { return byDist(siteEntrances(siteId), e => e.dAtk); }
export function plantSpots(siteId) { const i = info(siteId); return i ? i.plants : []; }
// Point one tile inside the entrance, on the site side.
export function watchPoint(siteId, entrance) { return entrance && entrance.in ? { x: entrance.in.x, y: entrance.in.y } : entrance ? { x: entrance.x, y: entrance.y } : null; }
// Nearest entrance (any site) whose centre is within 3 tiles of the world point, else null.
export function entranceFor(x, y) {
  let best = null, bd = 3 * TILE;
  for (const id of Object.keys(SITES)) for (const e of siteEntrances(id)) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (d <= bd) { bd = d; best = e; }
  }
  return best;
}
