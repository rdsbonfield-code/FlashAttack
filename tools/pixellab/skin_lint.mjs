// Step 5: render every finished frame in the PixelLab workbench and lint it (outline gaps, stray pixels).
//   python3 tools/pixellab/skin_lint_build.py <skin> && node tools/pixellab/skin_lint.mjs <skin>
// Exit code 1 if anything needs fixing; each line names the drawing id to inspect / patch in the workbench.
import fs from 'node:fs';
import path from 'node:path';
import { connect, callRaw } from './mcp.mjs';
import { WORK, log } from './common.mjs';
const dir = path.join(WORK, process.argv[2], 'lint');
await connect();
let bad = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  let res = await callRaw('pixelart_workbench', { argv: ['draw', '--recipe', fs.readFileSync(path.join(dir, f), 'utf8')] });
  const id = (res.map(c => c.text || '').join('\n').match(/drawing_id: (\S+)/) || [])[1];
  if (!id) { bad++; log('DRAW FAILED', f, res.map(c => c.text || '').join(' ').slice(0, 160)); continue; }
  res = await callRaw('pixelart_workbench', { argv: ['lint', id, '--rules', 'outline_gap,orphan_pixel'] });
  const line = res.map(c => c.text || '').join('\n').split('\n')[0];
  if (!/0 error\(s\), 0 warning\(s\)/.test(line)) bad++;
  log(f.replace('.json', ''), id, line);
}
log(bad ? `${bad} drawing(s) need fixing` : 'all clean'); process.exit(bad ? 1 : 0);
