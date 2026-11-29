// Flash Attack — live matches: five ladder-team matches always running in the background, shown on the home
// screen. Rounds are decided from team ratings on a timer; when you tap in to watch one, a real game starts
// from the current score and you spectate it with the auto director and the esports overlay. Results feed
// back into the ranked ladder.
import { Game } from './game.js';
import { resetBot } from './ai.js';
import { Recorder, ReplayPlayer } from './replay.js';
import { Director, FreeCam } from './director.js';
import { MAPS } from './maps.js';
import { RK, saveRanked, skillFor } from './ranked.js';

const KEY = 'flashattack.live.v1', COUNT = 5, WIN = 7, SWAP = 6;
const ADJ = ['Neon', 'Iron', 'Royal', 'Silent', 'Crimson', 'Lucky', 'Atomic', 'Golden', 'Shadow', 'Turbo', 'Cosmic', 'Wild', 'Frost', 'Savage', 'Electric', 'Midnight'];
const NOUN = ['Wolves', 'Vipers', 'Comets', 'Panthers', 'Rhinos', 'Hornets', 'Sharks', 'Ravens', 'Bandits', 'Titans', 'Foxes', 'Dragons', 'Owls', 'Krakens', 'Yetis', 'Cobras'];
const expect = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
const rnd = (a, b) => a + Math.random() * (b - a);
const ROUND_MS = () => rnd(55, 95) * 1000; // a simulated round lasts about as long as a real one

export let LIVE = { matches: [], nextId: 1 };
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.matches) LIVE = s; } catch (e) { /* storage unavailable */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(LIVE)); } catch (e) { /* storage unavailable */ } };

function newMatch(now) {
  const busy = new Set(LIVE.matches.filter(m => !m.over).flatMap(m => m.teams.flatMap(t => t.ids)));
  const pool = RK.bots.filter(b => !busy.has(b.id));
  // eight players from one part of the ladder, snake-drafted into two even teams
  const anchor = pool[(Math.random() * pool.length) | 0];
  const near = pool.slice().sort((a, b) => Math.abs(a.mmr - anchor.mmr) - Math.abs(b.mmr - anchor.mmr)).slice(0, 14).sort(() => Math.random() - .5).slice(0, 8).sort((a, b) => b.mmr - a.mmr);
  const A = [], B = []; near.forEach((b, i) => ([0, 3, 4, 7].includes(i) ? A : B).push(b.id));
  const names = new Set(LIVE.matches.flatMap(m => m.teams.map(t => t.name)));
  const nouns = new Set([...names].map(n => n.split(' ').pop()));
  const team = ids => { let n; do n = ADJ[(Math.random() * ADJ.length) | 0] + ' ' + NOUN[(Math.random() * NOUN.length) | 0]; while (names.has(n) || nouns.has(n.split(' ').pop())); names.add(n); nouns.add(n.split(' ').pop()); return { name: n, ids, rating: Math.round(ids.reduce((s, id) => s + RK.bots[id].mmr, 0) / ids.length) }; };
  return { id: LIVE.nextId++, teams: [team(A), team(B)], map: MAPS[(Math.random() * MAPS.length) | 0].id, score: [0, 0], round: 1, next: now + ROUND_MS(), started: now, over: false, overAt: 0, winner: -1, watching: false, ot: 0 };
}
function finish(m, winner, now) {
  if (m.over) return;
  m.over = true; m.winner = winner; m.overAt = now; m.watching = false;
  // the ladder moves: every player on both teams
  const [A, B] = m.teams;
  for (const [t, o, won] of [[A, B, winner === 0], [B, A, winner === 1]]) for (const id of t.ids) {
    const b = RK.bots[id]; const d = Math.round(26 * ((won ? 1 : 0) - expect(b.mmr, o.rating)));
    b.mmr = Math.max(0, b.mmr + d); won ? b.w++ : b.l++;
  }
  saveRanked();
}
function playRound(m, now) {
  const [A, B] = m.teams, aWins = Math.random() < expect(A.rating + rnd(-40, 40), B.rating);
  m.score[aWins ? 0 : 1]++; m.round++;
  const [a, b] = m.score;
  if (a === WIN - 1 && b === WIN - 1) m.ot = 1;
  const done = m.ot ? Math.abs(a - b) >= 2 : Math.max(a, b) >= WIN;
  if (done) finish(m, a > b ? 0 : 1, now);
}
// advance everything to now (also catches up after the app was closed)
export function tickLive(now = Date.now()) {
  for (const m of LIVE.matches) {
    if (m.over || m.watching) continue;
    let guard = 0; while (!m.over && now >= m.next && guard++ < 40) { playRound(m, now); m.next += ROUND_MS(); }
  }
  // finished matches stay up for a minute as FINAL, then make way for new ones
  LIVE.matches = LIVE.matches.filter(m => !m.over || now - m.overAt < 60000 || m.watching);
  while (LIVE.matches.length < COUNT) LIVE.matches.push(newMatch(now));
  save();
  return LIVE.matches;
}
export const mapName = id => (MAPS.find(m => m.id === id) || MAPS[0]).name;
export function watchStart(id) { const m = LIVE.matches.find(x => x.id === id); if (m) { m.watching = true; save(); } return m; }
export function watchRound(id, score, round, ot) { const m = LIVE.matches.find(x => x.id === id); if (m) { m.score = score.slice(); m.round = round; m.ot = ot || 0; save(); } }
export function watchEnd(id, winner = null) {
  const m = LIVE.matches.find(x => x.id === id); if (!m) return;
  if (winner != null) finish(m, winner, Date.now());
  else { m.watching = false; m.next = Date.now() + ROUND_MS(); }
  save();
}

