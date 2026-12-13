// Flash Attack — bot brains: A* navigation, objective play, gunfights
import { random } from './rng.js';
import { TILE, WEAPONS, RULES, DIFFICULTY } from './config.js';
import { share, track, siteEvidence } from './knowledge.js';
import { winChance } from './odds.js';
import { attackEntrances, retakeEntrances } from './mapinfo.js';
import { MODES } from './modes.js';
import { newNade, stepNade, unstickNade, isSidearm } from './game.js';
import { MW, MH, currentMap, solid, los, SITES, SPAWNS, siteAt, tileAt, angDiff, rand, pick, passable } from './game.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// A* over the tile grid with a binary heap (maps are ~2.3k tiles, bots repath often)
export function findPath(sx, sy, gx, gy, avoid, extra) {
  const s = sy * MW + sx, g = gy * MW + gx;
  if (s === g || (solid(gx, gy) && tileAt(gx, gy) !== 'd')) return [];
  const N = MW * MH, cost = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const hn = [], hf = [];
  const push = (n, f) => {
    let i = hn.length; hn.push(n); hf.push(f);
    while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hn[i] = hn[p]; hf[i] = hf[p]; i = p; }
    hn[i] = n; hf[i] = f;
  };
  const pop = () => {
    const top = hn[0], n = hn.pop(), f = hf.pop();
    if (hn.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= hn.length) break;
        if (c + 1 < hn.length && hf[c + 1] < hf[c]) c++;
        if (hf[c] >= f) break;
        hn[i] = hn[c]; hf[i] = hf[c]; i = c;
      }
      hn[i] = n; hf[i] = f;
    }
    return top;
  };
  const h = i => Math.hypot((i % MW) - gx, ((i / MW) | 0) - gy);
  cost[s] = 0; push(s, h(s));
  while (hn.length) {
    const cur = pop();
    if (cur === g) break;
    if (done[cur]) continue; done[cur] = 1;
    const cx = cur % MW, cy = (cur / MW) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!passable(cx, cy, nx, ny) || (avoid && avoid(nx, ny))) continue;
      if (dx && dy && (!passable(cx, cy, cx + dx, cy) || !passable(cx, cy, cx, cy + dy) || tileAt(nx, ny) === 'd')) continue;
      const ni = ny * MW + nx, c = cost[cur] + (dx && dy ? 1.414 : 1) + (extra ? extra[ni] : 0);
      if (c < cost[ni]) { cost[ni] = c; from[ni] = cur; push(ni, c + h(ni)); }
    }
  }
  if (from[g] < 0) return [];
  const path = [];
  for (let i = g; i !== s; i = from[i]) path.push({ x: (i % MW + .5) * TILE, y: (((i / MW) | 0) + .5) * TILE });
  return path.reverse();
}

// Can a body-width circle walk the straight line?
function walkClear(x0, y0, x1, y1, g) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), n = Math.ceil(d / 16), r = 23;
  for (let i = 1; i <= n; i++) {
    const x = x0 + dx * i / n, y = y0 + dy * i / n;
    if (solid(Math.floor((x - r) / TILE), Math.floor((y - r) / TILE)) || solid(Math.floor((x + r) / TILE), Math.floor((y - r) / TILE)) ||
      solid(Math.floor((x - r) / TILE), Math.floor((y + r) / TILE)) || solid(Math.floor((x + r) / TILE), Math.floor((y + r) / TILE))) return false;
    const ct = tileAt(Math.floor(x / TILE), Math.floor(y / TILE));
    if ((ct === 's' && dy < 0) || (ct === 'n' && dy > 0)) return false; // one-way drops
    if (g && g.fires.length && g.fireAt(x, y)) return false;
  }
  return true;
}

// Where a grenade thrown now would go off: runs the game's own flight (game.js stepNade) on a copy, tick by tick,
// so it's exactly what will happen (arc over crates, bounces, fuse), then the same nudge off a crate top
export function predictNade(e, type, power, ang) {
  const n = newNade(e, type, power, ang), dt = 1 / 60;
  while (n.t > 0) stepNade(n, dt);
  unstickNade(n);
  return { x: n.x, y: n.y };
}
// Find a throw that lands a grenade within `tol` of a target, line of sight or not: banked off walls or lobbed
// over crates. Searches throw angles (out to ~50 degrees either side of straight at it) and strengths through the
// exact predictor: a coarse pass, then a finer one around the closest landing; the straightest throw that lands
// close enough wins. Cached per thrower tile, target tile and grenade type (a miss is cached too, so a bot doesn't
// search the same impossible throw every tick); a cached throw is re-checked from the thrower's exact spot.
// Fresh searches are rationed to one per game tick across all bots (the others retry next tick), so no frame
// ever does several.
const throwCache = new Map(), searchBudget = { tick: -1 };
export function findThrow(g, e, type, tx, ty, tol = 70) {
  const k = currentMap.id + type + (e.x / TILE | 0) + ',' + (e.y / TILE | 0) + '>' + (tx / TILE | 0) + ',' + (ty / TILE | 0);
  const land = (ang, power) => { const p = predictNade(e, type, power, ang); return { ang, power, x: p.x, y: p.y, d: Math.hypot(p.x - tx, p.y - ty) }; };
  if (throwCache.has(k)) { const t = throwCache.get(k); if (!t) return null; const r = land(t.ang, t.power); if (r.d <= tol) return r; }
  if (searchBudget.tick === g.tick) return null;
  searchBudget.tick = g.tick;
  if (throwCache.size > 4000) throwCache.clear();
  const base = Math.atan2(ty - e.y, tx - e.x);
  let best = null;
  for (let i = 0; i <= 12; i++) {                       // coarse: angles .14 apart, straightest first; strengths .1 apart
    const ang = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .14;
    for (let power = .35; power <= 1.001; power += .1) { const r = land(ang, Math.min(1, power)); if (!best || r.d < best.d - 1) best = r; }
    if (best.d <= tol * .5) break;                      // a straight-ish throw that's already close: stop widening
  }
  if (best.d > tol) for (const da of [-.07, 0, .07]) for (const dp of [-.05, 0, .05]) { // fine: around the closest
    const r = land(best.ang + da, Math.max(.35, Math.min(1, best.power + dp))); if (r.d < best.d) best = r;
  }
  const hit = best.d <= tol ? best : null;
  throwCache.set(k, hit && { ang: hit.ang, power: hit.power });
  return hit;
}
// Where to shoot blind (see the call at the end of think), or null. A spot qualifies when it's a fresh sighting
// (or a sound from the last 1.5 s) within the gun's range that we can't see: behind 1-2 tiles of wood with a gun
// that goes through wood, or inside / behind a smoke with clear walls between. Fires in 0.5 s bursts with a 1.2 s
// gap, and only with half a magazine or more.
function wallbangAt(g, e, w, slot) {
  const ai = e.ai;
  if (ai.target || slot.mag < w.mag * .5 || w.pellets > 1 || e.acting) return null;
  const L = ai.lastSeenT > 0 && ai.lastSeen ? ai.lastSeen : ai.heard && g.time - ai.heard.t < 1.5 ? ai.heard : null;
  if (!L) return null;
  const d = Math.hypot(L.x - e.x, L.y - e.y);
  if (d < 80 || d > w.range * .9 || g.canSee(e.x, e.y, L.x, L.y)) return null;
  const wood = (w.pen || 0) >= .5 ? woodBetween(e.x, e.y, L.x, L.y) : 0;
  const smoke = los(e.x, e.y, L.x, L.y) && g.smokes.length > 0;  // clear walls, but a smoke hides them
  if (!(wood >= 1 && wood <= 2) && !smoke) return null;
  if (g.time > (ai.bangUntil || 0) + 1.2) ai.bangUntil = g.time + .5;
  return L;
}
// The attack's execute (see the call in think): runs for a raider bot that's still waiting its turn after GO
function execute(g, e, c) {
  const P = g.plan, ai = e.ai, b = g.bomb;
  if (!P || !P.go || P.rush || P.goT == null || b.state === 'planted' || P.fakeOn || b.carrier === e || !SITES[P.site]) return;
  if (g.time > P.goT + Math.max(1.5, ai.goWait || 0) || ai.executed) return;
  const used = P.utilUsed || (P.utilUsed = new Set()), site = SITES[P.site];
  const spots = coverSpots(P.site, 'def').filter(p => !used.has(p.x + ',' + p.y));
  // my way in: a point a couple of tiles from me toward the site
  const a = Math.atan2(site.cy - e.y, site.cx - e.x), way = { x: e.x + Math.cos(a) * 140, y: e.y + Math.sin(a) * 140 };
  let choice = null;
  if (e.smoke > 0) { const sp = spots.find(p => los(p.x, p.y, way.x, way.y) && Math.hypot(p.x - e.x, p.y - e.y) < 700); const t = sp && findThrow(g, e, 'smoke', sp.x, sp.y, 90); if (t) choice = { type: 'smoke', sp, t }; }
  if (!choice && e.molly > 0) { const sp = spots.find(p => Math.hypot(p.x - e.x, p.y - e.y) < 600); const t = sp && findThrow(g, e, 'molly', sp.x, sp.y, 80); if (t && mollySafe(g, e, t)) choice = { type: 'molly', sp, t }; }
  if (!choice) return;
  ai.executed = true; used.add(choice.sp.x + ',' + choice.sp.y);
  c.throw = choice.type; c.throwAng = choice.t.ang; c.power = choice.t.power;
  if (choice.type === 'smoke') ai.smoked = true;
}
// Where an enemy grenade in flight will go off (worked out once per grenade and shared: its flight is fixed)
function nadePop(n) {
  if (!n._pop) { const m = { ...n }; while (m.t > 0) stepNade(m, 1 / 60); n._pop = { x: m.x, y: m.y }; }
  return n._pop;
}
// The straight line between two points crosses wood (crates, planks, doors) but no walls: 1 or 2 wooden tiles
// means a gun with decent penetration can shoot through it
function woodBetween(x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 16), seen = new Set();
  for (let i = 1; i < n; i++) {
    const tx = Math.floor((x0 + (x1 - x0) * i / n) / TILE), ty = Math.floor((y0 + (y1 - y0) * i / n) / TILE), t = tileAt(tx, ty);
    if (t === '#') return 0;
    if (t === 'c' || t === 'p' || t === 'd') seen.add(tx + ',' + ty);
  }
  return seen.size;
}
// How long a flash popping at p would blind v if v keeps facing the way they face now (same maths as Game.flashBang)
function blindFor(g, v, p) {
  const d = Math.hypot(v.x - p.x, v.y - p.y);
  if (d > 820 || !g.canSee(p.x, p.y, v.x, v.y)) return 0;
  let dur = .7 + 2.9 * (1 - d / 820);
  const off = Math.abs(angDiff(Math.atan2(p.y - v.y, p.x - v.x), v.ang));
  if (off > 2.4 && d > 90) dur *= .12; else if (off > 1.9 && d > 90) dur *= .45;
  return dur;
}
// no teammate (other than the thrower, who turns away) would be blinded for more than a second
const flashSafe = (g, e, p) => !g.ents.some(o => o !== e && o.alive && o.team === e.team && blindFor(g, o, p) > 1);
// grenades hurt teammates (bullets don't): a molotov mustn't land on the thrower or a teammate,
// and a frag mustn't go off near either (frag radius 230, plus room for them to move before it pops)
const nearMate = (g, e, p, r) => g.ents.some(o => o !== e && o.alive && o.team === e.team && Math.hypot(o.x - p.x, o.y - p.y) < r);
const mollySafe = (g, e, p) => Math.hypot(p.x - e.x, p.y - e.y) > RULES.fireRadius + 40 && !nearMate(g, e, p, RULES.fireRadius + 50);
const fragSafe = (g, e, p) => Math.hypot(p.x - e.x, p.y - e.y) > 250 && !nearMate(g, e, p, 290);

