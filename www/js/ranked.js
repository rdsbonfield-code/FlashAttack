// Flash Attack — simulated ranked mode: an MMR ladder of 200 bot players that keeps playing between your
// matches, tiers with divisions, and matchmaking against bots near your rating. Stored on the device.
import { randomLook } from './cosmetics.js';
import { PERSONA_IDS } from './bots.js';

const KEY = 'flashattack.ranked.v1';
export const TIERS = [
  { name: 'Bronze', min: 0, color: '#d08a4e' },
  { name: 'Silver', min: 900, color: '#c9d3e6' },
  { name: 'Gold', min: 1100, color: '#ffd23f' },
  { name: 'Platinum', min: 1300, color: '#55e6cf' },
  { name: 'Diamond', min: 1500, color: '#7ab8ff' },
  { name: 'Master', min: 1700, color: '#c58cff' },
  { name: 'Champion', min: 1900, color: '#ff4d6a' },
];
export function tierOf(mmr) {
  let i = 0; TIERS.forEach((t, k) => { if (mmr >= t.min) i = k; });
  const t = TIERS[i], next = TIERS[i + 1];
  if (!next) return { ...t, idx: i, div: '', label: t.name, prog: Math.min(1, (mmr - t.min) / 300) };
  const step = (next.min - t.min) / 3, d = Math.max(0, Math.min(2, Math.floor((mmr - t.min) / step)));
  return { ...t, idx: i, div: ['III', 'II', 'I'][d], label: `${t.name} ${['III', 'II', 'I'][d]}`, prog: ((mmr - t.min) - d * step) / step };
}
// how good a bot of this rating plays (1 = the Normal difficulty bot)
export const skillFor = mmr => Math.max(.45, Math.min(1.8, 1 + (mmr - 1100) / 900));
const expect = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));

// ---------- bot players ----------
const A = ['Shadow', 'Nova', 'Pixel', 'Blaze', 'Frost', 'Rogue', 'Viper', 'Echo', 'Zen', 'Kilo', 'Turbo', 'Ghost', 'Lucky', 'Neon', 'Ace', 'Bolt', 'Comet', 'Drift',
  'Fury', 'Glitch', 'Havoc', 'Iron', 'Jinx', 'Karma', 'Lynx', 'Mango', 'Nitro', 'Onyx', 'Pyro', 'Quake', 'Rex', 'Saber', 'Tango', 'Ultra', 'Vex', 'Wasp', 'Yeti', 'Zap',
  'Cosmic', 'Sly', 'Crimson', 'Atomic', 'Mellow', 'Waffle', 'Noodle', 'Biscuit', 'Captain', 'Silent', 'Crispy', 'Sneaky'];
const B = ['Fox', 'Byte', 'Kid', 'Lord', 'Wolf', 'Hawk', 'King', 'Queen', 'Ninja', 'Cat', 'Shot', 'Storm', 'Fang', 'Zero', 'Star', 'Moth', 'Bear', 'Spark', 'Rider', 'Dash',
  'Panda', 'Goose', 'Toast', 'Bean', 'Blade', 'Pilot', 'Viking', 'Wizard', 'Ranger', 'Bandit'];
const MAINS = ['lancer', 'lancer', 'triad', 'buzzer', 'thumper', 'longshot', 'hammer', 'whisper'];
function rng(seed) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function makeBots(n, seed) {
  const r = rng(seed), used = new Set(), bots = [];
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  while (bots.length < n) {
    let name = A[(r() * A.length) | 0] + B[(r() * B.length) | 0];
    if (r() < .35) name += (r() * 99 + 1) | 0;
    if (name.length > 13 || used.has(name)) continue; used.add(name);
    const mmr = Math.round(Math.max(450, Math.min(2350, 1150 + gauss() * 290)));
    const games = 15 + ((r() * 70) | 0), wr = Math.max(.2, Math.min(.8, .5 + (mmr - 1150) / 2200 + (r() - .5) * .1));
    const w = Math.round(games * wr);
    bots.push({ id: bots.length, name, mmr, w, l: games - w, main: MAINS[(r() * MAINS.length) | 0], style: PERSONA_IDS[(r() * PERSONA_IDS.length) | 0], look: randomLook() });
  }
  return bots;
}

