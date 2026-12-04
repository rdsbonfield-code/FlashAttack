// Flash Attack — simulation core (no rendering, no DOM)
import { random, getRng, setRng, newSeed } from './rng.js';
import { TILE, WEAPONS, ITEMS, RULES, BOT_NAMES } from './config.js';
import { MAPS } from './maps.js';
import { botThink, resetBot, hear, onArrive, findPath, midControlSpot } from './ai.js';
import { resetKnow, stepKnow, share, forget, track, STEP_HEAR } from './knowledge.js';
import { winChance } from './odds.js';
import { DEF_SLOTS, recommendEco, enemyEco, autoTactic, tally, autoMid, midApplies } from './strategy.js';
import { randomLook } from './cosmetics.js';
import { PERSONA_IDS, where, line } from './bots.js';
import { MODES, ARMS, giveLoadout, roamPoints, respawnSpot } from './modes.js';

export let MW = 0, MH = 0, currentMap = null;
let grid = [];
export const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= MW || ty >= MH) ? '#' : grid[ty][tx];
// Tiles: # wall, c crate, w water, p wooden planks (breakable, shoot-through), d door (closed) / o (open),
// v vent (walkable crawlspace: slow, silent, hidden), n / s one-way drops (cross only going north / south), ',' broken planks
export const solid = (tx, ty) => { const c = tileAt(tx, ty); return c === '#' || c === 'c' || c === 'w' || c === 'p' || c === 'd'; };
export const opaque = (tx, ty) => { const c = tileAt(tx, ty); return c === '#' || c === 'c' || c === 'p' || c === 'd'; };
export const woody = c => c === 'c' || c === 'p' || c === 'd'; // bullets can punch through these
export const inVent = e => tileAt(Math.floor(e.x / TILE), Math.floor(e.y / TILE)) === 'v';
// can you step from tile a to the next tile b in this direction (doors open as you walk in; drops are one-way)?
export function passable(cx, cy, nx, ny) {
  const t = tileAt(nx, ny), dy = ny - cy;
  if (t === 'd') return true;
  if (solid(nx, ny)) return false;
  if (t === 's' && dy < 0) return false; if (t === 'n' && dy > 0) return false;
  const f = tileAt(cx, cy);
  if (f === 's' && dy < 0) return false; if (f === 'n' && dy > 0) return false;
  return true;
}
// put the breakable/opening tiles back the way the map has them
export function resetTiles() {
  if (!currentMap) return;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const o = currentMap.rows[y][x]; if (o === 'p' || o === 'd') grid[y][x] = o; }
}
export function setTile(x, y, c) { if (x >= 0 && y >= 0 && x < MW && y < MH) grid[y][x] = c; }
export const rand = (a, b) => a + random() * (b - a);
export const pick = arr => arr[(random() * arr.length) | 0];
export const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// ---------- grenade flight ----------
// Grenades fly in an arc: they leave the hand at about crate height, rise (higher on a harder throw), and land
// after `air` seconds, then skid along the floor until the fuse runs out. While higher than a crate or plank
// barricade they sail over it, and a hard throw near the top of its arc clears low cover walls and ordinary walls
// (wallHeight); tall buildings and doors always stop them. Coming down over a crate, a grenade lands on top of it;
// coming down onto a wall, it drops back off the side it came from. Horizontal speed and drag are the same in the air and on the ground, so a throw goes as far
// as it always did; the arc only decides what it clears. Game.stepNades and the bots' throw predictor
// (ai.js predictNade) both run stepNade, so a bot's prediction is exactly what will happen.
export const isSidearm = id => !!WEAPONS[id] && (WEAPONS[id].kind === 'Sidearm' || !!WEAPONS[id].sidearm);   // Pip, Whisper
export const CRATE_H = 30;
// walls come in three heights (per tile, set when a map loads): thin cover walls are low, buildings are normal or,
// now and then, tall. Grenades clear a wall while flying higher than it; render.js draws the same three heights.
export const WALL_H = [42, 66, 120];   // low cover wall, wall, tall building (game units, crates are CRATE_H)
let wallTiers = null;
export function wallTier(x, y) { return wallTiers && x >= 0 && y >= 0 && x < MW && y < MH ? wallTiers[y * MW + x] : 1; }
export const wallHeight = (x, y) => WALL_H[wallTier(x, y)];
function buildWallTiers() {
  const W = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && grid[y][x] === '#', hash = (a, b) => ((a * 73856093) ^ (b * 19349663)) >>> 0;
  const run = (x, y, dx, dy) => { let n = 1; for (let k = 1; W(x + dx * k, y + dy * k); k++) n++; for (let k = 1; W(x - dx * k, y - dy * k); k++) n++; return n; };
  wallTiers = new Uint8Array(MW * MH).fill(1);
  const comp = new Int32Array(MW * MH).fill(-1), comps = [];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (!W(x, y) || comp[y * MW + x] >= 0) continue;
    const id = comps.length, st = [[x, y]], tiles = []; comp[y * MW + x] = id;
    while (st.length) { const [a, b] = st.pop(); tiles.push([a, b]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (b + dy) * MW + a + dx; if (W(a + dx, b + dy) && comp[q] < 0) { comp[q] = id; st.push([a + dx, b + dy]); } } }
    comps.push(tiles);
  }
  for (const tiles of comps) {
    const [x0, y0] = tiles.reduce((m, t) => [Math.min(m[0], t[0]), Math.min(m[1], t[1])], [1e9, 1e9]);
    const border = tiles.length > 300;   // the map's outer wall and the buildings joined to it
    const tall = !border && tiles.length >= 20 && hash(x0, y0) % 100 < 40;
    for (const [x, y] of tiles) {
      // a wall one tile thick is cover, not a building
      if (Math.min(run(x, y, 1, 0), run(x, y, 0, 1)) === 1) { wallTiers[y * MW + x] = 0; continue; }
      wallTiers[y * MW + x] = tall || (border && hash(x >> 3, y >> 3) % 100 < 30) ? 2 : 1;
    }
  }
}
const FUSE = { flash: 1.15, molly: 1, smoke: 1.2, frag: 1.5 };
export function newNade(e, type, power, ang) {
  const p = Math.max(.35, Math.min(1, power)), s = 820 * p;
  return { type, x: e.x, y: e.y, vx: Math.cos(ang) * s + e.vx * .5, vy: Math.sin(ang) * s + e.vy * .5, t: FUSE[type] || 1.5, owner: e, spin: 0,
    age: 0, air: .3 + .45 * p, z0: 28, peak: 34 + 50 * p, z: 28 };
}
function nadeHeight(n) {
  if (n.age >= n.air) return 0;
  const u = n.age / n.air;
  return n.z0 * (1 - u) + 4 * n.peak * u * (1 - u);
}
// what a grenade at height n.z can't pass: crates and planks below crate height, walls below their height, doors always
const nadeTop = (tx, ty) => { const t = tileAt(tx, ty); return t === 'c' || t === 'p' ? CRATE_H : t === '#' ? wallHeight(tx, ty) : Infinity; };
const nadeBlocked = (n, tx, ty) => opaque(tx, ty) && n.z < nadeTop(tx, ty);
// one tick of flight for one grenade; returns how many times it bounced off something
export function stepNade(n, dt) {
  const f = Math.exp(-1.7 * dt); n.vx *= f; n.vy *= f; n.spin += Math.hypot(n.vx, n.vy) * dt * .03;
  n.age += dt; n.z = nadeHeight(n);
  let bounces = 0;
  const cx = Math.floor(n.x / TILE), cy = Math.floor(n.y / TILE), ct = tileAt(cx, cy);
  if ((ct === 'c' || ct === 'p') && n.z < CRATE_H) n.z = CRATE_H; // resting on a crate
  else if (ct === '#' && n.z < wallHeight(cx, cy)) {
    // came down onto a wall it didn't clear: it drops back off the side it came from
    if (n.free) { n.x = n.free.x; n.y = n.free.y; } n.vx *= -.55; n.vy *= -.55; bounces++;
  }
  if (!opaque(Math.floor(n.x / TILE), Math.floor(n.y / TILE))) n.free = { x: n.x, y: n.y };
  const steps = Math.ceil(Math.hypot(n.vx, n.vy) * dt / 12) || 1;
  for (let s = 0; s < steps; s++) {
    const nx = n.x + n.vx * dt / steps;
    if (nadeBlocked(n, Math.floor(nx / TILE), Math.floor(n.y / TILE))) { n.vx *= -.55; bounces++; } else n.x = nx;
    const ny = n.y + n.vy * dt / steps;
    if (nadeBlocked(n, Math.floor(n.x / TILE), Math.floor(ny / TILE))) { n.vy *= -.55; bounces++; } else n.y = ny;
  }
  n.t -= dt;
  return bounces;
}
// A grenade that goes off on top of a crate acts from the nearest open floor beside it
// (so its blast, flash and fire aren't swallowed by the crate it's sitting on)
export function unstickNade(n) {
  const tx = Math.floor(n.x / TILE), ty = Math.floor(n.y / TILE);
  if (!opaque(tx, ty)) return;
  let best = null, bd = 1e9;
  for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) {
    if (opaque(x, y) || solid(x, y)) continue;
    const px = Math.max(x * TILE + 2, Math.min((x + 1) * TILE - 2, n.x)), py = Math.max(y * TILE + 2, Math.min((y + 1) * TILE - 2, n.y));
    const d = Math.hypot(px - n.x, py - n.y);
    if (d < bd) { bd = d; best = { x: px, y: py }; }
  }
  if (best) { n.x = best.x; n.y = best.y; }
}

// Distance along a ray until it hits an opaque tile (grid DDA).
export function raycast(x, y, dx, dy, max) {
  let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const ddx = dx === 0 ? 1e9 : Math.abs(TILE / dx), ddy = dy === 0 ? 1e9 : Math.abs(TILE / dy);
  let tmx = dx === 0 ? 1e9 : (dx > 0 ? (tx + 1) * TILE - x : x - tx * TILE) / Math.abs(dx);
  let tmy = dy === 0 ? 1e9 : (dy > 0 ? (ty + 1) * TILE - y : y - ty * TILE) / Math.abs(dy);
  for (;;) {
    let d;
    if (tmx < tmy) { d = tmx; tmx += ddx; tx += sx; } else { d = tmy; tmy += ddy; ty += sy; }
    if (d >= max) return max;
    if (opaque(tx, ty)) return d;
  }
}
export function los(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1) return true;
  return raycast(x0, y0, dx / d, dy / d, d) >= d;
}

// Map features, rebuilt whenever a map is loaded (objects are mutated in place so imports stay live)
export const SITES = {};
export const SPAWNS = { atk: [], def: [] };
export function loadMap(def) {
  currentMap = def; MH = def.rows.length; MW = def.rows[0].length;
  grid = def.rows.map(r => r.split('')); buildWallTiers();
  for (const k of Object.keys(SITES)) delete SITES[k];
  SPAWNS.atk.length = 0; SPAWNS.def.length = 0;
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const c = grid[y][x];
    if (c === 'A' || c === 'B') {
      const s = SITES[c] || (SITES[c] = { id: c, tiles: [], x0: 1e9, y0: 1e9, x1: -1, y1: -1 });
      s.tiles.push({ x, y }); s.x0 = Math.min(s.x0, x); s.y0 = Math.min(s.y0, y); s.x1 = Math.max(s.x1, x); s.y1 = Math.max(s.y1, y);
    }
    if (c === 'T') SPAWNS.atk.push({ x, y });
    if (c === 'D') SPAWNS.def.push({ x, y });
  }
  for (const s of Object.values(SITES)) {
    s.cx = (s.x0 + s.x1 + 1) / 2 * TILE; s.cy = (s.y0 + s.y1 + 1) / 2 * TILE;
    s.hold = [];
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (solid(x, y)) continue;
      const px = (x + .5) * TILE, py = (y + .5) * TILE, d = Math.hypot(px - s.cx, py - s.cy);
      if (d > TILE * 1.2 && d < TILE * 5 && los(px, py, s.cx, s.cy)) s.hold.push({ x: px, y: py });
    }
  }
}
let lastMapId = null;
export function randomMap() {
  const pool = MAPS.length > 1 ? MAPS.filter(m => m.id !== lastMapId) : MAPS;
  const m = pick(pool); lastMapId = m.id; return m;
}
loadMap(MAPS[0]);
export const siteAt = (x, y) => { const c = tileAt(Math.floor(x / TILE), Math.floor(y / TILE)); return (c === 'A' || c === 'B') && SITES[c] ? c : null; };

// commands travel as short arrays: [mx, my, aim, flags, throwType, throwAng, power]
const CMD_FLAGS = ['fire', 'tap', 'reload', 'swap', 'action', 'knife'];
const NADE_T = [null, 'flash', 'frag', 'molly', 'smoke'];
const q = (v, k) => Math.round((v || 0) * k);
export function packCmd(c) {
  let f = 0; CMD_FLAGS.forEach((k, i) => { if (c[k]) f |= 1 << i; });
  const out = [q(c.mx, 1000), q(c.my, 1000), q(c.aimAng, 10000), f];
  if (c.throw) out.push(NADE_T.indexOf(c.throw), q(c.throwAng ?? c.aimAng, 10000), q(c.power ?? 1, 1000));
  return out;
}
export function unpackCmd(a) {
  const c = { mx: a[0] / 1000, my: a[1] / 1000, aimAng: a[2] / 10000, throw: null, power: 1 };
  CMD_FLAGS.forEach((k, i) => { c[k] = !!(a[3] & (1 << i)); });
  if (a.length > 4) { c.throw = NADE_T[a[4]]; c.throwAng = a[5] / 10000; c.power = a[6] / 1000; }
  return c;
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }

export const newSlot = id => ({ id, mag: WEAPONS[id].mag, res: WEAPONS[id].res });
// refill the magazine from spare ammo
export function topUp(sl) { const take = Math.min(WEAPONS[sl.id].mag - sl.mag, sl.res); sl.mag += take; sl.res -= take; }

export class Game {
  constructor(emit, { seed } = {}) {
    this.emit = emit || (() => {});
    // networking groundwork: a seed for the random stream, a tick counter, per-tick commands for each player and
    // a log of everything players did, so a match can be re-simulated exactly from (seed, log)
    this.seed = seed != null ? seed >>> 0 : newSeed(); this.rng = this.seed || 1;
    this.tick = 0; this.cmds = new Map(); this.lastCmd = new Map(); this.log = [];
    this.ents = []; this.bullets = []; this.nades = []; this.fires = []; this.smokes = []; this.drops = []; this.pings = []; this.botPingT = [0, 0]; this.orders = [null, null]; this.orderFx = null;
    this.score = [0, 0]; this.round = 0; this.lossStreak = [0, 0];
    this.deathLog = []; this.history = []; this.danger = null;
    this.atkTeam = 0; this.phase = 'menu'; this.timer = 0; this.time = 0;
    this.bomb = { state: 'none', x: 0, y: 0, t: 0, carrier: null, site: null };
    this.plan = { site: 'A' }; this.intel = null;
    this.teamPlan = [null, null]; this.votes = [new Map(), new Map()]; this.playerSpot = null;
    this.feed = []; this.over = false; this.winner = -1;
    this.radio = []; this.radioQ = []; this.radioT = [0, 0]; this.tileHp = new Map(); this.doors = new Map(); this.heat = { k: [], d: [] };
    this.read = { atk: [], def: [], kills: [], site: null, hold: null }; // what the bots have learned about the human's habits
  }

  // ---------- commands (what a player wants to do this tick) ----------
  // Movement, aim and buttons arrive as one small serialisable command per tick per player. A local player,
  // a remote one over the network and a bot all produce the same shape. One-shot fields (tap, reload, swap,
  // throw, knife) apply once; a player who sends nothing keeps their last held movement and aim.
  submit(e, cmd) {
    if (!e) return;
    // the game always runs on the command as it would arrive over the network (rounded), so a re-run of the
    // log matches exactly; src lets the sender learn that a tap or throw went through
    const packed = packCmd(cmd), c = unpackCmd(packed); c.src = cmd;
    this.cmds.set(e.id, c);
    // only changes need sending: a held command with no one-shot buttons is what the game assumes anyway
    const last = this.sent || (this.sent = new Map()), prev = last.get(e.id);
    const oneShot = (packed[3] & ~(1 | 16)) || packed.length > 4; // anything but fire/action
    if (oneShot || !prev || prev.length !== packed.length || prev.some((v, i) => v !== packed[i])) this.log.push([this.tick, 'c', e.id, packed]);
    last.set(e.id, oneShot ? null : packed);
  }
  cmdFor(e) {
    const c = this.cmds.get(e.id);
    if (c) { this.lastCmd.set(e.id, c); return c; }
    const l = this.lastCmd.get(e.id);
    return l ? { mx: l.mx, my: l.my, aimAng: l.aimAng, fire: l.fire, action: l.action, power: l.power } : { mx: 0, my: 0, aimAng: e.ang };
  }
  // the old single-player entry point still works: setting game.input submits a command for the local player
  set input(c) { this.submit(this.player, c); }
  get input() { return (this.player && (this.cmds.get(this.player.id) || this.lastCmd.get(this.player.id))) || { mx: 0, my: 0, aimAng: this.player ? this.player.ang : 0 }; }

  // ---------- actions (everything else a player does: buying, votes, pings, orders...) ----------
  // One entry point, logged with the tick, so a server can receive them from clients and replay them.
  act(e, kind, ...a) {
    if (!e) return false;
    const prev = getRng(); setRng(this.rng);
    let r = false;
    try {
      switch (kind) {
        case 'buy': r = this.buy(e, a[0]); break;
        case 'undo': r = this.undoBuy(e); break;
        case 'vote': r = this.castVote(e, a[0], a[1]); break;
        case 'gift': r = this.buyFor(e, this.ents[a[0]], a[1]); break;
        case 'drop': r = this.dropMain(e); break;
        case 'ping': r = this.ping(e, a[0], a[1]); break;
        case 'order': r = this.order(e, a[0]); break;
        case 'site': r = this.swapSite(e); break;
      }
    } finally { this.rng = getRng(); setRng(prev); }
    if (r) this.log.push([this.tick, 'a', e.id, kind, ...a]);
    return r;
  }
  // re-run a logged match: same seed and options, then feed the log back tick by tick
  static replayLog(emit, seed, start, log, ticks, dt = 1 / 60) {
    const g = new Game(emit, { seed });
    g.start(...start);
    let i = 0;
    for (let t = 0; t < ticks && !g.over; t++) {
      while (i < log.length && log[i][0] === g.tick) {
        const [, k, id, ...rest] = log[i++]; const e = g.ents[id];
        if (k === 'c') g.submit(e, unpackCmd(rest[0])); else g.act(e, ...rest);
      }
      g.update(dt);
    }
    g.log.length = 0;
    return g;
  }
  // a short fingerprint of the whole match state, to check two simulations agree
  stateHash() {
    let h = 2166136261;
    const mix = v => { h ^= (typeof v === 'number' ? Math.round(v * 100) : String(v).length + String(v).charCodeAt(0)) | 0; h = Math.imul(h, 16777619); };
    for (const e of this.ents) { mix(e.x); mix(e.y); mix(e.hp); mix(e.money); mix(e.kills); mix(e.alive ? 1 : 0); mix(e.slots[0] ? e.slots[0].id : '-'); }
    mix(this.score[0]); mix(this.score[1]); mix(this.round); mix(this.timer); mix(this.bomb.state); mix(this.rng);
    return (h >>> 0).toString(16);
  }

  start(playerAttacks, mapDef, opts = {}) {
    const prev = getRng(); setRng(this.rng);
    try { this.startInner(playerAttacks, mapDef, opts); } finally { this.rng = getRng(); setRng(prev); }
  }
  startInner(playerAttacks, mapDef, opts = {}) {
    this.difficulty = opts.difficulty || 'normal'; this.tutorial = !!opts.tutorial; this.ranked = !!opts.ranked;
    this.teamNames = opts.teamNames || null; this.banter = opts.banter !== false; this.rival = new Map();
    this.mode = opts.mode || 'classic'; this.cfg = { ...MODES[this.mode], ...(opts.cfg || {}) }; this.cup = opts.cup || null;
    loadMap(mapDef || randomMap()); this.map = currentMap;
    if (this.cfg.oneSite) { const keep = random() < .5 ? 'A' : 'B'; for (const k of Object.keys(SITES)) if (k !== keep) delete SITES[k]; } // wingman: one site only
    this.roamPts = roamPoints(solid, tileAt, MW, MH);
    this.atkTeam = playerAttacks ? 0 : 1;
    const names = shuffle(BOT_NAMES.slice());
    let id = 0;
    const TS = this.cfg.teamSize;
    for (let team = 0; team < 2; team++) for (let i = 0; i < TS; i++) {
      const isPlayer = team === 0 && i === 0;
      const prof = !isPlayer && opts.bots ? opts.bots[team * TS + i - 1] : null; // ranked: real ladder players
      const e = {
        id: id++, team, isPlayer, name: isPlayer ? (opts.name || 'You') : prof ? prof.name : names.pop(), r: 20, botSkill: prof ? prof.skill : null, mmr: prof ? prof.mmr : null, persona: prof && prof.style || null,
        x: 0, y: 0, vx: 0, vy: 0, ang: 0, hp: 100, armor: 0, alive: true,
        slots: [null, newSlot('pip')], cur: 1, spray: 0, sprayT: 0,
        fireT: 0, reloadT: 0, swapT: 0, flash: 0, frag: 0, molly: 0, smoke: 0, kit: false, blindT: 0, blindMax: 1,
        money: RULES.startMoney, kills: 0, deaths: 0, actT: 0, acting: null,
        hitT: 0, recoil: 0, walk: 0, ai: isPlayer ? null : {},
        // match stats
        shots: 0, hits: 0, dmg: 0, utilDmg: 0, blinds: 0, clutches: 0, mvps: 0, rk: 0, rdmg: 0,
        plants: 0, defuses: 0, ninjas: 0, fakes: 0, backstabs: 0, crits: 0, wkills: {},
        ...(() => { const l = isPlayer && opts.look ? opts.look : prof && prof.look ? prof.look : randomLook(); return { char: l.char || 'trooper', skin: 'none', suit: 'none', wrap: 'none', fx: l.fx, gunSkins: l.guns || {} }; })(), // hats / suits / wraps are retired (old bot profiles still have them)
      };
      this.ents.push(e);
    }
    this.player = this.ents[0];
    // every bot gets a play style; a team gets a mix of them
    for (const team of [0, 1]) {
      const free = shuffle(PERSONA_IDS.filter(p => !this.ents.some(e => e.team === team && e.persona === p)));
      for (const e of this.ents) if (e.team === team && !e.isPlayer && !e.persona) e.persona = free.pop() || 'entry';
    }
    this.newRound();
  }

  role(e) { return e.team === this.atkTeam ? 'atk' : 'def'; }
  weapon(e) { return WEAPONS[e.slots[e.cur].id]; }
  alive(team) { return this.ents.filter(e => e.alive && e.team === team); }

  resetGear(e, full) {
    e.slots = [null, newSlot('pip')]; e.cur = 1;
    e.armor = 0; e.flash = 0; e.frag = 0; e.molly = 0; e.smoke = 0; e.kit = false;
    if (full) e.money = RULES.startMoney;
  }