// A bot hears an enemy (running footsteps, gunfire, a grenade going off). It turns toward the sound if it isn't
// already fighting, keeps looking that way for a few seconds while it holds, and tells the team roughly where
// (the further away, the rougher). Each sound source is passed on at most once a second per listener.
export function hear(g, o, s, kind, x = s.x, y = s.y) {
  const ai = o.ai; if (!ai || !o.alive) return;
  const j = Math.hypot(x - o.x, y - o.y) * .1, hx = x + rand(-j, j), hy = y + rand(-j, j);
  if (!ai.target) { ai.alert = Math.atan2(hy - o.y, hx - o.x); ai.alertT = 0; }
  ai.heard = { x: hx, y: hy, t: g.time };
  const sent = ai.heardShare || (ai.heardShare = {});
  if (sent[s.id] == null || g.time - sent[s.id] > 1) { sent[s.id] = g.time; share(g, o, s, kind === 'nade' ? 'nade' : 'heard', hx, hy); }
}
// A callout reaches the rest of the team: bots nearby that aren't fighting look there and go to check it
// (the same thing a human's enemy ping does, just after the radio delay)
export function onArrive(g, team, m) {
  for (const o of g.ents) {
    if (!o.alive || !o.ai || o.team !== team || o === m.from || o.ai.target || Math.hypot(o.x - m.x, o.y - m.y) > 1100) continue;
    o.ai.lastSeen = { x: m.x, y: m.y }; o.ai.lastSeenT = 3; o.ai.alert = Math.atan2(m.y - o.y, m.x - o.x); o.ai.alertT = 0;
  }
}
// How much a bot wants to shoot this enemy rather than another one it can see: whoever is aiming at it,
// whoever is planting or defusing, whoever is closest, someone known to be hurt; it sticks with its current
// target (switching costs a fresh reaction) and slightly prefers one a teammate is already shooting
function threatScore(g, e, o, d) {
  let s = -d / 500;
  if (Math.abs(angDiff(Math.atan2(e.y - o.y, e.x - o.x), o.ang)) < .3) s += 1.2;
  if (o.acting) s += 2;
  if (g.bomb.carrier === o) s += .5;
  const tr = track(g, e.team, o); if (tr && tr.hp != null) s += (1 - tr.hp / 100) * .8;
  if (o === e.ai.target) s += .8;
  if (g.ents.some(m => m !== e && m.alive && m.team === e.team && m.ai && m.ai.target === o)) s += .3;
  return s;
}

export function resetBot(g, e) {

  const home = g.role(e) === 'def' ? 1.04 : 1; // guards know their ground
  const diff = e.botSkill ? e.botSkill : g.player && e.team !== g.player.team ? (DIFFICULTY[g.difficulty] || DIFFICULTY.normal).skill : 1;
  e.ai = {
    ctrl: { mx: 0, my: 0, aimAng: e.ang, fire: false, reload: false, swap: false, throw: null, action: false, power: 1 },
    site: null, float: false, rot: false, mid: false, group: null, target: null, react: 0, scanT: random() * .1, aimErr: 0, aimErrT: 0,
    lastSeen: null, lastSeenT: 0, strafe: random() < .5 ? 1 : -1, strafeT: 0, nadeCd: rand(2, 6),
    path: null, pathKey: '', repathT: 0, stuckT: 0, sx: e.x, sy: e.y, holdSpot: null, holdSite: null, sweep: random() * 6,
    alert: null, skill: (e.botSkill ? rand(.9, 1.1) : rand(.75, 1.25)) * home * diff, peekDelay: rand(0, 1.5),
  };
}

// Pick a spot near the site and work out which way the enemy will walk in from:
// a few tiles along the route from that spot toward the enemy spawn.
// Good places to hold a site from: next to a crate or wall, with a view of the site,
// back from the doorway the enemy walks in through, and preferably off the site itself.
// Ranked once per map, site and side.
const coverCache = new Map();
function coverSpots(siteId, role) {
  const k = currentMap.id + ':cover:' + siteId + role;
  if (coverCache.has(k)) return coverCache.get(k);
  const s = SITES[siteId], sp = SPAWNS[role === 'def' ? 'atk' : 'def'], t = sp[(sp.length / 2) | 0];
  const route = findPath(t.x, t.y, Math.floor(s.cx / TILE), Math.floor(s.cy / TILE));
  const entry = route.find(n => Math.hypot(n.x - s.cx, n.y - s.cy) < 8 * TILE) || { x: s.cx, y: s.cy };
  const out = [];
  const cx = Math.floor(s.cx / TILE), cy = Math.floor(s.cy / TILE);
  for (let y = cy - 9; y <= cy + 9; y++) for (let x = cx - 9; x <= cx + 9; x++) {
    if (solid(x, y) || tileAt(x, y) === 'v') continue;
    const px = (x + .5) * TILE, py = (y + .5) * TILE, d = Math.hypot(px - s.cx, py - s.cy);
    if (d < 1.5 * TILE || d > 8.5 * TILE || !los(px, py, s.cx, s.cy)) continue;
    if (Math.hypot(px - entry.x, py - entry.y) < 3 * TILE) continue;       // not in the doorway
    let crates = 0, walls = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const c = tileAt(x + dx, y + dy);
      if (c === 'c') crates++; else if (c === '#' && (!dx || !dy)) walls++;
    }
    if (!crates && !walls) continue;                                       // nothing to hide against
    const score = crates * 3 + Math.min(walls, 2) + (los(px, py, entry.x, entry.y) ? 2 : 0) - (siteAt(px, py) === siteId ? 3 : 0);
    out.push({ x: px, y: py, score });
  }
  out.sort((a, b) => b.score - a.score);
  const top = out.slice(0, 14);
  coverCache.set(k, top.length ? top : s.hold);
  return coverCache.get(k);
}

// Claim the best free spot from a ranked list (teammates don't stack on one crate)
function claimSpot(g, choices, ranked, team) {
  const dz = g.danger && team != null ? g.danger[team] : null;
  const unsafe = c => dz && dz[Math.floor(c.y / TILE) * MW + Math.floor(c.x / TILE)] > 2.5;
  let free = choices.filter(c => !g.claimed.has(c.x + ',' + c.y) && !unsafe(c));
  if (!free.length) free = choices.filter(c => !g.claimed.has(c.x + ',' + c.y));
  const pool = free.length ? free : choices;
  const s = ranked ? pool[Math.floor(Math.pow(random(), 1.6) * Math.min(pool.length, 6))] : pick(pool);
  g.claimed.add(s.x + ',' + s.y);
  return s;
}

function holdSpotFor(g, e, siteId, choices, ranked = false) {
  const ai = e.ai;
  if (ai.holdSite !== siteId || !ai.holdSpot) {
    if (!g.claimed) g.claimed = new Set();
    ai.holdSite = siteId;
    let pool = choices;
    if (!pool && e.persona === 'sniper' && SITES[siteId]) { const s = SITES[siteId]; pool = coverSpots(siteId, g.role(e)).slice().sort((a, b) => Math.hypot(b.x - s.cx, b.y - s.cy) - Math.hypot(a.x - s.cx, a.y - s.cy)).slice(0, 4); } // snipers sit deep
    ai.holdSpot = pool ? claimSpot(g, pool, ranked || !choices, e.team) : claimSpot(g, coverSpots(siteId, g.role(e)), true, e.team);
    const sp = SPAWNS[g.role(e) === 'atk' ? 'def' : 'atk'], t = sp[(sp.length / 2) | 0];
    const path = findPath(Math.floor(ai.holdSpot.x / TILE), Math.floor(ai.holdSpot.y / TILE), t.x, t.y);
    ai.watch = path.length ? path[Math.min(path.length - 1, 5 + ((random() * 4) | 0))] : null;
    ai.watchEnt = null;
    // guards on a site split the raiders' ways in between them: each watches the nearest-to-the-raiders entrance
    // (from mapinfo) that no teammate on this site is already watching and that it can see from its spot
    if (g.role(e) === 'def' && SITES[siteId] && !ai.noWatchSplit) {
      const hs = ai.holdSpot, mine = g.ents.filter(o => o !== e && o.alive && o.team === e.team && o.ai && o.ai.holdSite === siteId).map(o => o.ai.watchEnt);
      const ent = attackEntrances(siteId).slice(0, 4).find(n => !mine.includes(n.id) && los(hs.x, hs.y, n.x, n.y));
      if (ent) { ai.watchEnt = ent.id; ai.watch = los(hs.x, hs.y, ent.out.x, ent.out.y) ? { x: ent.out.x, y: ent.out.y } : { x: ent.x, y: ent.y }; }
    }
    // pre-aim where the human has killed this team from before
    const hs = ai.holdSpot, learnt = g.read && g.read.kills.filter(k => k.team === e.team && Math.hypot(k.x - hs.x, k.y - hs.y) < 900 && Math.hypot(k.x - hs.x, k.y - hs.y) > 120 && los(hs.x, hs.y, k.x, k.y));
    if (learnt && learnt.length) { const k = learnt[learnt.length - 1]; ai.watch = { x: k.x, y: k.y }; ai.preaim = true; }
  }
  return ai.holdSpot;
}