// ---------- state ----------
// seasons follow the calendar month (season 1 = November 2026); placements are the first 5 games of a season
export const calSeason = (d = new Date()) => Math.max(1, (d.getFullYear() - 2026) * 12 + d.getMonth() - 9);
export const PLACEMENTS = 5;
const SEASON_COINS = [200, 400, 700, 1000, 1500, 2200, 3000];
const fresh = () => ({ mmr: 1000, w: 0, l: 0, peak: 1000, history: [], season: 1, calSeason: calSeason(), placed: 0, seasonPeak: 1000, past: [], day: 0, bots: makeBots(200, 20261129), pending: null });
export let RK = fresh();
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.bots) RK = { ...fresh(), ...s }; } catch (e) { /* storage unavailable */ }
if (RK.calSeason == null) { RK.calSeason = calSeason(); RK.placed = Math.min(PLACEMENTS, RK.w + RK.l); RK.seasonPeak = RK.mmr; RK.past = []; }
for (const b of RK.bots) if (!b.style) b.style = PERSONA_IDS[b.id % PERSONA_IDS.length]; // ladders saved before play styles existed
export function saveRanked() { try { localStorage.setItem(KEY, JSON.stringify(RK)); } catch (e) { /* storage unavailable */ } }
export function resetRanked() { RK = fresh(); saveRanked(); }

export function leaderboard() {
  const me = { id: 'me', name: null, mmr: RK.mmr, w: RK.w, l: RK.l, me: true };
  return [...RK.bots, me].sort((a, b) => b.mmr - a.mmr);
}
export const myPosition = () => leaderboard().findIndex(r => r.me) + 1;

