// Shared helpers for the character-skin pipeline: state files in the work folder, retries on PixelLab job-slot limits.
import fs from 'node:fs';
import path from 'node:path';
import { WORK } from './mcp.mjs';
export { WORK };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const GUNS = JSON.parse(fs.readFileSync(new URL('./guns.json', import.meta.url), 'utf8'));
export const GUN_IDS = Object.keys(GUNS).filter(k => !k.startsWith('_'));
export function skinDir(skin) { const d = path.join(WORK, skin); fs.mkdirSync(d, { recursive: true }); return d; }
export function load(skin, name, dflt = {}) { const f = path.join(skinDir(skin), name); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : dflt; }
export function save(skin, name, v) { fs.writeFileSync(path.join(skinDir(skin), name), JSON.stringify(v, null, 1)); }
export const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;
// call until PixelLab accepts it (job slots free up as other jobs finish)
export async function retry(call, tool, args, ok, label) {
  for (let i = 0; ; i++) {
    const t = await call(tool, args);
    if (ok(t)) return t;
    if (/^error/im.test(t) && !/slots|rate limit|429|concurrent/i.test(t)) throw new Error(`${label}: ${t.split('\n')[0]}`);
    if (i % 10 === 0) log('waiting for job slots:', label);
    await sleep(15000);
  }
}
export function argFlag(name, dflt) { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : dflt; }