// Points along the route from one spawn toward a target, cached per map
const routeCache = new Map();
function route(key, from, tx, ty, a, b) {
  const k = currentMap.id + ':' + key;
  if (!routeCache.has(k)) {
    const s = from[(from.length / 2) | 0], path = findPath(s.x, s.y, tx, ty);
    routeCache.set(k, path.slice(Math.floor(path.length * a), Math.max(1, Math.floor(path.length * b))));
  }
  return routeCache.get(k);
}
// where a fake gathers: a few tiles short of the site on the raiders' way in
function stageSpots(siteId) {
  const s = SITES[siteId], tx = Math.floor(s.cx / TILE), ty = Math.floor(s.cy / TILE);
  const k = currentMap.id + ':stage' + siteId;
  if (!routeCache.has(k)) {
    const sp = SPAWNS.atk[(SPAWNS.atk.length / 2) | 0], path = findPath(sp.x, sp.y, tx, ty), end = Math.max(0, path.length - 9);
    routeCache.set(k, path.slice(Math.max(0, end - 3), end + 1));
  }
  return routeCache.get(k);
}
// where a guard falls back to from a site: about 11 tiles back along the guards' way in from their spawn
function fallbackSpot(siteId) {
  const k = currentMap.id + ':fallback' + siteId;
  if (!routeCache.has(k)) {
    const s = SITES[siteId], sp = SPAWNS.def[(SPAWNS.def.length / 2) | 0];
    const path = findPath(sp.x, sp.y, Math.floor(s.cx / TILE), Math.floor(s.cy / TILE));
    routeCache.set(k, path.length > 13 ? path[path.length - 12] : path[0] || null);
  }
  return routeCache.get(k);
}
// a forward spot in mid, a bit under halfway from the guards' spawn to the raiders'
function midSpots() {
  const t = SPAWNS.atk[(SPAWNS.atk.length / 2) | 0];
  return route('mid', SPAWNS.def, t.x, t.y, .36, .44);
}
// Mid itself: the middle stretch of the walk between the two spawns, as reached from one side
// (raiders taking mid, guards rushing it)
function midControlSpots(role) {
  const other = SPAWNS[role === 'atk' ? 'def' : 'atk'], t = other[(other.length / 2) | 0];
  return route('ctl' + role, SPAWNS[role], t.x, t.y, .44, .56);
}
export function midControlSpot(role) { const m = midControlSpots(role); return m.length ? m[(m.length / 2) | 0] : null; }
// Timings written for a mode's normal round length ("lurk for the first 40 s") scale with the round-time setting
// (1 at the normal length, so default games are unchanged)
const roundScale = g => { const base = MODES[g.mode] && MODES[g.mode].roundTime; return base ? g.cfg.roundTime / base : 1; };
const nearestSite = e => Object.values(SITES).reduce((a, s) => Math.hypot(e.x - s.cx, e.y - s.cy) < Math.hypot(e.x - a.cx, e.y - a.cy) ? s : a).id;

// a better gun lying nearby that's worth a short detour
function lootFor(g, e) {
  if (!g.drops.length) return null;
  const mine = e.slots[0] ? WEAPONS[e.slots[0].id].price : 0;
  let best = null, bd = g.phase === 'end' ? 1400 : 480; // round won: go and pick up what they dropped
  // a pistol is only worth the walk when your own is nearly dry
  const side = e.slots[1], sideLow = !side || side.mag + side.res < WEAPONS[side.id].mag;
  for (const d of g.drops) {
    const dd = Math.hypot(d.x - e.x, d.y - e.y); if (dd >= bd) continue;
    if (isSidearm(d.id) ? sideLow && d.mag + d.res > 0 : WEAPONS[d.id].price > mine) { bd = dd; best = d; }
  }
  return best;
}

// After planting: covered spots a few tiles back that can still see the charge, to play the timer from
// A post-plant spot for this raider that looks at the charge from a different side than its teammates'
// (at least ~60 degrees apart around it), so a retake can't clear them all from one angle
function postSpotFor(g, e) {
  const ai = e.ai, b = g.bomb;
  if (ai.holdSite === 'post' && ai.holdSpot) return ai.holdSpot;
  const bear = p => Math.atan2(p.y - b.y, p.x - b.x), all = postSpots(g);
  const taken = g.ents.filter(o => o !== e && o.alive && o.team === e.team && o.ai && o.ai.holdSite === 'post' && o.ai.holdSpot).map(o => bear(o.ai.holdSpot));
  const spread = all.filter(p => taken.every(a => Math.abs(angDiff(bear(p), a)) > 1.05));
  return holdSpotFor(g, e, 'post', spread.length ? spread : all, true);
}
function postSpots(g) {
  const b = g.bomb;
  if (b.postSpots) return b.postSpots;
  const cand = coverSpots(b.site, 'atk').concat(SITES[b.site].hold);
  let out = cand.filter(p => { const d = Math.hypot(p.x - b.x, p.y - b.y); return d > 180 && d < 600 && los(p.x, p.y, b.x, b.y); });
  if (out.length < 3) out = cand.filter(p => los(p.x, p.y, b.x, b.y));
  return (b.postSpots = out.length ? out : [{ x: b.x, y: b.y }]);
}

// Tuning knob for how readily bots save (the sim's A/B runs vary it)
export const SAVE = { scale: 1 };
// Tuning knob for the gaps between players going in on a hit (entry 0, support .5s, traders 1s, carrier 2s, times this)
export const GO = { scale: 1 };
// How bad the odds must get before this bot saves its gun instead of playing on (0 = never save).
// Saving only makes sense when the gun is worth keeping and money still matters after this round.
function saveThreshold(g, e) {
  const C = g.cfg, gun = e.slots[0] ? WEAPONS[e.slots[0].id].price : 0;
  if (!C.buy || gun < 1500 || e.ai.noSave) return 0;           // no shop (retakes), a cheap gun, or told to go
  const mine = g.score[e.team], theirs = g.score[1 - e.team];
  if (!g.ot && (g.round === C.swapAfter || theirs >= C.winScore - 1)) return 0; // guns and money are wiped after this one
  let thr = .1 + .15 * Math.min(1, gun / 4200);                // an SMG ~.16 .. the Longshot .25
  const streak = (g.lossStreak && g.lossStreak[e.team]) || 0;
  const lossPay = Math.min(RULES.lossMax, RULES.lossReward + RULES.lossStep * streak);
  if (e.money + lossPay >= gun + 1000) thr *= .5;              // could buy it all back next round anyway
  if (!g.ot && mine >= C.winScore - 1) thr *= .5;              // one round from winning the match: play for it
  if (g.role(e) === 'atk' && g.bomb.state === 'planted') thr *= .6; // the charge is down: the clock is on our side
  return thr * SAVE.scale;
}

// Save or play on, re-checked about once a second by every bot from what its team knows. A bot saves when its
// team's chance of winning drops below its threshold, and only goes back in once the odds are clearly better
// (so it doesn't flip back and forth). The last one alive who plays on is clutching.
// Saving means running to a hidden corner away from the enemy to keep the gun for next round.
function standFor(g, e) {
  const ai = e.ai, b = g.bomb;
  const foes = g.ents.filter(o => o.alive && o.team !== e.team);
  if (!foes.length || g.phase !== 'live') return null;
  const mates = g.ents.filter(o => o.alive && o.team === e.team).length;
  if (g.time >= (ai.standT || 0)) {
    ai.standT = g.time + 1;
    const p = winChance(g, e.team, e.team), thr = saveThreshold(g, e), was = ai.stand;
    // only worth considering when outnumbered or when the clock makes the objective impossible
    const run = RULES.speed * .95, role = g.role(e), site = SITES[g.plan && g.plan.site];
    const noTime = role === 'atk' ? b.state !== 'planted' && site && g.timer < Math.hypot((b.state === 'carried' && b.carrier ? b.carrier : b).x - site.cx, (b.state === 'carried' && b.carrier ? b.carrier : b).y - site.cy) * 1.45 / run + RULES.plantTime
      : b.state === 'planted' && g.ents.every(o => !o.alive || o.team !== e.team || cantDefuse(g, o));
    const save = thr > 0 && (mates < foes.length || noTime) && (was === 'save' ? p < thr + .15 : p < thr);
    ai.stand = save ? 'save' : mates === 1 ? 'clutch' : null;
    ai.odds = p;
    if (save && was !== 'save') { g.say(e, 'saveWhy', { n: foes.length, m: mates }, { delay: .4 }); ai.path = null; ai.hide = null; }
    else if (!save && was === 'save') { g.say(e, 'recommit', {}, { delay: .3 }); ai.path = null; }
  }
  if (ai.stand !== 'save') return null;
  // re-pick the hiding place if it's been found or an enemy is heading that way
  const h = ai.hide;
  if (!h || foes.some(o => Math.hypot(o.x - h.x, o.y - h.y) < 420 || (los(o.x, o.y, h.x, h.y) && Math.hypot(o.x - h.x, o.y - h.y) < 900))) ai.hide = hideSpot(g, e, foes);
  const d = Math.hypot(ai.hide.x - e.x, ai.hide.y - e.y);
  return { x: ai.hide.x, y: ai.hide.y, mode: 'save', ninja: d < 320 }; // run to get clear, creep the last bit so they don't hear you settle in
}
// Hiding places: corners and nooks (two or more walls / crates around) and vents, cached per map
const hideCache = new Map();
function hideSpots() {
  const k = currentMap.id;
  if (hideCache.has(k)) return hideCache.get(k);
  const out = [];
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    if (solid(x, y) || tileAt(x, y) === 'w' || tileAt(x, y) === 'n' || tileAt(x, y) === 's') continue;
    let cover = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (solid(x + dx, y + dy)) cover++;
    if (tileAt(x, y) === 'v' || cover >= 2) out.push({ x: (x + .5) * TILE, y: (y + .5) * TILE, vent: tileAt(x, y) === 'v' });
  }
  hideCache.set(k, out);
  return out;
}
function hideSpot(g, e, foes) {
  const b = g.bomb, blast = b.state === 'planted' ? 500 : 0; // the charge hurts out to 420
  let best = null, bs = -1e9;
  for (const p of hideSpots()) {
    const me = Math.hypot(p.x - e.x, p.y - e.y);
    if (me > 2200) continue;
    if (blast && Math.hypot(p.x - b.x, p.y - b.y) < blast) continue;
    let near = 1e9, seen = 0;
    for (const o of foes) { const d = Math.hypot(p.x - o.x, p.y - o.y); near = Math.min(near, d); if (d < 1100 && los(o.x, o.y, p.x, p.y)) seen++; }
    const sc = Math.min(near, 1500) - me * .45 - seen * 900 + (p.vent ? 250 : 0) + random() * 120;
    if (sc > bs) { bs = sc; best = p; }
  }
  return best || { x: e.x, y: e.y };
}

