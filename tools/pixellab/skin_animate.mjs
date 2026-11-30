// Step 2: every animation in PixelLab's v3 mode, which redraws the actual character each frame and so keeps the gun in his
// hands. NEVER use template animations (walking-8-frames etc.) for armed characters: they drop, duplicate or swap the gun.
//   node tools/pixellab/skin_animate.mjs <skin> [--guns pip,lancer] [--anims idle,walk_armed]
// Directions: east, south-east, south, north-east, north. West / south-west / north-west are mirrored when packing.
import { connect, call } from './mcp.mjs';
import { GUNS, GUN_IDS, load, save, log, retry, argFlag } from './common.mjs';
const skin = process.argv[2];
if (!skin) { console.log('usage: skin_animate.mjs <skin> [--guns a,b] [--anims a,b]'); process.exit(1); }
const DIRS = ['east', 'south-east', 'south', 'north-east', 'north'];
const st = load(skin, 'states.json');
const hold = w => GUNS[w].pistol ? 'holding ONE pistol out in front with both hands together on its grip, arms extended' : 'holding the gun in both hands, aimed forward';
const keep = w => GUNS[w].pistol ? 'the pistol stays in both hands' : 'the gun stays in both hands';
const it = w => GUNS[w].pistol ? 'the pistol' : 'the gun';
export const ANIMS = {
  idle: [4, w => `standing still and breathing gently, ${hold(w)}; ${keep(w)}, only the chest rises and falls`],
  walk_armed: [8, w => `walking forward at a steady pace ${hold(w)}; ${keep(w)}, only the legs and body bob`],
  shoot: [4, w => `standing and firing ${it(w)} straight forward, ${hold(w)}, small recoil kick; ${keep(w)}`],
  crouch: [4, w => `crouching down low to plant something on the ground, ${it(w)} lowered in one hand, the other hand reaching to the ground`],
  throw: [6, w => `throwing a grenade overarm with the free hand while the other hand keeps hold of ${it(w)}`],
  death: [6, w => `shot, falling backwards onto the ground and dropping ${it(w)}, ending lying flat on his back`],
};
const guns = argFlag('guns', GUN_IDS.filter(w => st[w]).join(',')).split(',');
const anims = argFlag('anims', Object.keys(ANIMS).join(',')).split(',');
await connect();
const done = load(skin, 'animations.json');
for (const w of guns) for (const a of anims) {
  const dirs = DIRS.filter(d => !done[`${w}:${a}:${d}`]); if (!dirs.length) continue;
  const [n, desc] = ANIMS[a];
  await retry(call, 'animate_character', { character_id: st[w], mode: 'v3', action_description: desc(w), animation_name: a, frame_count: n, directions: dirs }, t => /job_ids/.test(t), `${w} ${a}`);
  for (const d of dirs) done[`${w}:${a}:${d}`] = 1; save(skin, 'animations.json', done); log('queued', w, a, dirs.length, 'directions');
}
log('all animations queued; run skin_download.mjs when they finish');
