// Flash Attack — match recording, replays, highlights and their storage.
//
// The simulation uses randomness, so a replay can't re-run the match. Instead a Recorder samples a
// compact snapshot of the world ~12 times a second (positions, aim, health, weapon, ammo, bullets,
// grenades, fire, smoke, the charge, pings) and logs events (shots, hits, kills, blasts, banners,
// footsteps). A ReplayPlayer rebuilds a game-shaped "view" object from those snapshots, smoothing
// between them, so the normal renderer can draw it, and replays the events for effects and sound.
import { WEAPONS, RULES } from './config.js';
import { Game, SITES, loadMap, resetTiles, setTile } from './game.js';
import { MODES } from './modes.js';
import { equipValue } from './spectator.js';
import { Director, FreeCam } from './director.js';
import { MAPS } from './maps.js';
import { planLabel } from './strategy.js';

const HZ = 12;
const WEPS = Object.keys(WEAPONS);
const PHASES = ['vote', 'buy', 'live', 'end', 'menu'];
const BOMB = ['none', 'carried', 'dropped', 'planted', 'defused', 'exploded'];
const NADES = ['flash', 'frag', 'molly', 'smoke'];
const PINGS = ['enemy', 'site', 'spot'];
const r1 = v => Math.round(v), r10 = v => Math.round(v * 10), r100 = v => Math.round(v * 100);

// ===================================================================== recording
export class Recorder {
  constructor(game) {
    this.g = game; this.frames = []; this.events = []; this.next = 0; this.fireIds = new Map(); this.fireTable = [];
    this.rounds = []; this.cands = []; this.streak = null; this.startT = game.time;
    const g = game;
    this.header = {
      map: g.map.id, mapName: g.map.name, difficulty: g.difficulty, playerIdx: g.ents.indexOf(g.player), mode: g.mode, cfg: g.cfg, sites: Object.keys(SITES), duelGun: g.duelGun || null, teamNames: g.teamNames || null,
      ents: g.ents.map(e => ({ id: e.id, name: e.name, team: e.team, isPlayer: e.isPlayer, persona: e.persona || null, char: e.char, skin: e.skin, suit: e.suit, wrap: e.wrap, fx: e.fx, gunSkins: e.gunSkins || {} })),
    };
    const orig = g.emit;
    g.emit = (t, d) => { try { this.event(t, d); } catch (err) { /* never let recording break the match */ } return orig(t, d); };
  }
  idx(e) { return e ? this.g.ents.indexOf(e) : -1; }
  ev(...a) { this.events.push([r100(this.g.time), ...a]); }

  event(type, d) {
    const g = this.g, I = e => this.idx(e);
    switch (type) {
      case 'shot': this.ev('shot', I(d.e), WEPS.indexOf(d.wid), r1(d.x), r1(d.y), d.silent ? 1 : 0); break;
      case 'hit': this.ev('hit', I(d.e), d.dmg, d.crit ? 1 : 0, I(d.by)); break;
      case 'kill': this.ev('kill', I(d.e), I(d.by), d.wid || ''); this.killed(d); break;
      case 'flash': this.ev('flash', r1(d.x), r1(d.y)); break;
      case 'boom': this.ev('boom', r1(d.x), r1(d.y), r1(d.r), d.big ? 1 : 0); break;
      case 'ignite': this.ev('ignite', r1(d.x), r1(d.y), d.fizzled ? 1 : 0); break;
      case 'smoke': this.ev('smoke', r1(d.x), r1(d.y)); break;
      case 'extinguish': this.ev('extinguish', r1(d.x), r1(d.y)); break;
      case 'planted': this.ev('planted', d.site); break;
      case 'defused': this.ev('defused'); break;
      case 'ninja': this.ev('ninja', I(d.e), d.left); if (d.e === g.player) this.cand('NINJA DEFUSE', 70, g.time - 5.5, g.time); break;
      case 'beep': this.ev('beep', r1(d.x), r1(d.y)); break;
      case 'stab': this.ev('stab', I(d.e), d.hit ? I(d.hit) : -1, d.back ? 1 : 0); break;
      case 'throw': this.ev('throw', I(d.e)); break;
      case 'step': this.ev('step', I(d.e), d.foot ? 1 : 0); break;
      case 'actstart': if (d.acting === 'defuse') this.ev('defusing', I(d.e)); break;
      case 'ping': this.ev('ping', PINGS.indexOf(d.type), d.team); break;
      case 'go': this.ev('go', I(d.carrier)); break;
      case 'plan': this.ev('plan', JSON.stringify({ tp: g.teamPlan, plan: { site: g.plan.site, fake: g.plan.fake, tac: g.plan.tac } })); break;
      case 'roundend': this.roundEnd(d); break;
      case 'round': this.ev('rnd'); break;
      case 'door': this.ev('door', Math.floor(d.x / 64), Math.floor(d.y / 64), d.open ? 1 : 0); break;
      case 'break': this.ev('break', Math.floor(d.x / 64), Math.floor(d.y / 64)); break;
      case 'radio': this.ev('radio', I(d.e), d.text, d.team, d.all ? 1 : 0); break;
    }
  }