// Where this raider waits before the hit: on its own route to its spot on the site, about 8 tiles
// short of the site (so bots coming in through different doors each wait at their own door)
function stageFor(e, site, dest) {
  const ai = e.ai, key = site.id + ':' + Math.round(dest.x) + ',' + Math.round(dest.y);
  if (ai.stageKey !== key) {
    ai.stageKey = key; ai.stageSpot = null;
    const path = findPath(Math.floor(e.x / TILE), Math.floor(e.y / TILE), Math.floor(dest.x / TILE), Math.floor(dest.y / TILE));
    const R = 8 * TILE, i = path.findIndex(n => Math.hypot(n.x - site.cx, n.y - site.cy) < R);
    if (i > 0) { const n = path[Math.max(0, i - 1 - (e.id % 2))]; ai.stageSpot = { x: n.x, y: n.y }; }
  }
  if (ai.stageSpot) ai.staged = Math.hypot(ai.stageSpot.x - e.x, ai.stageSpot.y - e.y) < 110;
  else ai.staged = true; // already inside the ring: nothing to wait for
  return ai.stageSpot;
}
// Is the hit on? Once every raider bot is in position, or the fight has started near the site,
// or the human raider is already going in, or it's getting late. Decided once per round.
function hitGo(g, team) {
  const P = g.plan;
  if (P.go) return true;
  if (P.fakeOn) return false;
  const elapsed = g.cfg.roundTime - g.timer, sites = Object.values(SITES);
  const nearSite = (x, y, r) => sites.some(s => Math.hypot(x - s.cx, y - s.cy) < r);
  const raiders = g.ents.filter(o => o.alive && o.team === team);
  const bots = raiders.filter(o => o.ai && !o.ai.midRole && !(o.ai.holdSite && o.ai.holdSite.startsWith('lurk')));
  const why = elapsed > g.cfg.roundTime * .42 ? 'late'
    : raiders.some(o => o.isPlayer && nearSite(o.x, o.y, 7 * TILE)) ? 'human'
    : bots.some(o => o.ai.target && nearSite(o.x, o.y, 5.5 * TILE)) ? 'contact'   // someone's already fighting on the site: commit
    : bots.length && bots.every(o => o.ai.staged || o.ai.target) ? 'ready' : null;
  // a human raider on their way in on another route: wait for them too (up to 15s), and tell them
  const human = raiders.find(o => o.isPlayer);
  // (you're in position if you're close to the site, or standing with a teammate who's in position)
  const humanSet = human && (nearSite(human.x, human.y, 13 * TILE) || bots.some(o => o.ai.staged && Math.hypot(o.x - human.x, o.y - human.y) < 5 * TILE));
  if (why === 'ready' && human && !humanSet) {
    if (P.readyT == null) { P.readyT = g.time; g.say(bots[0], 'ready', { site: P.site }, { force: true }); }
    if (g.time - P.readyT < 10) return false;
  }
  if (!why) return false;
  P.go = true; P.goWhy = why; P.goT = g.time;
  // going in: the entry player first, support right behind (flashing), the rest a second later to trade,
  // the charge carrier last once someone's on the site (unless there's nobody else)
  const carrier = g.bomb.carrier, pool = bots.filter(o => o !== carrier);
  const lead = pool.find(o => o.persona === 'entry') || pool.find(o => o.persona !== 'support') || pool[0];
  for (const o of bots) o.ai.goWait = o === lead ? 0 : o === carrier ? (pool.length ? 2 : 0) : o.persona === 'support' ? .5 : 1;
  if (why === 'ready' && bots.length > 1) g.say(bots[0], 'go');
  for (const o of bots) o.ai.path = null;
  return true;
}

// The other side is down to one player who's hiding to save their gun: a bot or two with a good gun
// and the numbers on their side go and hunt them down (deny the save); the rest keep playing the objective.
function hunting(g, e) {
  const ai = e.ai, b = g.bomb, role = g.role(e), foes = g.ents.filter(o => o.alive && o.team !== e.team);
  if (foes.length !== 1) { ai.hunt = null; return null; }
  const f = foes[0], dSite = Math.min(...Object.values(SITES).map(s => Math.hypot(f.x - s.cx, f.y - s.cy)));
  const saving = f.ai ? f.ai.stand === 'save'
    : role === 'def' ? b.state !== 'planted' && g.timer < 45 * roundScale(g) && dSite > 12 * TILE   // a human raider hanging back late
    : b.state === 'planted' && b.t < 22 && Math.hypot(f.x - b.x, f.y - b.y) > 12 * TILE; // a human guard not coming for the charge
  if (!saving) return null;
  if (ai.hunt == null) {
    const mates = g.ents.filter(o => o.alive && o.team === e.team), n = mates.length;
    const val = o => o.slots[0] ? WEAPONS[o.slots[0].id].price : 0, mine = val(e), theirs = val(f);
    // nothing to lose: we're on pistols / cheap guns and they're sitting on a rifle - go and take it
    const prize = mine < 1500 && theirs >= 2300;
    const already = mates.filter(o => o.ai && o.ai.hunt === true).length, max = prize ? n - 1 : n >= 4 ? 2 : n >= 2 ? 1 : 0;
    const good = prize ? e.hp > 30 : e.hp > 45 && (mine >= 1500 || (!theirs && e.hp > 60)); // a real gun, or they've only got a pistol too
    const keen = prize ? .85 : e.persona === 'entry' ? .75 : e.persona === 'anchor' ? .25 : .5;
    ai.hunt = good && already < max && b.carrier !== e && random() < keen;
    if (ai.hunt) g.say(e, 'hunt', {}, { delay: .5 });
  }
  if (!ai.hunt) return null;
  // they don't know where the saver went: start from where the team last saw them and clear
  // hiding places outward from there (the team shares which ones are cleared); a fresh sighting resets it
  const mates = g.ents.filter(o => o.alive && o.team === e.team && o.ai);
  const fresh = mates.map(o => o.ai).filter(a => a.lastSeen && a.lastSeenT > 0).sort((p, q) => q.lastSeenT - p.lastSeenT)[0];
  const H = g.hunt && g.hunt.team === e.team && g.hunt.f === f ? g.hunt : (g.hunt = { team: e.team, f, from: null, t0: g.time, done: new Set() });
  if (fresh) { H.from = { x: fresh.lastSeen.x, y: fresh.lastSeen.y }; H.t0 = g.time; H.done.clear(); ai.huntAt = null; }
  if (!H.from) { const a = random() * 6.283, r = rand(250, 650); H.from = { x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r }; } // a rough idea where they ran
  const near = (p, q, r) => Math.hypot(p.x - q.x, p.y - q.y) < r;
  if (ai.huntAt && (near(ai.huntAt, e, 70) || (near(ai.huntAt, e, 320) && los(e.x, e.y, ai.huntAt.x, ai.huntAt.y)))) { H.done.add(ai.huntAt.k); ai.huntAt = null; }
  if (!ai.huntAt || H.done.has(ai.huntAt.k)) {
    const R = 5 * TILE + (g.time - H.t0) * 40;  // the search spreads out the longer it goes
    const opts = hideSpots().filter(p => near(p, H.from, R) && !H.done.has(p.x + ',' + p.y) && !mates.some(o => o !== e && o.ai.huntAt && o.ai.huntAt.k === p.x + ',' + p.y));
    const p = opts.length ? opts.reduce((a, q) => Math.hypot(q.x - e.x, q.y - e.y) + random() * 200 < Math.hypot(a.x - e.x, a.y - e.y) ? q : a) : H.from;
    ai.huntAt = { x: p.x, y: p.y, k: p.x + ',' + p.y };
  }
  return { x: ai.huntAt.x, y: ai.huntAt.y, mode: 'hunt' };
}

// Who defuses on a retake (kept for the round while they're alive and can still make it): a human already on it
// means nobody; otherwise a bot with a kit, nearest first
function retakeDefuser(g, team) {
  const R = g.retakeBy;
  if (R && R.round === g.round && R.team === team && R.e && R.e.alive && !cantDefuse(g, R.e)) return R.e;
  if (g.ents.some(o => o.isPlayer && o.alive && o.team === team && o.acting === 'defuse')) return null;
  const b = g.bomb, gs = g.ents.filter(o => o.alive && o.ai && !o.isPlayer && o.team === team && !cantDefuse(g, o));
  const e = gs.sort((p, q) => (q.kit ? 1 : 0) - (p.kit ? 1 : 0) || Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0] || null;
  g.retakeBy = { round: g.round, team, e };
  return e;
}
// Covered spots near a planted charge that can see it, for the guards covering the defuser
function retakeSpots(g) {
  const b = g.bomb;
  if (b.retakeSpots) return b.retakeSpots;
  const cand = coverSpots(b.site, 'def').concat(SITES[b.site].hold);
  let out = cand.filter(p => { const d = Math.hypot(p.x - b.x, p.y - b.y); return d > 120 && d < 480 && los(p.x, p.y, b.x, b.y); });
  if (!out.length) out = [{ x: b.x, y: b.y }];
  return (b.retakeSpots = out);
}
// The charge will go off before this guard could reach it and finish a defuse (time left in an ongoing defuse counts)
function cantDefuse(g, e) {
  const b = g.bomb, run = RULES.speed * (e.slots[e.cur] ? WEAPONS[e.slots[e.cur].id].move : 1);
  const need = e.acting === 'defuse' ? (e.actNeed || RULES.defuseTime) - e.actT
    : Math.max(0, Math.hypot(b.x - e.x, b.y - e.y) - 40) * 1.45 / run + RULES.defuseTime / (e.kit ? 2 : 1);
  return b.t < need + .2;
}
// Somewhere outside the blast (it reaches 420): the nearest hiding spot comfortably clear of it,
// or failing that a point straight out from the charge
function blastExit(g, e) {
  const b = g.bomb, ai = e.ai;
  if (ai.exit && ai.exitFor === b) return ai.exit;
  let best = null, bd = 1e9;
  for (const p of hideSpots()) {
    if (Math.hypot(p.x - b.x, p.y - b.y) < 500) continue;
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) { const a = Math.atan2(e.y - b.y, e.x - b.x); best = { x: b.x + Math.cos(a) * 520, y: b.y + Math.sin(a) * 520 }; }
  ai.exit = { x: best.x, y: best.y }; ai.exitFor = b;
  return ai.exit;
}

// The last one alive moves silently near known enemies when the clock allows it
// (raiders need time left to plant; guards after a plant need spare time on the fuse)
function clutchSneak(g, e) {
  const ai = e.ai, b = g.bomb;
  if (ai.stand !== 'clutch' || ai.target) return false;
  const near = g.ents.some(o => o.alive && o.team !== e.team && (() => { const t = track(g, e.team, o); return t && g.time - t.t < 8 && Math.hypot(t.x - e.x, t.y - e.y) < 1000; })());
  if (!near) return false;
  if (b.state === 'planted') return g.role(e) === 'def' ? b.t > Math.hypot(b.x - e.x, b.y - e.y) * 1.45 / (RULES.speed * .55) + RULES.defuseTime / (e.kit ? 2 : 1) + 3 : true;
  return g.role(e) === 'def' || g.timer > 30;
}
// Last raider carrying the charge, and everyone they know about is at the planned site while the other site is
// quiet: switch to the other site and sneak in (once a round, only with time to get there and plant)
function ninjaPlant(g, e) {
  const ai = e.ai, P = g.plan;
  if (ai.ninjaPlant || ai.stand !== 'clutch' || g.bomb.carrier !== e || !P || !SITES[P.site]) return;
  const other = P.site === 'A' ? 'B' : 'A', so = SITES[other];
  if (!so) return;
  const here = siteEvidence(g, e.team, P.site, 1100), there = siteEvidence(g, e.team, other, 1100);
  const run = RULES.speed * .55, eta = Math.hypot(so.cx - e.x, so.cy - e.y) * 1.45 / run;
  if (here.n >= 1 && !there.n && g.timer > eta + RULES.plantTime + 6) { ai.ninjaPlant = true; P.site = other; ai.path = null; }
}

// A raider on its way to a site with the team (walking out, waiting short of it, or going in on the hit) before the
// charge is down: a sighting or callout that isn't on or near that site and isn't roughly on the way to it (going via
// it would add more than a short detour: behind the team, or off to the side in mid) is off the push. The raider keeps
// going with the team instead of turning round to walk back after it for a few seconds and then turning round again, which strung the team out and got them caught in ones and twos. Someone actually
// in view still gets shot at (the fight code doesn't check this). Lurkers, the mid player and fakes aren't heading to a
// site with the team (their holdSite isn't a site), so they still check calls near them. (oldChase: A/B switch)
function offPush(g, e, L) {
  const s = SITES[e.ai.holdSite] || (g.bomb.carrier === e ? SITES[e.ai.plantSite] : null); // (the carrier heads for a plant spot)
  if (!s || g.bomb.state === 'planted' || (g.plan && g.plan.fakeOn)) return false;
  const dL = Math.hypot(L.x - s.cx, L.y - s.cy);
  return dL > 600 && Math.hypot(L.x - e.x, L.y - e.y) + dL > Math.hypot(e.x - s.cx, e.y - s.cy) + 400; // more than a short detour
}

