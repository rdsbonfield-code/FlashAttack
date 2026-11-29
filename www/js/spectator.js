// Flash Attack — esports-style spectator overlay, used by replays now and live spectating later.
// Top bar: each team's name, side, total money and score, with the round and clock in the middle.
// Down each side: one box per player with health, armour, weapon, money, kills/deaths and the charge.
// It only reads a game-shaped object (ents, score, timer, round, phase, atkTeam, bomb), so it works for
// a replay view or a live Game. Tap a player's box to watch them.
import { WEAPONS, ITEMS, RULES } from './config.js';

// esports-style team tag, at most 4 letters: the initials, topped up with consonants from the last word
// (Crimson Wolves -> CWL, Neon Panthers -> NPN, Your Team -> YOU)
const SPECIAL = { 'YOUR TEAM': 'YOU', ENEMY: 'ENMY', BLUE: 'BLUE', RED: 'RED' };
export function teamTag(name) {
  const up = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim(), words = up.split(/\s+/).filter(Boolean);
  if (!words.length) return '???';
  if (SPECIAL[up]) return SPECIAL[up];
  if (words.length === 1) { const w = words[0]; return w.length <= 4 ? w : (w[0] + w.slice(1).replace(/[AEIOU]/g, '') + w.slice(1)).slice(0, 4); }
  let tag = words.map(w => w[0]).join('').slice(0, 4);
  const last = words[words.length - 1];
  for (const ch of last.slice(1).replace(/[AEIOU]/g, '') + last.slice(1)) { if (tag.length >= 3) break; tag += ch; }
  return tag;
}

// what a player is carrying is worth: guns (the free pistol doesn't count), armour, grenades, defuse kit
export function equipValue(e) {
  let v = 0;
  for (const sl of e.slots || []) if (sl && WEAPONS[sl.id] && sl.id !== 'pip') v += WEAPONS[sl.id].price;
  if (e.armor > 0) v += ITEMS.vest.price;
  for (const n of ['flash', 'frag', 'molly', 'smoke']) v += (e[n] || 0) * ITEMS[n].price;
  if (e.kit) v += ITEMS.kit.price;
  return v;
}

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');

