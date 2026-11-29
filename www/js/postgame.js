// Flash Attack — post-game summary screen (also used for match details from history) and the history list
import { weaponName, P } from './profile.js';
import { tierOf } from './ranked.js';
import { achById, badgeHTML } from './achievements.js';
import { PERSONAS } from './bots.js';
import { MODES } from './modes.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// Everything about a finished match worth keeping (small: a few KB, stored in the profile history)
export function buildSummary(g, res, id) {
  const p = g.player, rounds = Math.max(1, g.round), mine = p.team;
  const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  return {
    id, date: Date.now(), map: { id: g.map.id, name: g.map.name }, won: g.winner === mine,
    score: [g.score[mine], g.score[1 - mine]], duration: res.duration, difficulty: g.difficulty, badge: P.badge, mode: g.mode,
    players: g.ents.map(e => ({ name: e.name, mine: e.team === mine, me: e.isPlayer, mmr: e.mmr || null, persona: e.isPlayer ? null : e.persona, k: e.kills, d: e.deaths, adr: Math.round(e.dmg / rounds),
      acc: pct(e.hits, e.shots), util: Math.round(e.utilDmg), fl: e.blinds, cl: e.clutches, mvp: e.mvps }))
      .sort((a, b) => b.mine - a.mine || b.k - a.k),
    rounds: res.rounds,
    me: { k: p.kills, d: p.deaths, dmg: Math.round(p.dmg), adr: Math.round(p.dmg / rounds), acc: pct(p.hits, p.shots), crit: pct(p.crits, p.hits),
      util: Math.round(p.utilDmg), fl: p.blinds, plants: p.plants, defuses: p.defuses, ninjas: p.ninjas, fakes: p.fakes, backstabs: p.backstabs,
      mvp: p.mvps, cl: p.clutches, wkills: { ...p.wkills } },
    clips: [], hasReplay: false,
  };
}

