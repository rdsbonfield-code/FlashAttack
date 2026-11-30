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
log('downloaded to', d, fs.readdirSync(d).join(' '));
