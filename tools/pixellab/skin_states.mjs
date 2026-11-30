// Step 1: one held-gun version (PixelLab "character state") of a base character per gun.
//   node tools/pixellab/skin_states.mjs <skin> <base-character-id> [--guns pip,lancer]
// Same character (face, outfit, proportions) every time; 64px canvas so long guns fit; gun drawn in two key colours.
import { connect, call } from './mcp.mjs';
import { GUNS, GUN_IDS, load, save, log, retry, UUID, argFlag } from './common.mjs';
const [skin, base] = process.argv.slice(2);
if (!skin || !base) { console.log('usage: skin_states.mjs <skin> <base-character-id> [--guns a,b]'); process.exit(1); }
const guns = (argFlag('guns', GUN_IDS.join(','))).split(',');
await connect();
const st = load(skin, 'states.json', { base });
st.base = base;
for (const w of guns) {
  if (st[w]) { log('have', w); continue; }
  const g = GUNS[w];
  const hold = g.pistol ? 'held out in front with both arms extended, both hands wrapped together around the grip of ONE pistol, pointing forward'
    : `held properly and realistically: ${g.hold || 'right hand on the pistol grip, left hand supporting the front of the gun'}, gun raised and pointing forward`;
  const desc = `Replace the gun he holds: now holding ${g.gun}: bright lime green ${g.body}, bright magenta ${g.accent}. ${hold}. Only the gun uses lime green and magenta. Same character, same face, outfit and colours.`;
  const t = await retry(call, 'create_character_state', { character_id: base, edit_description: desc, state_name: `${skin}_${w}`, override_width: 64, override_height: 64 }, t => /[0-9a-f]{8}-/.test(t) && !/^error/im.test(t), w);
  st[w] = (t.match(UUID) || []).find(x => x !== base); save(skin, 'states.json', st); log('state', w, st[w]);
}
log('all states queued - check them at zoom (skin_preview.py <skin> --states) before animating');
