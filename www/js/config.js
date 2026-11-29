// Flash Attack — tuning + map data
export const TILE = 64;

export const WEAPONS = {
  pip:      { name: 'Pip',      kind: 'Sidearm', price: 0,    dmg: 19,  rate: 0.24,  spread: 0.045, mag: 12, reload: 1.0, speed: 1300, range: 640,  pellets: 1, len: 20, move: 1, res: 36, kick: 0.45 },
  buzzer:   { name: 'Buzzer',   kind: 'SMG',     price: 1200, dmg: 13,  rate: 0.075, spread: 0.11,  mag: 30, reload: 1.6, speed: 1350, range: 560,  pellets: 1, len: 28, move: 1, res: 90, kick: 0.08 },
  thumper:  { name: 'Thumper',  kind: 'Shotgun', price: 1500, dmg: 15,  rate: 0.8,   spread: 0.24,  mag: 6,  reload: 2.0, speed: 1150, range: 340,  pellets: 7, len: 32, move: 0.97, res: 18, kick: 0.35 },
  lancer:   { name: 'Lancer',   kind: 'Rifle',   price: 2700, dmg: 27,  rate: 0.115, spread: 0.045, mag: 25, reload: 1.9, speed: 1550, range: 800,  pellets: 1, len: 38, move: 0.95, res: 75, kick: 0.32 },
  longshot: { name: 'Longshot', kind: 'Sniper',  price: 4200, dmg: 105, rate: 1.25,  spread: 0.004, mag: 5,  reload: 2.6, speed: 2500, range: 1400, pellets: 1, len: 48, move: 0.86, res: 15, kick: 0, noCrit: true },
};

export const ITEMS = {
  vest:  { name: 'Vest',  desc: 'Soaks 40% damage',  price: 650 },
  flash: { name: 'Flash', desc: 'Blinds on sight',   price: 250, max: 2 },
  frag:  { name: 'Frag',  desc: 'Big boom',          price: 350, max: 1 },
  molly: { name: 'Molotov', desc: 'Burns an area 6s', price: 400, max: 1 },
  smoke: { name: 'Smoke',   desc: 'Blocks sight 15s', price: 300, max: 1 },
  ammo:  { name: 'Ammo',    desc: 'Refill spare ammo', price: 100 },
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
  speed: 235,
  quietSpeed: 150,  // moving slower than this (half-pushed stick / Shift) makes no footsteps
  stride: 72,       // distance between footsteps
  fireTime: 6,      // seconds a molotov burns
  fireDps: 36,      // damage per second while standing in it
  fireRadius: 118,
  smokeTime: 15,     // seconds a smoke cloud lasts
  smokeRadius: 150,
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