export class SpecHud {
  constructor(root, { R, onPick }) {
    this.root = root; this.R = R; this.onPick = onPick; this.boxes = []; this.n = -1; this.gunKey = [];
    root.innerHTML = `<div class="sp-top">
        <div class="sp-team t0"><span class="sp-id"><span class="sp-name stroke-sm"></span><small class="sp-sub"><span class="sp-side"></span><span class="sp-cash"></span></small></span><b class="sp-score stroke"></b></div>
        <div class="sp-mid"><span class="sp-round"></span><b class="sp-clock stroke"></b><span class="sp-stage"></span></div>
        <div class="sp-team t1"><b class="sp-score stroke"></b><span class="sp-id"><span class="sp-name stroke-sm"></span><small class="sp-sub"><span class="sp-side"></span><span class="sp-cash"></span></small></span></div>
      </div><div class="sp-col left"></div><div class="sp-col right"></div>`;
    root.addEventListener('click', e => { const b = e.target.closest('.sp-p'); if (b && this.onPick) this.onPick(+b.dataset.i); });
  }
  build(g) {
    this.n = g.ents.length; this.boxes = []; this.gunKey = [];
    for (const side of ['left', 'right']) this.root.querySelector('.sp-col.' + side).innerHTML = '';
    g.ents.forEach((e, i) => {
      const d = document.createElement('div'); d.className = `sp-p t${e.team}`; d.dataset.i = i;
      d.innerHTML = `<div class="sp-row"><span class="sp-pn"></span><span class="sp-kd"></span></div>
        <div class="sp-hp"><i></i><b></b></div>
        <div class="sp-row sp-gear"><canvas width="96" height="40"></canvas><span class="sp-gun"></span><span class="sp-arm"></span><span class="sp-c4">C4</span><span class="sp-cash"></span></div>`;
      this.root.querySelector('.sp-col.' + (e.team === 0 ? 'left' : 'right')).appendChild(d);
      this.boxes.push(d); this.gunKey.push('');
    });
  }
  // g: the game/view; o: { focus (entity), kd: [{k, d}], names: [team0, team1] }
  update(g, o = {}) {
    if (this.n !== g.ents.length) this.build(g);
    const atk = g.atkTeam, names = o.names || ['BLUE', 'RED'];
    for (const t of [0, 1]) {
      const el = this.root.querySelector('.sp-team.t' + t), mates = g.ents.filter(e => e.team === t);
      const nm = el.querySelector('.sp-name'); nm.textContent = teamTag(names[t]); nm.title = names[t];
      el.querySelector('.sp-side').textContent = g.cfg && !g.cfg.bomb ? '' : (t === atk ? 'Raiders' : 'Guards') + ' · ';
      // equipment value of the living players, and the money the whole team still has in the bank
      const eq = mates.filter(e => e.alive).reduce((s, e) => s + (e.eqv != null ? e.eqv : equipValue(e)), 0);
      const left = mates.reduce((s, e) => s + (e.money || 0), 0);
      el.querySelector('.sp-cash').textContent = `${money(eq)} / ${money(left)}`;
      el.querySelector('.sp-cash').title = 'equipment value / money left';
      el.querySelector('.sp-score').textContent = g.score[t];
    }
    const tm = Math.max(0, Math.ceil(g.timer)), b = g.bomb || {};
    this.root.querySelector('.sp-round').textContent = g.cfg && g.cfg.respawn ? (g.cfg.arms ? 'ARMS RACE' : 'DEATHMATCH') : `${g.ot ? 'OT · ' : ''}ROUND ${g.round}`;
    const clock = this.root.querySelector('.sp-clock');
    clock.textContent = g.phase === 'vote' ? 'VOTE' : g.phase === 'buy' ? 'BUY ' + tm : g.phase === 'end' ? '—' : `${Math.floor(tm / 60)}:${String(tm % 60).padStart(2, '0')}`;
    clock.classList.toggle('armed', b.state === 'planted' && g.phase === 'live');
    this.root.querySelector('.sp-stage').textContent = b.state === 'planted' ? `CHARGE ${b.site || ''} · ${Math.ceil(b.t)}s` : b.state === 'defused' ? 'DEFUSED' : b.state === 'exploded' ? 'DETONATED' : '';
    g.ents.forEach((e, i) => {
      const d = this.boxes[i], kd = (o.kd && o.kd[i]) || { k: e.kills || 0, d: e.deaths || 0 };
      d.classList.toggle('dead', !e.alive); d.classList.toggle('focus', o.focus === e);
      d.querySelector('.sp-pn').textContent = e.isPlayer && e.name !== 'You' ? `${e.name} (you)` : e.name;
      d.querySelector('.sp-kd').textContent = `${kd.k} / ${kd.d}`;
      const hp = e.alive ? Math.max(0, Math.ceil(e.hp)) : 0;
      d.querySelector('.sp-hp i').style.width = hp + '%'; d.querySelector('.sp-hp b').textContent = e.alive ? hp : 'DEAD';
      d.querySelector('.sp-hp').classList.toggle('low', e.alive && hp <= 30);
      const sl = e.slots && (e.slots[e.cur] || e.slots[1]), wid = sl ? sl.id : 'pip';
      d.querySelector('.sp-gun').textContent = e.alive ? (WEAPONS[wid] || WEAPONS.pip).name.toUpperCase() : '';
      const key = e.alive ? wid + ':' + ((e.gunSkins && e.gunSkins[wid]) || e.wrap || '') : '';
      if (key !== this.gunKey[i]) { this.gunKey[i] = key; const cv = d.querySelector('canvas'); if (key) this.R.gunPreview(cv, wid, (e.gunSkins && e.gunSkins[wid]) || e.wrap); else cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }
      d.querySelector('.sp-arm').textContent = e.alive && e.armor > 0 ? '◆' : '';
      d.querySelector('.sp-arm').title = e.alive && e.armor > 0 ? `armour ${Math.ceil(e.armor)}` : '';
      d.querySelector('.sp-c4').style.display = b.state === 'carried' && b.carrier === e ? '' : 'none';
      d.querySelector('.sp-cash').textContent = money(e.money || 0);
    });
  }
}
