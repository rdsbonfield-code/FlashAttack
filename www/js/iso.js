// Flash Attack — ISOMETRIC TEST LEVEL (experiment, not part of the main game).
// Plays a real map with the existing PixelLab art (wang tilesets, wall texture, crates, planks, vents, doors,
// character skins, grenades, explosion fx) through a 2.5D camera, so iso can be compared with the top-down look.
// V flips between the iso camera and a top-down camera on the same level.
import { TILE, WEAPONS, RULES } from './config.js';
import { MAPS } from './maps.js';
import { PX, loadPx, paintTiles, wallTex, item, itemSize, skinFrame, armedFrame, trooperFrame, fxSprite, fxFrames, muzzleOf, hasSkin, warmSkin } from './px.js';
import { unlock, sfx } from './audio.js';

const qs = new URLSearchParams(location.search);
const MAP = MAPS.find(m => m.id === qs.get('map')) || MAPS[0];
const ROWS = MAP.rows, MW = ROWS[0].length, MH = ROWS.length;
const tileAt = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH) ? '#' : ROWS[y][x];
const walkBlock = t => t === '#' || t === 'c' || t === 'w' || t === 'p';
const shotBlock = t => t === '#' || t === 'c';
const cellOf = (x, y) => tileAt(Math.floor(x / TILE), Math.floor(y / TILE));

const cv = document.getElementById('iso'), c = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = W * DPR; cv.height = H * DPR; c.imageSmoothingEnabled = false;
}
addEventListener('resize', resize); resize();

// ---------------- camera / projection ----------------
const K = .75;                 // iso: one world unit along x/y moves .75 px sideways and .375 px down (2:1 diamonds)
const WALL_HS = [26, 52, 84];  // wall heights to try (world units): low / mid / tall
const opts = { view: qs.get('view') === 'top' ? 'top' : 'iso', wallH: 1, fade: true, zoom: 1 };
const cam = { x: 0, y: 0, Z: 1 };
const iso = () => opts.view === 'iso';
function proj(x, y, z = 0) {
  const dx = x - cam.x, dy = y - cam.y, Z = cam.Z;
  if (iso()) return [W / 2 + (dx - dy) * K * Z, H / 2 + (dx + dy) * K * .5 * Z - z * K * 1.15 * Z];
  return [W / 2 + dx * Z, H / 2 + dy * Z - z * .5 * Z];
}
// screen point -> world point on a plane at height z
function unproj(X, Y, z = 0) {
  const Z = cam.Z;
  if (iso()) {
    const u = (X - W / 2) / (K * Z), v = (Y - H / 2 + z * K * 1.15 * Z) / (K * .5 * Z);
    return [cam.x + (u + v) / 2, cam.y + (v - u) / 2];
  }
  return [cam.x + (X - W / 2) / Z, cam.y + (Y - H / 2 + z * .5 * Z) / Z];
}
// the 8-direction sprite to show for a world angle: iso turns the world 45 degrees on screen
const spriteAng = a => iso() ? a + Math.PI / 4 : a;
// world direction from a screen-space direction (sticks, WASD)
function screenDirToWorld(sx, sy) {
  if (!iso()) return [sx, sy];
  const x = (sx + 2 * sy) / 2, y = (2 * sy - sx) / 2, l = Math.hypot(x, y) || 1, m = Math.hypot(sx, sy);
  return [x / l * m, y / l * m];
}
// draw a sub-image onto the plane spanned by three world points (image top-left, top-right, bottom-left)
function face(img, sx, sy, sw, sh, p0, p1, p2) {
  const [ax, ay] = proj(...p0), [bx, by] = proj(...p1), [qx, qy] = proj(...p2);
  c.setTransform(DPR * (bx - ax) / sw, DPR * (by - ay) / sw, DPR * (qx - ax) / sh, DPR * (qy - ay) / sh, DPR * ax, DPR * ay);
  c.drawImage(img, sx, sy, sw, sh, -.35, -.35, sw + .7, sh + .7); // a hair of overlap hides seams between faces
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
}
// a transform that draws world-unit shapes flat on the ground at (x, y)
function ground(x, y, z = 0) {
  const [ox, oy] = proj(x, y, z), [ax, ay] = proj(x + 1, y, z), [bx, by] = proj(x, y + 1, z);
  c.setTransform(DPR * (ax - ox), DPR * (ay - oy), DPR * (bx - ox), DPR * (by - oy), DPR * ox, DPR * oy);
}
const screen = () => c.setTransform(DPR, 0, 0, DPR, 0, 0);

