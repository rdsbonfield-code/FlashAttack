// Flash Attack — the player's career profile: lifetime stats, XP/levels and recent matches.
// Stored in this browser/app only.
import { WEAPONS } from './config.js';

const KEY = 'flashattack.profile.v1';
const EMPTY = () => ({
  matches: 0, wins: 0, losses: 0, quits: 0, roundsWon: 0, roundsLost: 0,
  kills: 0, deaths: 0, shots: 0, hits: 0, dmg: 0, utilDmg: 0, blinds: 0, crits: 0,
  clutches: 0, mvps: 0, plants: 0, defuses: 0, ninjas: 0, fakes: 0, backstabs: 0,
  bestKills: 0, xp: 0, wkills: {}, maps: {}, history: [], ach: {}, badge: null, heat: {},
});

export let P = EMPTY();
try { P = Object.assign(EMPTY(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable: start fresh */ }
function save() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* storage unavailable */ } }

// Levels get gradually longer: level L -> L+1 costs 400 + 150 * (L - 1) XP
export function levelInfo(xp) {
  let level = 1, need = 400, left = xp;
  while (left >= need) { left -= need; level++; need = 400 + 150 * (level - 1); }
  return { level, into: left, need };
}
const RANKS = [[1, 'Rookie', '#b9c3d6'], [3, 'Recruit', '#8dffb0'], [6, 'Soldier', '#3aa8ff'], [10, 'Veteran', '#b388ff'],
  [15, 'Elite', '#ffb020'], [20, 'Champion', '#ff4d6a'], [30, 'Legend', '#ffd23f']];
export function rankFor(level) { let r = RANKS[0]; for (const x of RANKS) if (level >= x[0]) r = x; return { name: r[1], color: r[2] }; }

// Fold a finished match into the profile. Returns what changed, for the end screen.
export function recordMatch(g, summary = null) {
  const e = g.player, won = g.winner === e.team, rw = g.score[e.team], rl = g.score[1 - e.team];
  const xp = e.kills * 20 + rw * 30 + (won ? 300 : 100) + e.mvps * 50 + e.plants * 25 + e.defuses * 40
    + e.ninjas * 100 + e.clutches * 80 + e.backstabs * 30;
  const before = levelInfo(P.xp).level;
  P.matches++; won ? P.wins++ : P.losses++;
  P.roundsWon += rw; P.roundsLost += rl;
  for (const k of ['kills', 'deaths', 'shots', 'hits', 'dmg', 'utilDmg', 'blinds', 'crits', 'clutches', 'mvps', 'plants', 'defuses', 'ninjas', 'fakes', 'backstabs']) P[k] += Math.round(e[k] || 0);
  P.bestKills = Math.max(P.bestKills, e.kills);
  for (const [w, n] of Object.entries(e.wkills || {})) P.wkills[w] = (P.wkills[w] || 0) + n;
  const m = P.maps[g.map.id] || (P.maps[g.map.id] = { name: g.map.name, played: 0, won: 0 });
  m.played++; if (won) m.won++;
  // heatmaps: where you get kills and where you die on each map (tile counts)
  if (g.heat) {
    const h = P.heat[g.map.id] || (P.heat[g.map.id] = { k: {}, d: {} });
    for (const [x, y] of g.heat.k) h.k[x + ',' + y] = (h.k[x + ',' + y] || 0) + 1;
    for (const [x, y] of g.heat.d) h.d[x + ',' + y] = (h.d[x + ',' + y] || 0) + 1;
  }
  P.history.unshift({ id: summary && summary.id, date: Date.now(), map: g.map.name, won, score: `${rw}–${rl}`, k: e.kills, d: e.deaths, mvps: e.mvps, diff: g.difficulty, summary });
  const dropped = P.history.slice(20); P.history = P.history.slice(0, 20);
  P.xp += xp;
  save();
  return { xp, before, after: levelInfo(P.xp).level, dropped };
}
export function recordQuit() { P.quits++; save(); }
export function resetProfile() { const keep = { ach: P.ach, badge: P.badge }; P = Object.assign(EMPTY(), keep); save(); } // achievements stay earned
export function saveProfile() { save(); }

export const weaponName = id => id === 'frag' ? 'Frag' : id === 'molly' ? 'Molotov' : id === 'knife' ? 'Knife' : id === 'charge' ? 'Charge' : WEAPONS[id] ? WEAPONS[id].name : id;