// pick 7 bots close to your rating and split them into the fairest teams (you + 3 vs 4)
function bestSplit(players, fixed = null) {
  const n = players.length, idx = [...Array(n).keys()], combos = [];
  const pick = (start, cur) => { if (cur.length === (fixed ? 3 : 4)) { combos.push(cur.slice()); return; } for (let i = start; i < n; i++) { cur.push(i); pick(i + 1, cur); cur.pop(); } };
  pick(0, []);
  let best = null;
  for (const c of combos) {
    const a = c.map(i => players[i]), b = idx.filter(i => !c.includes(i)).map(i => players[i]);
    const avgA = (a.reduce((s, p) => s + p.mmr, 0) + (fixed ? fixed.mmr : 0)) / (a.length + (fixed ? 1 : 0)), avgB = b.reduce((s, p) => s + p.mmr, 0) / b.length;
    const diff = Math.abs(avgA - avgB);
    if (!best || diff < best.diff) best = { a, b, avgA, avgB, diff };
  }
  return best;
}
export function matchmake() {
  const near = RK.bots.slice().sort((x, y) => Math.abs(x.mmr - RK.mmr) - Math.abs(y.mmr - RK.mmr)).slice(0, 18);
  for (let i = near.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [near[i], near[j]] = [near[j], near[i]]; }
  const s = bestSplit(near.slice(0, 7), { mmr: RK.mmr });
  const mm = { team: s.a, enemy: s.b, teamAvg: Math.round(s.avgA), enemyAvg: Math.round(s.avgB), winChance: expect(s.avgA, s.avgB) };
  RK.pending = { team: mm.team.map(b => b.id), enemy: mm.enemy.map(b => b.id), teamAvg: mm.teamAvg, enemyAvg: mm.enemyAvg };
  saveRanked();
  return mm;
}
// result of your ranked match (quitting counts as a loss)
export function finishRanked({ won, perf = 0 }) {
  const P = RK.pending; if (!P) return null;
  const before = RK.mmr, tBefore = tierOf(before);
  const E = expect(P.teamAvg, P.enemyAvg);
  const placing = RK.placed < PLACEMENTS; // placement games move you twice as far
  let delta = Math.round((placing ? 64 : 32) * ((won ? 1 : 0) - E) + perf);
  if (won) delta = Math.max(6, delta); else delta = Math.min(-6, delta);
  RK.mmr = Math.max(0, RK.mmr + delta); RK.peak = Math.max(RK.peak, RK.mmr); won ? RK.w++ : RK.l++;
  RK.placed++; if (RK.placed >= PLACEMENTS) RK.seasonPeak = Math.max(RK.seasonPeak, RK.mmr);
  // the bots in your match move too
  const byId = id => RK.bots[id];
  for (const id of P.team) { const b = byId(id); const d = Math.round(30 * ((won ? 1 : 0) - expect(b.mmr, P.enemyAvg))); b.mmr = Math.max(0, b.mmr + d); won ? b.w++ : b.l++; }
  for (const id of P.enemy) { const b = byId(id); const d = Math.round(30 * ((won ? 0 : 1) - expect(b.mmr, P.teamAvg))); b.mmr = Math.max(0, b.mmr + d); won ? b.l++ : b.w++; }
  RK.history.unshift({ date: Date.now(), won, delta, mmr: RK.mmr }); RK.history = RK.history.slice(0, 30);
  RK.pending = null;
  const sim = simulateLadder(25);
  saveRanked();
  return { delta, before, after: RK.mmr, tBefore, tAfter: tierOf(RK.mmr), sim, placing, placedNow: placing && RK.placed === PLACEMENTS, placed: RK.placed };
}
// end of a season: rewards by your best tier this season, then everyone is pulled halfway back to the middle
export function endSeason() {
  const placedOk = RK.placed >= PLACEMENTS, peak = placedOk ? RK.seasonPeak : null, t = peak != null ? tierOf(peak) : null;
  const coins = t ? SEASON_COINS[t.idx] : 0;
  RK.past.unshift({ season: RK.season, peak, tier: t ? t.label : 'Unranked', color: t ? t.color : '#8f88b0', coins });
  RK.mmr = Math.round(1000 + (RK.mmr - 1000) * .5); RK.seasonPeak = RK.mmr; RK.placed = 0; RK.season++;
  for (const b of RK.bots) b.mmr = Math.round(1150 + (b.mmr - 1150) * .6);
  saveRanked();
  return RK.past[0];
}
// a new calendar month started since you last played: close the old season
export function checkSeason() {
  const cs = calSeason(); if (cs <= RK.calSeason) return null;
  RK.calSeason = cs; return endSeason();
}
// bots play each other: groups of 8 nearby players, fairest split, result by expected score
export function simulateLadder(n) {
  const bots = RK.bots, moves = new Map();
  for (let k = 0; k < n; k++) {
    const anchor = bots[(Math.random() * bots.length) | 0];
    const group = bots.slice().sort((x, y) => Math.abs(x.mmr - anchor.mmr) - Math.abs(y.mmr - anchor.mmr)).slice(0, 14).sort(() => Math.random() - .5).slice(0, 8);
    const s = bestSplit(group);
    const aWins = Math.random() < expect(s.avgA + (Math.random() - .5) * 60, s.avgB);
    for (const [team, opp, win] of [[s.a, s.avgB, aWins], [s.b, s.avgA, !aWins]]) for (const b of team) {
      const d = Math.round(28 * ((win ? 1 : 0) - expect(b.mmr, opp)));
      b.mmr = Math.max(0, b.mmr + d); win ? b.w++ : b.l++;
      moves.set(b, (moves.get(b) || 0) + d);
    }
  }
  RK.day += n >= 100 ? 1 : 0;
  saveRanked();
  const sorted = [...moves.entries()].sort((a, b) => b[1] - a[1]);
  return { matches: n, riser: sorted[0] ? { name: sorted[0][0].name, d: sorted[0][1] } : null, faller: sorted.length ? { name: sorted[sorted.length - 1][0].name, d: sorted[sorted.length - 1][1] } : null };
}