function pickGoal(g, e) {
  const ai = e.ai, b = g.bomb, role = g.role(e);
  // standing orders from a teammate (ping wheel)
  const ord = g.orders && g.orders[e.team];
  if (ord) {
    if (g.time > ord.until || !ord.by.alive || (ord.type === 'wait' && b.state === 'planted')) g.orders[e.team] = null;
    else if (ord.type === 'wait' && ai.waitAt) return { x: ai.waitAt.x, y: ai.waitAt.y, mode: 'wait' };
    else if (ord.type === 'save') {
      // save the gun: fall back towards your own spawn and stay out of fights
      const sp = SPAWNS[role === 'atk' ? 'atk' : 'def'], t = sp[e.id % sp.length];
      return { x: (t.x + .5) * TILE, y: (t.y + .5) * TILE, mode: 'save' };
    }
  }
  if (g.cfg.bomb) { const ls = standFor(g, e) || hunting(g, e); if (ls) return ls; }
  // modes without the charge: hunt. Go where an enemy was last seen, otherwise roam (often towards
  // where you'd hear someone)
  if (!g.cfg.bomb) {
    if (ai.lastSeen && ai.lastSeenT > -4) return { x: ai.lastSeen.x, y: ai.lastSeen.y, mode: 'hunt' };
    if (!ai.roam || Math.hypot(ai.roam.x - e.x, ai.roam.y - e.y) < 90 || g.time > ai.roamT) {
      const foes = g.ents.filter(o => o.alive && o.team !== e.team), foe = foes.length && random() < .55 ? pick(foes) : null;
      let best = pick(g.roamPts);
      if (foe) for (let i = 0; i < 10; i++) { const p = pick(g.roamPts); if (Math.hypot(p.x - foe.x, p.y - foe.y) < Math.hypot(best.x - foe.x, best.y - foe.y)) best = p; }
      ai.roam = best; ai.roamT = g.time + 12;
    }
    return { x: ai.roam.x, y: ai.roam.y, mode: 'hunt' };
  }
  // a teammate pinged a spot and asked this bot to check it
  if (ai.pingGoal) {
    const pg = ai.pingGoal;
    if (g.time > pg.until || b.state === 'planted') ai.pingGoal = null;
    else {
      if (Math.hypot(pg.x - e.x, pg.y - e.y) < 70) pg.until = Math.min(pg.until, g.time + 3); // look around, then carry on
      return { x: pg.x, y: pg.y, mode: 'ping' };
    }
  }
  // grab a better gun first, unless carrying the charge or racing a planted one
  if (!ai.target && b.carrier !== e && !(role === 'atk' && g.plan && g.plan.rush) && !(b.state === 'planted' && (role === 'def' || b.t < 15))) { // (no detours on a GO)
    const loot = lootFor(g, e);
    if (loot) return { x: loot.x, y: loot.y, mode: 'loot' };
  }
  if (role === 'atk') {
    if (b.state === 'dropped') {
      let best = null, bd = 1e9;
      for (const o of g.ents) if (o.alive && o.team === e.team && !o.isPlayer) { const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < bd) { bd = d; best = o; } }
      if (best === e) return { x: b.x, y: b.y, mode: 'fetch' };
    }
    if (b.state === 'planted') {
      const stoppable = g.ents.some(o => o.alive && o.team !== e.team && o.acting === 'defuse' && (o.actNeed || RULES.defuseTime) - o.actT < b.t);
      if (b.t < 3.2 && !stoppable && Math.hypot(e.x - b.x, e.y - b.y) < 470) { const x = blastExit(g, e); return { x: x.x, y: x.y, mode: 'save' }; }
      const s = postSpotFor(g, e); return { x: s.x, y: s.y, mode: 'hold' };
    }
    // follow a human carrier's call if they commit to the other site
    const c = b.carrier;
    if (c && c.isPlayer && !g.plan.fakeOn) {
      const other = g.plan.site === 'A' ? 'B' : 'A', so = SITES[other] || SITES[g.plan.site], sp = SITES[g.plan.site];
      const dOther = Math.hypot(c.x - so.cx, c.y - so.cy); // only once you're clearly committing to the other site
      if (dOther < 700 && dOther + 300 < Math.hypot(c.x - sp.cx, c.y - sp.cy)) g.plan.site = other;
    }
    ninjaPlant(g, e);
    const P = g.plan;
    if (P.fakeOn) {
      // show up at the fake site, make some noise, then go for the real one
      const st = stageSpots(P.fake), elapsed = g.cfg.roundTime - g.timer;
      if (st.length) {
        const ctr = st[st.length - 1];
        if (!P.fakeArrive) {
          const bots = g.ents.filter(o => o.alive && o.team === e.team && !o.isPlayer);
          const near = bots.filter(o => Math.hypot(o.x - ctr.x, o.y - ctr.y) < 300).length;
          if (near && near * 2 >= bots.length) P.fakeArrive = g.time;
        }
        if (elapsed > 26 * roundScale(g) || (P.fakeArrive && g.time - P.fakeArrive > 3.5)) P.fakeOn = false;
        else { const s = holdSpotFor(g, e, 'fake' + P.fake, st); return { x: s.x, y: s.y, mode: 'hold' }; }
      } else P.fakeOn = false;
    }
    // MID → A / B: everyone (the carrier too) takes a spot in mid first; once they're all there (or fighting) for a
    // few seconds, or 30 s in, the hit goes on from mid as usual
    if (P.viaMid && !P.midDone && !P.rush) {
      const ms = midControlSpots('atk'), elapsed = g.cfg.roundTime - g.timer;
      if (ms.length) {
        const bots = g.ents.filter(o => o.alive && o.team === e.team && o.ai && !o.isPlayer);
        const there = bots.every(o => o.ai.target || (o.ai.holdSite === 'amid' && o.ai.holdSpot && Math.hypot(o.ai.holdSpot.x - o.x, o.ai.holdSpot.y - o.y) < 120));
        if (there && P.midT == null) { P.midT = g.time; g.say(e, 'midTaken', {}, { delay: .3 }); }
        if ((P.midT != null && g.time - P.midT > 3) || elapsed > 30 * roundScale(g)) { P.midDone = true; for (const o of bots) o.ai.path = null; }
        else { const s = holdSpotFor(g, e, 'amid', ms); return { x: s.x, y: s.y, mode: 'hold' }; }
      } else P.midDone = true;
    }
    // MID PLAYER: holds mid for information until the hit is called, then joins it late from there
    if (ai.midRole && !P.go && !P.rush && c !== e) {
      const ms = midControlSpots('atk');
      if (ms.length) { const s = holdSpotFor(g, e, 'amid', ms); return { x: s.x, y: s.y, mode: 'hold' }; }
    }
    // lurker: wait quietly a few tiles short of the other site, catch rotations, then flank in after the plant or at 40s
    // (not when the team called PUSH A / B together, and not once the lurker is the only one left). Not after a FAKE or
    // MID -> A / B either: the team has already grouped up, and peeling off then looks like the lurker turning round and
    // walking away from the hit (after a fake, straight back to the site the team just left). (oldLurk: A/B switch)
    const pushCall = (P.tac === 'pushA' || P.tac === 'pushB') && g.ents.some(o => o.isPlayer && o.team === e.team);
    const grouped = !ai.oldLurk && (P.fake || P.viaMid);
    if (e.persona === 'lurker' && c !== e && !P.go && !ai.group && !pushCall && !grouped && g.ents.some(o => o !== e && o.alive && o.team === e.team) && SITES[P.site === 'A' ? 'B' : 'A'] && g.cfg.roundTime - g.timer < 40 * roundScale(g)) {
      const other = P.site === 'A' ? 'B' : 'A', st = stageSpots(other);
      if (st.length) { const s = holdSpotFor(g, e, 'lurk' + other, st); return { x: s.x, y: s.y, mode: 'lurk' }; }
    }
    // GO GO GO: everyone runs straight onto the site (a spot each), no waiting, no lurking
    if (P.rush && c !== e && SITES[P.site]) {
      const site = SITES[P.site];
      if (!ai.rushSpot || ai.rushSite !== site.id) { const t = pick(site.tiles); ai.rushSpot = { x: (t.x + .5) * TILE, y: (t.y + .5) * TILE }; ai.rushSite = site.id; }
      return { x: ai.rushSpot.x, y: ai.rushSpot.y, mode: 'rush' };
    }
    const splitSite = P.tac === 'split' && ai.group && ai.group !== P.site && c !== e && SITES[ai.group] ? ai.group : null;
    const site = SITES[splitSite || g.plan.site];
    let dest;
    if (c === e) {
      // (mapinfo's ranked plant spots were tried and lost the A/B test: on these open sites they bunch up by the
      // raiders' way in, so the carrier still plants on a random site tile)
      if (!ai.plantSpot || ai.plantSite !== site.id) { const t = pick(site.tiles); ai.plantSpot = { x: (t.x + .5) * TILE, y: (t.y + .5) * TILE }; ai.plantSite = site.id; }
      dest = { x: ai.plantSpot.x, y: ai.plantSpot.y, mode: 'plant' };
    } else { const s = holdSpotFor(g, e, site.id); dest = { x: s.x, y: s.y, mode: 'hold' }; }
    // the hit: everyone waits just short of the site on their own way in, then goes in together, in order
    const held = b.state !== 'planted' && (!P.go ? !hitGo(g, e.team) : !P.rush && P.goT != null && !ai.noGoOrder && g.time < P.goT + (ai.goWait || 0) * GO.scale);
    if (held) {
      const st = stageFor(e, site, dest);
      if (st) return { x: st.x, y: st.y, mode: 'stage', look: { x: site.cx, y: site.cy } };
    }
    return dest;
  }
  // guards: regroup just outside the planted site, then retake together
  if (b.state === 'planted') {
    if (cantDefuse(g, e)) {
      if (!ai.saidExit) { ai.saidExit = true; g.say(e, 'save', {}, { delay: .3 }); }
      const x = blastExit(g, e); return { x: x.x, y: x.y, mode: 'save' };
    }
    const mates = g.ents.filter(o => o.alive && o.team === e.team && !o.isPlayer);
    const near = o => Math.hypot(o.x - b.x, o.y - b.y) < 780, ready = mates.filter(near).length;
    // go when every bot is in place, or when a human teammate is already going in and half the bots are ready
    const human = g.ents.some(o => o.alive && o.isPlayer && o.team === e.team && near(o));
    if (!g.retake && (ready >= mates.length || (human && ready * 2 >= mates.length) || b.t < 16)) g.retake = true;
    // the sneaky solo defuse: wait for a quiet moment (nobody seen for a few seconds), then creep in;
    // getting spotted on the way in calls it off
    if (ai.ninja && ai.ninjaGo && ai.target) ai.ninja = false;
    if (ai.ninja && !ai.target && (ai.ninjaGo || ai.lastSeenT < -1.5)) { ai.ninjaGo = true; return { x: b.x, y: b.y, mode: 'defuse', ninja: true }; }
    if (!g.retake && !ai.noRetakeStage) {
      // gather just outside one of the guards' two quickest ways back in (bots split between them), looking at the charge
      const ways = retakeEntrances(b.site).filter(n => !n.vent).slice(0, 2), w = ways.length ? ways[e.id % ways.length] : null;
      if (w) return { x: w.out.x, y: w.out.y, mode: 'stage', look: { x: b.x, y: b.y } };
    }
    if (!g.retake && Math.hypot(e.x - b.x, e.y - b.y) < 740) return { x: e.x, y: e.y, mode: 'stage' };
    // the retake: one defuser (whoever has a kit, else the closest), everyone else clears and covers the charge.
    // The defuser waits in cover until nobody's known near the charge, unless time is short or it's alone.
    const d = ai.noRetakePlan ? null : retakeDefuser(g, e.team);
    if (d && d !== e) { const s = holdSpotFor(g, e, 'retake', retakeSpots(g), true); return { x: s.x, y: s.y, mode: 'hold' }; }
    if (d === e) {
      const need = Math.hypot(b.x - e.x, b.y - e.y) * 1.45 / RULES.speed + RULES.defuseTime / (e.kit ? 2 : 1);
      const crowded = g.ents.some(o => o.alive && o.team !== e.team && (() => { const t = track(g, e.team, o); return t && g.time - t.t < 6 && Math.hypot(t.x - b.x, t.y - b.y) < 500; })());
      if (crowded && b.t > need + 2.5 && mates.length > 1 && !e.acting) { const s = holdSpotFor(g, e, 'retake', retakeSpots(g), true); return { x: s.x, y: s.y, mode: 'hold' }; }
    }
    return { x: b.x, y: b.y, mode: 'defuse' };
  }
  const elapsed = g.cfg.roundTime - g.timer, call = g.intel, hint = g.intel || g.intelSoft;
  // RUSH MID: every guard pushes into mid together for early picks, then goes back to its spot
  // (cut short as soon as the team has a firm call on where the attack is going)
  if (ai.rushMid && g.cfg.bomb === true && !call && elapsed < 22 * roundScale(g)) {
    const ms = midControlSpots('def');
    if (ms.length) { const s = holdSpotFor(g, e, 'dmid', ms); return { x: s.x, y: s.y, mode: 'push' }; }
  }
  // last guard alive: no point holding an empty site, wait where the team thinks they're going to plant
  if (ai.stand === 'clutch' && hint && SITES[hint]) { const s = holdSpotFor(g, e, hint); return { x: s.x, y: s.y, mode: 'hold' }; }
  if (ai.mid && !hint && elapsed < 35 * roundScale(g)) {
    const ms = midSpots();
    if (ms.length) { const s = holdSpotFor(g, e, 'mid', ms); return { x: s.x, y: s.y, mode: 'hold' }; }
  }
  if (ai.float && !hint) {
    const s = holdSpotFor(g, e, 'float', SPAWNS.def.map(t => ({ x: (t.x + .5) * TILE, y: (t.y + .5) * TILE })));
    return { x: s.x, y: s.y, mode: 'hold' };
  }
  let siteId = ai.site || 'A';
  if ((ai.float || ai.mid) && hint) siteId = hint;
  else if (ai.rot && call) siteId = call;
  else if (ai.mid) siteId = nearestSite(e);
  // alone on a site that 3+ raiders are known to be hitting: back off toward our spawn and play the retake
  // instead of dying 1v3 (anchors only give up against 4); back in once fewer than 2 are known there
  if (SITES[siteId] && g.cfg.bomb === true) {
    const s = SITES[siteId], ev = siteEvidence(g, e.team, siteId, 800);
    const company = g.ents.some(o => o !== e && o.alive && o.team === e.team && Math.hypot(o.x - s.cx, o.y - s.cy) < 900);
    if (ai.fellBack === siteId && ev.n < 2) ai.fellBack = null;
    else if (!ai.fellBack && !ai.noFallback && !company && ev.n >= (e.persona === 'anchor' ? 4 : 3)) { ai.fellBack = siteId; g.say(e, 'fallBack', { site: siteId }, { delay: .2 }); }
    if (ai.fellBack === siteId) { const f = fallbackSpot(siteId); if (f) return { x: f.x, y: f.y, mode: 'fallback' }; }
  }
  const s = holdSpotFor(g, e, siteId);
  return { x: s.x, y: s.y, mode: 'hold' };
}

