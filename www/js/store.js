// Flash Attack — shop and collection screens (demo store: coins only, no real money)
import { CATALOG, CATS, RARITY, INV, byId, owns, buy, equip, unequipGun, isEquipped, lookOf, featured, msToNextDay, addCoins } from './cosmetics.js';
import { PX } from './px.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const coin = n => `<i class="coin"></i>${n}`;

export function initStore({ R, sfx, unlock, onChange }) {
  let shopTab = 'featured', collTab = 'gun', modalItem = null, modalPrice = 0, gunSel = 'lancer';
  const GUNS = ['pip', 'whisper', 'buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot'];
  const GUN_NAME = { pip: 'Pip', whisper: 'Whisper', buzzer: 'Buzzer', thumper: 'Thumper', triad: 'Triad', lancer: 'Lancer', hammer: 'Hammer', longshot: 'Longshot' };
  const skinOn = w => { const id = INV.equipped.guns[w]; return id && byId(id) ? byId(id).key : lookOf().wrap; };
  // a row of the 8 guns: pick one to see only its skins
  function gunPicker(box, show, coll, rerender) {
    box.classList.toggle('show', show); if (!show) { box.innerHTML = ''; return; }
    box.innerHTML = '';
    for (const w of GUNS) {
      const skins = CATALOG.filter(i => i.cat === 'gun' && i.weapon === w && (coll || (i.price > 0 && !i.unlock))), own = skins.filter(i => owns(i.id)).length;
      const b = document.createElement('button'); b.className = 'gpick stroke' + (w === gunSel ? ' on' : '');
      b.innerHTML = `<canvas width="120" height="56"></canvas>${GUN_NAME[w]}<small>${coll ? `${own}/${skins.length} owned` : `${skins.length} skins`}</small>`;
      R.gunPreview(b.querySelector('canvas'), w, skinOn(w));
      b.addEventListener('click', () => { sfx.click(); gunSel = w; rerender(); });
      box.appendChild(b);
    }
    const on = box.querySelector('.on'); if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  // ---------- previews ----------
  const lookWith = it => { const l = lookOf(); return it.cat === 'gun' ? { ...l, guns: { ...l.guns, [it.weapon]: it.key } } : { ...l, [it.cat]: it.key }; };
  function fxIcon(canvas, key) {
    const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    // the PixelLab kill effect's showiest frame, cropped to what it draws: [frame, x0, y0, x1, y1]
    const PEAK = { confetti: [6, 28, 18, 132, 62], stars: [2, 26, 49, 78, 101], hearts: [2, 26, 50, 78, 101], pixels: [2, 26, 50, 78, 101], lightning: [7, 20, 3, 168, 224], coins: [4, 42, 27, 110, 98], frost: [3, 12, 44, 98, 130], nova: [3, 8, 3, 107, 103], ghost: [2, 26, 48, 78, 101], skull: [2, 26, 49, 78, 101], vortex: [3, 9, 16, 117, 107], fireworks: [9, 5, 4, 141, 112] };
    const st = PEAK[key] && PX.pack && PX.pack.fx && PX.pack.fx['kill_' + key], img = st && PX.img[st.file];
    if (img && img.complete) {
      const [f, x0, y0, x1, y1] = PEAK[key], bw = x1 - x0, bh = y1 - y0, z = Math.min(w * .9 / bw, h * .9 / bh);
      c.imageSmoothingEnabled = false; c.drawImage(img, f * st.w + x0, y0, bw, bh, (w - bw * z) / 2, (h - bh * z) / 2, bw * z, bh * z); return;
    }
    const cols = ['#ff4d6a', '#ffd23f', '#5cf08a', '#3aa8ff', '#b388ff', '#ff9d2e'];
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const cx = w / 2, cy = h / 2, R0 = w * .36;
    const star = (x, y, r, col) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rr = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath(); c.fillStyle = col; c.strokeStyle = '#1a1333'; c.lineWidth = 2.5; c.fill(); c.stroke(); };
    const heart = (x, y, sz, col) => { const k = sz / 10; c.beginPath(); c.moveTo(x, y + 4 * k); c.bezierCurveTo(x - 12 * k, y - 4 * k, x - 5 * k, y - 12 * k, x, y - 5 * k); c.bezierCurveTo(x + 5 * k, y - 12 * k, x + 12 * k, y - 4 * k, x, y + 4 * k); c.fillStyle = col; c.strokeStyle = '#1a1333'; c.lineWidth = 2.5; c.fill(); c.stroke(); };
    // a downed trooper silhouette in the middle
    c.fillStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.arc(cx, cy, w * .14, 0, 7); c.fill();
    if (key === 'pop') { c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.arc(cx, cy, R0 * .8, 0, 7); c.stroke(); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; c.fillStyle = '#3aa8ff'; c.beginPath(); c.arc(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0, 5, 0, 7); c.fill(); } }
    else if (key === 'confetti') for (let i = 0; i < 22; i++) { const a = rnd() * 6.28, r = rnd() * R0 * 1.2; c.save(); c.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r); c.rotate(rnd() * 3); c.fillStyle = cols[i % 6]; c.fillRect(-4, -4, 8, 8); c.restore(); }
    else if (key === 'stars') for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; star(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0, 10, '#ffd23f'); }
    else if (key === 'hearts') for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28 + .3; heart(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0 * .9, 13, i % 2 ? '#ff4d6a' : '#ff9ab1'); }
    else if (key === 'pixels') for (let i = 0; i < 20; i++) { const a = rnd() * 6.28, r = rnd() * R0 * 1.15; c.fillStyle = i % 3 ? '#3aff9e' : '#14102a'; const z = 6 + rnd() * 6; c.fillRect(cx + Math.cos(a) * r - z / 2, cy + Math.sin(a) * r - z / 2, z, z); }
    else if (key === 'lightning') { for (let k = 0; k < 3; k++) { let px = cx + (k - 1) * w * .2, py = h * .1; c.strokeStyle = k === 1 ? '#fff36b' : '#9fe8ff'; c.lineWidth = 4; c.beginPath(); c.moveTo(px, py); while (py < cy + 10) { py += 12; px += (rnd() - .5) * 18; c.lineTo(px, py); } c.stroke(); } }
    else if (key === 'coins') for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * .3, r = R0 * (.6 + (i % 3) * .2); c.fillStyle = '#ffd23f'; c.strokeStyle = '#1a1333'; c.lineWidth = 2.5; c.beginPath(); c.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r + 10, 7 * (.4 + (i % 3) * .3), 7, 0, 0, 7); c.fill(); c.stroke(); }
    else if (key === 'frost') { c.strokeStyle = '#bff4ff'; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy, R0 * .9, 0, 7); c.stroke(); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28, x = cx + Math.cos(a) * R0 * .55, y = cy + Math.sin(a) * R0 * .55; c.strokeStyle = i % 2 ? '#e8fbff' : '#9fe8ff'; c.lineWidth = 2.5; c.beginPath(); for (let k = 0; k < 3; k++) { const b = k * Math.PI / 3; c.moveTo(x + Math.cos(b) * 8, y + Math.sin(b) * 8); c.lineTo(x - Math.cos(b) * 8, y - Math.sin(b) * 8); } c.stroke(); } }
    else if (key === 'nova') { for (const [r, col, lw] of [[1, '#fff', 6], [.72, '#b388ff', 5], [.45, '#ff6bd6', 4]]) { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.arc(cx, cy, R0 * r, 0, 7); c.stroke(); } }
    else if (key === 'ghost') { const s = w * .3; c.fillStyle = '#f2f0ff'; c.strokeStyle = '#1a1333'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy - s * .2, s * .6, Math.PI, 0); c.lineTo(cx + s * .6, cy + s * .55); for (let k = 0; k < 4; k++) c.lineTo(cx + s * .6 - (k + .5) * s * .3, cy + s * (k % 2 ? .55 : .35)); c.lineTo(cx - s * .6, cy + s * .55); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#1a1333'; c.beginPath(); c.arc(cx - s * .2, cy - s * .2, s * .1, 0, 7); c.arc(cx + s * .2, cy - s * .2, s * .1, 0, 7); c.fill(); }
    else if (key === 'skull') { const s = w * .34; c.fillStyle = '#f4f0e8'; c.strokeStyle = '#1a1333'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy - s * .1, s * .5, Math.PI * .85, Math.PI * .15); c.lineTo(cx + s * .3, cy + s * .45); c.lineTo(cx - s * .3, cy + s * .45); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#1a1333'; c.beginPath(); c.arc(cx - s * .2, cy - s * .08, s * .13, 0, 7); c.arc(cx + s * .2, cy - s * .08, s * .13, 0, 7); c.fill(); }
    else if (key === 'vortex') { for (let i = 0; i < 26; i++) { const t = i / 26, a = t * 9, r = R0 * (1.1 - t); c.fillStyle = ['#b388ff', '#ff6bd6', '#3aa8ff', '#fff'][i % 4]; c.beginPath(); c.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * .8, 3 + (1 - t) * 2, 0, 7); c.fill(); } c.fillStyle = '#0c0820'; c.strokeStyle = '#b388ff'; c.lineWidth = 4; c.beginPath(); c.arc(cx, cy, R0 * .28, 0, 7); c.fill(); c.stroke(); }
    else if (key === 'fireworks') for (let k = 0; k < 3; k++) { const x = cx + (k - 1) * w * .22, y = cy - (k % 2) * h * .12, col = cols[k * 2]; c.strokeStyle = col; c.lineWidth = 3; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28; c.beginPath(); c.moveTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6); c.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20); c.stroke(); } }
  }
  function drawItem(canvas, it) { if (it.cat === 'fx') fxIcon(canvas, it.key); else if (it.cat === 'gun') R.gunPreview(canvas, it.weapon, it.key); else R.preview(canvas, lookWith(it), 0); }

  // ---------- cards ----------
  function card(it, { price, sale, coll }) {
    const b = document.createElement('button');
    const own = owns(it.id), eq = isEquipped(it);
    b.className = `item r-${it.rarity}${own ? ' own' : ''}${eq ? ' eq' : ''}${coll && !own ? ' locked' : ''}`;
    const tag = eq ? (coll && it.cat === 'gun' ? 'EQUIPPED · TAP TO REMOVE' : 'EQUIPPED') : own ? (coll ? 'TAP TO EQUIP' : 'OWNED') : it.unlock ? esc(it.unlock.toUpperCase()) : sale ? `<s>${it.price}</s> ${coin(sale)}` : coin(price ?? it.price);
    b.innerHTML = `<canvas width="120" height="120"></canvas><span class="nm stroke">${esc(it.name)}</span><span class="rar">${RARITY[it.rarity].name}</span><span class="pr">${tag}</span>`;
    drawItem(b.querySelector('canvas'), it);
    b.addEventListener('click', () => {
      unlock();
      if (coll && own) { if (eq && it.cat === 'gun') unequipGun(it.weapon); else equip(it.id); sfx.buy(); onChange(); renderColl(); return; }
      if (it.unlock && !own) { sfx.deny(); return; }
      sfx.click(); openModal(it, sale ?? it.price);
    });
    return b;
  }
  function tabs(box, list, cur, set) {
    box.innerHTML = '';
    for (const t of list) {
      const b = document.createElement('button'); b.className = 'tab stroke' + (t.id === cur ? ' on' : ''); b.textContent = t.name;
      b.addEventListener('click', () => { sfx.click(); set(t.id); });
      box.appendChild(b);
    }
  }

  // ---------- shop ----------
  function renderShop() {
    tabs($('shop-tabs'), [{ id: 'featured', name: 'FEATURED' }, ...CATS], shopTab, id => { shopTab = id; renderShop(); });
    const grid = $('shop-grid'); grid.innerHTML = '';
    gunPicker($('shop-guns'), shopTab === 'gun', false, renderShop);
    if (shopTab === 'featured') {
      const ms = msToNextDay(), h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4);
      $('shop-note').textContent = `Today's deals: 30% off · new items in ${h}h ${m}m · demo shop, no real money`;
      for (const it of featured()) grid.appendChild(card(it, { sale: it.sale }));
    } else {
      $('shop-note').textContent = shopTab === 'gun' ? `${GUN_NAME[gunSel]} skins · they only change the ${GUN_NAME[gunSel]} and replace your wrap on it` : 'Tap an item to preview it · demo shop, no real money';
      for (const it of CATALOG.filter(i => i.cat === shopTab && i.price > 0 && !i.unlock && (shopTab !== 'gun' || i.weapon === gunSel))) grid.appendChild(card(it, {}));
    }
    onChange();
  }
  // ---------- collection ----------
  function renderColl() {
    tabs($('co-tabs'), CATS, collTab, id => { collTab = id; renderColl(); });
    const grid = $('co-grid'); grid.innerHTML = '';
    gunPicker($('co-guns'), collTab === 'gun', true, renderColl);
    const items = CATALOG.filter(i => i.cat === collTab && (collTab !== 'gun' || i.weapon === gunSel)).sort((a, b) => owns(b.id) - owns(a.id));
    if (collTab === 'gun') {
      // "no skin": the gun just uses your all-gun wrap
      const st = document.createElement('button'), none = !INV.equipped.guns[gunSel];
      st.className = `item r-common own stock${none ? ' eq' : ''}`;
      st.innerHTML = `<canvas width="120" height="120"></canvas><span class="nm stroke">No skin</span><span class="rar">Uses your wrap</span><span class="pr">${none ? 'EQUIPPED' : 'TAP TO USE'}</span>`;
      R.gunPreview(st.querySelector('canvas'), gunSel, lookOf().wrap);
      st.addEventListener('click', () => { unlock(); unequipGun(gunSel); sfx.buy(); onChange(); renderColl(); });
      grid.appendChild(st);
    }
    for (const it of items) grid.appendChild(card(it, { coll: true }));
    if (collTab === 'gun') R.gunPreview($('co-hero'), gunSel, skinOn(gunSel)); else R.preview($('co-hero'), lookOf(), 0);
    $('co-count').textContent = `${CATALOG.filter(i => owns(i.id)).length} / ${CATALOG.length} collected`;
    $('co-equipped').innerHTML = CATS.map(c => `<div><span>${c.name}</span><b>${c.id === 'gun' ? Object.keys(INV.equipped.guns).length + ' equipped' : esc(byId(INV.equipped[c.id]).name)}</b></div>`).join('');
    onChange();
  }
  // ---------- item details / buying ----------
  function openModal(it, price) {
    modalItem = it; modalPrice = price;
    drawItem($('im-canvas'), it);
    $('im-name').textContent = it.name;
    $('im-rar').textContent = `${RARITY[it.rarity].name} ${CATS.find(c => c.id === it.cat).name.replace(/S$/, '')}${it.cat === 'gun' ? ' · only on this gun' : ''}`; $('im-rar').style.color = RARITY[it.rarity].color;
    $('item-modal').className = `screen r-${it.rarity}`;
    syncModal();
  }
  function syncModal() {
    const it = modalItem, b = $('im-action');
    if (!it) return;
    b.disabled = false;
    if (isEquipped(it)) { b.textContent = 'EQUIPPED'; b.disabled = true; }
    else if (owns(it.id)) b.textContent = 'EQUIP';
    else if (INV.coins < modalPrice) { b.innerHTML = `NEED ${coin(modalPrice - INV.coins)} MORE`; b.disabled = true; }
    else b.innerHTML = `BUY ${coin(modalPrice)}`;
  }
  $('im-action').addEventListener('click', () => {
    const it = modalItem; if (!it) return;
    if (owns(it.id)) { equip(it.id); sfx.buy(); }
    else if (buy(it.id, modalPrice)) { sfx.win(); $('im-name').textContent = it.name + ' — yours!'; }
    else { sfx.deny(); }
    syncModal(); onChange();
    if (!$('shop').classList.contains('hidden')) renderShop();
    if (!$('coll').classList.contains('hidden')) renderColl();
  });
  $('im-close').addEventListener('click', () => { sfx.click(); $('item-modal').classList.add('hidden'); modalItem = null; });
  $('shop-free').addEventListener('click', () => { unlock(); addCoins(1000); sfx.buy(); renderShop(); syncModal(); });
  $('shop-back').addEventListener('click', () => { sfx.click(); $('shop').classList.add('hidden'); onChange(); });
  $('co-back').addEventListener('click', () => { sfx.click(); $('coll').classList.add('hidden'); onChange(); });
  $('co-shop').addEventListener('click', () => { sfx.click(); $('coll').classList.add('hidden'); openShop(); });

  function openShop() { $('shop').classList.remove('hidden'); renderShop(); }
  function openColl() { $('coll').classList.remove('hidden'); renderColl(); }
  return { openShop, openColl, drawItem };
}
