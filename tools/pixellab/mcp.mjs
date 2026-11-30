// Minimal MCP (streamable HTTP) client for PixelLab. The real API key is added to requests by the environment's network
// proxy (a saved network secret for api.pixellab.ai) - it is never stored in this repo. Run node with
// NODE_USE_ENV_PROXY=1 (and NODE_EXTRA_CA_CERTS pointing at the proxy's CA bundle where the environment has one).
import fs from 'node:fs';
import path from 'node:path';
const URL_ = 'https://api.pixellab.ai/mcp';
export const WORK = process.env.PIXELLAB_WORK || path.resolve(process.cwd(), '.pixellab-work');
fs.mkdirSync(WORK, { recursive: true });
const SESS = path.join(WORK, 'mcp-session.txt');
let session = fs.existsSync(SESS) ? fs.readFileSync(SESS, 'utf8').trim() : null, id = 1;
async function rpc(method, params, notify = false) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer proxy-injected' };
  if (session) headers['Mcp-Session-Id'] = session;
  const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: id++, method, params };
  const r = await fetch(URL_, { method: 'POST', headers, body: JSON.stringify(body) });
  const sid = r.headers.get('mcp-session-id'); if (sid) { session = sid; fs.writeFileSync(SESS, sid); }
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text.slice(0, 400)}`);
  if (notify || !text) return null;
  // SSE or plain JSON
  const json = text.trim().startsWith('{') ? JSON.parse(text) : JSON.parse(text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).pop());
  if (json.error) throw new Error(JSON.stringify(json.error));
  return json.result;
}
export async function connect() {
  if (session) { try { await rpc('tools/list', {}); return; } catch (e) { session = null; } }
  await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'flashattack-skins', version: '1.0' } });
  await rpc('notifications/initialized', {}, true);
}
export async function callRaw(name, args = {}) { const r = await rpc('tools/call', { name, arguments: args }); return r.content || []; }
export async function call(name, args = {}) {
  const r = await rpc('tools/call', { name, arguments: args });
  return (r.content || []).map(c => c.text ?? `[${c.type}]`).join('\n');
}
export async function tools() { return (await rpc('tools/list', {})).tools; }
if (process.argv[2] && import.meta.url === `file://${process.argv[1]}`) {
  await connect();
  if (process.argv[2] === 'list') console.log((await tools()).map(t => t.name).join(', '));
  else console.log(await call(process.argv[2], process.argv[3] ? JSON.parse(process.argv[3]) : {}));
}
