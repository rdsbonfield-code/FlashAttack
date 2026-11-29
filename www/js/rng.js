// Flash Attack — the simulation's random numbers: seeded and with a state you can save and restore, so a
// match is fully reproducible from its seed plus the players' commands (lockstep/rollback netcode, input-log
// replays, tests). Only game logic draws from here; rendering, audio and menus keep using Math.random.
// Each Game keeps its own stream (it swaps its state in while it runs), so several games can run at once.
let s = 1;
export function random() {
  s = (s + 0x6D2B79F5) | 0; // mulberry32
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const getRng = () => s;
export const setRng = v => { s = v | 0; };
export const newSeed = () => (Math.random() * 4294967296) >>> 0;
