// Flash Attack — progression: daily & weekly missions, login streak, weapon mastery and the free reward track.
// Stored on the device. Everything pays coins or cosmetics; there is no real money.
import { WEAPONS } from './config.js';

const KEY = 'flashattack.progress.v1';
const DAY = 864e5;
export const dayNum = (t = Date.now()) => Math.floor((t - new Date(t).getTimezoneOffset() * 6e4) / DAY); // local day
export const weekNum = (t = Date.now()) => Math.floor((dayNum(t) + 3) / 7);                             // weeks start Monday

// ---------- missions ----------
const GUNS = ['buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot', 'whisper', 'pip'];
const MODE_NAMES = { classic: 'Classic', wingman: 'Wingman', retake: 'Retakes', dm: 'Deathmatch', arms: 'Arms Race', duel: '1v1 Duel' };
// counter: how a finished match adds progress. m = { e (you), won, mode, ranked, score }
const T = {
  kills:   { make: n => ({ text: `Get ${n} kills`, n }), count: m => m.e.kills },
  gun:     { make: (n, r) => { const w = GUNS[(r() * GUNS.length) | 0], k = Math.max(3, Math.round(n * .5)); return { text: `Get ${k} kills with the ${WEAPONS[w].name}`, n: k, w }; }, count: (m, q) => (m.e.wkills || {})[q.w] || 0 },
  wins:    { make: n => ({ text: `Win ${n} match${n > 1 ? 'es' : ''}`, n }), count: m => m.won ? 1 : 0 },
  play:    { make: n => ({ text: `Play ${n} matches`, n }), count: () => 1 },
  mode:    { make: (n, r) => { const md = ['wingman', 'retake', 'dm', 'arms', 'duel'][(r() * 5) | 0]; return { text: `Play ${n} ${MODE_NAMES[md]} match${n > 1 ? 'es' : ''}`, n, md }; }, count: (m, q) => m.mode === q.md ? 1 : 0 },
  plants:  { make: n => ({ text: `Plant the charge ${n} times`, n }), count: m => m.e.plants },
  defuses: { make: n => ({ text: `Defuse the charge ${n} times`, n }), count: m => m.e.defuses },
  mvps:    { make: n => ({ text: `Earn ${n} round MVPs`, n }), count: m => m.e.mvps },
  crits:   { make: n => ({ text: `Land ${n} critical hits`, n }), count: m => m.e.crits },
  blinds:  { make: n => ({ text: `Flash ${n} enemies`, n }), count: m => m.e.blinds },
  nades:   { make: n => ({ text: `Get ${n} grenade kills`, n }), count: m => ((m.e.wkills || {}).frag || 0) + ((m.e.wkills || {}).molly || 0) },
  knife:   { make: n => ({ text: `Get ${n} knife kill${n > 1 ? 's' : ''}`, n }), count: m => (m.e.wkills || {}).knife || 0 },
  dmg:     { make: n => ({ text: `Deal ${n} damage`, n }), count: m => Math.round(m.e.dmg) },
  ranked:  { make: n => ({ text: `Win ${n} ranked match${n > 1 ? 'es' : ''}`, n }), count: m => m.ranked && m.won ? 1 : 0 },
};
const DAILY = [['kills', 15], ['gun', 10], ['wins', 1], ['play', 2], ['mode', 1], ['plants', 2], ['defuses', 1], ['mvps', 3], ['crits', 10], ['blinds', 6], ['nades', 2], ['dmg', 1500], ['knife', 1]];
const WEEKLY = [['kills', 120], ['gun', 50], ['wins', 6], ['play', 12], ['mode', 4], ['plants', 12], ['defuses', 6], ['mvps', 20], ['crits', 70], ['blinds', 40], ['nades', 12], ['dmg', 12000], ['ranked', 3]];
function rng(seed) { let s = seed % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function roll(pool, n, seed, reward) {
  const r = rng(seed), picks = [], used = new Set();
  while (picks.length < n) { const [type, amt] = pool[(r() * pool.length) | 0]; if (used.has(type)) continue; used.add(type); picks.push({ type, ...T[type].make(amt, r), prog: 0, done: false, claimed: false, coins: reward[0], xp: reward[1] }); }
  return picks;
}
const fresh = () => ({ daily: null, weekly: null, streak: { last: -1, count: 0 }, mastery: {}, pass: { season: 1, xp: 0, claimed: [] }, rerolled: -1 });
export let PG = fresh();
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) PG = { ...fresh(), ...s }; } catch (e) { /* storage unavailable */ }
export function saveProgress() { try { localStorage.setItem(KEY, JSON.stringify(PG)); } catch (e) { /* storage unavailable */ } }