// ---------------- art ----------------
let floorCv = null, tex = {};
function tinted(img, sx, sy, sw, sh, dark, wash, washA = 0) {
  const t = document.createElement('canvas'); t.width = sw; t.height = sh; const k = t.getContext('2d');
  k.imageSmoothingEnabled = false; k.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  k.globalCompositeOperation = 'source-atop';
  if (wash) { k.globalAlpha = washA; k.fillStyle = wash; k.fillRect(0, 0, sw, sh); k.globalAlpha = 1; } // the map theme's wall colour, so walls stand apart from the floor
  if (dark) { k.fillStyle = `rgba(20,8,40,${dark})`; k.fillRect(0, 0, sw, sh); }
  return t;
}
function itemCanvas(key, dark = 0) {
  const r = PX.pack.items[key]; return r ? tinted(PX.img['items.png'], r[0], r[1], r[2], r[3], dark) : null;
}
function buildArt() {
  // the ground: the map's wang tilesets painted once at the art's own 32 px per tile, then laid on the floor plane
  const S = 32; floorCv = document.createElement('canvas'); floorCv.width = MW * S; floorCv.height = MH * S;
  const f = floorCv.getContext('2d'); f.imageSmoothingEnabled = false;
  paintTiles(f, MAP.id, MW, MH, S, tileAt, true);
  // bomb sites: a coloured wash and a big painted letter
  for (const L of ['A', 'B']) {
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (ROWS[y][x] === L) { f.fillStyle = 'rgba(255,200,60,.16)'; f.fillRect(x * S, y * S, S, S); sx += x; sy += y; n++; }
    if (n) { f.font = `${S * 2.6}px "Titan One", sans-serif`; f.textAlign = 'center'; f.textBaseline = 'middle'; f.fillStyle = 'rgba(255,255,255,.35)'; f.strokeStyle = 'rgba(26,19,51,.35)'; f.lineWidth = 5; f.strokeText(L, (sx / n + .5) * S, (sy / n + .5) * S); f.fillText(L, (sx / n + .5) * S, (sy / n + .5) * S); }
  }
  // flat props painted into the floor: vents and (open) doors
  const put = (key, x, y) => { const r = PX.pack.items[key]; if (r) f.drawImage(PX.img['items.png'], r[0], r[1], r[2], r[3], x * S, y * S + (S - r[3] * S / r[2]) / 2, S, r[3] * S / r[2]); };
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const t = ROWS[y][x]; if (t === 'v') put('vent', x, y); else if (t === 'd') put('door', x, y); }
  const wt = wallTex(MAP.id);
  const th = MAP.theme;
  tex.wallTop = tinted(wt.img, wt.x, wt.y, wt.s, wt.s, 0, th.wallHi || th.wallTop, .16);
  tex.wallS = tinted(wt.img, wt.x, wt.y, wt.s, wt.s, .3, th.wallFace, .35);
  tex.wallE = tinted(wt.img, wt.x, wt.y, wt.s, wt.s, .5, th.wallFace, .35);
  tex.crateTop = itemCanvas('crate_' + MAP.id) || tex.wallTop; tex.crateS = itemCanvas('crate_' + MAP.id, .3); tex.crateE = itemCanvas('crate_' + MAP.id, .5);
  tex.plankTop = itemCanvas('planks'); tex.plankS = itemCanvas('planks', .3); tex.plankE = itemCanvas('planks', .5);
}

// ---------------- world ----------------
const spawnsOf = ch => { const o = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (ROWS[y][x] === ch) o.push([(x + .5) * TILE, (y + .5) * TILE]); return o; };
const SP = { T: spawnsOf('T'), D: spawnsOf('D'), A: spawnsOf('A'), B: spawnsOf('B') };
const pick = a => a[Math.floor(Math.random() * a.length)];
const GUNS = ['pip', 'whisper', 'buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot'];
const R = 18;

function trooper(team, wid, sk) {
  return { team, wid, sk, hp: 100, x: 0, y: 0, vx: 0, vy: 0, ang: 0, walk: 0, mag: WEAPONS[wid].mag, reloadT: 0, cd: 0, lastShot: -9, spray: 0, dead: false, deadT: 0, hitT: 0, id: Math.random() * 10 | 0, ai: null, frags: 2 };
}
const me = trooper(0, 'lancer', 'trooper');
const bots = [];
const skins = ['major', 'scout', 'trooper', 'major'];
for (let i = 0; i < 4; i++) { const b = trooper(1, pick(['buzzer', 'lancer', 'triad', 'thumper', 'hammer']), skins[i]); b.ai = { react: 0, strafe: 1, strafeT: 0, wander: null }; bots.push(b); }
const all = [me, ...bots];
let bullets = [], sparks = [], frags = [], booms = [], markers = [];
const stats = { k: 0, d: 0 };
let T = 0, msg = '', msgT = 0;

function place(e, list) {
  for (let tries = 0; tries < 30; tries++) {
    const [x, y] = pick(list); if (all.every(o => o === e || o.dead || Math.hypot(o.x - x, o.y - y) > 40)) { e.x = x; e.y = y; return; }
  }
  [e.x, e.y] = pick(list);
}
function spawn(e) {
  e.hp = 100; e.dead = false; e.mag = WEAPONS[e.wid].mag; e.reloadT = 0; e.hitT = 0; e.spray = 0; e.frags = 2;
  if (e === me) place(e, SP.T); else place(e, Math.random() < .5 ? SP.D : (Math.random() < .5 ? SP.A : SP.B));
  e.ang = e === me ? 0 : Math.PI;
}

function canMove(x, y) {
  return !walkBlock(cellOf(x - R, y - R)) && !walkBlock(cellOf(x + R, y - R)) && !walkBlock(cellOf(x - R, y + R)) && !walkBlock(cellOf(x + R, y + R));
}
function move(e, dx, dy) {
  if (canMove(e.x + dx, e.y)) e.x += dx;
  if (canMove(e.x, e.y + dy)) e.y += dy;
}
function los(x0, y0, x1, y1) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12);
  for (let i = 1; i < n; i++) if (shotBlock(cellOf(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n))) return false;
  return true;
}

