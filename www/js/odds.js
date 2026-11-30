// Flash Attack — how likely a team is to win the round from here.
// Used by the save / clutch decision (and the debug overlay and the sim's calibration check).
// Fight strength: each living player is worth their effective HP (armour counts) times how good their gun is,
// a little more with grenades in their pocket. Sides compare as strength^K (Lanchester-style: numbers matter
// more than a straight sum). Then the objective: the clock before a plant, the fuse after one.
import { WEAPONS, RULES } from './config.js';
import { SITES } from './game.js';

export const ODDS = { K: 1.5 }; // tuned against the sim's calibration table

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
const sideStrength = (g, team) => g.ents.reduce((s, e) => s + (e.team === team ? strength(e) : 0), 0);
const run = e => RULES.speed * (e.slots[e.cur] ? WEAPONS[e.slots[e.cur].id].move : 1);
const eta = (e, x, y) => Math.hypot(x - e.x, y - e.y) * 1.45 / run(e); // paths are about 45% longer than a straight line

// Chance that `team` wins the round, 0..1
export function winChance(g, team) {
  const a = sideStrength(g, team), b = sideStrength(g, 1 - team);
  if (!b) return 1;
  if (!a) return 0;
  let p = Math.pow(a, ODDS.K) / (Math.pow(a, ODDS.K) + Math.pow(b, ODDS.K)); // a straight fight to the last player
  if (g.cfg.bomb !== true && g.cfg.bomb !== 'planted') return p;
  const atk = g.atkTeam, b0 = g.bomb, raiders = g.ents.filter(e => e.alive && e.team === atk);
  const guards = g.ents.filter(e => e.alive && e.team !== atk);
  let pAtk = team === atk ? p : 1 - p;
  if (b0.state === 'planted') {
    // guards must get there and finish the defuse before it goes off; the less spare time, the worse for them
    const slack = Math.max(...guards.map(e => b0.t - eta(e, b0.x, b0.y) - RULES.defuseTime / (e.kit ? 2 : 1)));
    if (slack < 0) pAtk = 1;                                    // nobody can make it: it's going to blow
    else pAtk = 1 - (1 - pAtk) * Math.min(1, .45 + slack / 20); // a tight clock helps the raiders
  } else if (g.phase === 'live') {
    // raiders must win the fight or plant before the clock runs out; the charge has to get to a site
    const site = SITES[g.plan && g.plan.site] || Object.values(SITES)[0];
    const c = b0.state === 'carried' ? b0.carrier : null;
    const toSite = c ? eta(c, site.cx, site.cy) : b0.state === 'dropped' && raiders.length
      ? Math.min(...raiders.map(e => eta(e, b0.x, b0.y))) + Math.hypot(b0.x - site.cx, b0.y - site.cy) * 1.45 / RULES.speed : 0;
    const spare = g.timer - toSite - RULES.plantTime;
    if (spare < 0) pAtk *= .25;                                 // only a fast full wipe wins it now
    else pAtk *= Math.min(1, .55 + spare / 40);                 // a short clock hurts the raiders
  }
  return team === atk ? pAtk : 1 - pAtk;
}
