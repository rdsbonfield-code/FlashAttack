// Flash Attack — game modes. Each one is a set of rule overrides the simulation reads from g.cfg.
import { random } from './rng.js';
import { TILE, WEAPONS } from './config.js';

export const MODES = {
  classic: { name: 'Classic', short: 'CLASSIC', desc: '4v4 · plant the charge · first to 7', teamSize: 4, winScore: 7, swapAfter: 6, roundTime: 120, bomb: true, buy: true, vote: true },
  wingman: { name: 'Wingman', short: 'WINGMAN', desc: '2v2 · one site · first to 6', teamSize: 2, winScore: 6, swapAfter: 5, roundTime: 90, bomb: true, buy: true, vote: false, oneSite: true },
  retake:  { name: 'Retakes', short: 'RETAKES', desc: 'Charge already down · free guns · hold it or retake it', teamSize: 4, winScore: 7, swapAfter: 6, roundTime: 40, bomb: 'planted', buy: false, vote: false, loadout: 'mixed', bench: 0 },
  dm:      { name: 'Deathmatch', short: 'DEATHMATCH', desc: 'Team deathmatch · respawns · random gun every life · first to 40', teamSize: 4, roundTime: 300, bomb: false, buy: false, vote: false, respawn: 2.5, killTarget: 40, loadout: 'random' },
  arms:    { name: 'Arms Race', short: 'ARMS RACE', desc: 'New gun every kill · first knife kill wins', teamSize: 4, roundTime: 420, bomb: false, buy: false, vote: false, respawn: 2, arms: true },
  duel:    { name: '1v1 Duel', short: '1v1 DUEL', desc: 'You vs a ladder player near your rating · same gun · first to 5', teamSize: 1, winScore: 5, swapAfter: 99, roundTime: 45, bomb: false, buy: false, vote: false, loadout: 'same' },
};
export const MODE_IDS = Object.keys(MODES);
// Arms race: strongest gun first, the knife last
export const ARMS = ['hammer', 'lancer', 'longshot', 'triad', 'buzzer', 'thumper', 'whisper', 'pip', 'knife'];
const RANDOM = ['lancer', 'lancer', 'triad', 'buzzer', 'thumper', 'hammer', 'longshot'];
const DUEL = ['pip', 'whisper', 'lancer', 'triad', 'buzzer', 'thumper', 'longshot', 'hammer'];
const pickOne = a => a[(random() * a.length) | 0];

// gear for modes without buying
export function giveLoadout(g, e, kind) {
  const mk = id => ({ id, mag: WEAPONS[id].mag, res: WEAPONS[id].res });
  e.flash = e.frag = e.molly = e.smoke = 0; e.kit = false;
  if (kind === 'arms') {
    const id = ARMS[Math.min(e.armsLvl || 0, ARMS.length - 1)];
    if (id === 'knife') { e.slots = [null, { id: 'pip', mag: 0, res: 0 }]; e.cur = 1; }
    else if (WEAPONS[id].sidearm || id === 'pip') { e.slots = [null, mk(id)]; e.cur = 1; }
    else { e.slots = [mk(id), mk('pip')]; e.cur = 0; }
    e.armor = 0; return;
  }
  let id = kind === 'same' ? g.duelGun : pickOne(RANDOM);
  if (kind === 'mixed') id = pickOne(['lancer', 'lancer', 'triad', 'triad', 'buzzer', 'hammer', 'longshot', 'thumper']);
  if (WEAPONS[id].sidearm || id === 'pip') e.slots = [null, mk(id)]; else e.slots = [mk(id), mk('pip')];
  e.cur = e.slots[0] ? 0 : 1;
  e.armor = kind === 'same' ? 0 : 50;
  if (kind === 'mixed') { const u = pickOne(['flash', 'smoke', 'molly', 'frag', 'flash']); e[u] = 1; if (g.role(e) === 'def') e.kit = random() < .5; }
}

// open floor spots spread over the map, used for respawns, duels and roaming bots
export function roamPoints(solid, tileAt, MW, MH) {
  const pts = [];
  for (let y = 2; y < MH - 2; y += 2) for (let x = 2; x < MW - 2; x += 2) {
    if (solid(x, y) || tileAt(x, y) === 'v' || tileAt(x, y) === 'w') continue;
    let open = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!solid(x + dx, y + dy)) open++;
    if (open >= 8) pts.push({ x: (x + .5) * TILE, y: (y + .5) * TILE });
  }
  return pts;
}
// a respawn spot: far from enemies and out of their sight, with some randomness
export function respawnSpot(g, e, los) {
  const foes = g.ents.filter(o => o.alive && o.team !== e.team);
  let best = null, bs = -1e9;
  for (let i = 0; i < 40; i++) {
    const p = pickOne(g.roamPts);
    let near = 1e9, seen = false;
    for (const o of foes) { const d = Math.hypot(o.x - p.x, o.y - p.y); near = Math.min(near, d); if (d < 1100 && los(o.x, o.y, p.x, p.y)) seen = true; }
    const score = Math.min(near, 1400) - (seen ? 900 : 0) + random() * 200;
    if (score > bs) { bs = score; best = p; }
  }
  return best;
}