// ---------------- weapons ----------------
function fire(e) {
  const w = WEAPONS[e.wid];
  if (e.dead || e.cd > 0 || e.reloadT > 0) return;
  if (e.mag <= 0) { reload(e); return; }
  e.mag--; e.cd = w.burst ? w.burstGap : w.rate; e.lastShot = T;
  if (w.burst) { e.burstLeft = (e.burstLeft || w.burst) - 1; if (e.burstLeft <= 0) { e.cd = w.rate; e.burstLeft = 0; } }
  const sp = w.spread + e.spray + (Math.hypot(e.vx, e.vy) > 60 ? w.spread * .6 : 0) + (e.ai ? .05 : 0);
  for (let i = 0; i < w.pellets; i++) {
    const a = e.ang + (Math.random() - .5) * 2 * sp, sx = e.x + Math.cos(e.ang) * 26, sy = e.y + Math.sin(e.ang) * 26;
    bullets.push({ x: sx, y: sy, ox: sx, oy: sy, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed, life: w.range / w.speed, dmg: w.dmg, owner: e });
  }
  e.spray = Math.min(.22, e.spray + w.kick * .05);
  const d = Math.hypot(e.x - me.x, e.y - me.y);
  if (!w.silent || e === me) sfx.shot(e.wid, e === me ? 1 : Math.max(0, 1 - d / 1800));
  if (e.mag <= 0) reload(e);
}
function reload(e) {
  const w = WEAPONS[e.wid]; if (e.reloadT > 0 || e.mag >= w.mag) return;
  e.reloadT = w.reload; if (e === me) sfx.reload();
}
function hurt(e, dmg, from) {
  if (e.dead) return;
  e.hp -= dmg; e.hitT = .12;
  if (from === me) { markers.push({ t: T, kill: e.hp <= 0 }); sfx.hit(); }
  if (e === me) sfx.hurt();
  if (e.hp <= 0) {
    e.dead = true; e.deadT = T; e.hp = 0;
    if (from === me) { stats.k++; sfx.kill(); }
    if (e === me) { stats.d++; flash('YOU DIED — respawning'); }
  }
}
function throwFrag(e, tx, ty) {
  if (e.frags <= 0 || e.dead) return;
  e.frags--;
  const d = Math.min(560, Math.hypot(tx - e.x, ty - e.y)), a = Math.atan2(ty - e.y, tx - e.x), t = .9;
  frags.push({ x: e.x, y: e.y, z: 40, vx: Math.cos(a) * d / t, vy: Math.sin(a) * d / t, vz: 420, t: 0, owner: e });
  sfx.throw(); e.throwT = T;
}
function explode(f) {
  booms.push({ x: f.x, y: f.y, t: T });
  sfx.boom(Math.max(.2, 1 - Math.hypot(f.x - me.x, f.y - me.y) / 1500));
  for (const e of all) {
    const d = Math.hypot(e.x - f.x, e.y - f.y);
    if (!e.dead && d < 260 && los(f.x, f.y, e.x, e.y)) hurt(e, 110 * (1 - d / 260), f.owner);
  }
}

// ---------------- bot brains: a flow field toward you, refreshed a few times a second ----------------
let flow = null, flowT = 0;
function buildFlow() {
  const dist = new Int32Array(MW * MH).fill(-1), q = [];
  const sx = Math.floor(me.x / TILE), sy = Math.floor(me.y / TILE);
  dist[sy * MW + sx] = 0; q.push(sx, sy);
  for (let h = 0; h < q.length; h += 2) {
    const x = q[h], y = q[h + 1], d = dist[y * MW + x];
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + ox, ny = y + oy; if (walkBlock(tileAt(nx, ny)) || dist[ny * MW + nx] >= 0) continue;
      dist[ny * MW + nx] = d + 1; q.push(nx, ny);
    }
  }
  flow = dist;
}
function nextStep(e) {
  if (!flow) return null;
  const x = Math.floor(e.x / TILE), y = Math.floor(e.y / TILE); let best = flow[y * MW + x], bx = -1, by = -1;
  if (best < 0) return null;
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = x + ox, ny = y + oy, d = flow[ny * MW + nx];
    if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || d < 0) continue;
    if (ox && oy && (walkBlock(tileAt(x + ox, y)) || walkBlock(tileAt(x, y + oy)))) continue;
    if (d < best) { best = d; bx = nx; by = ny; }
  }
  return bx < 0 ? null : [(bx + .5) * TILE, (by + .5) * TILE];
}
function think(b, dt) {
  const ai = b.ai, w = WEAPONS[b.wid], d = Math.hypot(me.x - b.x, me.y - b.y);
  const sees = !me.dead && d < Math.max(700, w.range) && los(b.x, b.y, me.x, me.y);
  let mx = 0, my = 0;
  if (sees) {
    ai.react += dt;
    const want = Math.atan2(me.y - b.y, me.x - b.x); let da = Math.atan2(Math.sin(want - b.ang), Math.cos(want - b.ang));
    b.ang += Math.max(-dt * 7, Math.min(dt * 7, da));
    ai.strafeT -= dt; if (ai.strafeT <= 0) { ai.strafeT = .5 + Math.random() * .9; ai.strafe = Math.random() < .5 ? -1 : 1; }
    mx = -Math.sin(b.ang) * ai.strafe * .55; my = Math.cos(b.ang) * ai.strafe * .55;
    if (d > w.range * .8) { mx += Math.cos(b.ang) * .6; my += Math.sin(b.ang) * .6; }
    if (ai.react > .45 && Math.abs(da) < .2) fire(b);
  } else {
    ai.react = Math.max(0, ai.react - dt * 2);
    const n = nextStep(b);
    if (n && d > 90) { const a = Math.atan2(n[1] - b.y, n[0] - b.x); mx = Math.cos(a); my = Math.sin(a); let da = Math.atan2(Math.sin(a - b.ang), Math.cos(a - b.ang)); b.ang += Math.max(-dt * 6, Math.min(dt * 6, da)); }
  }
  return [mx, my];
}

