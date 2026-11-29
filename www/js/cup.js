// Flash Attack — the Weekend Cup: draft 3 ladder players, then an 8-team knockout against teams from the ladder.
// Your games are played; everyone else's are simulated from team ratings. Stored on the device.
import { RK } from './ranked.js';

const KEY = 'flashattack.cup.v1';
const ADJ = ['Neon', 'Iron', 'Royal', 'Silent', 'Crimson', 'Lucky', 'Atomic', 'Golden', 'Shadow', 'Turbo', 'Cosmic', 'Wild', 'Frost', 'Savage'];
const NOUN = ['Wolves', 'Vipers', 'Comets', 'Panthers', 'Rhinos', 'Hornets', 'Sharks', 'Ravens', 'Bandits', 'Titans', 'Foxes', 'Dragons', 'Owls', 'Krakens'];
export const STAGES = ['QUARTER-FINAL', 'SEMI-FINAL', 'FINAL'];
const expect = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
const avg = ids => Math.round(ids.reduce((s, id) => s + RK.bots[id].mmr, 0) / ids.length);

export let CUP = null, TROPHIES = 0;
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) { CUP = s.cup; TROPHIES = s.trophies || 0; } } catch (e) { /* storage unavailable */ }
function save() { try { localStorage.setItem(KEY, JSON.stringify({ cup: CUP, trophies: TROPHIES })); } catch (e) { /* storage unavailable */ } }

// nine ladder players near your rating to pick your three teammates from
export function draftPool() {
  return RK.bots.slice().sort((a, b) => Math.abs(a.mmr - RK.mmr) - Math.abs(b.mmr - RK.mmr)).slice(0, 9).sort((a, b) => b.mmr - a.mmr);
}
export function teamRating(ids) { return Math.round((ids.reduce((s, id) => s + RK.bots[id].mmr, 0) + RK.mmr) / (ids.length + 1)); }

export function newCup(mates, myName) {
  const used = new Set(mates), teams = [{ name: `Team ${myName}`, ids: mates, mine: true, rating: teamRating(mates) }];
  // seven teams of four from the part of the ladder around you
  const pool = RK.bots.filter(b => !used.has(b.id)).sort((a, b) => Math.abs(a.mmr - RK.mmr) - Math.abs(b.mmr - RK.mmr)).slice(0, 60);
  for (let i = pool.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const names = new Set();
  for (let t = 0; t < 7; t++) {
    const ids = pool.slice(t * 4, t * 4 + 4).map(b => b.id);
    let n; do n = ADJ[(Math.random() * ADJ.length) | 0] + ' ' + NOUN[(Math.random() * NOUN.length) | 0]; while (names.has(n)); names.add(n);
    teams.push({ name: n, ids, rating: avg(ids) });
  }
  // seed by rating: 1v8, 4v5, 2v7, 3v6
  const order = teams.map((t, i) => i).sort((a, b) => teams[b].rating - teams[a].rating);
  const qf = [[order[0], order[7]], [order[3], order[4]], [order[1], order[6]], [order[2], order[5]]].map(([a, b]) => ({ a, b, winner: null, score: null }));
  CUP = { teams, stages: [qf], stage: 0, out: false, champion: null, date: Date.now() };
  save();
  return CUP;
}
export const myMatch = () => CUP && !CUP.out && CUP.champion == null ? CUP.stages[CUP.stage].find(m => CUP.teams[m.a].mine || CUP.teams[m.b].mine) : null;
export function lineup(m) {
  const mine = CUP.teams[m.a].mine ? m.a : m.b, opp = mine === m.a ? m.b : m.a;
  return { team: CUP.teams[mine].ids.map(id => RK.bots[id]), enemy: CUP.teams[opp].ids.map(id => RK.bots[id]), oppName: CUP.teams[opp].name, oppRating: CUP.teams[opp].rating, myRating: CUP.teams[mine].rating };
}
function simulate(m) {
  const A = CUP.teams[m.a], B = CUP.teams[m.b], aw = Math.random() < expect(A.rating, B.rating);
  m.winner = aw ? m.a : m.b; const l = (Math.random() * 5) | 0; m.score = aw ? [5, l] : [l, 5];
}
function advance() {
  const st = CUP.stages[CUP.stage];
  if (st.some(m => m.winner == null)) return;
  if (st.length === 1) { CUP.champion = st[0].winner; if (CUP.teams[CUP.champion].mine) TROPHIES++; return; }
  const next = []; for (let i = 0; i < st.length; i += 2) next.push({ a: st[i].winner, b: st[i + 1].winner, winner: null, score: null });
  CUP.stages.push(next); CUP.stage++;
}
// your result is in: the rest of the round is simulated, and if you're out the rest of the cup plays out
export function reportMine(won, score) {
  const m = myMatch(); if (!m) return null;
  const mineA = CUP.teams[m.a].mine;
  m.winner = won === mineA ? m.a : m.b; m.score = mineA ? score : [score[1], score[0]];
  for (const o of CUP.stages[CUP.stage]) if (o.winner == null) simulate(o);
  const stageName = STAGES[CUP.stage];
  if (!won) CUP.out = true;
  advance();
  while (CUP.out && CUP.champion == null) { for (const o of CUP.stages[CUP.stage]) if (o.winner == null) simulate(o); advance(); }
  save();
  return { won, stage: stageName, champion: CUP.champion != null ? CUP.teams[CUP.champion] : null, mineChamp: CUP.champion != null && CUP.teams[CUP.champion].mine };
}
export function abandonCup() { CUP = null; save(); }
