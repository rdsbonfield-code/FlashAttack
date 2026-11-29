// Flash Attack — tuning + map data
export const TILE = 64;

export const WEAPONS = {
  pip:      { name: 'Pip',      kind: 'Sidearm', price: 0,    dmg: 19,  rate: 0.24,  spread: 0.045, mag: 12, reload: 1.0, speed: 1300, range: 640,  pellets: 1, len: 20, move: 1, res: 36, kick: 0.45, pen: 0.3 },
  buzzer:   { name: 'Buzzer',   kind: 'SMG',     price: 1200, dmg: 13,  rate: 0.075, spread: 0.11,  mag: 30, reload: 1.6, speed: 1350, range: 560,  pellets: 1, len: 28, move: 1, res: 90, kick: 0.08, pen: 0.35 },
  thumper:  { name: 'Thumper',  kind: 'Shotgun', price: 1500, dmg: 15,  rate: 0.8,   spread: 0.24,  mag: 6,  reload: 2.0, speed: 1150, range: 340,  pellets: 7, len: 32, move: 0.97, res: 18, kick: 0.35, pen: 0 },
  triad:    { name: 'Triad',    kind: 'Burst rifle', price: 2300, dmg: 25, rate: 0.42, spread: 0.03, mag: 24, reload: 2.0, speed: 1600, range: 820, pellets: 1, len: 36, move: 0.96, res: 72, kick: 0.1, burst: 3, burstGap: 0.065, pen: 0.5 },
  lancer:   { name: 'Lancer',   kind: 'Rifle',   price: 2700, dmg: 27,  rate: 0.115, spread: 0.045, mag: 25, reload: 1.9, speed: 1550, range: 800,  pellets: 1, len: 38, move: 0.95, res: 75, kick: 0.32, pen: 0.55 },
  hammer:   { name: 'Hammer',   kind: 'Machine gun', price: 3700, dmg: 20, rate: 0.085, spread: 0.085, mag: 60, reload: 3.2, speed: 1450, range: 720, pellets: 1, len: 44, move: 0.9, res: 120, kick: 0.05, fireMove: 0.55, pen: 0.65 },
  longshot: { name: 'Longshot', kind: 'Sniper',  price: 4200, dmg: 105, rate: 1.25,  spread: 0.004, mag: 5,  reload: 2.6, speed: 2500, range: 1400, pellets: 1, len: 48, move: 0.86, res: 15, kick: 0, noCrit: true, pen: 0.75 },
  whisper:  { name: 'Whisper',  kind: 'Silenced pistol', price: 500, dmg: 23, rate: 0.3, spread: 0.035, mag: 10, reload: 1.2, speed: 1350, range: 620, pellets: 1, len: 26, move: 1, res: 30, kick: 0.35, sidearm: true, silent: true, pen: 0.25 },
};

export const ITEMS = {
  vest:  { name: 'Vest',  desc: 'Soaks 40% damage',  price: 650 },
  flash: { name: 'Flash', desc: 'Blinds on sight',   price: 250, max: 2 },
  frag:  { name: 'Frag',  desc: 'Big boom',          price: 350, max: 1 },
  molly: { name: 'Molotov', desc: 'Burns an area 6s', price: 400, max: 1 },
  smoke: { name: 'Smoke',   desc: 'Blocks sight 15s', price: 300, max: 1 },
  kit:   { name: 'Kit',   desc: 'Defuse 2x faster',  price: 400 },
};

export const RULES = {
  teamSize: 4,
  winScore: 7,
  swapAfter: 6,      // halftime: 6 rounds each side, round 13 decides a 6-6 tie
  voteTime: 5,
  buyTime: 7,
  roundTime: 120,
  chargeTime: 35,
  endTime: 4.5,
  plantTime: 3,
  defuseTime: 5,
  startMoney: 800,
  maxMoney: 9000,
  killReward: 300,
  winReward: 2900,
  lossReward: 1600,   // grows by lossStep for each round lost in a row
  lossStep: 500,
  lossMax: 3100,
  plantReward: 300,
  plantTeamBonus: 600, // every raider gets this if the charge was planted but the round was still lost
  speed: 235,
  quietSpeed: 150,  // moving slower than this (half-pushed stick / Shift) makes no footsteps
  stride: 72,       // distance between footsteps
  fireTime: 6,      // seconds a molotov burns
  fireDps: 36,      // damage per second while standing in it
  fireRadius: 118,
  smokeTime: 15,     // seconds a smoke cloud lasts
  smokeRadius: 150,
  knife: { range: 54, arc: 0.95, dmg: 55, cooldown: 0.55 }, // backstabs kill outright
  plankHp: 140,          // wooden plank walls break after this much damage per tile
  ventSeen: 170,         // someone in a vent can only be seen from this close
  hearing: 800,
  defuseHearing: 700,  // raiders this close hear a defuse start
  ninjaBonus: 500,     // defusing while raiders are still alive       // bots turn toward unsilenced gunfire within this range
  sprayMax: 3,        // spread can grow to (1 + sprayMax) x the gun's base spread
  sprayRecover: 2.6,  // how fast spray settles once you stop firing
  sprayDelay: .12,
  critMult: 1.5,     // dead-centre hits
  critDist: 3,       // how close to the centre a bullet must pass to crit
};

export const BOT_NAMES = ['Pixel', 'Mango', 'Bolt', 'Nori', 'Zuzu', 'Waffle', 'Tango', 'Echo', 'Biscuit', 'Juno', 'Rook', 'Sprout'];

// Cosmetic hats/accessories drawn on top of a trooper (team colours stay readable)
export const SKINS = [
  { id: 'none',    name: 'Classic' },
  { id: 'cap',     name: 'Cap' },
  { id: 'shades',  name: 'Shades' },
  { id: 'bandana', name: 'Bandana' },
  { id: 'crown',   name: 'Crown' },
  { id: 'horns',   name: 'Horns' },
  { id: 'mohawk',  name: 'Mohawk' },
  { id: 'antenna', name: 'Antenna' },
  { id: 'halo',    name: 'Halo' },
];

// Difficulty scales the enemy bots' skill (aim error and reaction time); your teammates stay at Normal
export const DIFFICULTY = {
  easy:   { name: 'Easy',   skill: 0.6 },
  normal: { name: 'Normal', skill: 1 },
  hard:   { name: 'Hard',   skill: 1.45 },
};