// ---------------- input ----------------
const keys = new Set(), mouse = { x: 0, y: 0, down: false, has: false };
const sticks = { move: null, aim: null };
addEventListener('keydown', e => {
  unlock(); const k = e.key.toLowerCase(); keys.add(k);
  if (k === 'v') toggleView();
  else if (k === 'h') cycleWalls();
  else if (k === 'f') { opts.fade = !opts.fade; flash('Wall fade ' + (opts.fade ? 'ON' : 'OFF')); }
  else if (k === 'r') reload(me);
  else if (k === 'g') { const [x, y] = unproj(mouse.x, mouse.y); throwFrag(me, x, y); }
  else if (k === '=' || k === '+') opts.zoom = Math.min(2, opts.zoom * 1.12);
  else if (k === '-') opts.zoom = Math.max(.5, opts.zoom / 1.12);
  else if (k >= '1' && k <= '8') setGun(GUNS[+k - 1]);
  else if (k === 'q') setGun(GUNS[(GUNS.indexOf(me.wid) + 1) % GUNS.length]);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
cv.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; });
cv.addEventListener('mousedown', e => { unlock(); mouse.x = e.clientX; mouse.y = e.clientY; mouse.has = true; if (e.button === 0) mouse.down = true; if (e.button === 2) { const [x, y] = unproj(mouse.x, mouse.y); throwFrag(me, x, y); } });
addEventListener('mouseup', () => { mouse.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', e => { opts.zoom = Math.max(.5, Math.min(2, opts.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); e.preventDefault(); }, { passive: false });
// twin sticks: left half moves, right half aims and fires
cv.addEventListener('touchstart', e => {
  unlock(); e.preventDefault();
  for (const t of e.changedTouches) {
    const side = t.clientX < W / 2 ? 'move' : 'aim';
    if (!sticks[side]) sticks[side] = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
  }
}, { passive: false });
cv.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) for (const s of Object.values(sticks)) if (s && s.id === t.identifier) { s.x = t.clientX; s.y = t.clientY; }
}, { passive: false });
const endTouch = e => { for (const t of e.changedTouches) for (const k of ['move', 'aim']) if (sticks[k] && sticks[k].id === t.identifier) sticks[k] = null; };
cv.addEventListener('touchend', endTouch); cv.addEventListener('touchcancel', endTouch);

function setGun(id) { if (me.wid === id) return; me.wid = id; me.mag = WEAPONS[id].mag; me.reloadT = 0; warmSkin(me.sk, [id], [0]); sfx.click(); flash(WEAPONS[id].name); }
function toggleView() {
  opts.view = iso() ? 'top' : 'iso'; flash(iso() ? 'ISOMETRIC view' : 'TOP-DOWN view');
  document.getElementById('b-view').textContent = iso() ? 'ISO' : 'TOP';
}
function cycleWalls() { opts.wallH = (opts.wallH + 1) % WALL_HS.length; flash('Walls: ' + ['LOW', 'MEDIUM', 'TALL'][opts.wallH]); }
function flash(s) { msg = s; msgT = T; }

document.getElementById('b-view').onclick = toggleView;
document.getElementById('b-walls').onclick = cycleWalls;
document.getElementById('b-gun').onclick = () => setGun(GUNS[(GUNS.indexOf(me.wid) + 1) % GUNS.length]);
document.getElementById('b-reload').onclick = () => reload(me);
document.getElementById('b-frag').onclick = () => { const a = me.ang; throwFrag(me, me.x + Math.cos(a) * 420, me.y + Math.sin(a) * 420); };
const mapSel = document.getElementById('map');
for (const m of MAPS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; if (m === MAP) o.selected = true; mapSel.appendChild(o); }
mapSel.onchange = () => { const u = new URL(location.href); u.searchParams.set('map', mapSel.value); u.searchParams.set('view', opts.view); location.href = u.toString(); };

