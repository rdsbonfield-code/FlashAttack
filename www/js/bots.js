// Flash Attack — bot personalities, team radio chatter, and the enemy "reading" your habits.
import { TILE } from './config.js';
import { SITES, SPAWNS, los } from './game.js';

// Each bot plays one role. Ranked ladder players always keep the same one.
export const PERSONAS = {
  entry:   { name: 'Entry',   short: 'ENTRY',   color: '#ff7a1a', desc: 'First through the door, takes every duel' },
  sniper:  { name: 'Sniper',  short: 'SNIPER',  color: '#b388ff', desc: 'Buys the Longshot, holds long angles from deep cover' },
  lurker:  { name: 'Lurker',  short: 'LURKER',  color: '#8dffb0', desc: 'Sneaks round the other side and catches rotations' },
  support: { name: 'Support', short: 'SUPPORT', color: '#3fd0ff', desc: 'Buys utility, flashes the way in for the team' },
  anchor:  { name: 'Anchor',  short: 'ANCHOR',  color: '#ffd23f', desc: 'Holds a site to the end, never rotates early' },
};
export const PERSONA_IDS = Object.keys(PERSONAS);

// "at A", "in mid", "near their spawn" — spoken from a team's point of view
export function where(g, team, x, y) {
  let best = null, bd = 700;
  for (const s of Object.values(SITES)) { const d = Math.hypot(x - s.cx, y - s.cy); if (d < bd) { bd = d; best = s.id; } }
  if (best) return 'at ' + best;
  const sp = role => { const l = SPAWNS[role]; let sx = 0, sy = 0; for (const t of l) { sx += t.x; sy += t.y; } return { x: (sx / l.length + .5) * TILE, y: (sy / l.length + .5) * TILE }; };
  const mine = g.role({ team }), a = sp(mine), b = sp(mine === 'atk' ? 'def' : 'atk');
  if (Math.hypot(x - b.x, y - b.y) < 650) return 'near their spawn';
  if (Math.hypot(x - a.x, y - a.y) < 650) return 'near our spawn';
  return 'in mid';
}

const pickOne = a => a[(Math.random() * a.length) | 0];
const LINES = {
  spot1: ['One {at}!', 'Enemy {at}!', 'Spotted one {at}', 'Contact {at}'],
  spotN: ['{n} {at}!', '{n} of them {at}!', 'Big push {at}, {n} of them!'],
  mateKill: ['Nice shot!', 'Nice one!', 'Clean.', 'Good kill!', 'Let\'s go!'],
  ownKill: ['Got him!', 'One down', 'Tagged him', 'Down he goes'],
  low: ['I\'m low!', 'Took a lot, {hp} hp', 'Hurt bad, {hp} left'],
  dead: ['Down! He\'s {at}, {hp} hp', 'I\'m out — {at}, he\'s {hp} hp', 'Died {at}, he\'s weak!'],
  deadFull: ['Down! He\'s {at}', 'They got me {at}'],
  carrier: ['I\'ve got the charge', 'Charge is on me', 'Carrying the charge'],
  lurk: ['I\'ll lurk {site}', 'Going quiet round {site}', 'Lurking {site}, call it'],
  anchorHold: ['Holding {site}, not moving', 'I\'ve got {site}'],
  planted: ['Charge down at {site}!', 'Planted {site}, play the timer!'],
  defusing: ['He\'s defusing!', 'Defuse! Stop him!'],
  clutch: ['It\'s on me', 'Last one... I can do this', 'Quiet please'],
  needGun: ['Can someone drop me a gun? Only got ${m}', 'Drop me something? I\'m on ${m}'],
  gave: ['Dropped you a {gun}!', 'Here — {gun} for you', '{gun} for you, go get \'em'],
  thanks: ['Thanks!', 'Legend, thanks', 'Cheers!'],
  go: ['Let\'s go!', 'Going!', 'Moving!'],
  wait: ['Holding', 'Waiting', 'Copy, holding here'],
  onme: ['On my way', 'Coming to you', 'With you'],
  save: ['Saving', 'Falling back', 'Copy, saving'],
  read: ['They\'ve read us — probably stacking {site}', 'Careful, they\'ll be waiting on {site} again'],
  readDef: ['They keep holding {site}… hitting the other side', 'They always sit {site}, let\'s avoid it'],
  win: ['GG round', 'Nice round', 'Easy'],
  lostRound: ['Next one', 'Unlucky', 'We go again'],
};
export function line(kind, vars = {}) {
  return pickOne(LINES[kind]).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '').replace('${m}', '$' + (vars.m ?? ''));
}
