// Step 3: wait for every job, then download the character group (one zip holds every held-gun version).
//   node tools/pixellab/skin_download.mjs <skin>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { connect, call } from './mcp.mjs';
import { GUN_IDS, load, log, sleep, skinDir } from './common.mjs';
const skin = process.argv[2]; const st = load(skin, 'states.json');
await connect();
for (const w of GUN_IDS.filter(w => st[w])) {
  for (;;) { const t = await call('get_character', { character_id: st[w] }); if (/failed/i.test(t) && !/pending/i.test(t)) throw new Error(`${w} failed`); if (!/pending/i.test(t) && /completed/i.test(t)) break; await sleep(20000); }
}
const d = path.join(skinDir(skin), 'download'); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
const zip = path.join(skinDir(skin), 'download.zip');
execFileSync('curl', ['-s', '--fail', '-o', zip, `https://api.pixellab.ai/mcp/characters/${st[GUN_IDS.find(w => st[w])]}/download`]);
execFileSync('unzip', ['-o', '-q', zip, '-d', d]);
// a re-rolled gun comes back as <skin>_<gun>_2 next to the old one: use the folder of the id in states.json
const meta = JSON.parse(fs.readFileSync(path.join(d, 'metadata.json'), 'utf8'));
for (const w of GUN_IDS.filter(w => st[w])) {
  const s = meta.states.find(s => s.character.id === st[w]); const want = `${skin}_${w}`;
  if (!s || s.folder === want) continue;
  fs.rmSync(path.join(d, want), { recursive: true, force: true }); fs.renameSync(path.join(d, s.folder), path.join(d, want));
  log(`using ${s.folder} as ${want}`);
}
for (const f of fs.readdirSync(d)) if (/_\d+$/.test(f) && f.startsWith(skin + '_')) fs.rmSync(path.join(d, f), { recursive: true, force: true });
// requests made one direction at a time come back as separate clips named <anim>-<id>: merge them into <anim>/<dir>
for (const part of fs.readdirSync(d)) {
  const ad = path.join(d, part, 'animations'); if (!fs.existsSync(ad)) continue;
  for (const a of fs.readdirSync(ad)) {
    const m = a.match(/^(.+)-[0-9a-f]{8}$/); if (!m) continue;
    for (const dir of fs.readdirSync(path.join(ad, a))) {
      const to = path.join(ad, m[1], dir); if (fs.existsSync(to)) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(path.join(ad, a, dir), to);
    }
    fs.rmSync(path.join(ad, a), { recursive: true, force: true });
  }
}
log('downloaded to', d, fs.readdirSync(d).join(' '));