// ---------------- update ----------------
function update(dt) {
  T += dt;
  flowT -= dt; if (flowT <= 0) { flowT = .35; buildFlow(); }
  // you
  if (!me.dead) {
    let sx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let sy = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
    let mag = Math.hypot(sx, sy); if (mag > 1) { sx /= mag; sy /= mag; mag = 1; }
    if (sticks.move) { const dx = sticks.move.x - sticks.move.ox, dy = sticks.move.y - sticks.move.oy, l = Math.hypot(dx, dy); if (l > 6) { const m = Math.min(1, l / 60); sx = dx / l * m; sy = dy / l * m; mag = m; } }
    let [wx, wy] = screenDirToWorld(sx, sy);
    const sneak = keys.has('shift') || (sticks.move && mag < .55);
    const w = WEAPONS[me.wid], spd = RULES.speed * w.move * (sneak ? .55 : 1) * (w.fireMove && T - me.lastShot < .2 ? w.fireMove : 1);
    me.vx = wx * spd; me.vy = wy * spd;
    // aim: the mouse (read at gun height, so you aim at bodies, not the floor behind them) or the right stick
    if (sticks.aim) {
      const dx = sticks.aim.x - sticks.aim.ox, dy = sticks.aim.y - sticks.aim.oy;
      if (Math.hypot(dx, dy) > 14) { const [ax, ay] = screenDirToWorld(dx, dy); me.ang = Math.atan2(ay, ax); fire(me); }
    } else if (mouse.has) {
      const [ax, ay] = unproj(mouse.x, mouse.y, 40); me.ang = Math.atan2(ay - me.y, ax - me.x);
      if (mouse.down) fire(me);
    }
  } else { me.vx = me.vy = 0; if (T - me.deadT > 2.2) spawn(me); }
  for (const b of bots) {
    if (b.dead) { b.vx = b.vy = 0; if (T - b.deadT > 4) { b.wid = pick(['buzzer', 'lancer', 'triad', 'thumper', 'hammer', 'longshot']); spawn(b); } continue; }
    const [mx, my] = think(b, dt), w = WEAPONS[b.wid];
    b.vx = mx * RULES.speed * w.move * .85; b.vy = my * RULES.speed * w.move * .85;
  }
  for (const e of all) {
    if (e.dead) continue;
    const before = e.walk;
    move(e, e.vx * dt, e.vy * dt);
    const spd = Math.hypot(e.vx, e.vy); e.walk += spd * dt * .045;
    if (e === me && spd > RULES.quietSpeed && Math.floor(before / 4) !== Math.floor(e.walk / 4)) sfx.step(.5, 0, MAP.theme.surface || 'sand', Math.floor(e.walk / 4) % 2 === 1);
    e.cd -= dt; e.hitT -= dt; e.spray = Math.max(0, e.spray - dt * .35);
    if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { e.reloadT = 0; e.mag = WEAPONS[e.wid].mag; } }
    if (e.burstLeft > 0 && e.cd <= 0) fire(e);
  }
  // bullets
  for (const b of bullets) {
    b.ox = b.x; b.oy = b.y; const steps = Math.ceil(Math.hypot(b.vx, b.vy) * dt / 14);
    for (let i = 0; i < steps && b.life > 0; i++) {
      b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
      if (shotBlock(cellOf(b.x, b.y))) { b.life = 0; sparks.push({ x: b.x, y: b.y, t: T }); break; }
      for (const e of all) if (!e.dead && e.team !== b.owner.team && Math.hypot(e.x - b.x, e.y - b.y) < 22) {
        hurt(e, b.dmg * (b.owner.ai ? .55 : 1), b.owner); b.life = 0; break;
      }
    }
    b.life -= dt;
  }
  bullets = bullets.filter(b => b.life > 0);
  // grenades: a real arc in 3D, bouncing off walls and the floor
  for (const f of frags) {
    f.t += dt; f.vz -= 1100 * dt; f.z += f.vz * dt;
    if (f.z < 4) { f.z = 4; f.vz = Math.abs(f.vz) * .35; f.vx *= .6; f.vy *= .6; if (f.vz > 40) sfx.bounce(.5); }
    const nx = f.x + f.vx * dt, ny = f.y + f.vy * dt;
    if (shotBlock(cellOf(nx, f.y))) f.vx = -f.vx * .5; else f.x = nx;
    if (shotBlock(cellOf(f.x, ny))) f.vy = -f.vy * .5; else f.y = ny;
    if (f.t > 1.6) { f.done = true; explode(f); }
  }
  frags = frags.filter(f => !f.done);
  sparks = sparks.filter(s => T - s.t < .25);
  booms = booms.filter(b => T - b.t < .7);
  markers = markers.filter(m => T - m.t < .3);
  // camera: follows you, leaning a little toward the aim
  const lead = 120, tx = me.x + Math.cos(me.ang) * lead, ty = me.y + Math.sin(me.ang) * lead;
  cam.x += (tx - cam.x) * Math.min(1, dt * 6); cam.y += (ty - cam.y) * Math.min(1, dt * 6);
  cam.Z = Math.min(W, H * 1.9) / 1450 * opts.zoom * (iso() ? 1 : 1.12);
}