// ---------- the summary screen ----------
let tab = 'score';
export function showSummary(sum, { mode, extraLine = '', onReplay, onClip }) {
  tab = 'score';
  const won = sum.won;
  $('end-title').textContent = won ? 'VICTORY!' : 'DEFEAT'; $('end-title').style.color = won ? 'var(--gold)' : 'var(--red)';
  $('end-score').innerHTML = `<span style="color:var(--blue)">${sum.score[0]}</span> – <span style="color:var(--red)">${sum.score[1]}</span>`;
  const when = mode === 'history' ? ' · ' + new Date(sum.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '';
  $('end-meta').textContent = `${sum.map.name} · ${mmss(sum.duration || 0)} · ${sum.mode && sum.mode !== 'classic' ? (MODES[sum.mode] ? MODES[sum.mode].name.toUpperCase() + ' · ' : '') : ''}${sum.difficulty === 'ranked' ? 'RANKED match' : sum.difficulty === 'cup' ? 'CUP match' : (sum.difficulty || 'normal').toUpperCase() + ' bots'}${when}`;
  $('end-xp').innerHTML = extraLine;
  $('end-replay').classList.toggle('hidden', !sum.hasReplay);
  $('end-replay').onclick = () => onReplay(sum);
  $('end-again').classList.toggle('hidden', mode === 'history');
  $('again').textContent = mode === 'history' ? 'BACK' : 'MENU';
  const tabs = [['score', 'SCOREBOARD'], ['rounds', 'ROUNDS'], ['you', 'YOUR STATS'], ['hl', `HIGHLIGHTS${sum.clips.length ? ' (' + sum.clips.length + ')' : ''}`]];
  const draw = () => {
    $('pg-tabs').innerHTML = '';
    for (const [id, name] of tabs) {
      const b = document.createElement('button'); b.className = 'tab stroke' + (tab === id ? ' on' : ''); b.textContent = name;
      b.onclick = () => { tab = id; draw(); }; $('pg-tabs').appendChild(b);
    }
    $('pg-body').innerHTML = body(sum);
    for (const b of $('pg-body').querySelectorAll('[data-clip]')) b.onclick = () => onClip(sum.clips[+b.dataset.clip], sum);
  };
  draw();
  $('end').classList.remove('hidden');
}

function body(sum) {
  if (tab === 'score') {
    const cols = [['K', 'k'], ['D', 'd', true], ['ADR', 'adr'], ['ACC', 'acc', false, '%'], ['UTIL', 'util'], ['FLASHED', 'fl'], ['CLUTCH', 'cl'], ['MVP', 'mvp']];
    const best = cols.map(([, k, low]) => { const v = sum.players.map(p => p[k]); return low ? Math.min(...v) : Math.max(...v); });
    return `<table class="pg-table"><tr><th></th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr>` + sum.players.map(p =>
      `<tr class="t${p.mine ? 0 : 1}${p.me ? ' me' : ''}"><td>${esc(p.name)}${p.me && sum.badge ? ' ' + badgeHTML(achById(sum.badge), 'sm') : ''}${p.persona && PERSONAS[p.persona] ? ` <span class="rtag" style="--rc:${PERSONAS[p.persona].color}">${PERSONAS[p.persona].short}</span>` : ''}${p.mmr ? ` <span class="tchip" style="--bc:${tierOf(p.mmr).color}">${tierOf(p.mmr).name.slice(0, 4).toUpperCase()}</span>` : ''}</td>` + cols.map(([, k, low, unit], i) => `<td class="${p[k] === best[i] && (p[k] > 0 || low) ? 'best' : ''}">${p[k]}${unit || ''}</td>`).join('') + '</tr>').join('') + '</table>';
  }
  if (tab === 'rounds') {
    if (!sum.rounds.length) return '<div class="pf-empty">No rounds recorded</div>';
    const icon = { wipe: 'WIPE', exploded: 'BOOM', defused: 'DEFUSE', time: 'TIME' };
    const maxD = Math.max(100, ...sum.rounds.map(r => r.dmg));
    return '<div class="pg-rounds">' + sum.rounds.map(r => `<div class="pg-round ${r.mine ? 'w' : 'l'}">
      <b class="stroke">${r.n}</b><span class="side">${r.atk ? 'RAID' : 'GUARD'}</span><span class="why stroke">${icon[r.reason] || ''}</span>
      <span class="kills">${'●'.repeat(Math.min(5, r.k)) || '–'}</span><span class="dbar"><i style="height:${Math.round(r.dmg / maxD * 100)}%"></i></span>
      <span class="dmg">${r.dmg} dmg</span><span class="mvp">${r.mvp ? '★ ' + esc(r.mvp) : ''}</span></div>`).join('') + '</div>';
  }
  if (tab === 'you') {
    const m = sum.me;
    const tiles = [[m.k, 'Kills'], [m.d, 'Deaths'], [m.d ? (m.k / m.d).toFixed(2) : m.k, 'K / D'], [m.adr, 'Dmg / round'], [m.acc + '%', 'Accuracy'], [m.crit + '%', 'Crit hits'],
      [m.util, 'Grenade dmg'], [m.fl, 'Enemies flashed'], [m.plants, 'Plants'], [`${m.defuses}${m.ninjas ? ` (${m.ninjas}🥷)` : ''}`, 'Defuses'], [m.mvp, 'MVPs'], [m.cl, 'Clutches']];
    const ws = Object.entries(m.wkills || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return '<div class="pf-tiles pg-you">' + tiles.map(([v, l]) => `<div class="pf-tile"><b>${v}</b><span>${l}</span></div>`).join('') + '</div>' +
      `<div class="pg-wep">${ws.length ? 'Kills by weapon: ' + ws.map(([w, n]) => `<b>${weaponName(w)}</b> ${n}`).join(' · ') : 'No kills this match'}${m.backstabs ? ` · ${m.backstabs} backstab${m.backstabs > 1 ? 's' : ''}` : ''}${m.fakes ? ` · ${m.fakes} fake defuse${m.fakes > 1 ? 's' : ''}` : ''}</div>`;
  }
  // highlights
  if (!sum.clips.length) return '<div class="pf-empty pg-nohl">No highlights this match. Multi-kills, clutches, ninja defuses, backstabs and long shots get saved here.</div>';
  return '<div class="pg-hls">' + sum.clips.map((c, i) => `<button class="pg-hl stroke" data-clip="${i}"><span class="pl">▶</span><b>${esc(c.title)}</b><small>Round ${c.round || '?'} · tap to watch</small></button>`).join('') + '</div>';
}

// ---------- history list ----------
export function showHistory(list, { onOpen }) {
  const box = $('hist-list');
  if (!list.length) { box.innerHTML = '<div class="pf-empty">No matches yet. Finished matches show up here.</div>'; return; }
  box.innerHTML = list.map((h, i) => {
    const s = h.summary;
    const ago = (() => { const m = Math.round((Date.now() - h.date) / 6e4); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; })();
    return `<button class="hcard ${h.won ? 'w' : 'l'}${s ? '' : ' old'}" data-i="${i}">
      <b class="res stroke">${h.won ? 'WIN' : 'LOSS'}</b><span class="hsc stroke">${esc(h.score)}</span>
      <span class="hmap">${esc(h.map)}<small>${ago} · ${(h.diff || 'normal')} bots</small></span>
      <span class="hkd">${h.k}/${h.d}<small>K/D</small></span><span class="hkd">${h.mvps || 0}<small>MVP</small></span>
      <span class="hico">${s && s.clips.length ? `★${s.clips.length}` : ''} ${s && s.hasReplay ? '▶' : ''}</span></button>`;
  }).join('');
  for (const b of box.querySelectorAll('.hcard')) b.onclick = () => { const h = list[+b.dataset.i]; if (h.summary) onOpen(h); };
}