// ===================================================================== watching one live
// A real game between the two teams, started at the match's current score, that plays itself. It looks like a
// ReplayPlayer to the rest of the app (same camera modes, director, overlay), so the replay viewer UI drives it.
export class LivePlayer {
  constructor(match, { R, sfx, onBanner, onRound, onEnd }) {
    this.live = true; this.match = match; this.R = R; this.sfx = sfx; this.onBanner = onBanner;
    const g = this.view = new Game(() => {});
    const A = match.teams[0].ids.map(id => RK.bots[id]), B = match.teams[1].ids.map(id => RK.bots[id]);
    const prof = b => ({ name: b.name, mmr: b.mmr, look: b.look, style: b.style, skill: skillFor(b.mmr) });
    this.mapDef = MAPS.find(m => m.id === match.map) || MAPS[0];
    g.start(true, this.mapDef, { name: A[0].name, look: A[0].look, bots: [...A.slice(1), ...B].map(prof), difficulty: 'ranked', teamNames: match.teams.map(t => t.name.toUpperCase()) });
    // the first seat is a ladder player too, not you
    const P = g.player; Object.assign(P, { isPlayer: false, ai: {}, persona: A[0].style, botSkill: skillFor(A[0].mmr), mmr: A[0].mmr });
    // join at the current score: right round number, right sides, money that fits the stage of the half
    const [a, b] = match.score, played = a + b;
    if (played > 0) {
      g.score = [a, b]; g.round = played; g.ot = match.ot || 0;
      g.atkTeam = played >= SWAP && !g.ot ? 1 : g.ot ? played % 2 : 0;
      const inHalf = played >= SWAP ? played - SWAP : played;
      for (const e of g.ents) { e.money = Math.min(9000, 800 + inHalf * 1700); if (g.ot) e.money = 9000; }
      g.newRound();
    }
    for (const e of g.ents) if (e.ai) resetBot(g, e);
    this.rec = new Recorder(g); // turns game events into the replay event format for effects and sound
    const inner = g.emit;
    g.emit = (t, d) => { inner(t, d); if (t === 'roundend') onRound && onRound(g.score, g.round, g.ot); if (t === 'matchend') onEnd && onEnd(g.winner); };
    this.director = new Director(); this.free = new FreeCam();
    this.camMode = 'auto'; this.follow = 0; this.noFog = true; this.speed = 1; this.playing = true;
    this.t = this.t0 = this.t1 = 0; this.rounds = []; this.evI = 0;
    this.rep = { header: { teamNames: match.teams.map(t => t.name.toUpperCase()) } };
  }
  get kd() { return this.view.ents.map(e => ({ k: e.kills, d: e.deaths })); }
  get followed() { return this.view.ents[this.follow]; }
  get subject() { return this.camMode === 'auto' ? this.director.cur || this.view.player : this.view.player; }
  cycleFollow(step) { const n = this.view.ents.length; this.follow = (this.follow + step + n) % n; }
  setMode(m) { ReplayPlayer.prototype.setMode.call(this, m); }
  seek() {}
  countKill() {}
  applyPlan() {}
  update(dt) {
    const g = this.view;
    if (this.playing && !g.over) { let left = dt * this.speed; while (left > 1e-6) { const s = Math.min(1 / 60, left); g.update(s); left -= s; } }
    // replay the new events for effects and sound (the game already handles doors, planks, radio and plans)
    const E = this.rec.events;
    while (this.evI < E.length) { const ev = E[this.evI++]; if (!/^(rnd|door|break|radio|plan)$/.test(ev[1])) ReplayPlayer.prototype.play.call(this, ev); }
    if (E.length > 3000) { E.splice(0, this.evI); this.evI = 0; }
    const W = this.mapDef.rows[0].length * 64, H = this.mapDef.rows.length * 64, f = this.free; f.x = Math.max(200, Math.min(W - 200, f.x)); f.y = Math.max(150, Math.min(H - 150, f.y));
    const subj = this.director.update(g, this.playing ? dt * this.speed : 0, [], this.viewArea);
    if (this.camMode === 'player') { const fo = this.followed.alive ? this.followed : null; if (fo) { g.player = fo; this.director.frame(g, fo, [], this.viewArea); } }
    else if (subj) g.player = subj;
  }
}