// ---------------- drawing ----------------
const SS = 2.3; // art pixel -> world units, as in the main game
function frameFor(e) {
  const a = spriteAng(e.ang), spd = Math.hypot(e.vx, e.vy);
  if (e.dead) {
    const f = Math.min(6, (T - e.deadT) * 12);
    return skinFrame(e.sk, e.wid, e.team, a, 'death', f) || skinFrame(e.sk, 'base', e.team, a, 'death', f) || trooperFrame(e.team, a, 'death', f);
  }
  const since = T - e.lastShot, moving = spd > 30, sneak = moving && spd < RULES.quietSpeed, wf = e.walk * (sneak ? .6 : .9);
  if (e.throwT && T - e.throwT < .45) { const f = (T - e.throwT) / .45 * 7; const fr = skinFrame(e.sk, e.wid, e.team, a, 'throw', f) || skinFrame(e.sk, 'base', e.team, a, 'throw', f); if (fr) return fr; }
  let fr = null;
  if (since < .5 && moving) fr = skinFrame(e.sk, e.wid, e.team, a, 'walkshoot', wf);
  if (!fr && since < .5) { const t0 = skinFrame(e.sk, e.wid, e.team, a, 'shoot', 0); if (t0) fr = skinFrame(e.sk, e.wid, e.team, a, 'shoot', since < .16 ? 1 + since / .16 * (t0.n - 1) : 1); }
  if (!fr) fr = skinFrame(e.sk, e.wid, e.team, a, moving ? 'walk' : 'idle', moving ? wf : T * 5 + e.id);
  if (!fr) fr = armedFrame(e.team, e.wid, a, moving ? 'walk' : 'idle', moving ? wf : T * 5 + e.id);
  return fr || trooperFrame(e.team, a, moving ? 'walk' : 'idle', moving ? wf : T * 5);
}
let whiteCv = null;
function drawTrooper(e, alpha = 1) {
  const fr = frameFor(e), [X, Y] = proj(e.x, e.y, 0), sc = SS * cam.Z * (iso() ? .82 : 1), size = fr.s * sc, feet = fr.s / 2 + 19.6;
  const x0 = X - size / 2, y0 = Y - feet * sc;
  // shadow + team ring flat on the ground
  ground(e.x, e.y); c.globalAlpha = alpha;
  c.fillStyle = 'rgba(30,15,60,.35)'; c.beginPath(); c.arc(0, 0, 21, 0, 7); c.fill();
  if (!e.dead) { c.lineWidth = 3.5; c.strokeStyle = e === me ? '#fff36b' : e.team ? '#ff4d6a' : '#3aa8ff'; c.beginPath(); c.arc(0, 0, 23, 0, 7); c.stroke(); }
  screen(); c.imageSmoothingEnabled = false;
  c.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, x0, y0, size, size);
  if (e.hitT > 0 && !e.dead) {
    whiteCv = whiteCv || document.createElement('canvas'); whiteCv.width = whiteCv.height = fr.s; const k = whiteCv.getContext('2d');
    k.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, 0, 0, fr.s, fr.s); k.globalCompositeOperation = 'source-in'; k.fillStyle = '#fff'; k.fillRect(0, 0, fr.s, fr.s); k.globalCompositeOperation = 'source-over';
    c.globalAlpha = alpha * .7; c.drawImage(whiteCv, x0, y0, size, size);
  }
  // muzzle flash at the tip of the held gun
  if (!e.dead && T - e.lastShot < .05 && fr.gun) {
    const [mx, my] = muzzleOf(fr); c.globalCompositeOperation = 'lighter'; c.globalAlpha = .95;
    const px = x0 + mx * sc, py = y0 + my * sc, r = 10 * cam.Z;
    const gr = c.createRadialGradient(px, py, 0, px, py, r * 2.2); gr.addColorStop(0, '#fffbe0'); gr.addColorStop(.4, '#ffd23f'); gr.addColorStop(1, 'rgba(255,120,0,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(px, py, r * 2.2, 0, 7); c.fill(); c.globalCompositeOperation = 'source-over';
  }
  c.globalAlpha = 1;
  return [x0, y0, size, Y];
}

// all solid blocks of the map, with their faces' textures and heights
const blocks = [];
function buildBlocks() {
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = ROWS[y][x]; if (t !== '#' && t !== 'c' && t !== 'p') continue;
    // skip walls buried deep in the border that can never be seen next to floor
    if (t === '#') { let near = false; for (let oy = -3; oy <= 3 && !near; oy++) for (let ox = -3; ox <= 3; ox++) if (tileAt(x + ox, y + oy) !== '#' && x + ox >= 0 && y + oy >= 0 && x + ox < MW && y + oy < MH) { near = true; break; } if (!near) continue; }
    blocks.push({ x, y, t });
  }
}
function drawBlock(b, alpha) {
  const x0 = b.x * TILE, y0 = b.y * TILE, x1 = x0 + TILE, y1 = y0 + TILE;
  let h, top, sS, sE, ins = 0;
  if (b.t === '#') { h = WALL_HS[opts.wallH]; top = tex.wallTop; sS = tex.wallS; sE = tex.wallE; }
  else if (b.t === 'c') { h = 46; ins = 6; top = tex.crateTop; sS = tex.crateS; sE = tex.crateE; }
  else { h = 40; ins = 10; top = tex.plankTop; sS = tex.plankS; sE = tex.plankE; }
  const ax = x0 + ins, ay = y0 + ins, bx = x1 - ins, by = y1 - ins, sameS = b.t === '#' && tileAt(b.x, b.y + 1) === '#', sameE = b.t === '#' && tileAt(b.x + 1, b.y) === '#';
  c.globalAlpha = alpha;
  // the faces that can be seen: south (both views) and east (iso only)
  if (!sameS) face(sS, 0, 0, sS.width, sS.height, [ax, by, h], [bx, by, h], [ax, by, 0]);
  if (iso() && !sameE) face(sE, 0, 0, sE.width, sE.height, [bx, by, h], [bx, ay, h], [bx, by, 0]);
  face(top, 0, 0, top.width, top.height, [ax, ay, h], [bx, ay, h], [ax, by, h]);
  // a dark rim along the top's open edges keeps the shapes readable
  const rim = (p, q) => { const [px, py] = proj(...p), [qx, qy] = proj(...q); c.moveTo(px, py); c.lineTo(qx, qy); };
  c.beginPath(); c.strokeStyle = 'rgba(26,19,51,.55)'; c.lineWidth = Math.max(1, cam.Z * 1.5);
  if (!sameS) rim([ax, by, h], [bx, by, h]);
  if (!sameE) rim([bx, ay, h], [bx, by, h]);
  if (b.t !== '#' || tileAt(b.x, b.y - 1) !== '#') rim([ax, ay, h], [bx, ay, h]);
  if (b.t !== '#' || tileAt(b.x - 1, b.y) !== '#') rim([ax, ay, h], [ax, by, h]);
  c.stroke();
  c.globalAlpha = 1;
}