function navigate(g, e, gx, gy, dt) {
  const ai = e.ai, c = ai.ctrl;
  const key = Math.floor(gx / TILE) + ',' + Math.floor(gy / TILE);
  ai.repathT -= dt;
  if (!ai.path || ai.pathKey !== key || ai.repathT <= 0) {
    ai.path = findPath(Math.floor(e.x / TILE), Math.floor(e.y / TILE), Math.floor(gx / TILE), Math.floor(gy / TILE), g.fires.length ? (x, y) => g.fireCell(x, y) : null, g.danger && g.danger[e.team]);
    if (ai.path.length) ai.path[ai.path.length - 1] = { x: gx, y: gy }; else ai.path = [{ x: gx, y: gy }];
    ai.pathKey = key; ai.repathT = 2.5;
  }
  while (ai.path.length > 1 && walkClear(e.x, e.y, ai.path[1].x, ai.path[1].y, g)) ai.path.shift();
  let wp = ai.path[0];
  let dx = wp.x - e.x, dy = wp.y - e.y, d = Math.hypot(dx, dy);
  if (d < 16 && ai.path.length > 1) { ai.path.shift(); wp = ai.path[0]; dx = wp.x - e.x; dy = wp.y - e.y; d = Math.hypot(dx, dy); }
  const total = Math.hypot(gx - e.x, gy - e.y);
  if (total > 10 && d > .1) { c.mx = dx / d; c.my = dy / d; }
  // unstick
  ai.stuckT += dt;
  if (ai.stuckT > 1) {
    if (total > 30 && Math.hypot(e.x - ai.sx, e.y - ai.sy) < 12) { ai.path = null; c.mx = rand(-1, 1); c.my = rand(-1, 1); }
    ai.stuckT = 0; ai.sx = e.x; ai.sy = e.y;
  }
  return total;
}

function turnTo(e, c, want, rate, dt) {
  const d = angDiff(want, e.ang), step = rate * dt;
  c.aimAng = Math.abs(d) < step ? want : e.ang + Math.sign(d) * step;
}

// Standing in fire beats everything else: step to the nearest unburnt floor tile.
export function botThink(g, e, dt) {
  const c = think(g, e, dt);
  if (g.fires.length && g.fireAt(e.x, e.y)) {
    const tx = Math.floor(e.x / TILE), ty = Math.floor(e.y / TILE);
    let best = null, bd = 1e9;
    for (let y = ty - 4; y <= ty + 4; y++) for (let x = tx - 4; x <= tx + 4; x++) {
      if (solid(x, y) || g.fireCell(x, y)) continue;
      const d = Math.hypot((x + .5) * TILE - e.x, (y + .5) * TILE - e.y);
      if (d < bd) { bd = d; best = { x: (x + .5) * TILE, y: (y + .5) * TILE }; }
    }
    if (best) { const dx = best.x - e.x, dy = best.y - e.y, l = Math.hypot(dx, dy) || 1; c.mx = dx / l; c.my = dy / l; }
    c.action = false;
  }
  return c;
}