// new day / week: fresh missions
export function refreshMissions() {
  const d = dayNum(), w = weekNum();
  if (!PG.daily || PG.daily.day !== d) PG.daily = { day: d, list: roll(DAILY, 3, d * 7919 + 13, [150, 400]) };
  if (!PG.weekly || PG.weekly.week !== w) PG.weekly = { week: w, list: roll(WEEKLY, 3, w * 104729 + 7, [600, 1500]) };
  saveProgress();
}
export function rerollDaily(i) {
  if (PG.rerolled === dayNum() || !PG.daily || PG.daily.list[i].done) return false;
  const others = new Set(PG.daily.list.map(q => q.type));
  const pool = DAILY.filter(([t]) => !others.has(t));
  PG.daily.list[i] = roll(pool, 1, Date.now() % 100000, [150, 400])[0];
  PG.rerolled = dayNum(); saveProgress(); return true;
}
export const msToReset = () => { const t = new Date(); t.setHours(24, 0, 0, 0); return t - Date.now(); };

// ---------- login streak ----------
export const STREAK = [100, 150, 200, 250, 300, 400, 800];
// call once when the app opens: returns the reward for today if it's a new day
export function checkIn() {
  const d = dayNum(), s = PG.streak;
  if (s.last === d) return null;
  s.count = s.last === d - 1 ? s.count + 1 : 1; s.last = d;
  const coins = STREAK[(s.count - 1) % STREAK.length];
  saveProgress();
  return { day: s.count, coins };
}

// ---------- weapon mastery ----------
export const MASTERY = [25, 75, 150, 300, 500];                 // kills for levels I..V
export const MASTERY_NAMES = ['—', 'I', 'II', 'III', 'IV', 'V'];
export function masteryOf(wid) {
  const k = PG.mastery[wid] || 0; let lvl = 0; while (lvl < MASTERY.length && k >= MASTERY[lvl]) lvl++;
  const prev = lvl ? MASTERY[lvl - 1] : 0, next = MASTERY[lvl];
  return { kills: k, lvl, next, prog: next ? (k - prev) / (next - prev) : 1 };
}

// ---------- reward track ----------
export const PASS_XP = 800, PASS_TIERS = 30;
// coins on most tiers, catalog items on some, track-only items at 10, 20 and 30
export const PASS_REWARDS = Array.from({ length: PASS_TIERS }, (_, i) => {
  const t = i + 1;
  if (t === 10) return { item: 'wrap_aurora', name: 'Aurora Wrap' };
  if (t === 20) return { item: 'fx_lightning', name: 'Lightning Kill FX' };
  if (t === 30) return { item: 'hat_laurel', name: 'Champion Laurel' };
  if (t % 5 === 0) return { item: ['hat_shades', 'suit_camo', 'hat_mohawk', 'suit_neon', 'wrap_lava', 'suit_galaxy'][t / 5 - 1] || 'hat_crown', name: null };
  return { coins: t % 3 === 0 ? 300 : 150 };
});
export const passTier = () => Math.min(PASS_TIERS, Math.floor(PG.pass.xp / PASS_XP));

// ---------- after a match ----------
// m = { e, won, mode, ranked, xp }. Returns what changed so the end screen can show it.
export function recordProgress(m) {
  refreshMissions();
  const out = { missions: [], mastery: [], tiersBefore: passTier(), tiersAfter: 0 };
  for (const q of [...PG.daily.list, ...PG.weekly.list]) {
    if (q.done) continue;
    q.prog = Math.min(q.n, q.prog + (T[q.type].count(m, q) || 0));
    if (q.prog >= q.n) { q.done = true; out.missions.push(q); }
  }
  for (const [w, n] of Object.entries(m.e.wkills || {})) {
    if (!WEAPONS[w]) continue;
    const before = masteryOf(w).lvl; PG.mastery[w] = (PG.mastery[w] || 0) + n; const after = masteryOf(w).lvl;
    if (after > before) out.mastery.push({ w, lvl: after });
  }
  PG.pass.xp += m.xp + out.missions.reduce((s, q) => s + q.xp, 0);
  out.tiersAfter = passTier();
  saveProgress();
  return out;
}
export function claimMission(q) { if (!q.done || q.claimed) return 0; q.claimed = true; saveProgress(); return q.coins; }
export function claimTier(t) { if (t > passTier() || PG.pass.claimed.includes(t)) return null; PG.pass.claimed.push(t); saveProgress(); return PASS_REWARDS[t - 1]; }