function draw() {
  screen(); c.imageSmoothingEnabled = false;
  c.fillStyle = '#1a1333'; c.fillRect(0, 0, W, H);
  if (!PX.ready) { c.fillStyle = '#fff'; c.font = '20px sans-serif'; c.fillText('Pixel art pack failed to load', 20, 40); return; }
  // floor
  face(floorCv, 0, 0, floorCv.width, floorCv.height, [0, 0, 0], [MW * TILE, 0, 0], [0, MH * TILE, 0]);
  // scorch marks under explosions
  for (const b of booms) { const [X, Y] = proj(b.x, b.y); fxSprite(c, 'scorch', X, Y, 150 * cam.Z, 0); }
  // painter's order: everything sorted by how far "down" the screen its footprint sits
  const depth = iso() ? (x, y) => x + y : (x, y) => y;
  const list = [];
  const margin = 200;
  for (const b of blocks) {
    const [X, Y] = proj((b.x + .5) * TILE, (b.y + .5) * TILE);
    if (X < -margin || X > W + margin || Y < -margin || Y > H + margin * 1.5) continue;
    list.push({ d: depth((b.x + 1) * TILE, (b.y + 1) * TILE) - .5 * (iso() ? TILE : 0) - .01, b, X, Y });
  }
  for (const e of all) list.push({ d: depth(e.x, e.y) - (e.dead ? 30 : 0), e });
  for (const f of frags) list.push({ d: depth(f.x, f.y), f });
  list.sort((p, q) => p.d - q.d);
  // walls in front of you that would hide you fade out
  const [PX0, PY0] = proj(me.x, me.y), pbox = [PX0 - 50 * cam.Z, PY0 - 150 * cam.Z, PX0 + 50 * cam.Z, PY0 + 10 * cam.Z], meD = depth(me.x, me.y);
  for (const it of list) {
    if (it.b) {
      let a = 1;
      if (opts.fade && it.d > meD) {
        const h = it.b.t === '#' ? WALL_HS[opts.wallH] : 46, s = cam.Z * (iso() ? K * TILE : TILE * .5);
        const [, topY] = proj((it.b.x + .5) * TILE, (it.b.y + .5) * TILE, h);
        const bx0 = it.X - s * 1.05, bx1 = it.X + s * 1.05, by0 = topY - s * .6, by1 = it.Y + s * .6;
        if (bx1 > pbox[0] && bx0 < pbox[2] && by1 > pbox[1] && by0 < pbox[3]) a = .32;
      }
      drawBlock(it.b, a);
    } else if (it.e) drawTrooper(it.e);
    else if (it.f) {
      const f = it.f, [gx, gy] = proj(f.x, f.y, 0), [X, Y] = proj(f.x, f.y, f.z);
      c.fillStyle = 'rgba(30,15,60,.35)'; c.beginPath(); c.ellipse(gx, gy, 9 * cam.Z, 4.5 * cam.Z, 0, 0, 7); c.fill();
      c.save(); c.translate(X, Y); c.rotate(f.t * 9); item(c, 'nade_frag', 20 * cam.Z); c.restore();
      if (Math.floor(f.t * 6) % 2) { c.fillStyle = '#ff4d6a'; c.beginPath(); c.arc(X, Y - 10 * cam.Z, 3 * cam.Z, 0, 7); c.fill(); }
    }
  }
  // your outline shows through anything still in front of you
  if (!me.dead) { c.globalAlpha = .22; drawTrooperGhost(); c.globalAlpha = 1; }
  // tracers at gun height
  c.lineCap = 'round';
  for (const b of bullets) {
    const [x0, y0] = proj(b.ox - b.vx * .02, b.oy - b.vy * .02, 34), [x1, y1] = proj(b.x, b.y, 34);
    const gr = c.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(255,230,120,0)'); gr.addColorStop(1, '#fff6c0');
    c.strokeStyle = gr; c.lineWidth = 2.5 * cam.Z; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  }
  for (const s of sparks) { const [X, Y] = proj(s.x, s.y, 34), k = (T - s.t) / .25; c.fillStyle = `rgba(255,220,120,${1 - k})`; c.beginPath(); c.arc(X, Y, (3 + k * 6) * cam.Z, 0, 7); c.fill(); }
  for (const b of booms) { const [X, Y] = proj(b.x, b.y, 30), n = fxFrames('explosion'); if (!fxSprite(c, 'explosion', X, Y - 40 * cam.Z, 260 * cam.Z, (T - b.t) / .7 * n)) { c.fillStyle = '#ffb020'; c.beginPath(); c.arc(X, Y, 80 * cam.Z, 0, 7); c.fill(); } }
  // health bars over enemies you can see
  for (const b of bots) if (!b.dead && los(me.x, me.y, b.x, b.y)) {
    const [X, Y] = proj(b.x, b.y, 0), top = Y - 118 * cam.Z * (iso() ? .82 : 1);
    c.fillStyle = 'rgba(26,19,51,.8)'; c.fillRect(X - 22 * cam.Z, top, 44 * cam.Z, 6 * cam.Z);
    c.fillStyle = '#ff4d6a'; c.fillRect(X - 21 * cam.Z, top + 1 * cam.Z, 42 * cam.Z * b.hp / 100, 4 * cam.Z);
  }
  hud();
}
function drawTrooperGhost() {
  const fr = frameFor(me), [X, Y] = proj(me.x, me.y), sc = SS * cam.Z * (iso() ? .82 : 1), size = fr.s * sc, feet = fr.s / 2 + 19.6;
  c.drawImage(fr.img, fr.sx, fr.sy, fr.s, fr.s, X - size / 2, Y - feet * sc, size, size);
}
function hud() {
  screen(); c.textBaseline = 'alphabetic';
  const w = WEAPONS[me.wid];
  c.font = '22px "Titan One", sans-serif';
  const txt = (s, x, y, col = '#fff', align = 'left') => { c.textAlign = align; c.lineWidth = 5; c.strokeStyle = '#1a1333'; c.strokeText(s, x, y); c.fillStyle = col; c.fillText(s, x, y); };
  // health
  c.fillStyle = 'rgba(26,19,51,.75)'; c.fillRect(16, H - 40, 200, 24); c.fillStyle = me.hp > 35 ? '#8dffb0' : '#ff4d6a'; c.fillRect(19, H - 37, 194 * me.hp / 100, 18);
  txt(Math.ceil(me.hp) + ' HP', 22, H - 48);
  // ammo
  txt(w.name.toUpperCase() + '  ' + (me.reloadT > 0 ? 'RELOADING' : me.mag + ' / ' + w.mag), W - 18, H - 22, me.mag === 0 ? '#ff4d6a' : '#fff', 'right');
  txt('FRAGS ' + me.frags, W - 18, H - 50, '#8dffb0', 'right');
  // score + view
  txt('KILLS ' + stats.k + '   DEATHS ' + stats.d, W - 18, 34, '#ffd23f', 'right');
  c.font = '15px "Titan One", sans-serif';
  txt((iso() ? 'ISOMETRIC' : 'TOP-DOWN') + ' · ' + MAP.name + ' · walls ' + ['low', 'mid', 'tall'][opts.wallH], W - 18, 56, '#d9d0ff', 'right');
  if (T - msgT < 1.6) { c.font = '28px "Titan One", sans-serif'; c.globalAlpha = Math.min(1, (1.6 - (T - msgT)) * 2); txt(msg, W / 2, H * .3, '#fff', 'center'); c.globalAlpha = 1; }
  // crosshair + hit marker
  if (mouse.has && !sticks.aim) {
    const x = mouse.x, y = mouse.y, sp = 8 + me.spray * 60;
    c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(x + dx * sp, y + dy * sp); c.lineTo(x + dx * (sp + 8), y + dy * (sp + 8)); } c.stroke();
    for (const m of markers) { c.strokeStyle = m.kill ? '#ff4d6a' : '#ffd23f'; c.lineWidth = 3; c.beginPath(); for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { c.moveTo(x + dx * 6, y + dy * 6); c.lineTo(x + dx * 13, y + dy * 13); } c.stroke(); }
  }
  // touch sticks
  for (const s of Object.values(sticks)) if (s) {
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = 3; c.beginPath(); c.arc(s.ox, s.oy, 56, 0, 7); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.35)'; const dx = s.x - s.ox, dy = s.y - s.oy, l = Math.min(56, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
    c.beginPath(); c.arc(s.ox + Math.cos(a) * l, s.oy + Math.sin(a) * l, 24, 0, 7); c.fill();
  }
}

// ---------------- boot ----------------
let last = 0;
function loop(t) {
  const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
  update(dt); draw();
  requestAnimationFrame(loop);
}
(async () => {
  await loadPx();
  if (PX.ready) {
    buildArt(); buildBlocks();
    for (const e of all) if (hasSkin(e.sk)) warmSkin(e.sk, ['base', ...GUNS], [e.team]);
  }
  for (const e of all) spawn(e);
  cam.x = me.x; cam.y = me.y;
  document.getElementById('b-view').textContent = iso() ? 'ISO' : 'TOP';
  requestAnimationFrame(loop);
})();
