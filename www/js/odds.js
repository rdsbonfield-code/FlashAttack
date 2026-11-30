// Flash Attack — how likely a team is to win the round from here.
// Used by the save / clutch decision (and the debug overlay and the sim's calibration check).
// Fight strength: each living player is worth their effective HP (armour counts) times how good their gun is,
// a little more with grenades in their pocket. Sides compare as strength^K (Lanchester-style: numbers matter
// more than a straight sum). Then the objective: the clock before a plant, the fuse after one.
import { WEAPONS, RULES } from './config.js';
import { SITES } from './game.js';
import { track } from './knowledge.js';

// Tuned against the sim's calibration table (tools/sim.mjs --calOnly): fights here are more one-sided than a
// plain strength ratio, more so once the charge is down, and guards holding a site have an edge before the plant.
export const ODDS = { K: 2, postK: 3, hold: 1.15, min: .03, max: .97 };

// how much a gun is worth in a fight, about 0.4 (starting pistol) to 1 (rifles and up)
export const gunPower = e => {
  const s = e.slots[0] || e.slots[1], w = s && WEAPONS[s.id];
  return w ? .4 + .6 * Math.min(1, w.price / 2700) : .3;
};
export function strength(e) {
  if (!e.alive) return 0;
  const hp = e.hp + Math.min(e.armor || 0, e.hp * .67) * .8;  // a vest soaks 40% of each hit while it lasts
  const util = Math.min(.15, ((e.flash || 0) + (e.frag || 0) + (e.molly || 0) + (e.smoke || 0)) * .05);
  return hp / 100 * gunPower(e) * (1 + util);
}
// An enemy as a team sees it: HP if a death callout gave it, otherwise full. Guns and armour: pistols and no vest
// if the team thinks they're saving this round (g.enemyEcoGuess[view]), otherwise the same as our own team's.
function seenStrength(g, view, e) {
  if (!e.alive) return 0;
  const tr = track(g, view, e), hp = tr && tr.hp != null ? tr.hp : 100;
  const eco = g.enemyEcoGuess && g.enemyEcoGuess[view];
  let armor, power;
  // (assuming a full buy for every unseen enemy made bots save twice as often and lose more matches in the A/B
  // test, so the guess is only trusted when it says they're broke)
  if (eco === 'eco') { armor = 0; power = .5; }
  else {
    const own = g.ents.filter(o => o.team === view);
    armor = own.reduce((s, o) => s + (o.armor || 0), 0) / own.length; power = own.reduce((s, o) => s + gunPower(o), 0) / own.length;
  }
  return (hp + Math.min(armor, hp * .67) * .8) / 100 * power;
}
const sideStrength = (g, team, view) => g.ents.reduce((s, e) => s + (e.team !== team ? 0 : view == null || e.team === view ? strength(e) : seenStrength(g, view, e)), 0);
// where an enemy is, as far as a team knows: its last track, or (never seen) somewhere back near the charge's far side
const seenPos = (g, view, e, fx, fy) => { if (view == null || e.team === view) return e; const tr = track(g, view, e); return tr || { x: fx, y: fy }; };
const run = e => RULES.speed * (e.slots[e.cur] ? WEAPONS[e.slots[e.cur].id].move : 1);
const eta = (e, x, y) => Math.hypot(x - e.x, y - e.y) * 1.45 / run(e); // paths are about 45% longer than a straight line

// Chance that `team` wins the round, 0..1. With `view` (a team), the enemy side is judged only from what that
// team knows (bots deciding whether to save use this); without it, from the true state (the sim's calibration).
export function winChance(g, team, view = null) {
  let a = sideStrength(g, team, view), b = sideStrength(g, 1 - team, view);
  if (!b) return 1;
  if (!a) return 0;
  const clamp = p => Math.max(ODDS.min, Math.min(ODDS.max, p)), fight = (x, y, k) => Math.pow(x, k) / (Math.pow(x, k) + Math.pow(y, k));
  if (g.cfg.bomb !== true && g.cfg.bomb !== 'planted') return clamp(fight(a, b, ODDS.K));
  const atk = g.atkTeam, b0 = g.bomb, raiders = g.ents.filter(e => e.alive && e.team === atk);
  const planted = b0.state === 'planted';
  if (!planted) { if (team === atk) b *= ODDS.hold; else a *= ODDS.hold; } // guards on their site have the edge
  const p = fight(a, b, planted ? ODDS.postK : ODDS.K); // a straight fight to the last player
  const guards = g.ents.filter(e => e.alive && e.team !== atk);
  let pAtk = team === atk ? p : 1 - p;
  if (b0.state === 'planted') {
    // guards must get there and finish the defuse before it goes off; the less spare time, the worse for them
    const slack = Math.max(...guards.map(e => {
      const own = view == null || e.team === view, at = seenPos(g, view, e, b0.x + 900, b0.y);
      const who = own ? e : { x: at.x, y: at.y, slots: [], cur: 0 }, kit = own ? e.kit : false; // (a raider can't see kits or guns)
      return b0.t - eta(who, b0.x, b0.y) - RULES.defuseTime / (kit ? 2 : 1);
    }));
    if (slack < 0) pAtk = 1;                                    // nobody can make it: it's going to blow
    else pAtk = 1 - (1 - pAtk) * Math.min(1, .45 + slack / 20); // a tight clock helps the raiders
  } else if (g.phase === 'live') {
    // raiders must win the fight or plant before the clock runs out; the charge has to get to a site
    // guards don't know the raiders' plan, where the carrier is unless they've seen them, or where a dropped
    // charge lies: for them, the charge is as close as the nearest site to the carrier's last sighting, or right there
    const raiderView = view == null || view === atk;
    const c = b0.state !== 'carried' ? null : raiderView ? b0.carrier : track(g, view, b0.carrier) ? { ...track(g, view, b0.carrier), slots: [], cur: 0 } : null;
    const near = p => Object.values(SITES).reduce((a, s) => Math.hypot(p.x - s.cx, p.y - s.cy) < Math.hypot(p.x - a.cx, p.y - a.cy) ? s : a);
    const site = raiderView ? SITES[g.plan && g.plan.site] || Object.values(SITES)[0] : c ? near(c) : null;
    const toSite = c && site ? eta(c, site.cx, site.cy) : raiderView && b0.state === 'dropped' && raiders.length
      ? Math.min(...raiders.map(e => eta(e, b0.x, b0.y))) + Math.hypot(b0.x - site.cx, b0.y - site.cy) * 1.45 / RULES.speed : 0;
    // a short clock hurts the raiders, less so when they're well ahead (they can plant when they like)
    const spare = g.timer - toSite - RULES.plantTime;
    const clock = spare < 0 ? .25 : Math.min(1, .55 + spare / 40);
    pAtk *= clock + (1 - clock) * Math.max(0, pAtk - .5) * 2;
  }
  return clamp(team === atk ? pAtk : 1 - pAtk);
}