// goal modes where the job is to sit at a spot and watch (or wait) rather than get somewhere
const HOLD_MODES = new Set(['hold', 'lurk', 'stage', 'wait', 'save', 'fallback']);
function think(g, e, dt) {
  const ai = e.ai, c = ai.ctrl, w = WEAPONS[e.slots[e.cur].id], slot = e.slots[e.cur];
  c.mx = c.my = 0; c.fire = false; c.knife = false; c.reload = false; c.swap = false; c.throw = null; c.action = false; c.aimAng = e.ang;
  ai.nadeCd -= dt; ai.lastSeenT -= dt;

  if (g.phase === 'end' && !ai.target && g.lastWin && g.lastWin.winner !== e.team) { /* losers keep fighting below */ }

  if (ai.lookAwayT > 0) { ai.lookAwayT -= dt; c.aimAng = ai.lookAwayAng; return c; } // just threw a flash: turn away

  // an enemy flash about to go off in view: turn away from it (how often depends on skill; decided once per flash)
  if (!ai.noUtilReact) for (const n of g.nades) {
    if (n.type !== 'flash' || !n.owner || n.owner.team === e.team || n.t > .4) continue;
    if ((ai.dodged || (ai.dodged = new WeakSet())).has(n)) continue;
    const d = Math.hypot(n.x - e.x, n.y - e.y), off = Math.abs(angDiff(Math.atan2(n.y - e.y, n.x - e.x), e.ang));
    if (d > 820 || off > 1.8 || !g.canSee(e.x, e.y, n.x, n.y)) continue;
    ai.dodged.add(n);
    if (random() < Math.min(.85, .45 * ai.skill)) { ai.lookAwayT = n.t + .35; ai.lookAwayAng = Math.atan2(e.y - n.y, e.x - n.x); c.aimAng = ai.lookAwayAng; return c; }
  }
  // blinded: stumble and maybe spray
  if (e.blindT > .35) {
    ai.target = null; ai.sweep += dt;
    c.mx = Math.cos(ai.sweep * 3 + e.id) * .5; c.my = Math.sin(ai.sweep * 2.3 + e.id) * .5;
    c.aimAng = e.ang + Math.sin(ai.sweep * 6 + e.id) * .06;
    c.fire = ai.lastSeenT > 1.5 && random() < .3;
    return c;
  }

  // perception
  ai.scanT -= dt;
  if (ai.scanT <= 0) {
    ai.scanT = .1;
    let best = null, bs = -1e9; ai.visN = 0;
    for (const o of g.ents) {
      if (!o.alive || o.team === e.team) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d > Math.min(1050, (currentMap.theme.vision || 1500) - 120)) continue; // bots see less far at night
      const off = Math.abs(angDiff(Math.atan2(o.y - e.y, o.x - e.x), e.ang));
      if (off > 1.8 && d > 240) continue;
      if (!g.canSee(e.x, e.y, o.x, o.y)) continue;
      ai.visN++;
      const sc = threatScore(g, e, o, d);
      if (sc > bs) { bs = sc; best = o; }
    }
    if (best && best !== ai.target && !ai.target) g.botCallout(e, best);
    if (!best && ai.target) ai.lostT = g.time;
    if (best !== ai.target) { if (best) ai.react = (rand(.22, .5) + (w.rate > 1 ? .15 : 0)) / ai.skill * (Math.hypot(e.vx, e.vy) < 60 ? .55 : 1.15) * (e.persona === 'entry' ? .85 : 1); ai.target = best; } // holding an angle beats running into it
    if (best) {
      ai.lastSeen = { x: best.x, y: best.y }; ai.lastSeenT = 3.5;
      // tell the team (at most twice a second per enemy); the callout line and ping are separate (botCallout)
      const sent = ai.seenShare || (ai.seenShare = {});
      if (sent[best.id] == null || g.time - sent[best.id] > .5) { sent[best.id] = g.time; share(g, e, best, 'seen'); }
    }
  }
  if (ai.target && !ai.target.alive) ai.target = null;

  // post-plant: no molotov (or it's gone)? frag the defuser instead
  if (g.role(e) === 'atk' && g.bomb.state === 'planted' && e.frag > 0 && !ai.fragged && (!(e.molly > 0) || ai.mollied)) {
    const b = g.bomb, d = Math.hypot(b.x - e.x, b.y - e.y);
    if (d > 250 && d < 440 && los(e.x, e.y, b.x, b.y) && g.ents.some(o => o.alive && o.team !== e.team && o.acting === 'defuse')) {
      const ang = Math.atan2(b.y - e.y, b.x - e.x), pow = Math.min(1, Math.max(.35, d / 445));
      if (fragSafe(g, e, predictNade(e, 'frag', pow, ang))) { ai.fragged = true; c.throw = 'frag'; c.throwAng = ang; c.power = pow; }
    }
  }
  // post-plant: molotov the charge when a guard goes for it (you can hear a defuse start)
  if (g.role(e) === 'atk' && g.bomb.state === 'planted' && e.molly > 0 && !ai.mollied) {
    const b = g.bomb, d = Math.hypot(b.x - e.x, b.y - e.y);
    const threat = g.ents.some(o => o.alive && o.team !== e.team && (o.acting === 'defuse' || (Math.hypot(o.x - b.x, o.y - b.y) < 260 && g.canSee(e.x, e.y, o.x, o.y))));
    const mAng = Math.atan2(b.y - e.y, b.x - e.x), mPow = Math.min(1, Math.max(.35, d / 394));
    if (threat && d > 120 && d < 420 && los(e.x, e.y, b.x, b.y) && mollySafe(g, e, predictNade(e, 'molly', mPow, mAng))) {
      ai.mollied = true; c.throw = 'molly'; c.throwAng = mAng; c.power = mPow;
    }
  }

  const goal = ai.goal = pickGoal(g, e);
  // keep planting/defusing through a fight once it's well along or nearly done, or (defusing) while a teammate
  // is covering the charge and the enemy isn't right on top of us: the "stick"
  const need = e.actNeed || 3, tgtD = ai.target ? Math.hypot(ai.target.x - e.x, ai.target.y - e.y) : 1e9;
  const covered = e.acting === 'defuse' && tgtD > 300 && g.ents.some(o => o !== e && o.alive && o.team === e.team && Math.hypot(o.x - g.bomb.x, o.y - g.bomb.y) < 450);
  const busy = e.acting && (e.actT > need * .55 || need - e.actT < 1.2 || covered);

  if (ai.target && !busy) {
    const t = ai.target, dx = t.x - e.x, dy = t.y - e.y, d = Math.hypot(dx, dy);
    ai.aimErrT -= dt;
    if (ai.aimErrT <= 0) { ai.aimErrT = rand(.2, .45); ai.aimErr = rand(-1, 1) * .085 * (.5 + d / 600) / ai.skill * (Math.hypot(e.vx, e.vy) > 150 ? 1.7 : 1); }
    // lead the target a little
    const lead = d / w.speed * .7;
    const want = Math.atan2(dy + t.vy * lead, dx + t.vx * lead) + ai.aimErr;
    turnTo(e, c, want, 8.5, dt);
    ai.react -= dt;
    if (d < 62 && ai.react <= 0) c.knife = true; // point blank: stab
    // burst at range: let the spray settle instead of holding the trigger
    if (ai.react <= 0 && Math.abs(angDiff(want, c.aimAng)) < .14 && d < w.range * 1.05 && (d < 300 || e.spray < 1.1)) c.fire = true;
    // saving: keep shooting back but keep running for the hiding place instead of standing to trade
    if ((goal.mode === 'save' || goal.mode === 'fallback') && d > 200 && Math.hypot(goal.x - e.x, goal.y - e.y) > 40) { navigate(g, e, goal.x, goal.y, dt); return c; }
    // out of this gun's range: keep doing the job (aiming at them on the way) instead of standing and staring;
    // a bot already at a spot it's meant to hold stays there
    const toGoal = Math.hypot(goal.x - e.x, goal.y - e.y), holdJob = HOLD_MODES.has(goal.mode);
    if (d > w.range * 1.05 && !(holdJob && toGoal < 40)) { navigate(g, e, goal.x, goal.y, dt); return c; }
    // a bot holding an angle (its job right now is to hold or wait at this spot, and it's there) keeps it; everyone
    // else strafes. Decided fresh each tick: a bot that spotted someone while waiting to go in must still go in
    // when the hit is called.
    if (holdJob && toGoal < 40 && slot.mag > 0 && e.hp > 35) { ai.path = null; return c; }
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafeT = rand(.4, 1.1); ai.strafe = -ai.strafe; }
    const pref = e.persona === 'sniper' ? Math.min(w.range * .8, 640) : Math.min(w.range * .62, 420), nx = dx / d, ny = dy / d;
    let fwd = d > pref * 1.25 ? .9 : d < pref * .55 ? -.8 : 0;
    const isolate = ai.stand === 'clutch' && ai.visN >= 2;  // last one alive and two can see me: back out of sight, fight them one at a time
    if (w.rate > 1) fwd = d < 300 ? -1 : 0;
    if (e.persona === 'entry' && e.hp > 45 && d > 170 && !isolate) fwd = .8; // entries take the fight to you
    if (isolate) fwd = -.9;
    const knifeOnly = !e.slots[0] && slot.mag === 0 && slot.res === 0;
    if (knifeOnly) { fwd = 1; c.fire = false; } // nothing to shoot: run in with the knife
    c.mx = nx * fwd - ny * ai.strafe * .75; c.my = ny * fwd + nx * ai.strafe * .75;
    // don't strafe into fire (it burns everyone): try the other way, else stand still
    // (already standing in it: botThink steps out to the nearest clear tile)
    if (g.fires.length && !g.fireAt(e.x, e.y) && g.fireAt(e.x + c.mx * 56, e.y + c.my * 56)) {
      ai.strafe = -ai.strafe; ai.strafeT = rand(.4, 1.1);
      c.mx = nx * fwd - ny * ai.strafe * .75; c.my = ny * fwd + nx * ai.strafe * .75;
      if (g.fireAt(e.x + c.mx * 56, e.y + c.my * 56)) c.mx = c.my = 0;
    }
    if (ai.nadeCd <= 0 && d > 260 && d < 640) {
      ai.nadeCd = rand(5, 9);
      const ang = Math.atan2(dy, dx);
      // flash: only if it pops where the target sees it and no teammate is looking at it; then turn away from it
      // (the bot faces the target, so without turning away it would blind itself)
      const keepFlash = g.role(e) === 'def' && g.bomb.state !== 'planted' && e.flash === 1 && e.persona !== 'support'; // saved for a retake
      if (e.flash > 0 && !keepFlash && d > 300 && random() < (e.persona === 'support' ? .75 : .35)) {
        const power = Math.min(1, d / 460), p = predictNade(e, 'flash', power, ang);
        if (blindFor(g, t, p) > 1 && flashSafe(g, e, p)) {
          c.throw = 'flash'; c.throwAng = ang; c.power = power;
          ai.lookAwayT = 1.3; ai.lookAwayAng = ang + Math.PI;
        }
      }
      if (!c.throw && e.frag > 0 && random() < .3) {
        const power = Math.min(1, d / 440), p = predictNade(e, 'frag', power, ang);
        if (fragSafe(g, e, p)) { c.throw = 'frag'; c.throwAng = ang; c.power = power; }
      }
      if (!c.throw && e.molly > 0 && random() < .35) {
        const power = Math.min(1, d / 394), p = predictNade(e, 'molly', power, ang);
        if (mollySafe(g, e, p)) { c.throw = 'molly'; c.throwAng = ang; c.power = power; }
      }
    }
    if (slot.mag === 0 && e.cur === 0 && d < 380 && e.slots[1].mag > 0) c.swap = true;
    ai.path = null;
    return c;
  }

  // no target: chase a fresh sighting unless the objective comes first
  let gx = goal.x, gy = goal.y;
  const objective = goal.mode === 'plant' || goal.mode === 'defuse' || goal.mode === 'fetch' || goal.mode === 'save' || goal.mode === 'fallback' || goal.mode === 'follow' || goal.mode === 'rush';
  if (!objective && ai.lastSeenT > 0 && ai.lastSeen) {
    // only chase a sighting that doesn't drag the bot away from its job
    const fromGoal = Math.hypot(ai.lastSeen.x - goal.x, ai.lastSeen.y - goal.y);
    const ok = g.role(e) === 'def'
      ? g.retake || fromGoal < (ai.rot || ai.float || ai.mid ? 520 : 380)
      : g.bomb.state === 'planted' ? fromGoal < 380 || g.time - (ai.heardDefuse ?? -99) < 3 // stay put and play the timer, unless you hear a defuse
      : (e.persona === 'entry' || fromGoal < Math.hypot(e.x - goal.x, e.y - goal.y) + 250) && !(!ai.oldChase && offPush(g, e, ai.lastSeen));
    // a bot holding an angle doesn't swing straight back out after losing sight of someone: it waits a beat
    // (its own peek delay) so it isn't re-peeking the same angle the enemy is now aiming at
    const settle = goal.mode === 'hold' && Math.hypot(goal.x - e.x, goal.y - e.y) < 60 && g.time - (ai.lostT ?? -99) < ai.peekDelay;
    if (ok && !settle) { gx = ai.lastSeen.x; gy = ai.lastSeen.y; } else if (!ok) ai.lastSeenT = 0;
    // they went into (or behind) a smoke: don't walk in blind, hold at the edge and watch the smoke
    if (ok && !ai.noUtilReact && g.smokes.length) {
      const L = ai.lastSeen, mid = { x: (L.x + e.x) / 2, y: (L.y + e.y) / 2 };
      if ((g.smokeAt(L.x, L.y) || g.smokeAt(mid.x, mid.y)) && !g.smokeAt(e.x, e.y)) { gx = e.x; gy = e.y; ai.smokeWatch = { x: L.x, y: L.y, t: g.time }; }
    }
    // pushing someone who's out of sight round a corner: pop a flash on them first (banked or lobbed so it goes
    // off where they can see it), wait for it to go off, then go
    // (not with a teammate close by: they'd walk into it)
    if (ok && !settle && e.flash > 0 && !ai.noLineups && !ai.noPopFlash && g.time > (ai.popFlashT || -99) + 6 && !g.ents.some(o => o !== e && o.alive && o.team === e.team && Math.hypot(o.x - e.x, o.y - e.y) < 500)) {
      const L = ai.lastSeen, dd = Math.hypot(L.x - e.x, L.y - e.y);
      if (dd > 220 && dd < 700 && !los(e.x, e.y, L.x, L.y)) {
        const t = findThrow(g, e, 'flash', L.x, L.y, 110);
        if (t && flashSafe(g, e, t)) {
          ai.popFlashT = g.time; ai.popWait = g.time + 1.1;
          c.throw = 'flash'; c.throwAng = t.ang; c.power = t.power;
          ai.lookAwayT = 1.25; ai.lookAwayAng = t.ang + Math.PI; // face away until it's gone off (a bank shot can come back toward us)
        }
      }
    }
    if (ai.popWait && g.time < ai.popWait) { gx = e.x; gy = e.y; } // let the flash go off before swinging
  }
  // retakes: once the guards push, flash the charge (and turn away) or frag where a raider was last seen
  if (g.role(e) === 'def' && g.bomb.state === 'planted' && g.retake && !ai.retakeUtil) {
    const b = g.bomb, d = Math.hypot(b.x - e.x, b.y - e.y);
    if (d > 280 && d < 640 && los(e.x, e.y, b.x, b.y)) {
      const at = ai.lastSeen && ai.lastSeenT > -6 && Math.hypot(ai.lastSeen.x - b.x, ai.lastSeen.y - b.y) < 320 ? ai.lastSeen : null;
      const fAng = Math.atan2(b.y - e.y, b.x - e.x), fPow = Math.min(1, Math.max(.35, (d - 40) / 410));
      // a flash that would blind a teammate isn't thrown yet: this check runs again next tick
      const hasFlash = e.flash > 0, flashOk = hasFlash && flashSafe(g, e, predictNade(e, 'flash', fPow, fAng));
      if (flashOk || !hasFlash) ai.retakeUtil = true;
      if (flashOk) {
        c.throw = 'flash'; c.throwAng = fAng; c.power = fPow;
        ai.lookAwayT = 1.45; ai.lookAwayAng = c.throwAng + Math.PI;
      } else if (!hasFlash && e.frag > 0 && at) {
        const fd = Math.hypot(at.x - e.x, at.y - e.y), ang = Math.atan2(at.y - e.y, at.x - e.x), pow = Math.min(1, Math.max(.35, fd / 445));
        if (fragSafe(g, e, predictNade(e, 'frag', pow, ang))) { c.throw = 'frag'; c.throwAng = ang; c.power = pow; }
      }
    }
  }

  // retakes: once the guards push, molotov the spot raiders most likely play the charge from (the same post-plant
  // spots they pick from), preferring one a raider is known to be near
  if (g.role(e) === 'def' && g.bomb.state === 'planted' && g.retake && e.molly > 0 && !ai.retakeMolly && !c.throw && !ai.noLineups) {
    const b = g.bomb, spots = postSpots(g), known = sp => g.ents.some(o => o.alive && o.team !== e.team && (() => { const t = track(g, e.team, o); return t && g.time - t.t < 8 && Math.hypot(t.x - sp.x, t.y - sp.y) < 200; })());
    const tgt = spots.find(known) || spots[0];
    if (tgt && Math.hypot(tgt.x - e.x, tgt.y - e.y) < 650 && Math.hypot(b.x - e.x, b.y - e.y) < 900) {
      const t = findThrow(g, e, 'molly', tgt.x, tgt.y, 90);
      if (t && mollySafe(g, e, predictNade(e, 'molly', t.power, t.ang))) { ai.retakeMolly = true; c.throw = 'molly'; c.throwAng = t.ang; c.power = t.power; }
    }
  }
  // support: pop a flash over the site for the team on the way in (and look away)
  if (e.persona === 'support' && e.flash > 0 && !ai.preflash && g.role(e) === 'atk' && g.bomb.state !== 'planted' && goal.mode === 'hold' && !g.plan.fakeOn) {
    const s = SITES[g.plan.site], d = Math.hypot(s.cx - e.x, s.cy - e.y);
    const fAng = Math.atan2(s.cy - e.y, s.cx - e.x), fPow = Math.min(1, Math.max(.35, (d - 60) / 410));
    if (d > 360 && d < 640 && los(e.x, e.y, s.cx, s.cy) && flashSafe(g, e, predictNade(e, 'flash', fPow, fAng))) {
      ai.preflash = true; c.throw = 'flash'; c.throwAng = fAng; c.power = fPow;
      ai.lookAwayT = 1.45; ai.lookAwayAng = c.throwAng + Math.PI; g.say(e, 'go');
    }
  }
  // delay: once the attack's called on our site and raiders are known near the doorway this guard watches,
  // molotov the doorway (once)
  if (g.role(e) === 'def' && g.bomb.state !== 'planted' && e.molly > 0 && !ai.delayed && g.intel && ai.holdSite === g.intel && ai.watch && Math.hypot(goal.x - e.x, goal.y - e.y) < 40) {
    const w = ai.watch, d = Math.hypot(w.x - e.x, w.y - e.y);
    const coming = g.ents.some(o => o.alive && o.team !== e.team && (() => { const t = track(g, e.team, o); return t && g.time - t.t < 5 && Math.hypot(t.x - w.x, t.y - w.y) < 450; })());
    if (coming && d > 200 && d < 520) {
      const t = ai.noLineups ? (d < 400 && los(e.x, e.y, w.x, w.y) ? { ang: Math.atan2(w.y - e.y, w.x - e.x), power: Math.min(1, Math.max(.35, d / 394)) } : null) : findThrow(g, e, 'molly', w.x, w.y, 80);
      if (t && mollySafe(g, e, predictNade(e, 'molly', t.power, t.ang))) { ai.delayed = true; c.throw = 'molly'; c.throwAng = t.ang; c.power = t.power; }
    }
  }
  // the execute: in the beat after GO while it waits its turn to go in, a raider smokes the guard spot that
  // covers its way onto the site, or molotovs the deepest guard spot (each spot used once per hit; thrown
  // from where it stands, banked or lobbed if need be)
  if (g.cfg.bomb && g.role(e) === 'atk' && !c.throw && !ai.noLineups) execute(g, e, c);
  // utility: raiders smoke the site they're hitting (or faking) on the way in (the fallback when the execute had no lineup);
  // guards smoke the doorway they're watching once the attack is called on their site
  if (e.smoke > 0 && !ai.smoked && !c.throw) {
    let at = null;
    if (g.cfg.bomb && g.role(e) === 'atk' && g.bomb.state !== 'planted' && goal.mode !== 'fetch') {
      const s = SITES[g.plan.fakeOn ? g.plan.fake : g.plan.site], d = Math.hypot(s.cx - e.x, s.cy - e.y);
      if (d > 300 && d < 620 && los(e.x, e.y, s.cx, s.cy)) at = { ang: Math.atan2(s.cy - e.y, s.cx - e.x), power: Math.min(1, Math.max(.35, (d - 60) / 408)) };
    } else if (g.role(e) === 'def' && g.intel && ai.holdSite === g.intel && ai.watch && Math.hypot(goal.x - e.x, goal.y - e.y) < 40) {
      const w = ai.watch, d = Math.hypot(w.x - e.x, w.y - e.y);
      if (d > 150 && d < 560) at = ai.noLineups ? (los(e.x, e.y, w.x, w.y) && d < 450 ? { ang: Math.atan2(w.y - e.y, w.x - e.x), power: Math.min(1, Math.max(.35, d / 408)) } : null) : findThrow(g, e, 'smoke', w.x, w.y, 90);
    }
    if (at) { ai.smoked = true; c.throw = 'smoke'; c.throwAng = at.ang; c.power = at.power; }
  }

  // don't walk into fire to reach a spot: wait at the edge until it burns out
  if (g.fires.length && g.fireAt(gx, gy) && !g.fireAt(e.x, e.y)) { gx = e.x; gy = e.y; }
  const dist = navigate(g, e, gx, gy, dt);
  if ((goal.ninja || goal.mode === 'lurk' || clutchSneak(g, e)) && dist > 50) { c.mx *= .55; c.my *= .55; } // sneak in silently

  if (goal.mode === 'plant' && g.canPlant(e) && dist < 30) { c.action = true; c.mx = c.my = 0; }
  if (goal.mode === 'defuse' && g.canDefuse(e)) {
    // last guard alive with time to spare: tap the defuse to make them peek, let go and watch, then do it for real
    const need = RULES.defuseTime / (e.kit ? 2 : 1);
    if (!ai.faked && ai.stand === 'clutch' && g.bomb.t > need + 2.6 && g.ents.some(o => o.alive && o.team !== e.team)) ai.faked = { until: g.time + .35, watch: g.time + 2 };
    const f = ai.faked && ai.faked.watch ? ai.faked : null;
    if (f && g.time >= f.until && g.time < f.watch && g.bomb.t > need + .3) { c.mx = c.my = 0; } // the bait: off the charge, gun up (the fight code takes any peek)
    else { c.action = true; c.mx = c.my = 0; if (f && g.time >= f.watch) ai.faked = { done: true }; }
  }
  if (dist < 26 && ai.lastSeenT > 0 && !objective) ai.lastSeenT = 0;

  // an enemy frag about to land near us: get out of its blast (not while planting or defusing)
  if (!ai.noUtilReact && !e.acting) for (const n of g.nades) {
    if (n.type !== 'frag' || !n.owner || n.owner.team === e.team || n.t > 1.2) continue;
    const p = nadePop(n), d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < 260 && los(p.x, p.y, e.x, e.y)) { const l = d || 1; c.mx = (e.x - p.x) / l; c.my = (e.y - p.y) / l; break; }
  }
  // where to look
  let want = e.ang;
  const holding = (goal.mode === 'hold' || goal.mode === 'lurk') && dist < 30 && ai.watch && !(ai.lastSeenT > 0);
  ai.anchor = holding || goal.mode === 'stage' || ((goal.mode === 'wait' || goal.mode === 'save' || goal.mode === 'fallback') && dist < 30);
  const heard = ai.heard && g.time - ai.heard.t < 3 ? ai.heard : null; // keep an eye on a sound until it goes quiet
  if ((goal.mode === 'stage' || holding) && ai.alert == null && heard) want = Math.atan2(heard.y - e.y, heard.x - e.x);
  else if (goal.mode === 'stage' && ai.alert == null) { const l = goal.look || g.bomb; want = Math.atan2(l.y - e.y, l.x - e.x); }
  else if (holding && ai.alert == null) { ai.sweep += dt; want = Math.atan2(ai.watch.y - e.y, ai.watch.x - e.x) + Math.sin(ai.sweep * .9 + e.id) * .35; }
  else if (ai.alert != null) { want = ai.alert; ai.alertT = (ai.alertT || 0) + dt; if (ai.alertT > 1) { ai.alert = null; ai.alertT = 0; } }
  else if (Math.hypot(c.mx, c.my) > .2) want = Math.atan2(c.my, c.mx);
  else { ai.sweep += dt; want = e.ang + Math.sin(ai.sweep * 1.3 + e.id) * 2.2 * dt * 3; }
  // shoot where an enemy was just seen or heard through wood (1-2 crate/plank/door tiles, guns that punch through),
  // or into a smoke they're behind: short bursts, not a whole magazine
  const bang = ai.noWallbang ? null : wallbangAt(g, e, w, slot);
  if (bang) want = Math.atan2(bang.y - e.y, bang.x - e.x);
  turnTo(e, c, want, 7, dt);
  if (bang && Math.abs(angDiff(want, c.aimAng)) < .06 && g.time < (ai.bangUntil || 0)) c.fire = true;

  if (slot.mag < WEAPONS[slot.id].mag * .45 && e.reloadT <= 0) c.reload = true;
  if (e.cur === 1 && e.slots[0] && e.reloadT <= 0) c.swap = true;
  return c;
}