  newRound() {
    this.round++;
    this.bullets.length = 0; this.nades.length = 0; this.fires = []; this.smokes = []; this.drops = []; this.pings = []; this.botPingT = [0, 0]; this.orders = [null, null]; this.orderFx = null;
    resetTiles(); this.tileHp = new Map(); this.doors = new Map();
    resetKnow(this); this.defFocus = null; // (clears the guards' calls too) this.retake = false; this.claimed = new Set(); this.read.site = null; this.read.hold = null; this.radioQ = [];
    for (const e of this.ents) { e.saidLow = false; e.needsGun = false; }
    this.clutch = [null, null]; this.planter = null; this.defuser = null;
    for (const e of this.ents) { e.rk = 0; e.rdmg = 0; }
    // danger map per team: tiles near where teammates died in the last two rounds cost more to path through
    this.deathLog = this.deathLog.filter(d => d.round >= this.round - 2);
    this.danger = [0, 1].map(team => {
      const m = new Float32Array(MW * MH);
      for (const d of this.deathLog) {
        if (d.team !== team) continue;
        const w = d.round === this.round - 1 ? 6 : 3, tx = Math.floor(d.x / TILE), ty = Math.floor(d.y / TILE);
        for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) {
          if (x < 0 || y < 0 || x >= MW || y >= MH) continue;
          m[y * MW + x] += w * Math.max(0, 1 - Math.hypot(x - tx, y - ty) / 3);
        }
      }
      return m;
    });
    for (const e of this.ents) e.buyLog = [];
    for (const role of ['atk', 'def']) {
      const spots = shuffle(SPAWNS[role].slice());
      for (const e of this.ents) {
        if (this.role(e) !== role) continue;
        if (!e.alive) this.resetGear(e, false);
        const s = spots.pop();
        e.x = (s.x + .5) * TILE; e.y = (s.y + .5) * TILE; e.vx = e.vy = 0;
        e.ang = role === 'atk' ? 0 : Math.PI;
        e.hp = 100; e.alive = true; e.blindT = 0; e.actT = 0; e.acting = null; e.reloadT = 0; e.fireT = 0;
        for (const sl of e.slots) if (sl) { sl.mag = WEAPONS[sl.id].mag; sl.res = WEAPONS[sl.id].res; } // full ammo every round
        e.spray = 0;
        if (e.slots[0]) e.cur = 0;
      }
    }
    const atk = this.ents.filter(e => this.role(e) === 'atk');
    const carrier = pick(atk);
    this.bomb = { state: 'carried', x: 0, y: 0, t: 0, carrier, site: null };
    this.plan = { site: SITES.A ? 'A' : 'B', tac: null };
    this.teamPlan = [null, null]; this.votes = [new Map(), new Map()]; this.playerSpot = null; this.playerGroup = null; this.playerMid = false;
    for (const e of this.ents) if (!e.isPlayer || e.selfDrive) resetBot(this, e);
    this.phase = 'vote'; this.timer = RULES.voteTime;
    this.modeRound();
    this.emit('round', { n: this.round });
    if (this.tutorial) {
      // training: just you and the charge on an empty map, no clock, no vote or buy phase
      for (const e of this.ents) if (!e.isPlayer) e.alive = false;
      this.bomb = { state: 'carried', x: 0, y: 0, t: 0, carrier: this.player, site: null };
      this.plan = { site: 'A', tac: 'pushA' }; this.teamPlan = [{ eco: 'full', tac: 'pushA' }, { eco: 'full', tac: 'split' }];
      this.phase = 'live'; this.timer = 9999;
    }
  }

  // ---------- team votes ----------
  // Every human on a team votes on economy and tactic. Bots don't vote: a team with
  // no humans picks its own plan. Written per voter so more humans can join later.
  castVote(e, kind, id) {
    if (this.phase !== 'vote' || (kind !== 'eco' && kind !== 'tac' && kind !== 'mid')) return false; // mid: 'on' / 'off'
    const v = this.votes[e.team].get(e.id) || {}; v[kind] = id; this.votes[e.team].set(e.id, v);
    const voters = this.ents.filter(o => o.isPlayer);
    if (voters.every(o => { const x = this.votes[o.team].get(o.id); return x && x.eco && x.tac; })) this.timer = Math.min(this.timer, .7);
    this.emit('vote', { e, kind, id });
    return true;
  }
  voteCounts(team, kind) {
    const c = {};
    for (const v of this.votes[team].values()) if (v[kind]) c[v[kind]] = (c[v[kind]] || 0) + 1;
    return c;
  }
  resolveVotes() {
    this.phase = 'buy'; this.timer = RULES.buyTime; // buying needs the buy phase open
    // what each team thinks the other is doing: enemyEcoGuess[t] is team t's read of its opponent (see strategy.js enemyEco)
    this.enemyEcoGuess = [enemyEco(this, 0), enemyEco(this, 1)];
    for (const team of [0, 1]) {
      const role = this.role({ team }), humans = this.ents.some(o => o.isPlayer && o.team === team);
      // a bot team remembers how its last round went on this side
      const last = this.history.length && this.history[this.history.length - 1].atkTeam === this.atkTeam ? this.history[this.history.length - 1] : null;
      const rec = recommendEco(this, team), auto = autoTactic(role, last);
      const eco = humans ? tally(this.voteCounts(team, 'eco'), rec) : rec;
      let tac = humans ? tally(this.voteCounts(team, 'tac'), auto) : this.readHuman(team, auto);
      if (this.cfg.oneSite) { const only = Object.keys(SITES)[0]; tac = role === 'atk' ? 'push' + only : 'all' + only; }
      // the MID PLAYER toggle: a human team votes it (off unless voted on); a bot team sometimes turns it on
      const mid = midApplies(role, tac) && (humans ? tally(this.voteCounts(team, 'mid'), 'off') === 'on' : autoMid(role, tac));
      this.teamPlan[team] = { eco, tac, mid };
      const bots = this.ents.filter(e => e.team === team && !e.isPlayer);
      for (const e of bots) this.botBuy(e, eco, 'gun');
      this.botGifts(team, eco); // (after the guns, before the vests and grenades eat the givers' money)
      for (const e of bots) this.botBuy(e, eco, 'rest');
      this.teamDrops(team, eco);
      this.teamGear(team, eco);
      if (humans) this.explainBuy(team, eco);
      role === 'atk' ? this.applyAttack(team, tac, mid) : this.applyDefense(team, tac, mid);
      if (role === 'def' && eco !== 'eco') this.teamKits(team); // (not on a save round)
    }
    this.emit('plan', { plans: this.teamPlan });
  }
  applyAttack(team, tac, mid = false) {
    const P = this.plan = { tac, site: SITES.B && (random() < .5 || !SITES.A) ? 'B' : 'A', fake: null, fakeOn: false, fakeArrive: 0 };
    if (tac === 'pushA' || tac === 'pushB') P.site = tac.slice(-1);
    // RUSH A / B: the GO GO GO hit from the start, everyone straight onto the site, no waiting, lurking or faking
    if ((tac === 'rushA' || tac === 'rushB') && SITES[tac.slice(-1)]) { P.site = tac.slice(-1); P.go = true; P.rush = true; P.goWhy = 'rush'; }
    // MID → A / B: the whole team takes mid first, then hits the site from there (see ai.js pickGoal)
    if ((tac === 'midA' || tac === 'midB') && SITES[tac.slice(-1)]) { P.site = tac.slice(-1); P.viaMid = true; }
    // MID PLAYER: whoever is nearest mid takes it (humans included; never the charge carrier)
    if (mid) {
      const es = this.ents.filter(e => e.team === team && e.alive), spot = midControlSpot('atk');
      if (spot && es.length > 1) {
        const d = e => findPath(Math.floor(e.x / TILE), Math.floor(e.y / TILE), Math.floor(spot.x / TILE), Math.floor(spot.y / TILE)).length;
        const pick = this.assignJobs(es, ['mid', ...es.slice(1).map(() => 'team')], (e, j) => j !== 'mid' ? 0
          : d(e) + (e === this.bomb.carrier ? 1e4 : 0) - (e.persona === 'lurker' ? .02 : e.persona === 'entry' ? .01 : 0));
        for (const [e, j] of pick) if (j === 'mid') { if (e.isPlayer) this.playerMid = true; else e.ai.midRole = true; }
      }
    }
    if (tac === 'fake') { P.fake = P.site === 'A' ? 'B' : 'A'; P.fakeOn = true; }
    if (tac === 'split') {
      // half the team to each site (the charge site gets the odd one): whoever is nearer to a site goes to it,
      // humans included, and the charge carrier always goes with the charge
      const other = P.site === 'A' ? 'B' : 'A', es = this.ents.filter(e => e.team === team && e.alive);
      const jobs = es.map((_, i) => i % 2 ? other : P.site);
      const carrier = this.bomb.carrier;
      const pick = this.assignJobs(es, jobs, (e, site) => this.siteDist(e, site) + (e === carrier && site !== P.site ? 1e4 : 0));
      for (const [e, site] of pick) if (e.ai && !e.isPlayer) e.ai.group = site;
      const me = es.find(e => e.isPlayer); this.playerGroup = me ? pick.get(me) : null;
    }
  }
  // Walking distance in tiles from where a player stands now to a site (a straight-line guess if there's no path)
  siteDist(e, siteId) {
    const s = SITES[siteId]; if (!s) return 1e3;
    const path = findPath(Math.floor(e.x / TILE), Math.floor(e.y / TILE), Math.floor(s.cx / TILE), Math.floor(s.cy / TILE));
    return path.length || Math.hypot(s.cx - e.x, s.cy - e.y) / TILE * 1.45;
  }
  // Hand out jobs (one each) to players so the total cost is as low as possible. cost(e, job) is mostly walking
  // distance, so whoever is nearest a site gets sent there. Teams are at most 4, so every assignment is tried.
  assignJobs(players, jobs, cost) {
    const n = players.length, used = new Array(jobs.length).fill(false), cur = [];
    const c = players.map(e => jobs.map(j => cost(e, j)));
    let best = null, bc = Infinity;
    const go = (i, sum) => {
      if (sum >= bc) return;
      if (i === n) { bc = sum; best = cur.slice(); return; }
      for (let k = 0; k < jobs.length; k++) {
        if (used[k]) continue;
        used[k] = true; cur[i] = k; go(i + 1, sum + c[i][k]); used[k] = false;
      }
    };
    go(0, 0);
    const out = new Map();
    if (best) players.forEach((e, i) => out.set(e, jobs[best[i]]));
    return out;
  }
  // Guards' spots for the chosen setup (DEF_SLOTS): the players nearest each site get that site's spots, humans
  // included (a 2-2 split sends the two nearest A to A and the other two to B; a 3-1 stack sends whoever is
  // relatively nearest the lone site there). The mid and roaming spots go to whoever's left. The anchor overrides
  // distance: it always gets a holding spot on a site (never a rotating, mid or roaming one); distance still picks
  // which site. Otherwise play styles only break near-ties: snipers and humans would rather hold than rotate.
  applyDefense(team, tac, mid = false) {
    const slots = DEF_SLOTS[tac].slice(), es = this.ents.filter(e => e.team === team && e.alive);
    // MID PLAYER: one spot becomes the mid spot (a rotating one if there is one, else the last)
    if (mid && !slots.includes('M')) { const i = slots.findIndex(s => s.endsWith('*')); slots[i >= 0 ? i : slots.length - 1] = 'M'; }
    const fixed = s => !s.endsWith('*') && s !== 'M' && s !== 'F';
    const dist = new Map(es.map(e => [e, { A: this.siteDist(e, 'A'), B: this.siteDist(e, 'B') }]));
    const cost = (e, s) => {
      const walk = s[0] === 'A' || s[0] === 'B' ? dist.get(e)[s[0]] : 0;
      if (e.persona === 'anchor' && !e.isPlayer && !e.ai.noAnchorLock && !fixed(s) && slots.some(fixed)) return 1e4 + walk; // anchors anchor (noAnchorLock: A/B switch)
      const holder = e.isPlayer || e.persona === 'sniper';
      return walk + (holder && !fixed(s) ? .02 : 0) + (e.persona === 'lurker' && fixed(s) ? .01 : 0);
    };
    const pick = this.assignJobs(es, slots, cost);
    for (const [e, s] of pick) {
      e.defSpot = s;
      if (e.isPlayer) { if (e === this.player || this.playerSpot == null) this.playerSpot = s; continue; }
      const ai = e.ai;
      ai.site = s[0] === 'A' || s[0] === 'B' ? s[0] : null;
      ai.rot = s.endsWith('*'); ai.float = s === 'F'; ai.mid = s === 'M';
      ai.rushMid = tac === 'rushMid'; // RUSH MID: everyone pushes mid early first (see ai.js pickGoal)
    }
  }

  // round start: the charge carrier, lurkers and anchors say what they're up to
  roundStartTalk() {
    const b = this.bomb, P = this.plan;
    if (b.carrier && b.carrier.ai) this.say(b.carrier, 'carrier', {}, { delay: .6 });
    if (this.round === 1 && this.banter) for (const t of [0, 1]) { const m = this.mate({ team: t }); if (m) this.say(m, 'glhf', { all: true }, { delay: .8 + t * 1.6, force: true }); }
    if (this.ot && this.otRounds === 1 && this.banter) { const m = this.mate({ team: random() < .5 ? 0 : 1 }); if (m) this.say(m, 'overtime', { all: true }, { delay: 1, force: true }); }
    for (const e of this.ents) {
      if (!e.ai || !e.alive) continue;
      if (e.persona === 'lurker' && this.role(e) === 'atk' && !e.ai.group) this.say(e, 'lurk', { site: P.site === 'A' ? 'B' : 'A' }, { delay: 2.2 });
      if (e.persona === 'anchor' && this.role(e) === 'def' && e.ai.site) this.say(e, 'anchorHold', { site: e.ai.site }, { delay: 3.5 });
    }
  }
  // where the human goes: the first site they reach as a raider, the site they sit on as a guard
  watchHuman() {
    const p = this.player; if (!p || !p.alive || this.tutorial) return;
    let site = null; for (const s of Object.values(SITES)) if (Math.hypot(p.x - s.cx, p.y - s.cy) < 650) site = s.id;
    if (!site) return;
    if (this.role(p) === 'atk') { if (!this.read.site) this.read.site = site; }
    else if (this.cfg.roundTime - this.timer > 12 && this.cfg.roundTime - this.timer < 45) this.read.hold = site;
  }
  // a bot team that has seen the human do the same thing twice in the last three rounds plays against it
  readHuman(team, tac) {
    const human = this.ents.find(o => o.isPlayer && o.team !== team);
    if (!human) return tac;
    const role = this.role({ team }), list = (role === 'def' ? this.read.atk : this.read.def).slice(-3);
    const c = {}; for (const s of list) c[s] = (c[s] || 0) + 1;
    const site = Object.keys(c).find(s => c[s] >= 2);
    if (!site || random() > .75) return tac;
    this.readBy = { team, site };
    const mate = this.mate(human);
    if (role === 'def') { if (mate) this.say(mate, 'read', { site }, { delay: 1.2, force: true }); return 'stack' + site; }
    return 'push' + (site === 'A' ? 'B' : 'A');
  }
  // guards make sure at least half the team can defuse fast: rotators, mid and floaters first, then the richest
  teamKits(team) {
    const guards = this.ents.filter(o => o.team === team && o.alive), want = Math.ceil(guards.length / 2);
    let have = guards.filter(o => o.kit).length;
    const moving = o => o.ai && (o.ai.rot || o.ai.float || o.ai.mid) ? 1 : 0;
    for (const b of guards.filter(o => o.ai && !o.isPlayer && !o.kit).sort((p, q) => moving(q) - moving(p) || q.money - p.money)) {
      if (have >= want) break;
      if (b.money >= ITEMS.kit.price + 200 && this.buy(b, 'kit')) have++; // (keep a little back)
    }
  }
  // how many teammates (not counting e) already have a main gun / grenade of this kind
  // shotguns are a niche pick: each team rolls how many it allows this round (none, one, rarely two)
  shotgunOk(e) {
    const k = this.round + ':' + e.team; this.sgCap = this.sgCap || {};
    if (!(k in this.sgCap)) { const r = random(); this.sgCap[k] = r < .35 ? 0 : r < .85 ? 1 : 2; }
    return this.teamOwns(e, 'thumper') < this.sgCap[k];
  }
  teamOwns(e, id) { return this.ents.filter(o => o !== e && o.team === e.team && (o.slots[0] && o.slots[0].id === id || o[id] > 0)).length; }
  // bot-to-bot drops: on a full or force call the richest bot buys a gun for a teammate bot that still has no main
  // gun (Lancer, else Triad, else Buzzer), as long as it keeps $650 for itself. One gift per receiver.
  botGifts(team, eco) {
    if (eco !== 'full' && eco !== 'force') return;
    const bots = this.ents.filter(o => o.team === team && o.ai && !o.isPlayer && o.alive);
    for (const r of bots.filter(o => !o.slots[0]).sort((a, b) => a.money - b.money)) {
      const giver = bots.filter(b => b !== r && b.money >= WEAPONS.buzzer.price + 650).sort((a, b) => b.money - a.money)[0];
      if (!giver) break;
      for (const id of ['lancer', 'triad', 'buzzer']) {
        if (giver.money - WEAPONS[id].price < 650 || !this.buyFor(giver, r, id, true)) continue;
        this.say(giver, 'gave', { gun: WEAPONS[id].name }, { force: true, delay: .4 });
        this.say(r, 'thanks', {}, { force: true, delay: 1 });
        break;
      }
    }
  }
  // team-level gear pass after the individual buys: every bot on a full buy has a flash if it can pay, the support
  // has a smoke (the shop caps smokes at 1 per player), no team ends up with more than 2 molotovs
  teamGear(team, eco) {
    if (eco !== 'full') return;
    const bots = this.ents.filter(o => o.team === team && o.ai && !o.isPlayer && o.alive);
    for (const b of bots) if (b.money >= ITEMS.flash.price && b.flash < 1) this.buy(b, 'flash');
    for (const b of bots) if (b.persona === 'support' && b.smoke < 1) this.buy(b, 'smoke');
  }
  // one bot on a team with a human says why the team is buying what it is buying
  explainBuy(team, eco) {
    if (this.round === 1 || this.round === this.cfg.swapAfter + 1) return; // pistol rounds explain themselves
    const m = this.mate({ team });
    if (!m) return;
    const foe = this.enemyEcoGuess[team];
    const anti = foe === 'eco' && (eco === 'partial' || (eco === 'full' && random() < .4));
    this.say(m, anti ? 'ecoAntiEco' : { eco: 'ecoWhyEco', force: 'ecoWhyForce', full: 'ecoWhyFull', partial: 'ecoWhyPartial' }[eco], {}, { delay: .3, force: true });
  }
  // teammates sort out guns for each other
  teamDrops(team, eco) {
    if (eco === 'eco') return;
    const human = this.ents.find(o => o.isPlayer && o.team === team);
    const bots = this.ents.filter(o => o.team === team && o.ai && o.alive);
    if (human && human.alive && !human.slots[0] && human.money < 2000) {
      // a rich bot buys the human a rifle
      const rich = bots.filter(b => b.slots[0] && b.money >= 2700).sort((a, b) => b.money - a.money)[0];
      if (rich) for (const id of ['lancer', 'triad', 'buzzer']) if (rich.money >= WEAPONS[id].price && this.buyFor(rich, human, id, true)) { this.say(rich, 'gave', { gun: WEAPONS[id].name }, { force: true, delay: .4 }); break; }
    }
    // broke bots ask the human for a drop
    if (human) for (const b of bots) if (!b.slots[0] && human.money >= 3200) { b.needsGun = true; this.say(b, 'needGun', { m: b.money }, { force: true, delay: 1 + random() }); }
  }
  // buy a gun for a teammate (they get it straight away); undoable by the buyer during the buy phase
  buyFor(buyer, mate, id, free = false) {
    const w = WEAPONS[id];
    if (!w || w.sidearm || mate.team !== buyer.team || mate === buyer || buyer.money < w.price || (mate.slots[0] && mate.slots[0].id === id)) return false;
    if (!free && this.phase !== 'buy') return false;
    (buyer.buyLog || (buyer.buyLog = [])).push({ id, money: buyer.money, gift: { mate, prev: mate.slots[0] && { ...mate.slots[0] }, cur: mate.cur }, slot0: buyer.slots[0] && { ...buyer.slots[0] }, slot1: { ...buyer.slots[1] }, cur: buyer.cur, armor: buyer.armor, kit: buyer.kit, flash: buyer.flash, frag: buyer.frag, molly: buyer.molly, smoke: buyer.smoke });
    buyer.money -= w.price;
    mate.slots[0] = newSlot(id); mate.cur = 0; mate.needsGun = false;
    if (buyer.isPlayer && mate.ai) this.say(mate, 'thanks', {}, { force: true, delay: .3 });
    this.emit('gift', { from: buyer, to: mate, id });
    return true;
  }
  // drop your main gun in front of you for a teammate
  dropMain(e) {
    if (!e.alive || !e.slots[0] || this.phase === 'vote' || this.phase === 'buy') return false;
    const s = e.slots[0]; e.slots[0] = null; e.cur = 1; e.reloadT = 0;
    this.drops.push({ ...s, x: e.x + Math.cos(e.ang) * 60, y: e.y + Math.sin(e.ang) * 60, ang: e.ang, by: e, t: this.time });
    this.emit('dropgun', { e, id: s.id });
    return true;
  }

  // ---------- economy ----------
  canBuy(e, id) {
    if (this.phase !== 'buy' || !e.alive || !this.cfg.buy) return false;
    const w = WEAPONS[id], it = ITEMS[id], price = (w || it).price;
    if (e.money < price) return false;
    if (w) return w.sidearm ? e.slots[1].id !== id : !(e.slots[0] && e.slots[0].id === id) && id !== 'pip';
    if (id === 'vest') return e.armor < 50;
    if (id === 'kit') return !e.kit && this.role(e) === 'def';
    return e[id] < it.max;
  }
  buy(e, id) {
    if (!this.canBuy(e, id)) return false;
    const w = WEAPONS[id];
    // remember everything this purchase changes so it can be undone during the buy phase
    (e.buyLog || (e.buyLog = [])).push({ id, money: e.money, slot0: e.slots[0] && { ...e.slots[0] }, slot1: { ...e.slots[1] }, cur: e.cur, armor: e.armor, kit: e.kit, flash: e.flash, frag: e.frag, molly: e.molly, smoke: e.smoke });
    e.money -= (w || ITEMS[id]).price;
    if (w && w.sidearm) { e.slots[1] = newSlot(id); e.cur = 1; e.reloadT = 0; }
    else if (w) { e.slots[0] = newSlot(id); e.cur = 0; e.reloadT = 0; }
    else if (id === 'vest') e.armor = 50;
    else if (id === 'kit') e.kit = true;
    else e[id]++;
    if (e.isPlayer) this.emit('buy', { id });
    return true;
  }
  // part: undefined = the whole buy; 'gun' = just the main gun (so bots can gift each other before spending on the
  // rest); 'rest' = everything after the gun. resolveVotes runs 'gun', botGifts, then 'rest'.
  botBuy(e, eco = 'full', part) {
    const gunPart = part !== 'rest', restPart = part !== 'gun';
    const foe = this.enemyEcoGuess ? this.enemyEcoGuess[e.team] : 'full';
    if (eco === 'eco') {
      if (part === 'rest') return;
      // stacked eco: against a full buy we still save for next round's full buy (3700), but spend any $500+ above that on a Whisper
      if (foe === 'full' && this.round !== 1 && this.round !== this.cfg.swapAfter + 1 && e.money - 3700 >= WEAPONS.whisper.price) this.buy(e, 'whisper');
      return;
    }
    if (this.round === 1 || this.round === this.cfg.swapAfter + 1) {
      if (part === 'rest') return;
      // pistol round ($800): each play style spends it its own way
      const atk = this.role(e) === 'atk';
      const kit = e.persona === 'anchor' || e.persona === 'sniper' ? ['vest'] : e.persona === 'lurker' ? ['whisper', 'flash']
        : e.persona === 'support' ? ['flash', 'smoke', 'flash'] : atk ? ['vest'] : ['kit', 'flash'];
      for (const id of kit) this.buy(e, id);
      return;
    }
    if (eco === 'force') {
      // everything on the table, but armour first: the best gun that still leaves money for a vest (a rifle if it fits,
      // else an SMG, else a Whisper), then armour, then utility with what's left. Shotguns stay rare (shotgunOk).
      if (gunPart && !e.slots[0]) {
        const m = e.money - ITEMS.vest.price;
        const w = m >= WEAPONS.lancer.price && random() < .6 ? 'lancer' : m >= WEAPONS.triad.price ? 'triad'
          : m >= WEAPONS.buzzer.price ? (this.shotgunOk(e) && random() < .3 ? 'thumper' : 'buzzer') : null;
        if (w) this.buy(e, w);
      }
      if (!restPart) return;
      if (!e.slots[0] && e.money >= WEAPONS.whisper.price + ITEMS.vest.price) this.buy(e, 'whisper');
      this.buy(e, 'vest');
      for (const it of ['flash', 'smoke', 'frag', 'flash']) this.buy(e, it);
      return;
    }
    if (gunPart && !e.slots[0]) {
      const m = e.money;
      const r = random(), r2 = random();
      const smg = this.shotgunOk(e) && random() < .25 ? ['thumper'] : ['buzzer'];
      // at most one Longshot per team; against a team on an eco, non-snipers go for cheap kill-reward guns half the time
      const ls = !this.teamOwns(e, 'longshot'), cheap = foe === 'eco' && e.persona !== 'sniper' && r2 < .5 && m >= 1500;
      const opts = cheap ? smg : eco === 'partial' ? (m >= 2150 ? smg : [])
        : e.persona === 'sniper' && ls && m >= 4700 && r < .8 ? ['longshot'] : e.persona === 'entry' && m >= 3350 ? ['lancer', 'triad', 'lancer']
        : ls && m >= 4850 && r < .2 ? ['longshot'] : m >= 4350 && r < .3 ? ['hammer'] : m >= 3350 ? ['lancer', 'lancer', 'triad'] : m >= 2950 ? ['triad'] : m >= 1500 ? smg : [];
      if (opts.length) this.buy(e, pick(opts));
    }
    if (!restPart) return;
    this.buy(e, 'vest');
    if (eco === 'partial') { if (random() < .4) this.buy(e, 'flash'); return; }
    const molly = () => { if (this.teamOwns(e, 'molly') < 2) this.buy(e, 'molly'); }; // team cap: 2 molotovs
    if (e.persona === 'support') { for (const it of ['flash', 'smoke', 'flash']) this.buy(e, it); molly(); }
    if (e.persona === 'anchor') { this.buy(e, 'kit'); molly(); }
    if (random() < .6) this.buy(e, 'flash');
    if (random() < .4) this.buy(e, 'frag');
    if (random() < .35) molly();
    if (random() < .45) this.buy(e, 'smoke');
    if (random() < .5) this.buy(e, 'kit');
  }
  canUndo(e) { return this.phase === 'buy' && e.alive && !!(e.buyLog && e.buyLog.length); }
  undoBuy(e) {
    if (!this.canUndo(e)) return null;
    const s = e.buyLog.pop();
    if (s.gift) { s.gift.mate.slots[0] = s.gift.prev; s.gift.mate.cur = s.gift.prev ? s.gift.cur : 1; }
    e.money = s.money; e.slots[0] = s.slot0; e.slots[1] = s.slot1; e.cur = s.slot0 ? s.cur : 1;
    e.armor = s.armor; e.kit = s.kit; e.flash = s.flash; e.frag = s.frag; e.molly = s.molly; e.smoke = s.smoke; e.reloadT = 0;
    if (e.isPlayer) this.emit('undo', { id: s.id });
    return s.id;
  }
  pay(e, n) { e.money = Math.min(RULES.maxMoney, e.money + n); }

  // ---------- main update ----------
  update(dt) {
    const prev = getRng(); setRng(this.rng);
    for (const e of this.ents) { e.px = e.x; e.py = e.y; }
    try { this.updateInner(dt); } finally { this.rng = getRng(); setRng(prev); this.cmds.clear(); this.tick++; }
  }
  updateInner(dt) {
    this.time += dt;
    if (this.phase === 'menu' || this.over) return;
    this.timer -= dt;
    for (const f of this.feed) f.t -= dt;
    this.stepRadio(dt);
    while (this.feed.length && this.feed[0].t <= 0) this.feed.shift();

    if (this.phase === 'vote' || this.phase === 'buy') {
      for (const e of this.ents) if (e.isPlayer && e.alive) e.ang = this.cmdFor(e).aimAng;
      if (this.phase === 'vote') { if (this.timer <= 0) this.resolveVotes(); return; }
      if (this.timer <= 0) { this.phase = 'live'; this.timer = this.cfg.bomb === 'planted' ? RULES.chargeTime : this.cfg.roundTime; this.roundStartTalk(); this.emit('go', { carrier: this.bomb.carrier, site: this.plan.site }); }
      return;
    }

    if (this.cfg.respawn) for (const e of this.ents) if (!e.alive && e.respawnAt != null && this.time >= e.respawnAt) this.respawn(e);
    stepKnow(this, onArrive); // radio messages land, the guards' calls update
    for (const e of this.ents) {
      if (!e.alive) continue;
      const c = e.ai && !e.isPlayer ? botThink(this, e, dt) : e.dummy ? { mx: 0, my: 0, aimAng: e.ang } : e.selfDrive ? ((e.ai && e.ai.ctrl) || resetBot(this, e), botThink(this, e, dt)) : this.cmdFor(e);
      this.stepEnt(e, c, dt);
    }
    this.separate();
    this.stepBullets(dt);
    this.stepNades(dt);
    this.stepFires(dt);
    this.stepSmokes(dt);
    if (this.doors.size) this.stepDoors();
    for (let i = this.pings.length - 1; i >= 0; i--) if ((this.pings[i].t -= dt) <= 0) this.pings.splice(i, 1);
    this.stepBomb(dt);
    if (this.phase === 'live') this.watchHuman();

    if (this.phase === 'live' && !this.tutorial) this.checkWin();
    else if (this.phase === 'end' && this.timer <= 0) this.afterRound();
  }

  stepEnt(e, c, dt) {
    e.fireT -= dt; e.swapT -= dt; e.hitT -= dt; e.recoil = Math.max(0, e.recoil - dt * 7);
    e.sprayT += dt; if (e.sprayT > RULES.sprayDelay) e.spray = Math.max(0, e.spray - RULES.sprayRecover * dt);
    if (e.blindT > 0) e.blindT -= dt;
    e.ang = c.aimAng;
    const w = this.weapon(e), slot = e.slots[e.cur];

    // guns on the floor: walk over one with no main gun to grab it; bots swap up to anything pricier;
    // you swap with the action button (E)
    e.lootPrompt = null;
    if (this.drops.length && this.phase !== 'vote' && this.phase !== 'buy') {
      let near = null, nd = 46;
      for (const d of this.drops) { if (d.by === e && this.time - d.t < 2) continue; const dd = Math.hypot(d.x - e.x, d.y - e.y); if (dd < nd) { nd = dd; near = d; } }
      if (near && isSidearm(near.id)) {
        // a pistol goes in the pistol slot: grabbed automatically when yours is out of ammo, swapped with E otherwise
        // (bots take it when it's a better pistol or has a lot more ammo than theirs)
        const mine = e.slots[1], left = mine ? mine.mag + mine.res : 0, got = near.mag + near.res;
        if (!left) this.takeSidearm(e, near);
        else if (!e.isPlayer) { if (WEAPONS[near.id].price > WEAPONS[mine.id].price || got > left * 2) this.takeSidearm(e, near); }
        else {
          e.lootPrompt = near;
          if (c.action && !e.prevAction && !this.canPlant(e) && !this.canDefuse(e)) this.takeSidearm(e, near);
        }
      } else if (near) {
        const cur = e.slots[0];
        if (!cur) this.takeGun(e, near);
        else if (!e.isPlayer) { if (WEAPONS[near.id].price > WEAPONS[cur.id].price) this.takeGun(e, near); }
        else {
          e.lootPrompt = near;
          if (c.action && !e.prevAction && !this.canPlant(e) && !this.canDefuse(e)) this.takeGun(e, near);
        }
      }
    }
    e.prevAction = !!c.action;

    // plant / defuse
    let acting = null;
    if (c.action && this.phase === 'live') {
      if (this.canPlant(e)) acting = 'plant'; else if (this.canDefuse(e)) acting = 'defuse';
    }
    if (acting) {
      if (e.acting !== acting) {
        e.acting = acting; e.actT = 0; this.emit('actstart', { e, acting });
        // a defuse makes noise: nearby raider bots that aren't busy fighting come to check the charge
        if (acting === 'defuse') for (const o of this.ents) {
          if (!o.alive || !o.ai || o.team === e.team || o.ai.target) continue;
          if (Math.hypot(o.x - this.bomb.x, o.y - this.bomb.y) > RULES.defuseHearing) continue;
          if (!o.ai.saidDefuse) { o.ai.saidDefuse = true; this.say(o, 'defusing'); }
          o.ai.heardDefuse = this.time; o.ai.alert = Math.atan2(this.bomb.y - o.y, this.bomb.x - o.x); o.ai.alertT = 0;
          o.ai.lastSeen = { x: this.bomb.x, y: this.bomb.y }; o.ai.lastSeenT = 2.5;
        }
      }
      e.actT += dt;
      const need = acting === 'plant' ? RULES.plantTime : RULES.defuseTime / (e.kit ? 2 : 1);
      e.actNeed = need;
      if (e.actT >= need) { acting === 'plant' ? this.plant(e) : this.defuse(e); e.acting = null; e.actT = 0; }
    } else {
      if (e.acting === 'defuse' && e.actT > .15 && e.actT < (e.actNeed || RULES.defuseTime)) e.fakes++; // let go early: a fake
      e.acting = null; e.actT = 0;
    }

    // movement
    let mx = c.mx, my = c.my; const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    if (acting) mx = my = 0;
    const sp = RULES.speed * w.move * (inVent(e) ? .5 : 1) * (e.blindT > 0 ? .8 : 1) * (w.fireMove && e.sprayT < .25 ? w.fireMove : 1); // machine guns slow you while firing
    const k = Math.min(1, dt * 14);
    e.vx += (mx * sp - e.vx) * k; e.vy += (my * sp - e.vy) * k;
    e.x += e.vx * dt; e.y += e.vy * dt;
    this.collide(e);
    const spd = Math.hypot(e.vx, e.vy);
    e.walk += spd * dt * .045;
    // footsteps: only when running; creeping is silent
    if (spd > RULES.quietSpeed) {
      e.stride = (e.stride || 0) + spd * dt;
      if (e.stride > RULES.stride) { e.stride -= RULES.stride; e.foot = !e.foot; this.emit('step', { e, foot: e.foot }); this.hearStep(e); }
    } else e.stride = RULES.stride * .6; // the first step after sneaking comes quickly

    if (acting) return;

    // reload / swap
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { topUp(slot); this.emit('reloaded', { e }); } }
    if (c.reload && e.reloadT <= 0 && slot.mag < w.mag) this.startReload(e);
    if (c.swap && e.swapT <= 0 && e.slots[0]) { e.cur = 1 - e.cur; e.reloadT = 0; e.swapT = .3; e.fireT = Math.max(e.fireT, .25); this.emit('swap', { e }); }
    if (c.throw && e[c.throw] > 0 && e.swapT <= 0) {
      e[c.throw]--; e.swapT = .5; c.throwDone = true; if (c.src) c.src.throwDone = true;
      const a = c.throwAng ?? e.ang; e.ang = a;
      this.throwNade(e, c.throw, c.power || 1, a);
    }
    // the rest of a burst
    if (e.burstQ > 0 && (e.burstT -= dt) <= 0) {
      const sl = e.slots[e.cur], bw = WEAPONS[sl.id];
      if (bw.burst && sl.mag > 0 && e.reloadT <= 0 && e.swapT <= 0) { this.shoot(e); e.burstQ--; e.burstT = bw.burstGap; } else e.burstQ = 0;
    }
    e.knifeT = (e.knifeT || 0) - dt;
    if (c.knife) this.stab(e);
    if (c.fire) this.fire(e);
    else if (c.tap && this.fire(e)) { c.tapDone = true; if (c.src) c.src.tapDone = true; } // a tap is exactly one shot
  }

  // a training target: a revived enemy that stands still and never shoots
  spawnDummy(x, y, ang = 0) {
    const e = this.ents.find(o => o.team !== this.player.team && !o.alive);
    if (!e) return null;
    Object.assign(e, { alive: true, dummy: true, hp: 60, armor: 0, x, y, ang, vx: 0, vy: 0, name: 'Target', blindT: 0, acting: null });
    e.slots = [null, newSlot('pip')]; e.cur = 1;
    return e;
  }

  dropGun(slot, x, y) {
    this.drops.push({ ...slot, x: x + rand(-10, 10), y: y + rand(-10, 10), ang: rand(0, Math.PI * 2) });
  }
  takeGun(e, d) {
    this.drops.splice(this.drops.indexOf(d), 1);
    if (e.slots[0]) this.dropGun(e.slots[0], e.x, e.y);
    e.slots[0] = { id: d.id, mag: d.mag, res: d.res }; e.cur = 0; e.reloadT = 0; e.swapT = .35; e.spray = 0; e.lootPrompt = null;
    this.emit('pickup_gun', { e, id: d.id });
  }

  takeSidearm(e, d) {
    this.drops.splice(this.drops.indexOf(d), 1);
    const old = e.slots[1]; if (old && old.mag + old.res > 0) this.dropGun(old, e.x, e.y);   // an empty one is just left behind
    e.slots[1] = { id: d.id, mag: d.mag, res: d.res }; if (!e.slots[0] || e.cur === 1) { e.cur = 1; e.swapT = .35; }
    e.reloadT = 0; e.spray = 0; e.lootPrompt = null;
    this.emit('pickup_gun', { e, id: d.id });
  }

  startReload(e) {
    const w = this.weapon(e), slot = e.slots[e.cur];
    if (slot.res <= 0 || slot.mag >= w.mag) return false;
    e.reloadT = w.reload; this.emit('reload', { e }); return true;
  }

  fire(e) {
    if (e.fireT > 0 || e.reloadT > 0 || e.swapT > 0 || e.burstQ > 0) return false;
    const slot = e.slots[e.cur], w = WEAPONS[slot.id];
    if (slot.mag <= 0) {
      if (this.startReload(e)) return true;
      // completely empty: click, then switch to the other gun if it has anything left
      e.fireT = .35; this.emit('dry', { e });
      const other = e.slots[1 - e.cur];
      if (other && (other.mag > 0 || other.res > 0)) { e.cur = 1 - e.cur; e.swapT = .3; this.emit('swap', { e }); }
      return true;
    }
    this.shoot(e);
    e.fireT = w.rate;
    if (w.burst && slot.mag > 0) { e.burstQ = w.burst - 1; e.burstT = w.burstGap; } // the rest of the burst follows on its own
    return true;
  }
  // one round out of the barrel
  shoot(e) {
    const slot = e.slots[e.cur], w = WEAPONS[slot.id];
    slot.mag--; e.recoil = 1; e.shots += w.pellets;
    const spread = w.spread * (1 + e.spray); // holding the trigger blooms; tapping stays accurate
    e.spray = Math.min(RULES.sprayMax, e.spray + w.kick); e.sprayT = 0;
    const ca = Math.cos(e.ang), sa = Math.sin(e.ang);
    let mx = e.x + ca * (22 + w.len), my = e.y + sa * (22 + w.len);
    if (!los(e.x, e.y, mx, my)) { mx = e.x; my = e.y; }
    for (let i = 0; i < w.pellets; i++) {
      const a = e.ang + (random() - .5) * 2 * spread, s = w.speed * (w.pellets > 1 ? rand(.85, 1.1) : 1);
      this.bullets.push({ x: mx, y: my, px: mx, py: my, sx: mx, sy: my, vx: Math.cos(a) * s, vy: Math.sin(a) * s, team: e.team, owner: e, dmg: w.dmg, life: w.range / s, wid: slot.id });
    }
    this.emit('shot', { e, wid: slot.id, x: mx, y: my, silent: !!w.silent });
    // enemy bots hear loud gunfire, turn toward it and tell their team (silenced guns don't give you away)
    if (!w.silent) for (const o of this.ents) {
      if (!o.alive || !o.ai || o.team === e.team) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) < RULES.hearing) hear(this, o, e, 'shot');
    }
    if (slot.mag <= 0) { e.burstQ = 0; this.startReload(e); }
  }

  // ---------- knife ----------
  stab(e) {
    if (e.knifeT > 0) return;
    const K = RULES.knife; e.knifeT = K.cooldown;
    let victim = null, vd = 1e9;
    for (const o of this.ents) {
      if (!o.alive || o.team === e.team) continue;
      const dx = o.x - e.x, dy = o.y - e.y, d = Math.hypot(dx, dy);
      if (d > K.range + o.r || Math.abs(angDiff(Math.atan2(dy, dx), e.ang)) > K.arc || !los(e.x, e.y, o.x, o.y)) continue;
      if (d < vd) { vd = d; victim = o; }
    }
    let back = false;
    if (victim) {
      // from behind = the victim is facing roughly the same way the knife is travelling
      back = Math.abs(angDiff(victim.ang, Math.atan2(victim.y - e.y, victim.x - e.x))) < 1.15;
      if (back) e.backstabs++;
      this.hurt(victim, back ? 999 : K.dmg, e, 'knife', victim.x - e.x, victim.y - e.y);
    }
    if (!victim) { const kx = e.x + Math.cos(e.ang) * 50, ky = e.y + Math.sin(e.ang) * 50; this.damageTile(Math.floor(kx / TILE), Math.floor(ky / TILE), 45); }
    this.emit('stab', { e, hit: victim, back });
  }

  collide(e) {
    for (let it = 0; it < 2; it++) {
      const x0 = Math.floor((e.x - e.r) / TILE), x1 = Math.floor((e.x + e.r) / TILE);
      const y0 = Math.floor((e.y - e.r) / TILE), y1 = Math.floor((e.y + e.r) / TILE);
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
        const tt = tileAt(tx, ty);
        if (tt === 'd') { this.openDoor(tx, ty); continue; }
        const oneway = (tt === 's' && e.y > (ty + .5) * TILE) || (tt === 'n' && e.y < (ty + .5) * TILE);
        if (!solid(tx, ty) && !oneway) continue;
        const nx = Math.max(tx * TILE, Math.min(e.x, (tx + 1) * TILE)), ny = Math.max(ty * TILE, Math.min(e.y, (ty + 1) * TILE));
        let dx = e.x - nx, dy = e.y - ny; const d = Math.hypot(dx, dy);
        if (d >= e.r) continue;
        if (d < .001) { dx = e.x - (tx + .5) * TILE; dy = e.y - (ty + .5) * TILE; const l = Math.hypot(dx, dy) || 1; e.x += dx / l * 2; e.y += dy / l * 2; continue; }
        e.x += dx / d * (e.r - d); e.y += dy / d * (e.r - d);
      }
    }
  }

  // ---------- doors and planks ----------
  openDoor(tx, ty) {
    // the whole doorway (connected door tiles) swings open together
    const todo = [[tx, ty]], seen = new Set();
    while (todo.length) {
      const [x, y] = todo.pop(), k = x + ',' + y;
      if (seen.has(k) || (tileAt(x, y) !== 'd' && tileAt(x, y) !== 'o')) continue;
      seen.add(k); setTile(x, y, 'o'); this.doors.set(k, { x, y, t: this.time });
      todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    for (const e of this.ents) if (e.ai) e.ai.repathT = Math.min(e.ai.repathT, .2);
    this.emit('door', { x: (tx + .5) * TILE, y: (ty + .5) * TILE, open: true });
  }
  stepDoors() {
    // a door swings shut 5s after the last person went through, if the doorway is clear
    for (const [k, d] of this.doors) {
      const cx = (d.x + .5) * TILE, cy = (d.y + .5) * TILE;
      if (this.ents.some(e => e.alive && Math.hypot(e.x - cx, e.y - cy) < TILE * 1.3)) { d.t = this.time; continue; }
      if (this.time - d.t > 5) { setTile(d.x, d.y, 'd'); this.doors.delete(k); this.emit('door', { x: cx, y: cy, open: false }); }
    }
  }
  damageTile(tx, ty, dmg) {
    if (tileAt(tx, ty) !== 'p') return;
    const k = tx + ',' + ty, hp = (this.tileHp.has(k) ? this.tileHp.get(k) : RULES.plankHp) - dmg;
    if (hp > 0) { this.tileHp.set(k, hp); return; }
    this.tileHp.delete(k); setTile(tx, ty, ',');
    for (const e of this.ents) if (e.ai) e.ai.repathT = 0;
    this.emit('break', { x: (tx + .5) * TILE, y: (ty + .5) * TILE });
  }

  separate() {
    const es = this.ents;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      const a = es[i], b = es[j]; if (!a.alive || !b.alive) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r - 4;
      if (d >= min || d < .01) continue;
      const p = (min - d) / 2 * .5, nx = dx / d, ny = dy / d;
      a.x -= nx * p; a.y -= ny * p; b.x += nx * p; b.y += ny * p;
      this.collide(a); this.collide(b);
    }
  }

  stepBullets(dt) {
    const bs = this.bullets;
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i]; b.px = b.x; b.py = b.y;
      const dist = Math.hypot(b.vx, b.vy) * dt, n = Math.ceil(dist / 10), sx = b.vx * dt / n, sy = b.vy * dt / n;
      let dead = false;
      for (let s = 0; s < n && !dead; s++) {
        b.x += sx; b.y += sy;
        const btx = Math.floor(b.x / TILE), bty = Math.floor(b.y / TILE);
        if (opaque(btx, bty)) {
          const tk = btx + ',' + bty;
          if (b.inWood !== tk) {
            const wt = tileAt(btx, bty), pen = WEAPONS[b.wid] ? WEAPONS[b.wid].pen || 0 : 0;
            this.damageTile(btx, bty, b.dmg);
            // wallbang: wood and crates let some bullets through, weaker for each tile
            if (woody(wt) && pen > 0 && (b.pens || 0) < 2) { b.inWood = tk; b.pens = (b.pens || 0) + 1; b.dmg *= pen; b.wb = true; this.emit('impact', { x: b.x - sx, y: b.y - sy, wall: true, wood: true }); }
            else { this.emit('impact', { x: b.x - sx, y: b.y - sy, wall: true, wood: woody(wt) }); dead = true; break; }
          }
        } else b.inWood = null;
        for (const e of this.ents) {
          if (!e.alive || e.team === b.team) continue;
          const dx = e.x - b.x, dy = e.y - b.y;
          if (dx * dx + dy * dy < (e.r + 5) * (e.r + 5)) {
            // how far the bullet's line passes from the target's centre decides a crit
            const v = Math.hypot(b.vx, b.vy) || 1, perp = Math.abs(dx * b.vy - dy * b.vx) / v;
            const crit = perp < RULES.critDist && !WEAPONS[b.wid].noCrit; // the sniper is already a near one-shot
            if (crit && b.owner) b.owner.crits++;
            this.hurt(e, b.dmg * (crit ? RULES.critMult : 1), b.owner, b.wid, b.vx, b.vy, crit);
            dead = true; break;
          }
        }
      }
      b.life -= dt;
      if (dead || b.life <= 0) bs.splice(i, 1);
    }
  }

  hurt(e, dmg, by, wid, kx = 0, ky = 0, crit = false) {
    if (!e.alive || (this.tutorial && e.isPlayer)) return; // you can't die in training
    if (e.armor > 0) { const soak = Math.min(e.armor, dmg * .4); e.armor -= soak; dmg -= soak; }
    dmg = Math.round(dmg);
    if (by && by !== e && by.team !== e.team) {
      const real = Math.min(dmg, Math.max(0, e.hp));
      by.dmg += real; by.rdmg += real;
      if (wid === 'frag' || wid === 'molly') by.utilDmg += real;
      if (WEAPONS[wid]) by.hits++;
    }
    e.hp -= dmg; e.hitT = .12;
    const kl = Math.hypot(kx, ky) || 1; e.vx += kx / kl * 60; e.vy += ky / kl * 60;
    if (e.ai && by && by !== e && by.team !== e.team) e.ai.alert = Math.atan2(by.y - e.y, by.x - e.x); // (not toward a teammate's grenade)
    // from: angle pointing back toward where the damage came from (null if it had no direction)
    const from = kx || ky ? Math.atan2(-ky, -kx) : (by && by !== e ? Math.atan2(by.y - e.y, by.x - e.x) : null);
    this.emit('hit', { e, dmg, by, crit, wid, from });
    if (e.hp <= 0) this.kill(e, by, wid);
    else if (e.ai && e.hp < 35 && !e.saidLow) { e.saidLow = true; this.say(e, 'low', { hp: Math.ceil(e.hp) }); }
  }

  kill(e, by, wid) {
    e.alive = false; e.hp = 0; e.deaths++; e.acting = null; e.actT = 0;
    this.deathLog.push({ team: e.team, x: e.x, y: e.y, round: this.round }); // bots learn from where they died
    if (e.slots[0]) { this.dropGun(e.slots[0], e.x, e.y); e.slots[0] = null; e.cur = 1; } // the dead drop their main gun
    else if (e.slots[1] && e.slots[1].mag + e.slots[1].res > 0) { this.dropGun(e.slots[1], e.x, e.y); e.slots[1].mag = e.slots[1].res = 0; } // ...or, with only a pistol, the pistol (they get a new one next round)
    if (by && by !== e && by.team !== e.team) { by.kills++; by.rk++; by.wkills[wid] = (by.wkills[wid] || 0) + 1; this.pay(by, RULES.killReward); }
    // clutch watch: the moment a team is down to its last player while the other side still has people
    for (const t of [0, 1]) {
      const mine = this.alive(t), theirs = this.alive(1 - t);
      if (mine.length === 1 && theirs.length >= 1 && !this.clutch[t]) this.clutch[t] = { e: mine[0], vs: theirs.length, t: this.time };
    }
    if (this.bomb.state === 'carried' && this.bomb.carrier === e) {
      this.bomb.state = 'dropped'; this.bomb.x = e.x; this.bomb.y = e.y; this.bomb.carrier = null;
    }
    if (this.player && !this.tutorial) { if (by === this.player && e !== by) this.heat.k.push([Math.floor(by.x / TILE), Math.floor(by.y / TILE)]); if (e === this.player) this.heat.d.push([Math.floor(e.x / TILE), Math.floor(e.y / TILE)]); }
    if (by && by !== e && by.team !== e.team) {
      if (by.isPlayer) { this.read.kills.push({ x: by.x, y: by.y, team: e.team, round: this.round }); if (this.read.kills.length > 12) this.read.kills.shift(); }
      if (e.ai) this.say(e, by.alive && by.hp < 100 ? 'dead' : 'deadFull', { at: where(this, e.team, by.x, by.y), hp: Math.ceil(by.hp) }, { force: true });
      if (by.isPlayer && random() < .45) { const m = this.mate(by); if (m) this.say(m, 'mateKill', {}, { delay: .5 }); }
      else if (by.ai && random() < .3) this.say(by, 'ownKill');
    }
    if (by && by !== e && by.team !== e.team && !this.tutorial) this.banterKill(e, by);
    for (const t of [0, 1]) { const cl = this.clutch[t]; if (cl && cl.e.ai && !cl.said && cl.vs >= 2) { cl.said = true; this.say(cl.e, 'clutch', {}, { delay: .8 }); } }
    this.coachClutch();
    this.feed.push({ a: by ? by.name : '', at: by ? by.team : -1, b: e.name, bt: e.team, wid, t: 6 });
    if (this.feed.length > 5) this.feed.shift();
    forget(this, e);
    // a bot going down calls out where its killer is and how hurt they are (the same as its radio line)
    if (e.ai && by && by !== e && by.team !== e.team && by.alive) share(this, e, by, 'death', by.x, by.y, { hp: Math.ceil(by.hp), react: true });
    this.emit('kill', { e, by, wid });
    if (this.mode !== 'classic' && this.cfg.bomb !== true) this.modeKill(e, by, wid);
  }

  // ---------- grenades ----------
  throwNade(e, type, power, ang = e.ang) {
    this.nades.push(newNade(e, type, power, ang));
    this.emit('throw', { e, type });
  }
  stepNades(dt) {
    for (let i = this.nades.length - 1; i >= 0; i--) {
      const n = this.nades[i];
      const bounces = stepNade(n, dt);
      for (let b = 0; b < bounces; b++) this.emit('bounce', n);
      if (n.t <= 0) { this.nades.splice(i, 1); unstickNade(n); n.type === 'flash' ? this.flashBang(n) : n.type === 'molly' ? this.ignite(n) : n.type === 'smoke' ? this.popSmoke(n) : this.fragBoom(n); this.hearNade(n); }
    }
  }
  flashBang(n) {
    const hit = [];
    for (const e of this.ents) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - n.x, e.y - n.y);
      if (d > 820 || !this.canSee(n.x, n.y, e.x, e.y)) continue;
      let dur = .7 + 2.9 * (1 - d / 820);
      // looking away from the pop helps
      const off = Math.abs(angDiff(Math.atan2(n.y - e.y, n.x - e.x), e.ang));
      if (off > 2.4 && d > 90) dur *= .12;      // turned right away: barely affected
      else if (off > 1.9 && d > 90) dur *= .45;
      if (e.blindT < dur) { e.blindT = dur; e.blindMax = dur; }
      if (n.owner && e.team !== n.owner.team && dur > 1) n.owner.blinds++;
      hit.push(e);
    }
    this.emit('flash', { x: n.x, y: n.y, hit });
  }
  // ---------- molotov fire ----------
  // Burns the floor tiles around where it lands that it can "see" (no burning through walls or on water).
  ignite(n) {
    const R = RULES.fireRadius, cells = new Set(), list = [];
    const cx = Math.floor(n.x / TILE), cy = Math.floor(n.y / TILE);
    for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) {
      const t = tileAt(x, y); if (t === '#' || t === 'c' || t === 'w') continue;
      const px = (x + .5) * TILE, py = (y + .5) * TILE;
      if (Math.hypot(px - n.x, py - n.y) > R + TILE * .35 || !los(n.x, n.y, px, py)) continue;
      cells.add(x + ',' + y); list.push({ x, y });
    }
    const f = { x: n.x, y: n.y, t: RULES.fireTime, max: RULES.fireTime, owner: n.owner, cells, list, tick: 0, seed: random() * 100 };
    if (list.length && !this.smokeAt(n.x, n.y, 0)) this.fires.push(f);
    else f.fizzled = true;
    for (const e of this.ents) if (e.ai) e.ai.repathT = 0; // bots re-route around it
    this.emit('ignite', f);
  }
  // ---------- callouts ----------
  // Ping a spot for your team. What it means depends on what's there:
  // an enemy you can see -> 'enemy'; a bomb site -> 'site' (go there / rotate there); anything else -> 'spot'.
  ping(e, x, y, quiet = false) {
    if (!e.alive || (e.pingT && this.time < e.pingT)) return null;
    e.pingT = this.time + (e.ai ? 1.5 : .6);
    // a ping inside a wall (easy to do on the minimap) snaps to the nearest floor tile
    { const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (solid(tx, ty)) { let bd = 1e9;
        for (let yy = ty - 3; yy <= ty + 3; yy++) for (let xx = tx - 3; xx <= tx + 3; xx++) {
          const d = Math.hypot(xx - tx, yy - ty); if (!solid(xx, yy) && d < bd) { bd = d; x = (xx + .5) * TILE; y = (yy + .5) * TILE; } } } }
    let type = 'spot', site = null, target = null, best = 150;
    for (const o of this.ents) {
      if (!o.alive || o.team === e.team) continue;
      const d = Math.hypot(o.x - x, o.y - y);
      if (d < best && this.ents.some(m => m.alive && m.team === e.team && this.canSee(m.x, m.y, o.x, o.y))) { best = d; target = o; }
    }
    if (target) { type = 'enemy'; x = target.x; y = target.y; }
    else {
      site = siteAt(x, y) || Object.values(SITES).find(s => Math.hypot(s.cx - x, s.cy - y) < 380)?.id || null;
      if (site) { type = 'site'; x = SITES[site].cx; y = SITES[site].cy; }
    }
    const p = { x, y, type, site, team: e.team, by: e, t: type === 'enemy' ? 3.5 : 5, max: type === 'enemy' ? 3.5 : 5 };
    this.pings = this.pings.filter(q => !(q.team === e.team && q.by === e)); // one ping per player at a time
    this.pings.push(p);
    if (!quiet) this.reactToPing(p);
    this.emit('ping', p);
    return p;
  }
  // teammate bots act on a callout
  reactToPing(p) {
    const bots = this.ents.filter(o => o.alive && o.ai && o.team === p.team && o !== p.by);
    if (p.type === 'enemy') {
      for (const o of bots) if (!o.ai.target && Math.hypot(o.x - p.x, o.y - p.y) < 1100) {
        o.ai.lastSeen = { x: p.x, y: p.y }; o.ai.lastSeenT = 3; o.ai.alert = Math.atan2(p.y - o.y, p.x - o.x); o.ai.alertT = 0;
      }
    } else if (p.type === 'site') {
      if (this.role({ team: p.team }) === 'atk' && this.bomb.state !== 'planted') {
        // raiders: the whole team switches to that site
        this.plan.site = p.site; this.plan.fakeOn = false; this.plan.tac = 'push' + p.site;
        if (this.teamPlan[p.team]) this.teamPlan[p.team].tac = 'push' + p.site;
        for (const o of bots) { o.ai.group = null; o.ai.path = null; }
      } else if (this.role({ team: p.team }) === 'def' && this.bomb.state !== 'planted') this.intel = p.site; // guards: rotate there
    } else {
      // a plain spot: the closest free teammate goes to check it
      let pick = null, bd = 1e9;
      for (const o of bots) { if (this.bomb.carrier === o) continue; const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bd) { bd = d; pick = o; } }
      if (pick) { pick.ai.pingGoal = { x: p.x, y: p.y, until: this.time + 14 }; pick.ai.path = null; p.ack = pick; }
    }
  }
  // ---------- modes ----------
  modeRound() {
    const C = this.cfg;
    if (!C.vote && C.buy) this.timer = 0; // wingman: no vote, straight to the buy phase
    if (C.bomb === true) return;
    this.phase = 'buy'; this.timer = 3; // a short freeze while everyone gets ready (no shop)
    if (!C.bomb) this.bomb = { state: 'none', x: 0, y: 0, t: 0, carrier: null, site: null };
    this.teamPlan = [{ eco: 'full', tac: 'pushA' }, { eco: 'full', tac: 'split' }];
    if (C.loadout === 'same') this.duelGun = ['pip', 'whisper', 'lancer', 'triad', 'buzzer', 'thumper', 'longshot', 'hammer'][(random() * 8) | 0];
    for (const e of this.ents) giveLoadout(this, e, C.arms ? 'arms' : C.loadout);
    if (C.respawn || C.loadout === 'same') {
      // spread everyone over the map instead of the two spawns
      const placed = [];
      for (const e of this.ents) {
        let best = null, bs = -Infinity;
        for (let i = 0; i < 30; i++) { const p = pick(this.roamPts); const d = Math.min(1e9, ...placed.filter(q => q.team !== e.team).map(q => Math.hypot(q.x - p.x, q.y - p.y))); const ok = C.loadout === 'same' ? -Math.abs(d - 1200) : d; if (ok > bs) { bs = ok; best = p; } }
        e.x = best.x; e.y = best.y; placed.push({ x: e.x, y: e.y, team: e.team });
      }
      this.timer = C.respawn ? 3 : 2;
    }
    if (C.bomb === 'planted') {
      // retakes: the charge is already down at a random site, the raiders spread around it
      const site = pick(Object.values(SITES)), t = pick(site.tiles);
      this.bomb = { state: 'planted', x: (t.x + .5) * TILE, y: (t.y + .5) * TILE, t: RULES.chargeTime, carrier: null, site: site.id, beep: 0 };
      this.plan = { site: site.id, tac: 'push' + site.id };
      const spots = shuffle(site.hold.slice());
      const raiders = this.ents.filter(e => this.role(e) === 'atk');
      let benched = C.bench || 0;
      for (const e of shuffle(raiders)) {
        if (benched > 0 && !e.isPlayer) { e.alive = false; benched--; continue; }
        const s = spots.pop() || { x: site.cx, y: site.cy }; e.x = s.x; e.y = s.y;
      }
      for (const e of this.ents) if (e.ai) resetBot(this, e);
    }
  }
  respawn(e) {
    const s = respawnSpot(this, e, los);
    Object.assign(e, { x: s.x, y: s.y, vx: 0, vy: 0, hp: 100, alive: true, blindT: 0, acting: null, actT: 0, reloadT: 0, fireT: 0, swapT: 0, spray: 0, respawnAt: null, spawnT: this.time });
    giveLoadout(this, e, this.cfg.arms ? 'arms' : this.cfg.loadout);
    if (e.ai) resetBot(this, e);
    this.emit('respawn', { e });
  }
  // kills in respawn modes: team points, arms race levels, the winner
  modeKill(e, by, wid) {
    const C = this.cfg;
    if (C.respawn) e.respawnAt = this.time + C.respawn;
    if (!by || by === e || by.team === e.team || this.phase !== 'live') return;
    if (C.killTarget) {
      this.score[by.team]++;
      if (this.score[by.team] >= C.killTarget) this.finishMatch(by.team);
    }
    if (C.arms) {
      const top = ARMS.length - 1;
      if ((by.armsLvl || 0) >= top) { if (wid === 'knife') { this.armsWinner = by; this.finishMatch(by.team); } return; }
      by.armsLvl = (by.armsLvl || 0) + 1;
      this.score[by.team] = Math.max(this.score[by.team], by.armsLvl);
      giveLoadout(this, by, 'arms');
      this.emit('levelup', { e: by, lvl: by.armsLvl, id: ARMS[by.armsLvl] });
    }
  }
  sayGG() {
    if (!this.banter) return;
    for (const t of [0, 1]) { const m = this.mate({ team: t }, o => o.ai) || this.ents.find(o => o.ai && o.team === t); if (!m) continue; const won = t === this.winner; this.say(m, won ? (m.persona === 'entry' ? 'ggWinCocky' : 'ggWin') : 'ggLose', { all: true }, { force: true }); }
  }
  finishMatch(team) {
    if (this.over) return;
    this.phase = 'end'; this.over = true; this.winner = team; this.sayGG();
    // MVP of the match: most kills
    let mvp = null; for (const e of this.ents) if (!mvp || e.kills > mvp.kills) mvp = e;
    if (mvp) mvp.mvps++;
    this.emit('matchend', { winner: team });
  }

  // ---------- team radio ----------
  // A bot says something to its team. Rate-limited per team and per bot so the feed stays readable.
  say(e, kind, vars = {}, { delay = 0, force = false } = {}) {
    if (!e || e.isPlayer) return;
    if (delay > 0) { this.radioQ.push({ e, kind, vars, at: this.time + delay, force }); return; }
    if (vars.all && !this.banter) return;
    const all = !!vars.all;
    if (all && !this.banter) return;
    if (!force && (this.time < (all ? this.allT || 0 : this.radioT[e.team]) || this.time < (e.sayT || 0))) return;
    if (!force && !e.alive) return;
    if (all) this.allT = this.time + 2.2; else this.radioT[e.team] = this.time + 1.3;
    e.sayT = this.time + (all ? 2 : 4);
    const r = { e, team: e.team, text: line(kind, vars, e.persona), t: all ? 5.5 : 5, all };
    this.radio.push(r); if (this.radio.length > 8) this.radio.shift();
    this.emit('radio', r);
  }
  stepRadio(dt) {
    for (const r of this.radio) r.t -= dt;
    while (this.radio.length && this.radio[0].t <= 0) this.radio.shift();
    for (let i = this.radioQ.length - 1; i >= 0; i--) { const q = this.radioQ[i]; if (this.time >= q.at) { this.radioQ.splice(i, 1); this.say(q.e, q.kind, q.vars, { force: q.force }); } }
  }
  // all-chat banter around kills; rivalries build up over the match
  banterKill(e, by) {
    const human = this.ents.find(o => o.isPlayer); if (!human || !this.banter) return;
    const key = (a, b) => a.id + '>' + b.id, inc = (a, b) => { const k = key(a, b), n = (this.rival.get(k) || 0) + 1; this.rival.set(k, n); return n; };
    const nm = human.name && human.name !== 'You' ? human.name : 'buddy';
    if (e === human && by.ai) {
      const n = inc(by, e);
      if (n >= 3 && n % 2 === 1) this.say(by, 'rival3', { all: true, name: nm, n }, { delay: .6, force: true }); // 3rd, 5th, 7th...
      else if (n === 2) this.say(by, 'rival2', { all: true, name: nm }, { delay: .6 });
      else if (random() < .55) this.say(by, 'taunt', { all: true }, { delay: .6 });
      if (random() < .35) { const m = this.mate(human); if (m) this.say(m, 'mateDown', {}, { delay: 1.4 }); }
    } else if (by === human && e.ai) {
      const n = inc(by, e), revenge = (this.rival.get(key(e, human)) || 0) > 0 && n === this.rival.get(key(e, human));
      if (n >= 3 && random() < .7) this.say(e, 'stalk', { all: true, name: nm }, { delay: .7, force: true });
      else if (revenge && random() < .6) this.say(e, 'even', { all: true }, { delay: .7 });
      else if (random() < .3) this.say(e, 'salty', { all: true }, { delay: .7, force: true });
    }
  }
  mate(e, fn = () => true) { const l = this.ents.filter(o => o !== e && o.alive && o.ai && o.team === e.team && fn(o)); return l.length ? pick(l) : null; }

  // A human is the last one alive on their team: a dead bot teammate tells them, once, whether to save the gun or go
  // for it (from what the team knows, with the same thresholds the bots use for themselves)
  coachClutch() {
    if (this.phase !== 'live' || !this.cfg.bomb || !this.cfg.buy) return;
    for (const t of [0, 1]) {
      const cl = this.clutch[t];
      if (!cl || cl.coached || !cl.e.isPlayer || !cl.e.alive) continue;
      cl.coached = true;
      const coach = this.ents.find(o => o.team === t && o.ai && !o.alive); if (!coach) continue;
      const foes = this.ents.filter(o => o.alive && o.team !== t), p = winChance(this, t, t);
      const gun = cl.e.slots[0] ? WEAPONS[cl.e.slots[0].id].price : 0, theirs = this.score[1 - t];
      const worthless = !this.ot && (this.round === this.cfg.swapAfter || theirs >= this.cfg.winScore - 1);
      const hurt = foes.map(o => track(this, t, o)).filter(r => r && r.hp != null && r.hp < 60).sort((a, b) => a.hp - b.hp)[0];
      const kind = gun >= 1500 && !worthless && p < .2 ? 'coachSave' : hurt ? 'coachGoHp' : 'coachGo';
      this.say(coach, kind, { n: foes.length, hp: hurt ? hurt.hp : '' }, { delay: 1.2, force: true });
    }
  }
  // team orders from the order bar: 'go', 'wait', 'save'
  order(e, type) {
    if (!e.alive || this.phase === 'vote') return false; // (calls made while buying count too)
    const team = e.team, atk = this.role(e) === 'atk', bots = this.ents.filter(o => o.alive && o.ai && o.team === team);
    this.orderFx = { e, type, t: 2.2 };
    this.orders[team] = null;
    for (const o of bots) { o.ai.pingGoal = null; o.ai.path = null; }
    if (type === 'go') for (const o of bots) { o.ai.noSave = true; if (o.ai.stand === 'save') o.ai.stand = null; } // GO means nobody saves this round
    if (type === 'wait') {
      this.orders[team] = { type, until: this.time + 15, by: e };
      for (const o of bots) o.ai.waitAt = { x: o.x, y: o.y };
      if (this.plan) this.plan.rush = false; // WAIT calls off a rush too
    }
    else if (type === 'save') this.orders[team] = { type, until: this.time + 999, by: e };
    else if (type === 'go') {
      if (atk && this.plan) { this.plan.fakeOn = false; this.plan.go = true; this.plan.rush = true; for (const o of bots) o.ai.group = null; } // GO GO GO: drop the fake / split / waiting and rush the site now
      if (!atk && this.bomb.state === 'planted') this.retake = true;
    }
    const ack = this.mate(e); if (ack && e.isPlayer) this.say(ack, type, {}, { force: true });
    this.emit('order', { e, type, team });
    return true;
  }
  // SITE button: raiders switch the site the team is hitting; guards send every bot to hold one site
  siteNext(team) {
    const atk = this.role({ team }) === 'atk', other = s => s === 'A' ? 'B' : 'A';
    const n = atk ? other(this.plan.site) : this.defFocus ? other(this.defFocus) : (this.player && siteAt(this.player.x, this.player.y)) || 'A';
    return SITES[n] ? n : null;
  }
  swapSite(e) {
    if (!e.alive || this.phase === 'vote' || !this.cfg.bomb || this.bomb.state === 'planted' || this.cfg.oneSite) return false;
    const team = e.team, atk = this.role(e) === 'atk', site = this.siteNext(team); if (!site) return false;
    const bots = this.ents.filter(o => o.alive && o.ai && o.team === team);
    if (atk) {
      const P = this.plan; P.site = site; P.fakeOn = false; P.tac = 'push' + site; P.readyT = null;
      if (this.teamPlan[team]) this.teamPlan[team].tac = 'push' + site;
      for (const o of bots) { o.ai.group = null; o.ai.path = null; o.ai.pingGoal = null; }
    } else {
      this.defFocus = site; this.intel = site;
      for (const o of bots) Object.assign(o.ai, { site, rot: false, float: false, mid: false, holdSpot: null, holdSite: null, path: null, pingGoal: null });
    }
    this.orderFx = { e, type: 'site', t: 2.2, label: (atk ? 'HIT ' : 'ALL ON ') + site + '!' };
    const ack = this.mate(e); if (ack && e.isPlayer) this.say(ack, atk ? 'siteAtk' : 'siteDef', { site }, { force: true });
    this.emit('order', { e, type: 'site', team, site });
    return true;
  }
  // bots call out enemies they spot (at most one callout per team every 1.5s)
  botCallout(e, target) {
    if (this.time < this.botPingT[e.team]) return;
    this.botPingT[e.team] = this.time + 1.5;
    this.ping(e, target.x, target.y, true);                                     // the marker shows straight away...
    share(this, e, target, 'callout', target.x, target.y, { react: true });   // ...teammate bots act on it after the radio delay
    const n = this.ents.filter(o => o.alive && o.team !== e.team && Math.hypot(o.x - target.x, o.y - target.y) < 420 && this.canSee(e.x, e.y, o.x, o.y)).length;
    this.say(e, n > 1 ? 'spotN' : 'spot1', { n, at: where(this, e.team, target.x, target.y) });
  }

  // enemy bots near a running player hear the footsteps (walls muffle them; walking or crawling is silent)
  hearStep(e) {
    for (const o of this.ents) {
      if (!o.alive || !o.ai || o.team === e.team) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d > STEP_HEAR || (d > STEP_HEAR * .6 && !los(o.x, o.y, e.x, e.y))) continue;
      hear(this, o, e, 'step');
    }
  }
  // a grenade going off is loud: enemy bots in earshot learn roughly where its thrower's team is playing
  hearNade(n) {
    if (!n.owner) return;
    for (const o of this.ents) if (o.alive && o.ai && o.team !== n.owner.team && Math.hypot(o.x - n.x, o.y - n.y) < RULES.hearing) hear(this, o, n.owner, 'nade', n.x, n.y);
  }

  // ---------- smoke ----------
  popSmoke(n) {
    const s = { x: n.x, y: n.y, r: RULES.smokeRadius, t: RULES.smokeTime, max: RULES.smokeTime, seed: random() * 100, owner: n.owner };
    this.smokes.push(s);
    // smoke puts out fire it lands on
    const before = this.fires.length;
    this.fires = this.fires.filter(f => Math.hypot(f.x - s.x, f.y - s.y) > s.r + RULES.fireRadius * .4);
    if (this.fires.length !== before) { for (const e of this.ents) if (e.ai) e.ai.repathT = 0; this.emit('extinguish', s); }
    this.emit('smoke', s);
  }
  stepSmokes(dt) { for (let i = this.smokes.length - 1; i >= 0; i--) if ((this.smokes[i].t -= dt) <= 0) this.smokes.splice(i, 1); }
  // current radius: puffs out over the first 0.8s, thins in the last 2s
  smokeR(s) { const age = s.max - s.t; return s.r * Math.min(1, .35 + age / .8) * (s.t < 2 ? .55 + .45 * s.t / 2 : 1); }
  smokeAt(x, y, pad = 0) { return this.smokes.some(s => Math.hypot(x - s.x, y - s.y) < this.smokeR(s) * .85 + pad); }
  // line of sight that smoke also blocks (bullets and blasts still use plain los)
  canSee(x0, y0, x1, y1) {
    if (!los(x0, y0, x1, y1)) return false;
    if (tileAt(Math.floor(x1 / TILE), Math.floor(y1 / TILE)) === 'v' && Math.hypot(x1 - x0, y1 - y0) > RULES.ventSeen) return false; // someone in a vent is only seen up close
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    for (const s of this.smokes) {
      const r = this.smokeR(s) * .85;
      const t = Math.max(0, Math.min(1, ((s.x - x0) * dx + (s.y - y0) * dy) / L2));
      if (Math.hypot(x0 + dx * t - s.x, y0 + dy * t - s.y) < r && Math.hypot(dx, dy) > 70) return false; // point-blank still visible
    }
    return true;
  }

  fireAt(x, y) { const k = Math.floor(x / TILE) + ',' + Math.floor(y / TILE); return this.fires.find(f => f.cells.has(k)) || null; }
  fireCell(tx, ty) { const k = tx + ',' + ty; return this.fires.some(f => f.cells.has(k)); }
  stepFires(dt) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.t -= dt; f.tick -= dt;
      if (f.tick <= 0) {
        f.tick += .25;
        for (const e of this.ents) {
          if (!e.alive) continue; // fire burns everyone, teammates included (bullets never hit teammates)
          if (!f.cells.has(Math.floor(e.x / TILE) + ',' + Math.floor(e.y / TILE))) continue;
          this.hurt(e, RULES.fireDps * .25 * (e === f.owner ? .5 : 1), f.owner, 'molly');
        }
      }
      if (f.t <= 0) { this.fires.splice(i, 1); for (const e of this.ents) if (e.ai) e.ai.repathT = 0; }
    }
  }

  fragBoom(n) {
    const R = 230; // hurts everyone in range, teammates included; the thrower takes half
    for (const e of this.ents) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - n.x, e.y - n.y);
      if (d > R || !los(n.x, n.y, e.x, e.y)) continue;
      this.hurt(e, 120 * (1 - d / R) * (e === n.owner ? .5 : 1), n.owner, 'frag', e.x - n.x, e.y - n.y);
    }
    const ntx = Math.floor(n.x / TILE), nty = Math.floor(n.y / TILE);
    for (let y = nty - 3; y <= nty + 3; y++) for (let x = ntx - 3; x <= ntx + 3; x++) {
      const d = Math.hypot((x + .5) * TILE - n.x, (y + .5) * TILE - n.y);
      if (d < R + TILE * .5) this.damageTile(x, y, 220 * (1 - d / (R + TILE)));
    }
    this.emit('boom', { x: n.x, y: n.y, r: R });
  }

  // ---------- the charge ----------
  canPlant(e) { return this.bomb.state === 'carried' && this.bomb.carrier === e && !!siteAt(e.x, e.y) && (!this.tutorial || this.tutorialPlant); }
  canDefuse(e) { return this.bomb.state === 'planted' && this.role(e) === 'def' && Math.hypot(e.x - this.bomb.x, e.y - this.bomb.y) < 52; }
  plant(e) {
    const b = this.bomb; b.state = 'planted'; b.x = e.x; b.y = e.y; b.carrier = null; b.t = RULES.chargeTime; b.site = siteAt(e.x, e.y); b.beep = 0;
    this.pay(e, RULES.plantReward); this.planter = e; e.plants++;
    // sometimes one guard bot goes for a sneaky solo defuse instead of waiting for the team
    const guards = this.ents.filter(o => o.alive && o.ai && o.team !== e.team);
    for (const o of guards) { o.ai.ninja = false; o.ai.ninjaGo = false; }
    if (guards.length && random() < .35) guards[(random() * guards.length) | 0].ai.ninja = true;
    this.timer = RULES.chargeTime;
    const pm = e.ai ? e : this.mate(e); if (pm) this.say(pm, 'planted', { site: b.site }, { force: true, delay: .3 });
    this.emit('planted', { e, site: b.site });
  }
  defuse(e) {
    e.defuses++;
    const raidersLeft = this.alive(this.atkTeam).length;
    if (raidersLeft > 0) { e.ninjas++; this.pay(e, RULES.ninjaBonus); this.emit('ninja', { e, left: raidersLeft }); if (e.ai && this.ents.some(o => o.isPlayer && o.team !== e.team)) this.say(e, 'ninjaAll', { all: true }, { delay: .5, force: true }); }
    this.defuser = e; this.bomb.state = 'defused'; this.emit('defused', { e }); if (this.phase === 'live') this.endRound(1 - this.atkTeam, 'defused'); }
  stepBomb(dt) {
    const b = this.bomb;
    if (b.state === 'dropped') {
      for (const e of this.ents) if (e.alive && this.role(e) === 'atk' && Math.hypot(e.x - b.x, e.y - b.y) < 34) { b.state = 'carried'; b.carrier = e; this.emit('pickup', { e }); break; }
    } else if (b.state === 'planted' && this.phase === 'live') {
      b.t -= dt; b.beep -= dt;
      if (b.beep <= 0) { b.beep = Math.max(.12, b.t / RULES.chargeTime * 1.1); b.pulse = 1; this.emit('beep', b); }
      if (b.t <= 0) {
        b.state = 'exploded';
        for (const e of this.ents) { if (!e.alive) continue; const d = Math.hypot(e.x - b.x, e.y - b.y); if (d < 420) this.hurt(e, 400 * (1 - d / 420), null, 'charge', e.x - b.x, e.y - b.y); }
        this.emit('boom', { x: b.x, y: b.y, r: 420, big: true });
        this.endRound(this.atkTeam, 'exploded');
      }
    }
    if (b.pulse > 0) b.pulse -= dt * 3;
  }

  // ---------- round flow ----------
  checkWin() {
    const C = this.cfg;
    if (C.respawn) {
      if (this.timer <= 0) this.finishMatch(this.score[0] === this.score[1] ? (this.player ? this.player.team : 0) : this.score[0] > this.score[1] ? 0 : 1);
      return;
    }
    if (!C.bomb) {
      // duels: last one standing; on time the healthier player takes it
      const a = this.alive(0), b = this.alive(1);
      if (!a.length) return this.endRound(1, 'wipe');
      if (!b.length) return this.endRound(0, 'wipe');
      if (this.timer <= 0) { const ha = a.reduce((s, e) => s + e.hp, 0), hb = b.reduce((s, e) => s + e.hp, 0); return this.endRound(ha >= hb ? 0 : 1, 'time'); }
      return;
    }
    const atk = this.alive(this.atkTeam).length, def = this.alive(1 - this.atkTeam).length;
    const planted = this.bomb.state === 'planted';
    if (def === 0) return this.endRound(this.atkTeam, 'wipe');
    if (!planted && atk === 0) return this.endRound(1 - this.atkTeam, 'wipe');
    if (!planted && this.timer <= 0) return this.endRound(1 - this.atkTeam, 'time');
  }
  endRound(winner, reason) {
    if (this.phase !== 'live') return;
    this.phase = 'end'; this.timer = RULES.endTime; this.score[winner]++;
    this.lastWin = { winner, reason };
    this.history.push({ round: this.round, atkTeam: this.atkTeam, site: this.bomb.site || this.plan.site, atkWon: winner === this.atkTeam });
    // clutch and MVP for the winning side
    const cl = this.clutch[winner];
    let clutchBy = null;
    if (cl && cl.e.alive) { cl.e.clutches++; cl.e.bestClutch = Math.max(cl.e.bestClutch || 0, cl.vs); clutchBy = cl; }
    let mvp = null, best = -1;
    for (const e of this.ents) {
      if (e.team !== winner) continue;
      const sc = e.rk * 100 + e.rdmg + (e === this.planter && reason === 'exploded' ? 150 : 0) + (e === this.defuser ? 220 : 0) + (clutchBy && clutchBy.e === e ? 250 : 0);
      if (sc > best) { best = sc; mvp = e; }
    }
    let line = '';
    if (mvp) {
      mvp.mvps++;
      const bits = [];
      if (clutchBy && clutchBy.e === mvp) bits.push(`1v${clutchBy.vs} clutch`);
      if (mvp === this.defuser) bits.push('defused the charge');
      else if (mvp === this.planter && reason === 'exploded') bits.push('planted the charge');
      if (mvp.rk) bits.push(mvp.rk + (mvp.rk === 1 ? ' kill' : ' kills'));
      if (mvp.rdmg) bits.push(Math.round(mvp.rdmg) + ' dmg');
      line = bits.join(' · ') || 'kept the team alive';
    }
    this.mvp = mvp ? { e: mvp, line } : null;
    const loser = 1 - winner; this.lossStreak[winner] = 0; this.lossStreak[loser]++;
    const lossPay = Math.min(RULES.lossMax, RULES.lossReward + RULES.lossStep * (this.lossStreak[loser] - 1));
    for (const e of this.ents) this.pay(e, e.team === winner ? RULES.winReward : lossPay);
    // raiders who got the charge down still earn something for it, even in a lost round
    const plantBonus = this.planter && winner !== this.atkTeam;
    if (plantBonus) for (const e of this.ents) if (e.team === this.atkTeam) this.pay(e, RULES.plantTeamBonus);
    // what the human did this round, for the bots to remember
    if (this.player && !this.tutorial) {
      if (this.role(this.player) === 'atk') { const s = this.bomb.site || this.read.site; if (s) this.read.atk.push(s); }
      else if (this.read.hold) this.read.def.push(this.read.hold);
    }
    { const w = this.mate({ team: winner }); if (w && random() < .35) this.say(w, 'win', {}, { delay: 1 }); }
    if (this.banter && !this.tutorial) {
      const human = this.ents.find(o => o.isPlayer), cl = this.clutch[winner];
      if (human && winner !== human.team) {
        if (cl && cl.e.ai && cl.e.alive && cl.vs >= 2) this.say(cl.e, 'clutchAll', { all: true, n: cl.vs }, { delay: 1.2, force: true });
        else if (this.alive(winner).length === this.ents.filter(o => o.team === winner).length) { const w = this.mate({ team: winner }); if (w) this.say(w, 'flawless', { all: true }, { delay: 1.2 }); }
      } else if (human && random() < .4) { const l = this.ents.find(o => o.ai && o.team !== human.team); if (l) this.say(l, 'ntAll', { all: true }, { delay: 1.5, force: true }); }
    }
    this.emit('roundend', { winner, reason, plantBonus });
  }
  afterRound() {
    const W = this.cfg.winScore, [a, b] = this.score;
    // overtime: from (W-1)-(W-1) you have to win by two. Rounds come in pairs, one on each side,
    // with everyone reset to max money at the start of each pair
    const ot = this.cfg.bomb && W > 1 && !this.tutorial;
    if (ot && !this.ot && a === W - 1 && b === W - 1) { this.ot = 1; this.otRounds = 0; }
    const done = this.ot ? Math.abs(a - b) >= 2 : Math.max(a, b) >= W;
    if (done) {
      this.over = true; this.winner = a > b ? 0 : 1; this.sayGG();
      this.emit('matchend', { winner: this.winner });
      return;
    }
    if (this.ot) {
      // every overtime round: sides swap, everyone gets fresh gear and max money
      this.otRounds++; this.ot = 1 + Math.floor((this.otRounds - 1) / 2);
      this.atkTeam = 1 - this.atkTeam; this.lossStreak = [0, 0]; this.deathLog = [];
      for (const e of this.ents) { e.alive = true; this.resetGear(e, false); e.money = RULES.maxMoney; }
      this.emit('overtime', { n: this.otRounds });
      this.newRound();
      return;
    }
    if (this.round === this.cfg.swapAfter) {
      this.atkTeam = 1 - this.atkTeam; this.lossStreak = [0, 0]; this.deathLog = []; // new side, fresh memory
      for (const e of this.ents) { e.alive = true; this.resetGear(e, true); }
      this.emit('swap_sides', {});
    }
    this.newRound();
  }
}
