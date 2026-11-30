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
  ready: ['In position — on you', 'Ready when you are', 'Set {site} side, waiting on you'],
  wait: ['Holding', 'Waiting', 'Copy, holding here'],
  onme: ['On my way', 'Coming to you', 'With you'],
  save: ['Saving', 'Falling back', 'Copy, saving'],
  saveWhy: ['{n} of them, can\'t win this, saving', 'Keeping my gun, it\'s {m}v{n}', 'Not worth it, saving'],
  midTaken: ['Mid\'s ours', 'Mid clear, moving on', 'Got mid, let\'s go'],
  fallBack: ['Too many on {site}, falling back', 'Can\'t hold {site} alone, backing off for the retake', 'Giving {site}, we retake'],
  recommit: ['They\'re weak, going back in', 'Wait, this is on, going', 'Changed my mind, I can win this'],
  coachSave: ['{n} left, just save it', 'Save the gun, it\'s 1v{n}', 'Don\'t throw it away, save'],
  coachGo: ['You can win this, 1v{n}', 'It\'s on, take them one at a time', 'Go, you\'ve got this'],
  coachGoHp: ['1v{n}, one of them is {hp} hp', 'Go, last one I hit is on {hp}', 'You\'ve got this, he\'s {hp} hp'],
  siteAtk: ['Rotating to {site}!', 'Switching to {site}, go', '{site} it is'],
  siteDef: ['All on {site}, copy', 'Stacking {site}', 'Heading to {site}'],
  hunt: ['He\'s saving — I\'ll hunt him', 'Going to find the last one', 'Not letting him keep that gun'],
  read: ['They\'ve read us — probably stacking {site}', 'Careful, they\'ll be waiting on {site} again'],
  readDef: ['They keep holding {site}… hitting the other side', 'They always sit {site}, let\'s avoid it'],
  win: ['GG round', 'Nice round', 'Easy'],
  // ---- all chat: trash talk and banter (both teams see it) ----
  glhf: ['glhf', 'gl hf', 'good luck have fun', 'hf all', 'gl, you\'ll need it'],
  taunt: ['ez', 'sit.', 'too slow', 'nice try', 'get good', 'back to spawn'],
  taunt_entry: ['Too slow!', 'Run it back, I dare you', 'First in, first win', 'Aim at my head next time'],
  taunt_sniper: ['One shot. Every time.', 'Saw you from across the map', 'Peek me again, go on', 'Long range delivery'],
  taunt_lurker: ['Didn\'t see me, did you?', 'Check your back next time', 'Behind you. Always.', 'Hello from the flank'],
  taunt_support: ['Sorry, had to', 'No hard feelings', 'Flash then click, easy', 'Teamwork!'],
  taunt_anchor: ['Not on my site', 'This site is closed', 'Try the other site', 'I live here'],
  rival2: ['Twice now, {name}', 'Again? Really?', 'Two for two'],
  rival3: ['{name}, I own you', '{n} times now. Want a map?', 'Do you just like dying to me?'],
  salty: ['lucky', 'wow ok', 'lag!', 'no way that hit', 'crit, seriously?', 'ok fair', 'nice shot tbh'],
  even: ['Ok, we\'re even', 'Fine. One each.', 'Revenge, I see'],
  stalk: ['Stop following me {name}!', '{name} again?! Leave me alone', 'Why always me'],
  clutchAll: ['1v{n}. Write that down.', 'Clip it.', 'Who\'s carrying? Me.'],
  ninjaAll: ['Should have checked the charge', 'Quiet defuse, loud scream', 'Ninja!'],
  flawless: ['Flawless.', 'Not even a scratch', 'Clean sweep'],
  ntAll: ['nt', 'unlucky', 'close one', 'almost'],
  ggWin: ['gg wp', 'gg', 'gg, well played', 'ggs all'],
  ggWinCocky: ['gg ez', 'gg, see you next time', 'too easy, gg'],
  ggLose: ['gg wp', 'gg, rematch?', 'ggs', 'gg, you got lucky'],
  overtime: ['OVERTIME LET\'S GO', 'Here we go...', 'Sweaty hands', 'No pressure'],
  mateDown: ['nt, I\'ll get him', 'Unlucky, I got this', 'Avenging you'],
  lostRound: ['Next one', 'Unlucky', 'We go again'],
  ecoWhyEco: ['Save this one, full buy next round', 'Eco round, keep your cash', 'Save up, we go big next round'],
  ecoWhyForce: ['Spend it all, money\'s no good after this', 'Buy everything, no point saving', 'Force it, cash is useless after this'],
  ecoWhyFull: ['Full buy, let\'s go', 'Rifles and armour, full buy', 'We\'re rich, full buy'],
  ecoWhyPartial: ['SMGs and vests this round', 'Light buy, SMGs and armour', 'Half buy, vests and SMGs'],
  ecoAntiEco: ['They\'re on pistols, SMGs are fine', 'They\'re broke, no need for rifles', 'Eco round for them, SMGs will do'],
};
export function line(kind, vars = {}, persona = null) {
  const k = persona && LINES[kind + '_' + persona] && Math.random() < .7 ? kind + '_' + persona : kind;
  return pickOne(LINES[k]).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '').replace('${m}', '$' + (vars.m ?? ''));
}