  // ---- highlight detection (for the human player)
  cand(title, score, t0, t1) { this.cands.push({ title, score, t0, t1 }); }
  killed(d) {
    const g = this.g, p = g.player;
    if (d.by !== p || d.e === p || d.e.team === p.team) return;
    const t = g.time, s = this.streak;
    if (s && t - s.last < 7) { s.n++; s.last = t; } else { this.flushStreak(); this.streak = { n: 1, first: t, last: t }; }
    const dist = Math.hypot(d.e.x - p.x, d.e.y - p.y);
    if (d.wid === 'knife') this.cand('BACKSTAB', 40, t - 4, t);
    else if (d.wid === 'frag' || d.wid === 'molly') this.cand(d.wid === 'frag' ? 'FRAG KILL' : 'MOLOTOV KILL', 25, t - 4, t);
    else if (dist > 680) this.cand(`LONG SHOT · ${Math.round(dist / 64)}m`, 28, t - 4, t);
  }
  flushStreak() {
    const s = this.streak; this.streak = null;
    if (!s || s.n < 2) return;
    const names = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'ACE!' };
    this.cand(names[Math.min(4, s.n)], [0, 0, 32, 60, 100][Math.min(4, s.n)], s.first - 3.5, s.last);
  }
  roundEnd(d) {
    const g = this.g, p = g.player, cl = g.clutch && g.clutch[d.winner];
    this.flushStreak();
    if (cl && cl.e === p && d.winner === p.team) this.cand(`1v${cl.vs} CLUTCH`, 40 + 15 * cl.vs, Math.max(cl.t ?? g.time - 12, g.time - 12), g.time);
    this.rounds.push({ n: g.round, mine: d.winner === p.team, reason: d.reason, atk: g.atkTeam === p.team, k: p.rk, dmg: Math.round(p.rdmg), mvp: g.mvp ? (g.mvp.e.isPlayer ? 'You' : g.mvp.e.name) : '' });
    this.ev('roundend', d.winner, d.reason, g.score[0], g.score[1], g.mvp ? `${g.mvp.e.isPlayer ? 'You' : g.mvp.e.name}|${g.mvp.line}` : '');
  }

  // ---- snapshots
  sample() {
    const g = this.g;
    if (g.time < this.next || g.phase === 'vote' || g.phase === 'buy') return; // skip the frozen vote/buy time
    this.next = g.time + 1 / HZ;
    const e = [];
    for (const o of g.ents) {
      const sl = o.slots[o.cur];
      e.push(r1(o.x), r1(o.y), r100(o.ang), Math.max(0, Math.ceil(o.hp)), r1(o.armor), (o.alive ? 1 : 0) | (o.acting === 'plant' ? 2 : 0) | (o.acting === 'defuse' ? 4 : 0),
        WEPS.indexOf(sl.id), sl.mag, sl.res, o.money, r10(Math.max(0, o.blindT)), r10(o.actT || 0), r10(o.actNeed || 3));
    }
    const b = g.bomb, fires = [];
    for (const f of g.fires) {
      if (!this.fireIds.has(f)) { this.fireIds.set(f, this.fireTable.length); this.fireTable.push({ x: r1(f.x), y: r1(f.y), max: f.max, seed: r10(f.seed), cells: f.list.map(c => [c.x, c.y]) }); }
      fires.push(this.fireIds.get(f), r10(f.t));
    }
    this.frames.push({
      t: r100(g.time), ph: PHASES.indexOf(g.phase), r: g.round, ot: g.ot || 0, tm: r10(g.timer), s: [g.score[0], g.score[1]], at: g.atkTeam, e, eq: g.ents.map(equipValue),
      b: [BOMB.indexOf(b.state), r1(b.x), r1(b.y), r10(b.t || 0), this.idx(b.carrier), b.site || ''],
      bl: g.bullets.flatMap(x => [r1(x.x), r1(x.y), r100(Math.atan2(x.vy, x.vx)), x.team, WEPS.indexOf(x.wid)]),
      bo: g.bullets.flatMap(x => [this.idx(x.owner), r1(x.sx != null ? x.sx : x.x), r1(x.sy != null ? x.sy : x.y)]), // who fired each bullet, from where (a separate list so older replays still read)
      n: g.nades.flatMap(x => [NADES.indexOf(x.type), r1(x.x), r1(x.y)]),
      nz: g.nades.map(x => r1(x.z || 0)), // grenade heights (a separate list so older replays still read)
      f: fires,
      sm: g.smokes.flatMap(s => [r1(s.x), r1(s.y), r10(s.t), r10(s.max), r10(s.seed)]),
      d: g.drops.flatMap(x => [WEPS.indexOf(x.id), r1(x.x), r1(x.y), r100(x.ang)]),
      pg: g.pings.flatMap(x => [r1(x.x), r1(x.y), PINGS.indexOf(x.type), x.site || '', x.team, this.idx(x.by), r10(x.t), r10(x.max)]),
    });
  }

  // ---- wrap up: the full replay, the best highlight clips and the round log
  finish() {
    this.flushStreak();
    const replay = { v: 1, header: { ...this.header, fires: this.fireTable }, frames: this.frames, events: this.events };
    // best 3 highlights that don't overlap
    const picked = [];
    for (const c of this.cands.sort((a, b) => b.score - a.score)) {
      if (picked.length >= 3) break;
      if (picked.some(p => c.t0 < p.t1 + 1 && c.t1 > p.t0 - 1)) continue;
      picked.push(c);
    }
    const clips = picked.map(c => { const clip = cutClip(replay, c.t0 - 1, c.t1 + 2.5, c.title); clip.round = clip.frames.length ? clip.frames[clip.frames.length - 1].r : 0; return clip; });
    return { replay, clips, rounds: this.rounds, duration: Math.round(this.g.time - this.startT) };
  }
}

