// Flash Attack — team votes: economy + tactic options, tallying, and bot defaults
import { random } from './rng.js';
import { pick } from './game.js';
import { WEAPONS, RULES } from './config.js';

export const ECO = [
  { id: 'eco',     name: 'ECO',      short: 'ECO',     desc: 'Save cash · pistols only' },
  { id: 'partial', name: 'PARTIAL',  short: 'PARTIAL', desc: 'SMGs, shotguns + vests' },
  { id: 'full',    name: 'FULL BUY', short: 'FULL',    desc: 'Rifles, armour, grenades' },
  { id: 'force',   name: 'FORCE BUY', short: 'FORCE',  desc: 'Spend it all on the best you can' },
];

export const TACTICS = {
  atk: [
    { id: 'pushA', name: 'PUSH A', desc: 'Everyone hits A together' },
    { id: 'pushB', name: 'PUSH B', desc: 'Everyone hits B together' },
    { id: 'split', name: 'SPLIT',  desc: 'Pinch both sites at once' },
    { id: 'fake',  name: 'FAKE',   desc: 'Noise at one site, hit the other' },
  ],
  def: [
    { id: 'split',  name: 'EVEN SPLIT', desc: '2 on A · 2 on B' },
    { id: 'stackA', name: 'STACK A',    desc: '3 on A · 1 on B' },
    { id: 'stackB', name: 'STACK B',    desc: '1 on A · 3 on B' },
    { id: 'allA',   name: 'ALL A',      desc: 'Everyone on A' },
    { id: 'allB',   name: 'ALL B',      desc: 'Everyone on B' },
    { id: 'mid',    name: 'MID LURK',   desc: '1 A · 1 B · 1 mid · 1 roam' },
  ],
};

// Guard positions per tactic. First slot is the human's suggested spot.
// 'A'/'B' anchor a site, a trailing '*' rotates when the attack is called elsewhere,
// 'M' lurks forward in mid, 'F' roams near spawn and rotates on the first call.
export const DEF_SLOTS = {
  split:  ['A', 'B', 'A*', 'B*'],
  stackA: ['A', 'A', 'A*', 'B'],
  stackB: ['B', 'B', 'B*', 'A'],
  allA:   ['A', 'A*', 'A*', 'A'],
  allB:   ['B', 'B*', 'B*', 'B'],
  mid:    ['A', 'B', 'M', 'F'],
};

export function teamCash(g, team) {
  const es = g.ents.filter(e => e.team === team);
  return Math.round(es.reduce((s, e) => s + e.money, 0) / es.length);
}

// What a sensible team would do with its money. Uses the mode's own rules (Wingman halves are 5 rounds, first to 6).
const FULL = 3700; // rifle + vest + a grenade or two
export function recommendEco(g, team) {
  const es = g.ents.filter(e => e.team === team), C = g.cfg, half = C.swapAfter, theirs = g.score[1 - team];
  const avg = teamCash(g, team);
  // money is worth nothing after this round: the last round of a half (money resets at the swap),
  // a round that ends the match if it's lost, and pistol rounds (spend the $800 on a vest, pistol or utility)
  const pistol = g.round === 1 || g.round === half + 1;
  const lastOfHalf = !g.ot && g.round === half, theyWinIfWeLose = !g.ot && theirs >= C.winScore - 1;
  // a gun kept from last round counts as money already spent on this one
  const kept = es.reduce((s, e) => s + (e.alive && e.slots[0] ? WEAPONS[e.slots[0].id].price : 0), 0) / es.length;
  if (avg + kept >= FULL) return 'full';
  if (pistol || lastOfHalf || theyWinIfWeLose) return 'force';
  // on a losing run, look one round ahead: if saving now means a full buy next round even after losing
  // this one too, save (a team that just won keeps the pressure on with SMGs instead)
  const streak = (g.lossStreak && g.lossStreak[team]) || 0;
  const lossPay = Math.min(RULES.lossMax, RULES.lossReward + RULES.lossStep * streak); // what losing this round pays
  if (streak > 0 && avg + kept + lossPay >= FULL) return 'eco';
  // otherwise: SMGs if the money's there, else save
  return avg >= 2100 ? 'partial' : 'eco';
}

export function autoTactic(role, last) {
  const r = random();
  if (last) {
    const other = last.site === 'A' ? 'B' : 'A';
    if (role === 'atk') {
      if (!last.atkWon && r < .65) return random() < .7 ? 'push' + other : 'fake'; // got stopped there: go elsewhere
      if (last.atkWon && r < .5) return 'push' + last.site;                             // it worked: do it again
    } else if (last.atkWon && r < .5) return 'stack' + last.site;                       // lost that site: stack it
  }
  if (role === 'atk') return r < .2 ? 'pushA' : r < .4 ? 'pushB' : r < .7 ? 'split' : 'fake';
  return r < .35 ? 'split' : r < .5 ? 'stackA' : r < .65 ? 'stackB' : r < .85 ? 'mid' : r < .925 ? 'allA' : 'allB';
}

// Most votes wins; ties are broken at random; no votes falls back to the default.
export function tally(counts, fallback) {
  let best = [], max = 0;
  for (const [id, n] of Object.entries(counts)) {
    if (n > max) { max = n; best = [id]; } else if (n === max) best.push(id);
  }
  return best.length ? pick(best) : fallback;
}

export function planLabel(g, team) {
  const p = g.teamPlan && g.teamPlan[team];
  if (!p) return 'voting…';
  const eco = ECO.find(o => o.id === p.eco).short;
  if (g.role({ team }) === 'def') return eco + ' · ' + TACTICS.def.find(o => o.id === p.tac).name;
  const P = g.plan;
  const tac = p.tac === 'fake' ? `FAKE ${P.fake} → HIT ${P.site}` : p.tac === 'split' ? `SPLIT · CHARGE TO ${P.site}` : TACTICS.atk.find(o => o.id === p.tac).name;
  return eco + ' · ' + tac;
}

// One line telling the human what the team expects of them
export function playerHint(g, e) {
  const p = g.teamPlan[e.team];
  if (!p) return '';
  if (g.role(e) === 'atk') {
    const P = g.plan;
    if (p.tac === 'fake') return `Everyone shows at ${P.fake} first, then hits ${P.site}`;
    if (p.tac === 'split') return `Half the team hits each site · charge goes to ${P.site}`;
    return `Whole team pushes ${P.site}`;
  }
  const s = g.playerSpot || 'A';
  if (s === 'M') return 'Your spot: lurk in mid';
  if (s === 'F') return 'Your spot: roam near spawn, rotate on the call';
  return `Your spot: site ${s[0]}` + (s.endsWith('*') ? ' (rotate on the call)' : '');
}
