// Step 2: every animation in PixelLab's v3 mode, which redraws the actual character each frame and so keeps the gun in his
// hands. NEVER use template animations (walking-8-frames etc.) for armed characters: they drop, duplicate or swap the gun.
//   node tools/pixellab/skin_animate.mjs <skin> [--guns pip,lancer] [--anims idle,walk_armed] [--one-dir]
// All 8 directions. Don't mirror the left-facing ones: a mirror swaps his hands (he must be right-handed everywhere).
import { connect, call } from './mcp.mjs';
import { GUNS, GUN_IDS, load, save, log, retry, argFlag } from './common.mjs';
const skin = process.argv[2];
if (!skin) { console.log('usage: skin_animate.mjs <skin> [--guns a,b] [--anims a,b]'); process.exit(1); }
const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const RH = 'He is right-handed: his right hand is always on the grip and his left hand supports the gun';
const st = load(skin, 'states.json');
const hold = w => GUNS[w].pistol ? 'holding ONE pistol out in front with both hands together on its grip, arms extended' : 'holding the gun in both hands, aimed forward';
const keep = w => GUNS[w].pistol ? 'the pistol stays in both hands' : 'the gun stays in both hands';
const it = w => GUNS[w].pistol ? 'the pistol' : 'the gun';
// firing is asked for one direction at a time, with that direction spelled out, so the gun points the way the
// bullets go; rifles at the shoulder, pistols at arm's length
const AIM = {
  east: 'to the right of the image (east), perfectly horizontal',
  'south-east': 'diagonally toward the bottom-right corner of the image (south-east), at 45 degrees',
  south: 'straight down the image toward the viewer (south), the barrel pointing at the bottom edge of the image',
  'north-east': 'diagonally toward the top-right corner of the image (north-east), at 45 degrees',
  north: 'straight up the image away from the viewer (north), the barrel sticking out above and past his head',
  west: 'to the left of the image (west), perfectly horizontal',
  'south-west': 'diagonally toward the bottom-left corner of the image (south-west), at 45 degrees',
  'north-west': 'diagonally toward the top-left corner of the image (north-west), at 45 degrees',
};
const shoot = (w, d) => GUNS[w].pistol
  ? `firing ONE pistol in a two-handed shooting stance: both arms fully extended straight out at shoulder height, both hands together on its grip, the pistol pointing perfectly straight ${AIM[d]}; a small recoil flick each shot; the arms stay extended and the pistol keeps pointing the same direction every frame. ${RH}`
  : `firing the gun in a proper shooting stance: the stock tucked into the front of his right shoulder, cheek down on the stock, right hand on the grip${GUNS[w].hold ? ', ' + GUNS[w].hold : ' and left hand forward under the barrel'}, the gun level at chest height and the barrel pointing perfectly straight ${AIM[d]}; a small recoil kick into the shoulder each shot; the gun stays at the shoulder, never lifted above it or slung on his back, and keeps pointing the same direction every frame. ${RH}`;
// walking away from the camera the body hides a gun held in front: raise pistols beside the head, and pin long guns to one side
const walk = (w, d) => d !== 'north' ? `walking forward at a steady pace ${hold(w)}; ${keep(w)}, only the legs and body bob. ${RH}`
  : GUNS[w].pistol ? 'walking away from the viewer at a steady pace, holding ONE pistol raised in both hands at shoulder height with the arms out in front, the pistol clearly visible just to the right of his head; the pistol stays in the same place every frame, only the legs and body bob'
  : 'walking away from the viewer at a steady pace, holding the gun in both hands diagonally across his body, the stock low at his right hip and the barrel pointing up the image past his LEFT shoulder; the gun stays on the same side in the same place every frame, only the legs and body bob';
export const ANIMS = {
  idle: [4, w => `standing still and breathing gently, ${hold(w)}; ${keep(w)}, only the chest rises and falls`],
  walk_armed: [8, walk, true],
  shoot: [4, shoot, true],
  crouch: [4, w => `crouching down low to plant something on the ground, ${it(w)} lowered in one hand, the other hand reaching to the ground`],
  throw: [6, w => `throwing a grenade overarm with the free hand while the other hand keeps hold of ${it(w)}`],
  death: [6, w => `shot, falling backwards onto the ground and dropping ${it(w)}, ending lying flat on his back`],
};
const guns = argFlag('guns', GUN_IDS.filter(w => st[w]).join(',')).split(',');
const ONE_DIR = process.argv.includes('--one-dir');
const anims = argFlag('anims', Object.keys(ANIMS).join(',')).split(',');
await connect();
const done = load(skin, 'animations.json');
for (const w of guns) for (const a of anims) {
  const dirs = DIRS.filter(d => !done[`${w}:${a}:${d}`]); if (!dirs.length) continue;
  const [n, desc, perDir] = ANIMS[a];
  // per-direction wording: one request per direction (same cost: one generation per direction either way)
  // --one-dir: one request per direction (multi-direction requests sometimes come back with only the first one or two)
  const reqs = perDir || ONE_DIR ? (ONE_DIR ? dirs.map(d => [d]) : Object.values(Object.groupBy(dirs, d => desc(w, d)))) : [dirs];
  for (const ds of reqs) {
    await retry(call, 'animate_character', { character_id: st[w], mode: 'v3', action_description: desc(w, ds[0]), animation_name: a, frame_count: n, directions: ds }, t => /job_ids/.test(t), `${w} ${a}`);
    for (const d of ds) done[`${w}:${a}:${d}`] = 1; save(skin, 'animations.json', done); log('queued', w, a, ds.join(' '));
  }
}
log('all animations queued; run skin_download.mjs when they finish');