// a slice of a replay between two match times (seconds)
export function cutClip(rep, t0, t1, title) {
  const a = r100(t0), b = r100(t1);
  const frames = rep.frames.filter(f => f.t >= a && f.t <= b);
  // keep events in the window, plus the plan so the HUD label is right
  const lastPlan = rep.events.filter(e => e[1] === 'plan' && e[0] <= a).pop();
  const events = (lastPlan ? [[a, ...lastPlan.slice(1)]] : []).concat(rep.events.filter(e => e[0] >= a && e[0] <= b));
  return { v: 1, title, header: rep.header, frames, events };
}

// ===================================================================== storage (IndexedDB, falls back to memory)
const mem = { replays: new Map(), clips: new Map() };
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise(res => {
    try {
      const rq = indexedDB.open('flashattack', 1);
      rq.onupgradeneeded = () => { const d = rq.result; d.createObjectStore('replays'); d.createObjectStore('clips'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  return dbp;
}
async function put(store, key, val) {
  mem[store].set(key, val);
  const d = await db(); if (!d) return;
  await new Promise(res => { try { const tx = d.transaction(store, 'readwrite'); tx.objectStore(store).put(val, key); tx.oncomplete = tx.onerror = tx.onabort = () => res(); } catch (e) { res(); } });
}
async function get(store, key) {
  if (mem[store].has(key)) return mem[store].get(key);
  const d = await db(); if (!d) return null;
  return new Promise(res => { try { const rq = d.transaction(store).objectStore(store).get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch (e) { res(null); } });
}
async function del(store, key) {
  mem[store].delete(key);
  const d = await db(); if (!d) return;
  await new Promise(res => { try { const tx = d.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); tx.oncomplete = tx.onerror = () => res(); } catch (e) { res(); } });
}
export const store = {
  saveReplay: (id, rep) => put('replays', id, rep), getReplay: id => get('replays', id), dropReplay: id => del('replays', id),
  saveClip: (id, clip) => put('clips', id, clip), getClip: id => get('clips', id), dropClip: id => del('clips', id),
};

// ===================================================================== playback
export class ReplayPlayer {
  constructor(rep, { R, sfx, onBanner }) {
    this.rep = rep; this.R = R; this.sfx = sfx; this.onBanner = onBanner;
    const h = rep.header;
    this.mapDef = MAPS.find(m => m.id === h.map) || MAPS[0];
    loadMap(this.mapDef); if (h.sites) for (const k of Object.keys(SITES)) if (!h.sites.includes(k)) delete SITES[k]; R.loadMap();
    this.t0 = rep.frames.length ? rep.frames[0].t / 100 : 0;
    this.t1 = rep.frames.length ? rep.frames[rep.frames.length - 1].t / 100 : 0;
    this.t = this.t0; this.speed = 1; this.playing = true; this.evI = 0; this.noFog = false;
    this.camMode = 'auto'; this.director = new Director(); this.free = new FreeCam();
    // the view: a Game-shaped object the renderer can draw (uses Game's canSee/smokeR/role)
    const v = this.view = Object.create(Game.prototype);
    Object.assign(v, { ents: [], bullets: [], nades: [], fires: [], smokes: [], drops: [], pings: [], feed: [], score: [0, 0], round: 1, phase: 'live', timer: 0,
      tutorial: false, atkTeam: 0, plan: { site: 'A' }, teamPlan: [null, null], map: this.mapDef, bomb: { state: 'none', x: 0, y: 0, t: 0, carrier: null, pulse: 0 },
      mode: h.mode || 'classic', cfg: h.cfg || MODES[h.mode] || MODES.classic, duelGun: h.duelGun, radio: [], orderFx: null, tileHp: new Map(), doors: new Map(), heat: { k: [], d: [] }, time: 0 });
    v.ents = h.ents.map(x => ({ ...x, x: 0, y: 0, ang: 0, vx: 0, vy: 0, walk: 0, recoil: 0, hitT: 0, r: 20, hp: 100, armor: 0, alive: true,
      slots: [null, { id: 'pip', mag: 0, res: 0 }], cur: 1, money: 0, blindT: 0, blindMax: 1, acting: null, actT: 0, actNeed: 3 }));
    this.follow = Math.max(0, h.playerIdx);
    v.player = v.ents[this.follow];
    this.rounds = rep.frames.reduce((a, f, i) => { if (!i || f.r !== rep.frames[i - 1].r) a.push({ r: f.r, t: f.t / 100 }); return a; }, []);
    this.seek(this.t0);
  }
  get followed() { return this.view.ents[this.follow]; }
  cycleFollow(step) { const n = this.view.ents.length; this.follow = (this.follow + step + n) % n; }
  frameAt(t) { // index of the last frame at or before t
    const F = this.rep.frames; let lo = 0, hi = F.length - 1; const T = t * 100;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (F[m].t <= T) lo = m; else hi = m - 1; }
    return lo;
  }
  seek(t) {
    this.t = Math.max(this.t0, Math.min(this.t1, t));
    const T = this.t * 100, E = this.rep.events; let i = 0;
    resetTiles(); this.view.radio = []; this.kd = this.view.ents.map(() => ({ k: 0, d: 0 }));
    while (i < E.length && E[i][0] < T) { const k = E[i][1]; if (k === 'plan') this.applyPlan(E[i][2]); else if (k === 'rnd') resetTiles(); else if (k === 'door') setTile(E[i][2], E[i][3], E[i][4] ? 'o' : 'd'); else if (k === 'break') setTile(E[i][2], E[i][3], ','); else if (k === 'kill') this.countKill(E[i][2], E[i][3]); i++; }
    this.evI = i; this.director.reset(); this.R.fx.length = 0; this.R.decals.length = 0; this.R.banner = null; this.R.vis.clear();
    this.build(0);
  }
  applyPlan(json) { try { const o = JSON.parse(json); this.view.teamPlan = o.tp; Object.assign(this.view.plan, o.plan); } catch (e) { /* ignore */ } }

  update(dt) {
    if (this.playing && this.t < this.t1) {
      const F = this.rep.frames, i = this.frameAt(this.t);
      let sp = this.speed;
      const nxt = F[i + 1];
      if (nxt && nxt.t / 100 - this.t > .6) this.t = nxt.t / 100; // jump over the skipped vote/buy time
      this.t = Math.min(this.t1, this.t + dt * sp);
      if (this.t >= this.t1) this.playing = false;
    }
    // events up to now (effects and sounds)
    const E = this.rep.events, T = this.t * 100;
    while (this.evI < E.length && E[this.evI][0] <= T) this.play(E[this.evI++]);
    this.build(dt);
    // the director peeks 3 seconds ahead for kills that are about to happen
    const v = this.view, up = [];
    for (let j = this.evI; j < E.length && E[j][0] <= T + 300; j++) if (E[j][1] === 'kill') up.push({ e: v.ents[E[j][2]], by: v.ents[E[j][3]], dt: (E[j][0] - T) / 100 });
    const W = this.mapDef.rows[0].length * 64, H = this.mapDef.rows.length * 64, f = this.free; f.x = Math.max(200, Math.min(W - 200, f.x)); f.y = Math.max(150, Math.min(H - 150, f.y));
    const subj = this.director.update(v, this.playing ? dt * this.speed : 0, up, this.viewArea);
    if (this.camMode === 'auto' && subj) v.player = subj;
    // following one player: the same framing, centred on them (highlights use this)
    if (this.camMode === 'player') { const f = this.followed.alive ? this.followed : v.player; if (f) { this.director.frame(v, f, up, this.viewArea); this.director.cur = this.director.cur || f; } }
  }
  countKill(vi, bi) { if (this.kd[vi]) this.kd[vi].d++; if (bi >= 0 && bi !== vi && this.kd[bi] && this.view.ents[bi].team !== this.view.ents[vi].team) this.kd[bi].k++; }
  get subject() { return this.camMode === 'auto' ? this.director.cur || this.view.player : this.view.player; }
  setMode(m) {
    if (m === 'player' && this.camMode === 'auto' && this.director.cur) this.follow = this.view.ents.indexOf(this.director.cur);
    if (m === 'free') { const s = this.subject || this.view.ents[0]; this.free.place(s.x, s.y); this.free.zoom = .85; }
    this.camMode = m;
  }

  // rebuild the view at time this.t, interpolating entity positions between snapshots
  build(dt) {
    const F = this.rep.frames; if (!F.length) return;
    const i = this.frameAt(this.t), f0 = F[i], f1 = F[Math.min(F.length - 1, i + 1)];
    const span = (f1.t - f0.t) / 100, a = span > 0 && span < .5 ? Math.max(0, Math.min(1, (this.t - f0.t / 100) / span)) : 0;
    const v = this.view, h = this.rep.header;
    v.time = this.t; for (const r of v.radio) r.t -= dt; v.radio = v.radio.filter(r => r.t > 0);
    v.phase = PHASES[f0.ph]; v.round = f0.r; v.ot = f0.ot || 0; v.timer = f0.tm / 10 - a * span; v.score = f0.s; v.atkTeam = f0.at;
    const N = 13;
    v.ents.forEach((e, k) => {
      const o = k * N, A = f0.e, B = f1.e;
      const lerp = j => A[o + j] + (B[o + j] - A[o + j]) * a;
      const nx = lerp(0), ny = lerp(1);
      if (dt > 0) { e.vx = (nx - e.x) / dt; e.vy = (ny - e.y) / dt; if (Math.hypot(e.vx, e.vy) > 2000) e.vx = e.vy = 0; } // no walk animation across seeks
      e.walk += Math.hypot(e.vx, e.vy) * dt * .045;
      e.x = nx; e.y = ny;
      let da = (B[o + 2] - A[o + 2]) / 100; da = Math.atan2(Math.sin(da), Math.cos(da));
      e.ang = A[o + 2] / 100 + da * a;
      e.hp = A[o + 3]; e.armor = A[o + 4];
      const fl = A[o + 5]; e.alive = !!(fl & 1); e.acting = fl & 2 ? 'plant' : fl & 4 ? 'defuse' : null;
      e.slots = [null, { id: WEPS[A[o + 6]] || 'pip', mag: A[o + 7], res: A[o + 8] }]; e.cur = 1;
      e.eqv = f0.eq ? f0.eq[k] : null; // older replays: estimated from what they're holding
      e.money = A[o + 9]; e.blindT = A[o + 10] / 10; e.blindMax = Math.max(1, e.blindT); e.actT = A[o + 11] / 10; e.actNeed = A[o + 12] / 10;
      e.recoil = Math.max(0, e.recoil - dt * 7); e.hitT -= dt;
    });
    const b = f0.b; Object.assign(v.bomb, { state: BOMB[b[0]], x: b[1], y: b[2], t: b[3] / 10, carrier: b[4] >= 0 ? v.ents[b[4]] : null, site: b[5] || null });
    v.bomb.pulse = Math.max(0, (v.bomb.pulse || 0) - dt * 3);
    // bullets move fast: push them forward from their snapshot along their heading
    const ahead = this.t - f0.t / 100;
    v.bullets = []; for (let j = 0; j < f0.bl.length; j += 5) {
      const ang = f0.bl[j + 2] / 100, w = WEAPONS[WEPS[f0.bl[j + 4]]] || WEAPONS.pip, sp = w.speed;
      v.bullets.push({ x: f0.bl[j] + Math.cos(ang) * sp * ahead, y: f0.bl[j + 1] + Math.sin(ang) * sp * ahead, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, team: f0.bl[j + 3], wid: WEPS[f0.bl[j + 4]] }); const bo = f0.bo, k = j / 5 * 3;
      if (bo && v.ents[bo[k]]) Object.assign(v.bullets[v.bullets.length - 1], { owner: v.ents[bo[k]], sx: bo[k + 1], sy: bo[k + 2] });
    }
    v.nades = []; for (let j = 0; j < f0.n.length; j += 3) v.nades.push({ type: NADES[f0.n[j]], x: f0.n[j + 1], y: f0.n[j + 2], z: f0.nz ? f0.nz[j / 3] || 0 : 0, spin: this.t * 8 });
    v.fires = []; for (let j = 0; j < f0.f.length; j += 2) { const F0 = h.fires[f0.f[j]]; if (F0) v.fires.push({ x: F0.x, y: F0.y, max: F0.max, seed: F0.seed / 10, t: f0.f[j + 1] / 10 - a * span, list: F0.cells.map(([x, y]) => ({ x, y })) }); }
    v.smokes = []; for (let j = 0; j < f0.sm.length; j += 5) v.smokes.push({ x: f0.sm[j], y: f0.sm[j + 1], t: f0.sm[j + 2] / 10 - a * span, max: f0.sm[j + 3] / 10, seed: f0.sm[j + 4] / 10, r: RULES.smokeRadius });
    v.drops = []; for (let j = 0; j < f0.d.length; j += 4) v.drops.push({ id: WEPS[f0.d[j]], x: f0.d[j + 1], y: f0.d[j + 2], ang: f0.d[j + 3] / 100 });
    v.pings = []; for (let j = 0; j < f0.pg.length; j += 8) v.pings.push({ x: f0.pg[j], y: f0.pg[j + 1], type: PINGS[f0.pg[j + 2]], site: f0.pg[j + 3] || null, team: f0.pg[j + 4], by: v.ents[f0.pg[j + 5]] || v.ents[0], t: f0.pg[j + 6] / 10, max: f0.pg[j + 7] / 10 });
    // kill feed: kills in the last 6 seconds
    const E = this.rep.events, T = this.t * 100; v.feed = [];
    for (let j = this.evI - 1; j >= 0 && E[j][0] > T - 600; j--) if (E[j][1] === 'kill') {
      const [, , vi, bi, wid] = E[j], vic = v.ents[vi], by = v.ents[bi];
      v.feed.unshift({ a: by ? by.name : '', at: by ? by.team : -1, b: vic.name, bt: vic.team, wid, t: 6 - (T - E[j][0]) / 100 });
      if (v.feed.length >= 5) break;
    }
    // whose eyes we see through: the followed player, or a living teammate of theirs
    let fo = this.followed;
    if (!fo.alive) fo = v.ents.find(e => e.alive && e.team === fo.team) || fo;
    v.player = fo;
  }

  // effects + sounds for one recorded event
  play(ev) {
    const [, type, ...d] = ev, R = this.R, sfx = this.sfx, v = this.view, E = i => v.ents[i];
    const cam = v.player || R.cam, vol = (x, y) => Math.max(0, 1 - Math.hypot(x - cam.x, y - cam.y) / 1500);
    const TEAMCOL = [['#3aa8ff', '#9fdcff', '#1f6fd1'], ['#ff4d6a', '#ffa3b1', '#c4264a']];
    switch (type) {
      case 'shot': { const e = E(d[0]), w = WEPS[d[1]]; if (!e) break; this.director.event('shot', e); e.recoil = 1; R.shot(e); const mz = R.muzzleAt(e) || { x: d[2], y: d[3] }; R.add({ kind: 'muzzle', x: mz.x, y: mz.y, off: mz.off, a: mz.a != null ? mz.a : e.ang, size: d[4] ? 9 : w === 'longshot' || w === 'thumper' || w === 'hammer' ? 34 : 22, life: .07 }); sfx.shot(w, (d[4] ? .4 : 1) * vol(e.x, e.y)); break; }
      case 'hit': { const e = E(d[0]); if (!e) break; this.director.event('hit', e, E(d[3])); e.hitT = .12; R.burst(e.x, e.y, 5, TEAMCOL[e.team][1], 200, 5, .3); if ((R.vis.get(e.id) ?? 1) > .3) R.text(e.x, e.y - 34, (d[2] ? 'CRIT ' : '') + d[1], d[2] ? '#ffd23f' : '#fff', d[2] ? 30 : 22); break; }
      case 'kill': { const e = E(d[0]), by = E(d[1]); if (!e) break; this.director.event('kill', e, by); this.countKill(d[0], d[1]); const tc = TEAMCOL[e.team];
        R.burst(e.x, e.y, 16, tc[0], 320, 9, .55); R.burst(e.x, e.y, 8, '#fff', 260, 6, .4); R.ring(e.x, e.y, 70, tc[1], .35, 12);
        R.decals.push({ x: e.x, y: e.y, r: 26, a: 1, color: tc[2] }); if (by && by.fx && by.fx !== 'pop' && by !== e) R.killFx(by.fx, e.x, e.y); sfx.kill(Math.max(.3, vol(e.x, e.y))); break; }
      case 'flash': if (!R.flashFx(d[0], d[1])) { R.ring(d[0], d[1], 260, '#fff', .45, 26); R.burst(d[0], d[1], 18, '#fff', 520, 8, .45); } sfx.flash(Math.max(.25, vol(d[0], d[1])), false); break;
      case 'boom': R.ring(d[0], d[1], d[2], '#ffb020', .5, 30); R.burst(d[0], d[1], d[3] ? 60 : 26, '#ff9d2e', d[3] ? 900 : 520, 14, .7); R.decals.push({ x: d[0], y: d[1], r: d[3] ? 110 : 60, a: 0, color: '#3b2f5c', scorch: true }); R.explosion(d[0], d[1], d[3] ? d[2] * 1.6 : d[2] * 2.2); R.shake = Math.max(R.shake, (d[3] ? 30 : 16) * vol(d[0], d[1])); sfx.boom(Math.max(.2, vol(d[0], d[1])), !!d[3]); break;
      case 'ignite': if (d[2]) sfx.hiss(.4); else { R.ring(d[0], d[1], RULES.fireRadius, '#ffb020', .4, 16); R.burst(d[0], d[1], 16, '#ff9d2e', 300, 8, .5); sfx.ignite(Math.max(.2, vol(d[0], d[1]))); } break;
      case 'smoke': R.burst(d[0], d[1], 12, '#dcd8ec', 260, 14, .6); sfx.smoke(Math.max(.2, vol(d[0], d[1]))); break;
      case 'extinguish': sfx.hiss(.4); break;
      case 'planted': this.onBanner('CHARGE PLANTED', `Site ${d[0]}`, '#ff4d6a', 2); sfx.planted(); break;
      case 'defused': sfx.defused(); break;
      case 'ninja': this.onBanner('NINJA DEFUSE!', `${E(d[0]) ? E(d[0]).name : ''} with ${d[1]} raider${d[1] > 1 ? 's' : ''} alive`, '#39b98a', 2.2); break;
      case 'beep': v.bomb.pulse = 1; sfx.beep(Math.max(.15, vol(d[0], d[1]))); break;
      case 'stab': { const e = E(d[0]); if (!e) break; R.add({ kind: 'slash', x: e.x, y: e.y, a: e.ang, size: 46, color: '#fff', life: .18 }); d[1] >= 0 ? sfx.stab(vol(e.x, e.y)) : sfx.slash(vol(e.x, e.y)); if (d[2]) R.text(e.x, e.y - 50, 'BACKSTAB!', '#ff4d6a', 28); break; }
      case 'throw': { const e = E(d[0]); this.director.event('nade', e); if (e && vol(e.x, e.y) > .3) sfx.throw(); break; }
      case 'step': { const e = E(d[0]); if (!e) break; const dist = Math.hypot(e.x - cam.x, e.y - cam.y); if (dist < 1100) sfx.step(Math.pow(1 - dist / 1100, 1.4) * .7, (e.x - cam.x) / 700, this.mapDef.theme.surface || 'sand', !!d[1]); break; }
      case 'defusing': sfx.defuseStart(.6); this.director.event('defuse', E(d[0])); break;
      case 'go': this.onBanner('GO GO GO!', `Round ${v.round}`, '#39b98a', 1.2); sfx.go(); break;
      case 'plan': this.applyPlan(d[0]); break;
      case 'rnd': resetTiles(); break;
      case 'door': setTile(d[0], d[1], d[2] ? 'o' : 'd'); if (vol((d[0] + .5) * 64, (d[1] + .5) * 64) > .15) sfx.door(vol((d[0] + .5) * 64, (d[1] + .5) * 64), !!d[2]); break;
      case 'break': { setTile(d[0], d[1], ','); const x = (d[0] + .5) * 64, y = (d[1] + .5) * 64; R.burst(x, y, 16, '#c98a4b', 380, 9, .6); sfx.splinter(Math.max(.25, vol(x, y))); break; }
      case 'radio': { const e = E(d[0]); if (e) { v.radio.push({ e, team: d[2], text: d[1], t: 5, all: !!d[3] }); if (v.radio.length > 6) v.radio.shift(); } break; }
      case 'roundend': { const [w, reason, s0, s1, mvp] = d; const why = { wipe: 'Team eliminated', time: 'Time ran out', defused: 'Charge defused', exploded: 'Charge detonated' }[reason];
        this.onBanner(w === 0 ? 'BLUE WINS THE ROUND' : 'RED WINS THE ROUND', `${why} · ${s0} – ${s1}`, w === 0 ? '#3aa8ff' : '#ff4d6a', 3, mvp); break; }
    }
  }
}
