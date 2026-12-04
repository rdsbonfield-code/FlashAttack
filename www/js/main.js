// Flash Attack — app shell: loop, menus, buy screen, event wiring
import { WEAPONS, ITEMS, RULES } from './config.js';
import { Game, angDiff, rand, raycast } from './game.js';
import { TILE } from './config.js';
import { Renderer, TEAM } from './render.js';
import { Input } from './input.js';
import { sfx, unlock, setMuted, muted, setMusic, setMusicEnabled, setSfxVolume, setMusicVolume, announce as speak, setAnnouncer } from './audio.js';
import { S, saveSettings } from './settings.js';
import { VERSION } from './version.js';
import { PX } from './px.js';
import { TUTORIAL } from './tutorial.js';
import { INV, CATALOG, byId, lookOf, addCoins, owns, buy, equip, saveInv } from './cosmetics.js';
import { initStore } from './store.js';
import { Recorder, ReplayPlayer, store as replayStore } from './replay.js';
import { SpecHud, teamTag } from './spectator.js';
import { LIVE, tickLive, mapName, watchStart, watchRound, watchEnd, LivePlayer } from './live.js';
import { buildSummary, showSummary, showHistory } from './postgame.js';
import { loadMap } from './game.js';
import { P, recordMatch, recordQuit, resetProfile, levelInfo, rankFor, weaponName, saveProfile } from './profile.js';
import { MAPS } from './maps.js';
import { DIFFICULTY } from './config.js';
import { RK, TIERS, tierOf, skillFor, matchmake, finishRanked, simulateLadder, leaderboard, myPosition, saveRanked, PLACEMENTS, endSeason, checkSeason } from './ranked.js';
import { ACH, achById, achProgress, evaluate, badgeHTML } from './achievements.js';
import { PERSONAS } from './bots.js';
import { MODES, ARMS } from './modes.js';
import { PG, refreshMissions, rerollDaily, msToReset, checkIn, STREAK, MASTERY, MASTERY_NAMES, masteryOf, PASS_XP, PASS_TIERS, PASS_REWARDS, passTier, recordProgress, claimMission, claimTier, saveProgress, weekNum } from './progress.js';
import { grant } from './cosmetics.js';
import { CUP, TROPHIES, STAGES, draftPool, teamRating, newCup, myMatch, lineup, reportMine, abandonCup } from './cup.js';
const roleTag = id => id && PERSONAS[id] ? `<span class="rtag" style="--rc:${PERSONAS[id].color}">${PERSONAS[id].short}</span>` : '';
import { MID_TOGGLE, midApplies, ECO, TACTICS, recommendEco, teamCash, planLabel, playerHint } from './strategy.js';

const $ = id => document.getElementById(id);
// the announcer: spoken (if the device has a voice) and always shown as a callout on screen
const CALLOUT_COL = { 'Overtime!': '#ff9d2e', 'Double kill': '#ffb020', 'Triple kill': '#ff7a1a', 'Ace!': '#ff4d6a', 'Last one standing': '#ff9aa8', 'Match point': '#ffd23f', 'Charge planted': '#ff4d6a', 'Victory!': '#ffd23f', 'Defeat': '#ff9aa8' };
function announce(text, opts = {}) {
  speak(text, opts);
  if (S.announcer === false || !game || $('end').classList.contains('hidden') === false) return;
  if (/^Round won|^Round lost|^Charge defused|^Target destroyed|^Charge detonated|^Go go go|^Fight|^Retake|^Victory|^Defeat/.test(text)) return; // the round banner already says it
  R.say(text, CALLOUT_COL[text] || '#fff36b', text.length > 14 ? 26 : 32);
}
const canvas = $('game');
const R = new Renderer(canvas);
const input = new Input(canvas);
if (location.hostname === 'localhost') window.__fa = { get game() { return game; }, get R() { return R; } }; // local testing only
let game = null, viewer = null, buyOpen = false, sideSwapped = false, tickAcc = 0, carry = null;
const TICK = 1 / 60;
const ui = { viewer: null, sticks: [input.move, input.aim], fire: input.aim, safeTop: 0, safeLeft: 0, safeRight: 0, safeBottom: 0, fireHome: null, aimLine: null, nadeAim: null, nadeStick: null, touch: false };
input.toWorldDir = (x, y) => R.dirToWorld(x, y); input.toWorldDist = (x, y) => R.distToWorld(x, y);
input.cancelEl = $('b-knife'); // shows CANCEL while a grenade is held or the Longshot is scoped
input.bindNade($('b-flash'), 'flash');
input.bindNade($('b-frag'), 'frag');
input.bindNade($('b-molly'), 'molly');
input.bindNade($('b-smoke'), 'smoke');

// Right-thumb cluster: the fire button sits bottom-right, the rest arc around it
function layoutButtons() {
  const k = { s: .85, m: 1, l: 1.16 }[S.buttons] || 1, u = R.u * k, size = Math.round(54 * u), lh = !!S.leftHanded;
  // the right-thumb cluster; left-handed mirrors it into the bottom-left corner
  const fx = lh ? 118 * u + ui.safeLeft : R.W - 118 * u - ui.safeRight, fy = R.H - 112 * u - ui.safeBottom;
  ui.fireHome = { x: fx, y: fy, r: 44 * u }; ui.leftHanded = lh;
  const place = (id, dx, dy) => {
    const b = $(id); Object.assign(b.style, { width: size + 'px', height: size + 'px', left: (fx + (lh ? -dx : dx) * u - size / 2) + 'px', top: (fy + dy * u - size / 2) + 'px', right: 'auto', bottom: 'auto' });
  };
  place('b-frag', -114, -6);
  place('b-molly', -158, -92);
  place('b-smoke', -192, -8);
  place('b-flash', -82, -88);
  place('b-reload', 4, -114);
  place('b-swap', 80, -86);
  place('b-knife', 80, -170);
  // PING sits just under the minimap
  const U = R.u, pb = $('b-ping'), ps = Math.round(46 * U);
  const pingTop = 10 * U + ui.safeTop + 36 * Math.min(150 * U / 64, 3.2 * U) + 12 * U;
  Object.assign(pb.style, { width: ps + 'px', height: ps + 'px', top: pingTop + 'px', bottom: 'auto',
    left: (lh ? R.W - 10 * U - ui.safeRight - ps : 10 * U + ui.safeLeft) + 'px', right: 'auto' });
  // team order buttons in a row beside PING (mirrored for left-handed)
  { const ob = $('b-orders'), ox = (lh ? R.W - 10 * U - ui.safeRight - ps : 10 * U + ui.safeLeft) + (lh ? -8 * U : ps + 8 * U);
    Object.assign(ob.style, { top: (pingTop + ps / 2) + 'px', left: lh ? 'auto' : ox + 'px', right: lh ? (R.W - ox) + 'px' : 'auto', transform: 'translateY(-50%)', flexDirection: lh ? 'row-reverse' : 'row' }); }
  ui.radio = { x: lh ? R.W - 10 * U - ui.safeRight : 10 * U + ui.safeLeft, y: pingTop + ps + 22 * U, right: lh };
  // pause sits in the top bar, between the minimap and the scoreboard
  $('b-pause').style.left = (R.W / 2 - 150 * U - 52) + 'px';
  // left-handed: the knife moves to the right edge under PING, clear of the minimap
  if (lh) Object.assign($('b-knife').style, { left: (R.W - 10 * U - ui.safeRight - size) + 'px', top: (pingTop + ps + 12 * U) + 'px' });
  // your own layout from the HUD editor: offsets as fractions of the screen, and a size per button
  for (const id of HUD_IDS) {
    const o = S.hud && S.hud[id]; if (!o) continue;
    if (id === 'fire') { ui.fireHome.x += o.x * R.W; ui.fireHome.y += o.y * R.H; ui.fireHome.r *= o.s; continue; }
    const st = $(id).style, w = parseFloat(st.width), l = parseFloat(st.left), t = parseFloat(st.top), nw = w * o.s;
    Object.assign(st, { width: nw + 'px', height: nw + 'px', left: (l + w / 2 + o.x * R.W - nw / 2) + 'px', top: (t + w / 2 + o.y * R.H - nw / 2) + 'px', fontSize: `calc(clamp(9px, 2.5vh, 13px) * ${o.s})` });
  }
  if (hudEdit) syncHudEdit();
}
const HUD_IDS = ['b-frag', 'b-molly', 'b-smoke', 'b-flash', 'b-reload', 'b-swap', 'b-knife', 'b-ping', 'fire'];
let hudEdit = null;

function resize() {
  R.resize(); input.radius = ({ s: 42, m: 52, l: 64 }[S.stick] || 52) * R.u; ui.stickR = input.radius;
  const cs = getComputedStyle($('probe'));
  ui.safeTop = parseFloat(cs.paddingTop) || 0; ui.safeRight = parseFloat(cs.paddingRight) || 0;
  ui.safeBottom = parseFloat(cs.paddingBottom) || 0; ui.safeLeft = parseFloat(cs.paddingLeft) || 0;
  layoutButtons();
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 200));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { R.buildMap(); });
window.__R = R;
try { R.botDebug = new URLSearchParams(location.search).has('botdebug'); } catch { R.botDebug = false; } // developer bot overlay, off by default
window.addEventListener('keydown', e => { if (e.key === 'F9') { R.botDebug = !R.botDebug; e.preventDefault(); } });

// distance-based loudness relative to whoever we are watching
const SURFACE_OF = { dustbowl: 'sand', frostbite: 'snow', ruins: 'grass' };
function vol(x, y) { const v = viewer || R.cam; return Math.max(0, 1 - Math.hypot(x - v.x, y - v.y) / 1500); }
const buzz = ms => { if (!S.vibrate) return; try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* unsupported */ } };
let killcam = null;
let scopeT = 0, scopeAim = 0; const SCOPE_ZOOM = .74; // Longshot hold-to-scope: how far the camera eases out
// dead: watch a living teammate, with their fog of war (no free camera, no auto director); cycle with ◀ ▶ / arrow keys
let watchId = null;
function watchMate(step) {
  const p = game && game.player; if (!p) return null;
  const mates = game.ents.filter(e => e.alive && e.team === p.team && e !== p);
  if (!mates.length) { watchId = null; return null; }
  let i = mates.findIndex(e => e.id === watchId);
  if (i < 0) i = 0; else i = (i + step + mates.length) % mates.length;
  watchId = mates[i].id;
  return mates[i];
}
function syncDeadcam() {
  const p = game && game.player, on = !!(p && !p.alive && !killcam && !game.over && !paused && viewer && viewer !== p);
  $('deadcam').classList.toggle('hidden', !on); ui.deadcam = on;
  if (on && $('dc-who').textContent !== viewer.name) $('dc-who').textContent = viewer.name;
}
function cycleWatch(step) { if (!game || !game.player || game.player.alive) return; killcam = null; viewer = watchMate(step); R.vis.clear(); sfx.click(); syncDeadcam(); }

function onEvent(type, d) {
  const g = game, p = g.player;
  if (tut && TUTORIAL[tut.i] && TUTORIAL[tut.i].on) TUTORIAL[tut.i].on(type, d, g, tut.data);
  switch (type) {
    case 'round': {
      if (!g.tutorial && d.n > 1 && !g.cfg.respawn) setTimeout(() => announce('Round ' + d.n), 400);
      R.decals.length = 0; R.bodies.length = 0; openBuy(false); if (!g.tutorial && g.cfg.vote) openVote(d.n); sideSwapped = false; break;
    }
    case 'vote': if (d.e === p) sfx.click(); refreshVote(); break;
    case 'plan': {
      closeVote(); if (g.cfg.buy) { sfx.buy(); openBuy(true); } break;
    }
    case 'swap_sides': sideSwapped = true; break;
    case 'overtime': if (d.n === 1) { announce('Overtime!', { urgent: true }); } break;
    case 'go': {
      openBuy(false); sfx.go(); announce(g.cfg.respawn ? 'Fight!' : g.mode === 'retake' ? 'Retake!' : 'Go go go!', { urgent: true });
      const atk = g.role(p) === 'atk';
      if (g.mode !== 'classic' && g.mode !== 'wingman') {
        const sub = g.mode === 'retake' ? (atk ? `Charge is down at ${g.bomb.site} · hold it for ${RULES.chargeTime}s` : `Charge is down at ${g.bomb.site} · retake and defuse`) : g.mode === 'duel' ? `${g.duelGun ? WEAPONS[g.duelGun].name : ''} each · find them first` : MODES[g.mode].desc;
        R.showBanner(g.mode === 'retake' ? 'RETAKE!' : MODES[g.mode].name.toUpperCase(), sub, '#39b98a', 1.8); break;
      }
      R.showBanner('GO GO GO!', atk && d.carrier === p ? 'You carry the charge · ' + playerHint(g, p) : playerHint(g, p), '#39b98a', 1.8); break;
    }
    case 'shot': {
      const e = d.e, v = d.silent ? Math.max(0, 1 - Math.hypot(e.x - (viewer || R.cam).x, e.y - (viewer || R.cam).y) / 450) : vol(e.x, e.y);
      sfx.shot(d.wid, v * (e === p ? 1 : .7));
      R.shot(e);
      const mz = R.muzzleAt(e) || d;
      R.add({ kind: 'muzzle', x: mz.x, y: mz.y, off: mz.off, a: mz.a != null ? mz.a : e.ang, size: d.silent ? 9 : d.wid === 'longshot' || d.wid === 'thumper' || d.wid === 'hammer' ? 34 : 22, life: .07 });
      if (e === p) R.shake = Math.max(R.shake, d.wid === 'longshot' ? 9 : d.wid === 'thumper' ? 7 : 2.5);
      break;
    }
    case 'impact': if (d.wood || !R.impactFx(d.x, d.y)) R.burst(d.x, d.y, 4, d.wood ? '#c98a4b' : '#fff6a8', 180, 4, .25); if (d.wood && vol(d.x, d.y) > .4 && Math.random() < .3) sfx.wood(vol(d.x, d.y) * .6); break;
    case 'break': R.burst(d.x, d.y, 16, '#c98a4b', 380, 9, .6); R.burst(d.x, d.y, 8, '#7a4a24', 240, 6, .5); sfx.splinter(Math.max(.25, vol(d.x, d.y))); R.shake = Math.max(R.shake, 5 * vol(d.x, d.y)); break;
    case 'door': if (vol(d.x, d.y) > .15) sfx.door(vol(d.x, d.y), d.open); break;
    case 'hit': {
      const e = d.e;
      R.burst(e.x, e.y, 5, TEAM[e.team].light, 200, 5, .3);
      if (e === viewer && d.from != null) R.arcs.push({ ang: d.from, t: 1.1 });
      if (e === p) { R.hurtT = 1; R.shake = Math.max(R.shake, 7); sfx.hurt(); buzz(30); }
      else if ((R.vis.get(e.id) || 0) > .3) R.text(e.x + rand(-12, 12), e.y - 34, (d.crit ? 'CRIT ' : '') + d.dmg, d.crit ? '#ffd23f' : d.by === p ? '#fff36b' : '#fff', d.crit ? 30 : d.dmg > 60 ? 34 : 22);
      if (d.by === p && e !== p) {
        // hit marker on the target if you can see it, otherwise just ahead of you in the shot's direction
        const seen = (R.vis.get(e.id) || 0) > .3, ang = p.ang;
        R.marks.push({ x: seen ? e.x : p.x + Math.cos(ang) * 90, y: seen ? e.y : p.y + Math.sin(ang) * 90, t: .28, max: .28, crit: d.crit, kill: e.hp <= 0 });
        d.crit ? sfx.crit() : sfx.hit();
      }
      break;
    }
    case 'kill': {
      const e = d.e, tc = TEAM[e.team];
      if (d.by === p && e !== p && !g.cfg.respawn) { const n = p.rk; if (n >= 2) announce(['', '', 'Double kill', 'Triple kill', 'Ace!'][Math.min(4, n)] || 'Ace!', { urgent: n >= 4 }); }
      if (!g.cfg.respawn) { const mine = g.alive(p.team); if (e.team === p.team && mine.length === 1 && mine[0] === p && g.alive(1 - p.team).length) announce('Last one standing', { urgent: true }); }
      R.burst(e.x, e.y, 16, tc.main, 320, 9, .55); R.burst(e.x, e.y, 8, '#fff', 260, 6, .4);
      R.ring(e.x, e.y, 70, tc.light, .35, 12);
      if (d.by && d.by.fx && d.by.fx !== 'pop' && d.by !== e) R.killFx(d.by.fx, e.x, e.y);
      R.decals.push({ x: e.x, y: e.y, r: 26, a: Math.random() * 3, color: tc.dark });
      R.body(e);
      sfx.kill(Math.max(.3, vol(e.x, e.y)));
      if (d.by === p && e !== p) { R.text(e.x, e.y - 60, '+$' + RULES.killReward, '#8dffb0', 26); buzz(40); }
      if (e === p) { buzz(200); if (d.by && d.by !== p) killcam = { by: d.by, wid: d.wid, hp: Math.max(0, Math.ceil(d.by.hp)), t: 2.4, max: 2.4 }; }
      break;
    }
    case 'stab': {
      const e = d.e, v = Math.max(.15, vol(e.x, e.y));
      R.add({ kind: 'slash', x: e.x, y: e.y, a: e.ang, size: 46, color: '#fff', life: .18 });
      d.hit ? sfx.stab(v) : sfx.slash(v);
      if (d.hit && d.back && (e === p || d.hit === p)) R.text(d.hit.x, d.hit.y - 50, 'BACKSTAB!', '#ff4d6a', 28);
      break;
    }
    case 'ping': if (d.team === p.team) sfx.ping(d.type); break;
    case 'radio': if (d.team === p.team || d.all) sfx.radio(); break;
    case 'levelup': if (d.e === p) { sfx.buy(); if (d.id === 'knife') R.showBanner('KNIFE LEVEL', 'One knife kill wins it', '#ff4d6a', 1.8); else R.text(p.x, p.y - 64, `LEVEL ${d.lvl + 1} · ${WEAPONS[d.id].name.toUpperCase()}`, '#fff36b', 22); } break;
    case 'respawn': if (d.e === p) { sfx.go(); killcam = null; } break;
    case 'gift': if (d.to === p) { sfx.buy(); R.text(p.x, p.y - 60, `${WEAPONS[d.id].name.toUpperCase()} FROM ${d.from.name.toUpperCase()}`, '#8dffb0', 20); } if (buyOpen) refreshBuy(); break;
    case 'dropgun': if (d.e === p) sfx.throw(); break;
    case 'reload': if (d.e === p) sfx.reload(); break;
    case 'dry': if (d.e === p) sfx.deny(); break;
    case 'pickup_gun': if (d.e === p) { sfx.reload(); R.text(p.x, p.y - 60, WEAPONS[d.id].name.toUpperCase(), '#fff36b', 22); } break;
    case 'buy': sfx.buy(); break;
    case 'throw': R.thrown(d.e); if (vol(d.e.x, d.e.y) > .3) sfx.throw(); break;
    case 'bounce': sfx.bounce(vol(d.x, d.y)); break;
    case 'step': {
      // footsteps carry through walls but fade quickly; enemies are loudest so you can hear them coming
      const e = d.e, v = viewer || R.cam, dx = e.x - v.x, dist = Math.hypot(dx, e.y - v.y);
      if (dist > 1100) break;
      let loud = Math.pow(1 - dist / 1100, 1.4);
      if (e === viewer) loud *= .4; else if (viewer && e.team === viewer.team) loud *= .6;
      sfx.step(loud, (R.iso ? (dx - (e.y - v.y)) * .75 : dx) / 700, g.map.theme.surface || SURFACE_OF[g.map.id] || 'sand', d.foot);
      break;
    }
    case 'flash': {
      if (!R.flashFx(d.x, d.y)) { R.ring(d.x, d.y, 260, '#fff', .45, 26); R.burst(d.x, d.y, 18, '#fff', 520, 8, .45); }
      R.add({ x: d.x, y: d.y, size: 60, grow: 3, color: 'rgba(255,255,255,.8)', life: .25 });
      const got = viewer && d.hit.includes(viewer);
      sfx.flash(Math.max(.25, vol(d.x, d.y)), got); if (got && viewer === p) buzz(80);
      break;
    }
    case 'smoke': sfx.smoke(Math.max(.2, vol(d.x, d.y))); R.burst(d.x, d.y, 12, '#dcd8ec', 260, 14, .6); break;
    case 'extinguish': sfx.hiss(Math.max(.3, vol(d.x, d.y))); R.burst(d.x, d.y, 10, '#ffffff', 200, 10, .5); break;
    case 'ignite': {
      if (d.fizzled) { sfx.hiss(Math.max(.2, vol(d.x, d.y))); break; }
      const v = vol(d.x, d.y);
      R.ring(d.x, d.y, RULES.fireRadius, '#ffb020', .4, 16); R.burst(d.x, d.y, 16, '#ff9d2e', 300, 8, .5); R.burst(d.x, d.y, 6, '#bfe8ff', 200, 4, .3);
      sfx.ignite(Math.max(.2, v)); R.shake = Math.max(R.shake, 4 * v);
      break;
    }
    case 'boom': {
      R.ring(d.x, d.y, d.r, '#ffb020', .5, 30); R.ring(d.x, d.y, d.r * .6, '#fff6a8', .35, 20);
      R.burst(d.x, d.y, d.big ? 60 : 26, '#ff9d2e', d.big ? 900 : 520, 14, .7); R.burst(d.x, d.y, 14, '#39344f', 300, 18, .9);
      R.decals.push({ x: d.x, y: d.y, r: d.big ? 110 : 60, a: 0, color: '#3b2f5c', scorch: true });
      R.explosion(d.x, d.y, d.big ? d.r * 1.6 : d.r * 2.2);
      const v = vol(d.x, d.y); R.shake = Math.max(R.shake, (d.big ? 30 : 16) * v); sfx.boom(Math.max(.2, v), d.big);
      break;
    }
    case 'planted': announce('Charge planted', { urgent: true }); R.showBanner('CHARGE PLANTED', `Site ${d.site} · ${RULES.chargeTime}s on the clock`, '#ff4d6a', 2.2); sfx.planted(); break;
    case 'beep': sfx.beep(Math.max(.15, vol(d.x, d.y))); break;
    case 'defused': sfx.defused(); break;
    case 'actstart': if (d.acting === 'defuse') sfx.defuseStart(Math.max(0, 1 - Math.hypot(d.e.x - (viewer || R.cam).x, d.e.y - (viewer || R.cam).y) / 900)); break;
    case 'ninja': {
      const mine = d.e.team === p.team;
      R.showBanner(mine ? 'NINJA DEFUSE!' : 'NINJA\'D!', mine ? `${d.e === p ? 'You' : d.e.name} defused with ${d.left} raider${d.left > 1 ? 's' : ''} alive · +$${RULES.ninjaBonus}` : 'They defused right under your nose', mine ? '#39b98a' : '#ff4d6a', 2.6);
      break;
    }
    case 'pickup': if (d.e === p) R.showBanner('YOU GOT THE CHARGE', 'Plant it at A or B', '#ffb020', 1.6); break;
    case 'roundend': {
      const won = d.winner === p.team;
      const why = { wipe: 'Enemy team eliminated', time: 'Time ran out', defused: 'Charge defused', exploded: 'Charge detonated' }[d.reason];
      const bonus = d.plantBonus && g.role(p) === 'atk' ? `  ·  +$${RULES.plantTeamBonus} plant bonus` : '';
      R.showBanner(won ? 'ROUND WON!' : 'ROUND LOST', (won ? why : d.reason === 'wipe' ? 'Your team was eliminated' : why) + `  ·  ${g.score[0]} – ${g.score[1]}` + bonus, won ? TEAM[0].main : TEAM[1].main, 3.6);
      R.mvp = g.mvp ? { name: g.mvp.e.isPlayer ? 'You' : g.mvp.e.name, team: g.mvp.e.team, line: g.mvp.line } : null; if (R.banner) R.banner.mvp = true;
      { const mp = Math.max(...g.score) === g.cfg.winScore - 1 && g.score[0] !== g.score[1] ? 'Match point. ' : '';
        announce(d.reason === 'defused' ? 'Charge defused. ' + (won ? 'Round won' : 'Round lost') : d.reason === 'exploded' ? (won ? 'Target destroyed' : 'Charge detonated') : (won ? 'Round won' : 'Round lost'), { urgent: true });
        if (mp && !(g.score[0] >= g.cfg.winScore || g.score[1] >= g.cfg.winScore)) setTimeout(() => announce('Match point'), 1600); }
      won ? sfx.win() : sfx.lose();
      break;
    }
    case 'matchend': R.banner = null; R.mvp = null; showEnd(); break;
  }
}

// ---------- buy screen ----------
const STAT = w => [Math.min(1, w.dmg * w.pellets / 105), Math.min(1, .09 / w.rate), Math.min(1, w.range / 1400), Math.min(1, w.mag / 30)];
function buildCards() {
  const box = $('cards'); box.innerHTML = '';
  const mk = (id, cls, html) => {
    const b = document.createElement('button'); b.className = 'card stroke ' + cls; b.dataset.id = id; b.innerHTML = html;
    b.addEventListener('click', () => { if (!game.act(game.player, 'buy', id)) sfx.deny(); refreshBuy(); });
    box.appendChild(b);
  };
  for (const [id, w] of Object.entries(WEAPONS)) {
    if (id === 'pip') continue;
    mk(id, '', `<canvas class="gi" width="80" height="28" data-g="gun_${id}"></canvas>${w.name}<i>${w.kind}</i><div class="stats">${STAT(w).map(v => `<u><s style="width:${Math.round(v * 100)}%"></s></u>`).join('')}</div><em>$${w.price}</em>`);
  }
  for (const [id, it] of Object.entries(ITEMS)) mk(id, 'item', `${{ frag: 1, flash: 1, molly: 1, smoke: 1 }[id] ? `<canvas class="gi" width="80" height="28" data-g="nade_${id}"></canvas>` : ''}${it.name}<i>${it.desc}</i><em>$${it.price}</em>`);
}
$('buy-mates').addEventListener('click', e => {
  const b = e.target.closest('.bm'); if (!b || !game) return;
  const p = game.player, o = game.ents[+b.dataset.id];
  if (!o || o.slots[0]) return;
  const id = ['lancer', 'triad', 'buzzer', 'thumper'].find(id => p.money >= WEAPONS[id].price);
  if (id && game.act(p, 'gift', game.ents.indexOf(o), id)) { sfx.buy(); refreshBuy(); } else sfx.deny();
});
function refreshBuy() {
  if (!game) return; const p = game.player;
  $('buy-cash').textContent = '$' + p.money;
  const last = p.buyLog && p.buyLog[p.buyLog.length - 1];
  $('buy-undo').disabled = !game.canUndo(p);
  $('buy-undo').innerHTML = last ? '↶ UNDO ' + (WEAPONS[last.id] || ITEMS[last.id]).name.toUpperCase() : '↶ UNDO';
  // teammates: tap one with no gun to buy them one
  const mates = game.ents.filter(o => o.team === p.team && o !== p && o.alive);
  const giftFor = () => ['lancer', 'triad', 'buzzer', 'thumper'].find(id => p.money >= WEAPONS[id].price);
  $('buy-mates').innerHTML = '<span class="bm-l stroke">TEAM</span>' + mates.map(o => {
    const gun = o.slots[0] ? WEAPONS[o.slots[0].id].name : null, gid = !gun && giftFor();
    return `<button class="bm${gun ? "" : " need"}${gid && o.needsGun ? " can" : ""}" data-id="${o.id}"><b>${esc(o.name)}</b><small>$${o.money} · ${gun || (gid ? 'BUY ' + WEAPONS[gid].name.toUpperCase() + ' $' + WEAPONS[gid].price : 'NO GUN')}</small></button>`;
  }).join('');
  if (last && last.gift) $('buy-undo').innerHTML = `↶ UNDO ${WEAPONS[last.id].name.toUpperCase()} FOR ${esc(last.gift.mate.name.toUpperCase())}`;
  for (const cv of $('cards').querySelectorAll('canvas.gi')) R.icon(cv, cv.dataset.g);
  for (const b of $('cards').children) {
    const id = b.dataset.id, it = WEAPONS[id] || ITEMS[id];
    const own = WEAPONS[id] ? (WEAPONS[id].sidearm ? p.slots[1].id === id : p.slots[0] && p.slots[0].id === id) : id === 'vest' ? p.armor >= 50 : id === 'kit' ? p.kit
      : p[id] >= it.max;
    b.classList.toggle('own', !!own);
    b.classList.toggle('poor', !own && (p.money < it.price || (id === 'kit' && game.role(p) !== 'def')));
    const em = b.querySelector('em');
    em.textContent = own ? 'OWNED' : (id === 'kit' && game.role(p) !== 'def') ? 'GUARDS ONLY' : (ITEMS[id] && it.max > 1 ? `$${it.price} · ${p[id]}/${it.max}` : '$' + it.price);
  }
}
// ---------- team vote ----------
let voteOpen = false;
function voteOptions() { return TACTICS[game.role(game.player)]; }
function buildVoteCards() {
  const g = game, p = g.player, rec = recommendEco(g, p.team), role = g.role(p);
  const mk = (box, kind, opt, cls) => {
    const b = document.createElement('button'); b.className = 'card stroke ' + cls; b.dataset.kind = kind; b.dataset.id = opt.id;
    b.innerHTML = `${opt.name}<i>${opt.desc}</i><span class="pips"></span>` + (kind === 'eco' && opt.id === rec ? '<span class="tag">SUGGESTED</span>' : '');
    b.addEventListener('click', () => { unlock(); game.act(game.player, 'vote', kind, opt.id); });
    box.appendChild(b);
  };
  const eco = $('vote-eco'), tac = $('vote-tac'); eco.innerHTML = ''; tac.innerHTML = '';
  for (const o of ECO) mk(eco, 'eco', o, 'item');
  const opts = voteOptions();
  for (const o of opts) mk(tac, 'tac', o, role === 'atk' ? 'tac' : 'def');
  tac.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
  const tl = $('vote-tlabel'); const old = tl.querySelector('.midtog'); if (old) old.remove();
  const t = document.createElement('button'); t.className = 'midtog stroke'; t.id = 'vote-mid'; t.type = 'button';
  t.innerHTML = `<span class="mico"><b></b></span><span class="mtxt">${MID_TOGGLE.name}<i>${MID_TOGGLE.desc.toLowerCase()}</i><u class="mna"></u></span><span class="mpips"></span><span class="msw">OFF</span>`;
  t.addEventListener('click', () => {
    unlock(); const mv = game.votes[game.player.team].get(game.player.id) || {};
    if (mv.tac && !midApplies(game.role(game.player), mv.tac)) return;
    game.act(game.player, 'vote', 'mid', mv.mid === 'on' ? 'off' : 'on');
  });
  tl.appendChild(t);
}
function refreshVote() {
  if (!voteOpen || !game) return;
  const g = game, p = g.player, mine = g.votes[p.team].get(p.id) || {};
  const counts = { eco: g.voteCounts(p.team, 'eco'), tac: g.voteCounts(p.team, 'tac') };
  for (const b of document.querySelectorAll('#vote .card')) {
    const k = b.dataset.kind, id = b.dataset.id;
    b.classList.toggle('own', mine[k] === id);
    b.querySelector('.pips').textContent = '●'.repeat(counts[k][id] || 0);
  }
  const mt = $('vote-mid');
  if (mt) {
    const on = mine.mid === 'on', ok = !mine.tac || midApplies(g.role(p), mine.tac);
    mt.classList.toggle('own', on); mt.classList.toggle('na', !ok);
    mt.setAttribute('aria-pressed', on); mt.setAttribute('aria-disabled', !ok);
    mt.querySelector('.msw').textContent = on ? 'ON' : 'OFF';
    mt.querySelector('.mpips').textContent = '●'.repeat(g.voteCounts(p.team, 'mid').on || 0);
    mt.querySelector('.mna').textContent = ok ? '' : 'n/a with this plan';
  }
}
function openVote(n) {
  const g = game, p = g.player, atk = g.role(p) === 'atk';
  voteOpen = true; buildVoteCards();
  const swapped = g.ot ? ` · OVERTIME ${g.ot} · WIN BY 2 · SIDES SWAP EVERY ROUND` : g.round === g.cfg.swapAfter + 1 ? ' · SIDES SWITCHED' : '';
  $('vote-title').innerHTML = `ROUND ${n} · ${atk ? 'RAIDERS' : 'GUARDS'}<small>${g.map.name.toUpperCase()}${swapped} · vote for your team's plan</small>`;
  $('vote-tname').textContent = atk ? 'ATTACK PLAN' : 'DEFENCE SETUP';
  $('vote-cash').textContent = `team avg $${teamCash(g, p.team)}`;
  $('vote').classList.remove('hidden');
  refreshVote(); tickVote();
}
function closeVote() { voteOpen = false; $('vote').classList.add('hidden'); }
function tickVote() {
  if (!voteOpen || !game) return;
  $('vote-time').textContent = Math.max(0, Math.ceil(game.timer));
  $('vote-bar').style.width = Math.max(0, game.timer / RULES.voteTime * 100) + '%';
}

function openBuy(on) {
  buyOpen = on && game && game.phase === 'buy' && game.cfg.buy;
  $('buy').classList.toggle('hidden', !buyOpen);
  if (buyOpen) { refreshBuy(); $('buy-plan').textContent = 'Team plan: ' + planLabel(game, game.player.team) + '  ·  ' + playerHint(game, game.player); }
}

// ---------- menus ----------
// ---------- training ----------
let tut = null;
function setHint(id) {
  for (const b of document.querySelectorAll('.hint')) b.classList.remove('hint');
  ui.hint = id === 'move' || id === 'fire' ? id : null;
  if (id && $(id)) $(id).classList.add('hint');
}
function showStep() {
  const st = TUTORIAL[tut.i];
  $('tut-step').textContent = `${tut.i + 1}/${TUTORIAL.length} · ${st.title}`;
  $('tut-text').textContent = st.text; $('tut-keys').textContent = st.keys || '';
  $('tut-dots').innerHTML = TUTORIAL.map((_, i) => i < tut.i ? '<b>●</b>' : i === tut.i ? '<b>◉</b>' : '○').join('');
  setHint(st.hint);
}
function nextStep() {
  tut.i++; tut.data = {};
  if (tut.i >= TUTORIAL.length) return finishTraining();
  const st = TUTORIAL[tut.i]; if (st.setup) st.setup(game, tut.data);
  showStep();
}
function startTraining() {
  startMatch(true, { tutorial: true, map: MAPS[0] });
  tut = { i: -1, data: {}, wait: 0 };
  $('tut').classList.remove('hidden'); $('tut-skip').classList.remove('hidden');
  R.showBanner('TRAINING', 'Follow the steps at the top. You can\'t die here.', '#39b98a', 2.4);
  nextStep();
}
function finishTraining() {
  S.tutorialDone = true; saveSettings(); showTrainingButton(); checkAwards();
  setHint(null); $('tut').classList.add('hidden');
  R.showBanner('TRAINING COMPLETE!', 'You\'re ready for a real match', '#39b98a', 2.8); sfx.win();
  tut.finished = true;
  setTimeout(() => { if (tut && tut.finished) goMenu(); }, 3000);
}
function goMenu() {
  summaryMode = 'end'; recorder = null;
  if (game && !game.over && !tut) { recordQuit(); if (game.ranked) finishRanked({ won: false, perf: -4 }); if (game.cup) reportMine(false, [game.score[0], Math.max(5, game.score[1])]); } // left a match part-way (a ranked quit is a loss)
  tut = null; setHint(null); killcam = null; watchId = null; scopeT = 0; ui.camZoom = null; input.scoping = false; input.nade = null; input.showCancel(); $('deadcam').classList.add('hidden');
  $('tut').classList.add('hidden'); $('tut-skip').classList.add('hidden');
  openBuy(false); closeVote();
  $('btns').classList.add('hidden'); $('end').classList.add('hidden'); $('menu').classList.remove('hidden'); refreshHome();
  if (game) { /* leave the map loaded; a new match reloads its own */ }
  game = null;
}
function showTrainingButton() { const b = $('play-tut'); b.classList.toggle('new', !S.tutorialDone); b.textContent = 'TRAINING'; }
$('play-tut').addEventListener('click', startTraining);
$('tut-skip').addEventListener('click', () => { sfx.click(); goMenu(); });

function startMatch(attack, opts = {}) {
  unlock(); sfx.click();
  game = new Game(onEvent); window.__game = game;
  R.whiteT = 0; R.banner = null;
  $('menu').classList.add('hidden'); $('end').classList.add('hidden'); $('btns').classList.remove('hidden');
  const lu = opts.ranked || opts.cup;
  const prof = b => ({ name: b.name, mmr: b.mmr, look: b.look, style: b.style, skill: skillFor(b.mmr) });
  // the ROUND TIME setting (quick play only: ranked and the cup keep the standard rules); bomb modes scale their
  // normal round length by it (Classic 2:00 -> 1:45 / 1:30 / 1:15)
  function roundCfg(o, ladder) {
    const m = MODES[o.mode || 'classic'], scale = (S.roundTime || 120) / 120;
    if (ladder || o.tutorial || !m || m.bomb !== true || scale === 1) return o.cfg;
    return { roundTime: Math.round(m.roundTime * scale), ...(o.cfg || {}) };
  }
  game.start(attack, opts.map || null, { look: lookOf(), difficulty: opts.ranked ? 'ranked' : opts.cup ? 'cup' : S.difficulty || 'normal', tutorial: !!opts.tutorial, name: (S.name || '').trim(),
    mode: opts.mode || 'classic', cfg: roundCfg(opts, lu), ranked: !!opts.ranked, cup: opts.cup || null, banter: S.banter !== false && !opts.tutorial,
    teamNames: opts.cup ? [`Team ${myName()}`.toUpperCase(), opts.cup.oppName.toUpperCase()] : opts.ranked ? ['YOUR TEAM', 'ENEMY'] : null,
    bots: lu ? [...lu.team, ...lu.enemy].map(prof) : opts.bots ? opts.bots.map(prof) : null }); killcam = null;
  recorder = opts.tutorial ? null : new Recorder(game); // record the match for replays and highlights
  window.__rec = recorder;
  R.loadMap();
}
function showEnd() {
  const g = game, won = g.winner === 0;
  $('end-title').textContent = won ? 'VICTORY!' : 'DEFEAT'; $('end-title').style.color = won ? 'var(--gold)' : 'var(--red)';
  $('end-score').innerHTML = `<span style="color:var(--blue)">${g.score[0]}</span> – <span style="color:var(--red)">${g.score[1]}</span>`;
  $('btns').classList.add('hidden'); openBuy(false); closeVote();
  won ? sfx.win() : sfx.lose(); announce(won ? 'Victory!' : 'Defeat', { urgent: true });
  // the recording: full replay + highlight clips, then the match summary for history
  const id = Date.now().toString(36);
  const res = recorder ? recorder.finish() : { replay: null, clips: [], rounds: [], duration: 0 };
  recorder = null;
  const sum = buildSummary(g, res, id);
  sum.clips = res.clips.map((c, i) => ({ id: `${id}_${i}`, title: c.title, round: c.round }));
  sum.hasReplay = !!(res.replay && res.replay.frames.length);
  if (sum.hasReplay) replayStore.saveReplay(id, res.replay);
  res.clips.forEach((c, i) => replayStore.saveClip(`${id}_${i}`, c));
  // career profile: XP for this match, level-ups
  const r = recordMatch(g, sum), lv = levelInfo(P.xp), me = g.player;
  // replays are big: keep only the last 3; matches that fall off history lose their clips too
  P.history.forEach((h, i) => { if (i >= 3 && h.summary && h.summary.hasReplay) { h.summary.hasReplay = false; replayStore.dropReplay(h.id); } });
  for (const h of r.dropped) if (h.summary) { replayStore.dropReplay(h.id); for (const c of h.summary.clips) replayStore.dropClip(c.id); }
  saveProfile();
  const coins = 50 + (won ? 100 : 0) + me.kills * 5 + me.mvps * 15 + (r.after - r.before) * 200;
  addCoins(coins);
  let extra = `+${r.xp} XP · <span style="color:var(--gold)">+${coins} coins</span>` + (r.after > r.before ? ` · <b>LEVEL UP! ${r.before} → ${r.after}</b>` : ` · level ${lv.level}`);
  if (g.ranked) {
    const perf = Math.max(-5, Math.min(5, Math.round((me.kills - me.deaths) * .4 + me.mvps * .5)));
    const rr = finishRanked({ won, perf });
    if (rr) {
      const moved = rr.tAfter.label !== rr.tBefore.label, up = rr.after > rr.before;
      if (rr.placing && !rr.placedNow) extra += `<br><span style="color:#d9d0ff">PLACEMENT ${rr.placed}/${PLACEMENTS} · ${won ? 'won' : 'lost'} · rating hidden until you're placed</span>`;
      else extra += `<br><span style="color:${rr.tAfter.color}">RANKED ${rr.delta > 0 ? '+' : ''}${rr.delta} → ${rr.after} · ${rr.tAfter.label}</span>` + (moved ? ` · <b>${up ? 'PROMOTED!' : 'DEMOTED'}</b>` : '');
      if (rr.placedNow) promoLater = { title: 'PLACED!', old: null, now: rr.tAfter, sub: `Season ${RK.season} · you start at ${rr.tAfter.label} (${rr.after})` };
      else if (!rr.placing && moved && up) promoLater = { title: rr.tAfter.idx > rr.tBefore.idx ? 'PROMOTED!' : 'RANKED UP!', old: rr.tBefore, now: rr.tAfter, sub: `${rr.tBefore.label} → ${rr.tAfter.label}` };
    }
  }
  if (g.cup) {
    const cr = reportMine(won, [g.score[0], g.score[1]]);
    if (cr) extra += `<br><span style="color:var(--gold)">CUP ${cr.stage}: ${won ? 'WON — through!' : 'knocked out'}${cr.mineChamp ? ' · <b>CHAMPIONS! +2000 coins</b>' : cr.champion ? ' · winner: ' + esc(cr.champion.name) : ''}</span>`;
    if (cr && cr.mineChamp) addCoins(2000);
  }
  if (g.armsWinner) extra = `<span style="color:var(--gold)">${esc(g.armsWinner.isPlayer ? 'You' : g.armsWinner.name)} won with the knife</span><br>` + extra;
  lastRanked = g.ranked ? 'ranked' : g.cup ? 'cup' : false;
  // missions, mastery and the reward track
  const pr = recordProgress({ e: me, won, mode: g.mode, ranked: g.ranked, xp: r.xp });
  if (pr.missions.length) extra += `<br><span style="color:var(--mint)">MISSION${pr.missions.length > 1 ? 'S' : ''} DONE: ${pr.missions.map(q => esc(q.text)).join(' · ')} (claim in MISSIONS)</span>`;
  for (const mu of pr.mastery) {
    const nm = WEAPONS[mu.w].name; addCoins(100 * mu.lvl);
    const skin = mu.lvl >= 5 ? `gun_${mu.w}_master` : mu.lvl >= 3 ? `gun_${mu.w}_veteran` : null; if (skin) grant(skin);
    extra += `<br><span style="color:var(--gold)">${nm.toUpperCase()} MASTERY ${MASTERY_NAMES[mu.lvl]} · +${100 * mu.lvl} coins${skin ? ` · ${mu.lvl >= 5 ? 'Master' : 'Veteran'} ${nm} skin unlocked` : ''}</span>`;
  }
  if (pr.tiersAfter > pr.tiersBefore) extra += `<br><span style="color:#ff9ab1">REWARD TRACK: tier ${pr.tiersAfter} reached · claim your rewards</span>`;
  const got = checkAwards({ sum, g });
  if (got.length) extra += `<br><span style="color:var(--gold)">AWARD${got.length > 1 ? 'S' : ''}: ${got.map(a => `${badgeHTML(a, 'sm')} ${a.name}`).join(' · ')}</span>`;
  showSummary(sum, { mode: 'end', extraLine: extra,
    onReplay: s => openReplay('full', s.id, `${s.map.name} · full match`), onClip: (c, s) => openReplay('clip', c.id, `${c.title} · ${s.map.name}`) });
  refreshHome();
  if (promoLater) { const pl = promoLater; promoLater = null; setTimeout(() => showPromo(pl), 900); }
}
let promoLater = null;
$('again').addEventListener('click', () => {
  if (summaryMode === 'history') { $('end').classList.add('hidden'); openHistory(); } else goMenu();
});
$('end-again').addEventListener('click', () => { $('end').classList.add('hidden'); if (lastRanked === 'ranked' && summaryMode === 'end') { goMenu(); $('open-ranked').click(); $('rk-find').click(); } else if (lastRanked === 'cup' && summaryMode === 'end') { goMenu(); openCup(); } else $('play-start').click(); });
let lastRanked = false;

// ---------- match history ----------
let summaryMode = 'end';
function openHistory() {
  $('history').classList.remove('hidden');
  showHistory(P.history, { onOpen: h => {
    summaryMode = 'history'; $('history').classList.add('hidden');
    showSummary(h.summary, { mode: 'history', onReplay: s => openReplay('full', s.id, `${s.map.name} · full match`), onClip: (c, s) => openReplay('clip', c.id, `${c.title} · ${s.map.name}`) });
  } });
}
$('open-hist').addEventListener('click', () => { unlock(); sfx.click(); openHistory(); });
$('hist-back').addEventListener('click', () => { sfx.click(); $('history').classList.add('hidden'); });

// ---------- replay viewer ----------
let replayer = null, rvReturn = null;
async function openReplay(kind, id, title) {
  sfx.click();
  const rep = kind === 'full' ? await replayStore.getReplay(id) : await replayStore.getClip(id);
  if (!rep || !rep.frames || !rep.frames.length) { $('end-xp').innerHTML = '<span style="color:var(--red)">That recording is no longer stored</span>'; return; }
  rvReturn = { end: !$('end').classList.contains('hidden') };
  $('end').classList.add('hidden'); $('menu').classList.add('hidden'); $('btns').classList.add('hidden');
  replayer = new ReplayPlayer(rep, { R, sfx, onBanner: (t, sub, col, dur, mvp) => {
    R.showBanner(t, sub, col, dur);
    if (mvp) { const [name, line] = mvp.split('|'); R.mvp = { name, team: 0, line }; if (R.banner) R.banner.mvp = true; } else R.mvp = null;
  } });
  if (kind === 'clip') replayer.camMode = 'player'; // a highlight is about you; full replays start on the auto director
  $('rv-title').textContent = title;
  $('rv-marks').innerHTML = replayer.rounds.map(r => `<i style="left:${(r.t - replayer.t0) / Math.max(1, replayer.t1 - replayer.t0) * 100}%"></i>`).join('');
  $('rv').classList.remove('hidden');
  specHud.update(replayer.view, { focus: replayer.subject, kd: replayer.kd, names: replayer.rep.header.teamNames });
  syncReplayUI();
}
function closeReplay() {
  if (replayer && replayer.live) { const g = replayer.view; watchEnd(replayer.match.id, g.over ? g.winner : null); $('rv').classList.remove('live'); }
  $('spec').classList.add('hidden'); replayer = null; R.banner = null; R.mvp = null; R.fx.length = 0;
  $('rv').classList.add('hidden');
  if (game) { loadMap(game.map); R.loadMap(); }
  if (rvReturn && rvReturn.end) $('end').classList.remove('hidden'); else $('menu').classList.remove('hidden');
  if (!game) $('menu').classList.remove('hidden'); // the home screen always sits underneath when no match is running
}
function syncReplayUI() {
  const r = replayer; if (!r) return;
  const f = (r.t - r.t0) / Math.max(.01, r.t1 - r.t0);
  $('rv-fill').style.width = (f * 100) + '%';
  $('rv-time').textContent = `R${r.view.round} · ${Math.floor((r.t - r.t0) / 60)}:${String(Math.floor((r.t - r.t0) % 60)).padStart(2, '0')}`;
  $('rv-play').textContent = r.playing ? '❚❚' : '▶';
  for (const b of $('rv-modes').children) b.classList.toggle('on', b.dataset.cm === r.camMode);
  $('spec').classList.toggle('hidden', !specOn); $('rv-hud').classList.toggle('off', !specOn);
  if (specOn) specHud.update(r.view, { focus: r.subject, kd: r.kd, names: r.rep.header.teamNames });
  const s = r.subject;
  $('rv-who').textContent = r.camMode === 'free' ? 'FREE CAM' : s ? (s.isPlayer ? 'You' : s.name) : '';
  $('rv-why').textContent = r.camMode === 'auto' ? r.director.reason : r.camMode === 'free' ? 'drag · pinch · tap a player' : 'following';
  $('rv-fog').style.display = r.camMode === 'free' ? 'none' : '';
  $('rv-fog').textContent = r.noFog ? 'FOG OFF' : 'FOG ON'; $('rv-fog').classList.toggle('off', r.noFog);
  $('rv-speed').textContent = r.speed + '×';
}
$('rv-exit').addEventListener('click', () => { sfx.click(); closeReplay(); });
// esports overlay: team money and score on top, player boxes down each side; tap a box to watch them
let specOn = S.specHud !== false;
const specHud = new SpecHud($('spec'), { R, onPick: i => { if (!replayer) return; sfx.click(); replayer.follow = i; replayer.setMode('player'); R.vis.clear(); syncReplayUI(); } });
$('rv-hud').addEventListener('click', () => { sfx.click(); specOn = !specOn; S.specHud = specOn; saveSettings(); syncReplayUI(); });
$('rv-play').addEventListener('click', () => { const r = replayer; if (!r) return; if (r.t >= r.t1) r.seek(r.t0); r.playing = !r.playing; syncReplayUI(); });
$('rv-speed').addEventListener('click', () => { const r = replayer; if (!r) return; const o = [.5, 1, 2, 4]; r.speed = o[(o.indexOf(r.speed) + 1) % o.length]; syncReplayUI(); });
$('rv-prev').addEventListener('click', () => { if (replayer) { replayer.setMode('player'); replayer.cycleFollow(-1); R.vis.clear(); syncReplayUI(); } });
$('rv-next').addEventListener('click', () => { if (replayer) { replayer.setMode('player'); replayer.cycleFollow(1); R.vis.clear(); syncReplayUI(); } });
for (const b of $('rv-modes').children) b.addEventListener('click', () => { if (!replayer) return; sfx.click(); replayer.setMode(b.dataset.cm); R.vis.clear(); syncReplayUI(); });
// free camera: drag to pan, pinch / scroll to zoom, tap a player to follow them
{
  const pts = new Map(); let moved = 0, pinch0 = 0;
  canvas.addEventListener('pointerdown', e => { if (!replayer || replayer.camMode !== 'free') return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); } });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !replayer) return;
    if (pts.size === 1) { const [ax, ay] = R.toWorld(p.x, p.y), [bx, by] = R.toWorld(e.clientX, e.clientY); replayer.free.pan((bx - ax) * R.scale, (by - ay) * R.scale, R.scale); moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y); }
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0) replayer.free.zoomBy(d / pinch0); pinch0 = d; moved += 10; }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0;
    if (replayer && replayer.camMode === 'free' && moved < 8 && !pts.size) {
      // tap: follow whoever is under your finger
      const [wx, wy] = R.toWorld(e.clientX, e.clientY);
      const hit = replayer.view.ents.find(o => o.alive && Math.hypot(o.x - wx, o.y - wy) < 40);
      if (hit) { replayer.follow = replayer.view.ents.indexOf(hit); replayer.setMode('player'); syncReplayUI(); }
    }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { if (replayer && replayer.camMode === 'free') { e.preventDefault(); replayer.free.zoomBy(e.deltaY < 0 ? 1.1 : .9); } }, { passive: false });
}
$('rv-fog').addEventListener('click', () => { if (replayer) { replayer.noFog = !replayer.noFog; syncReplayUI(); } });
{
  const bar = $('rv-bar'); let drag = false;
  const seekTo = x => { const r = replayer; if (!r) return; const b = bar.getBoundingClientRect(); r.seek(r.t0 + Math.max(0, Math.min(1, (x - b.left) / b.width)) * (r.t1 - r.t0)); syncReplayUI(); };
  bar.addEventListener('pointerdown', e => { drag = true; try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } seekTo(e.clientX); });
  bar.addEventListener('pointermove', e => { if (drag) seekTo(e.clientX); });
  bar.addEventListener('pointerup', () => { drag = false; });
}
$('buy-close').addEventListener('click', () => { sfx.click(); openBuy(false); });
$('buy-undo').addEventListener('click', () => { if (game && game.act(game.player, 'undo')) sfx.reload(); else sfx.deny(); refreshBuy(); });
$('b-buy').addEventListener('click', () => { sfx.click(); openBuy(true); });
$('b-mute').addEventListener('click', () => { S.sfx = !S.sfx; saveSettings(); setMuted(!S.sfx); $('b-mute').style.opacity = S.sfx ? 1 : .4; });

// ---------- settings ----------
const SIZE_NAMES = { s: 'SMALL', m: 'MEDIUM', l: 'LARGE' };
// aim line / cone colours (team = your side's colour)
const AIM_COLS = { white: '#ffffff', team: 'team', cyan: '#5ce8ff', green: '#5cf08a', yellow: '#ffd23f', orange: '#ff9d2e', pink: '#ff6bd6', red: '#ff4d6a' };
function applySettings() {
  setSfxVolume(S.sfxVol / 100); setMuted(!S.sfx); $('b-mute').style.opacity = S.sfx ? 1 : .4;
  setMusicVolume(S.musicVol / 100); R.shakeOn = S.shake; R.setPixel(true); R.iso = S.iso !== false; setAnnouncer(S.announcer !== false);
  input.aimAssist = S.aimAssist; input.leftHanded = S.leftHanded;
  for (const b of document.querySelectorAll('.tog')) { const on = !!S[b.dataset.key]; b.classList.toggle('off', !on); b.querySelector('b').textContent = on ? 'ON' : 'OFF'; }
  const mmss = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  for (const b of document.querySelectorAll('.cyc[data-key]')) b.querySelector('b').textContent = b.dataset.key === 'fps' ? `${S.fps} FPS` : b.dataset.key === 'roundTime' ? mmss(S.roundTime || 120) : SIZE_NAMES[S[b.dataset.key]] || 'MEDIUM';
  $('opt-view').querySelector('b').textContent = S.iso !== false ? 'ISOMETRIC' : 'TOP-DOWN';
  const ac = AIM_COLS[S.aimColor] ? S.aimColor : 'white'; R.aimColor = AIM_COLS[ac];
  $('opt-aimcol').querySelector('b').innerHTML = `<i style="display:inline-block;width:.9em;height:.9em;border-radius:3px;vertical-align:-.1em;margin-right:6px;background:${ac === 'team' ? 'linear-gradient(90deg,#3aa8ff 50%,#ff4d6a 50%)' : AIM_COLS[ac]}"></i>${ac.toUpperCase()}`;
  for (const r of document.querySelectorAll('.slide input')) { r.value = S[r.dataset.key]; r.nextElementSibling.textContent = S[r.dataset.key] ? S[r.dataset.key] + '%' : 'OFF'; }
  resize();
}
for (const b of document.querySelectorAll('.cyc[data-key]')) b.addEventListener('click', () => {
  unlock(); const o = b.dataset.opts ? b.dataset.opts.split(',').map(Number) : ['s', 'm', 'l'];
  S[b.dataset.key] = o[(o.indexOf(S[b.dataset.key]) + 1) % o.length]; saveSettings(); applySettings(); sfx.click();
});
// camera view: isometric (default) or flat top-down
$('opt-view').addEventListener('click', () => { unlock(); S.iso = S.iso === false; saveSettings(); applySettings(); sfx.click(); });
$('opt-aimcol').addEventListener('click', () => {
  unlock(); const o = Object.keys(AIM_COLS); S.aimColor = o[(o.indexOf(S.aimColor) + 1) % o.length]; saveSettings(); applySettings(); sfx.click();
});
for (const r of document.querySelectorAll('.slide input')) r.addEventListener('input', () => {
  unlock(); S[r.dataset.key] = +r.value; saveSettings(); applySettings();
  if (r.dataset.key === 'sfxVol') sfx.click();
});
for (const b of document.querySelectorAll('.tog')) b.addEventListener('click', () => { unlock(); S[b.dataset.key] = !S[b.dataset.key]; saveSettings(); applySettings(); sfx.click(); });
$('open-settings').addEventListener('click', () => { unlock(); sfx.click(); $('settings').classList.remove('hidden'); });
for (const id of ['settings-close', 'settings-x']) $(id).addEventListener('click', () => { sfx.click(); $('settings').classList.add('hidden'); });

// ---------- pause ----------
let paused = false, quitArmed = false;
function setPaused(on) {
  if (!game || game.over) on = false;
  paused = on; quitArmed = false;
  $('pause-quit').textContent = tut ? 'EXIT TRAINING' : 'QUIT MATCH';
  $('pause-sub').textContent = game ? (tut ? 'Training' : `${game.map.name} · Round ${game.round} · ${game.score[0]} – ${game.score[1]}`) : '';
  $('pause').classList.toggle('hidden', !on);
  if (!on) $('settings').classList.add('hidden');
  input.keys = {}; input.mouse.down = false; input.actionHeld = false; // nothing stays held across a pause
  for (const s of [input.move, input.aim]) { s.on = false; s.dx = s.dy = 0; s.id = null; }
  last = performance.now();
}
$('b-pause').addEventListener('click', () => { unlock(); sfx.click(); setPaused(true); });
$('pause-resume').addEventListener('click', () => { sfx.click(); setPaused(false); });
$('pause-settings').addEventListener('click', () => { sfx.click(); $('settings').classList.remove('hidden'); });
$('pause-quit').addEventListener('click', () => {
  sfx.click();
  if (!quitArmed && !tut) { quitArmed = true; $('pause-quit').textContent = 'TAP AGAIN TO QUIT'; return; }
  setPaused(false); goMenu();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && game && !game.over) setPaused(true); }); // app sent to the background

// ---------- callouts ----------
function pingAhead() {
  const g = game; if (!g || !g.player.alive || g.phase === 'vote' || g.phase === 'buy') return;
  const p = g.player, dx = Math.cos(p.ang), dy = Math.sin(p.ang);
  const d = Math.max(40, raycast(p.x, p.y, dx, dy, 650) - 20);
  g.act(p, 'ping', Math.round(p.x + dx * d), Math.round(p.y + dy * d));
}
// order buttons: one tap sends GO / WAIT / SAVE to your team
for (const b of $('b-orders').children) {
  const fire = e => { e.preventDefault(); e.stopPropagation(); if (game && game.act(game.player, 'order', b.dataset.o)) { sfx.ping('site'); b.classList.add('tap'); setTimeout(() => b.classList.remove('tap'), 150); } else sfx.deny(); };
  b.addEventListener('touchstart', fire, { passive: false }); b.addEventListener('mousedown', fire);
}
// SITE: raiders switch the site the team hits; guards send every bot to one site (ping = tap the minimap or Z)
{
  const pb = $('b-ping');
  const press = e => { e.preventDefault(); if (game && game.act(game.player, 'site')) { sfx.ping('site'); buzz(15); } else sfx.deny(); };
  pb.addEventListener('touchstart', press, { passive: false }); pb.addEventListener('mousedown', press);
}
input.minimapTap = (x, y) => {
  const m = R.miniRect, g = game;
  if (!m || !g || x < m.x || y < m.y || x > m.x + m.w || y > m.y + m.h) return false;
  if (g.player.alive && g.phase !== 'vote' && g.phase !== 'buy') g.act(g.player, 'ping', Math.round((x - m.x) / m.ms * TILE), Math.round((y - m.y) / m.ms * TILE));
  return true;
};

// ---------- profile ----------
// portraits: yours is picked on the profile screen; bots get one from their name so it never changes
function myAvatar() { return (S.avatar ?? 0) | 0; }
function avatarOf(name) { let h = 7; for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % R.PORTRAITS; }
$('pf-av').addEventListener('click', e => { const b = e.target.closest('button[data-av]'); if (!b) return; sfx.click(); S.avatar = +b.dataset.av; saveSettings(); renderProfile(); refreshHome(); });
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function showProfileButton() { refreshHome(); }
function renderProfile() {
  const lv = levelInfo(P.xp), rk = rankFor(lv.level);
  R.portrait($('pf-canvas'), myAvatar(), lookOf());
  $('pf-av').innerHTML = [...Array(R.PORTRAITS).keys()].map(i => `<button class="${i === myAvatar() ? 'on' : ''}" data-av="${i}" aria-label="Portrait ${i + 1}"><canvas width="64" height="64"></canvas></button>`).join('');
  $('pf-av').querySelectorAll('canvas').forEach((cv, i) => R.portrait(cv, i));
  $('pf-name').value = S.name || '';
  const tr = tierOf(RK.mmr);
  $('pf-rank').innerHTML = `${P.badge ? badgeHTML(achById(P.badge)) + ' ' : ''}<span style="color:${rk.color}">${rk.name.toUpperCase()}</span> · LEVEL ${lv.level}` + (RK.w + RK.l ? ` · <span style="color:${tr.color}">${tr.label.toUpperCase()}</span>` : '');
  $('pf-bar').style.width = Math.round(lv.into / lv.need * 100) + '%';
  $('pf-xp').textContent = `${lv.into} / ${lv.need} XP to level ${lv.level + 1} · ${P.xp} XP total`;
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const rounds = P.roundsWon + P.roundsLost;
  const tiles = [
    [P.matches, 'Matches'], [pct(P.wins, P.matches), 'Win rate'], [P.deaths ? (P.kills / P.deaths).toFixed(2) : P.kills || '—', 'K / D'],
    [P.kills, 'Kills'], [pct(P.hits, P.shots), 'Accuracy'], [rounds ? Math.round(P.dmg / rounds) : '—', 'Dmg / round'],
    [P.mvps, 'MVPs'], [P.clutches, 'Clutches'], [P.plants, 'Plants'], [`${P.defuses}<small style="font-size:.5em"> (${P.ninjas} ninja)</small>`, 'Defuses'],
    [P.backstabs, 'Backstabs'], [P.bestKills, 'Best kills'],
  ];
  $('pf-tiles').innerHTML = tiles.map(([v, l]) => `<div class="pf-tile"><b>${v}</b><span>${l}</span></div>`).join('');
  const ws = Object.entries(P.wkills).sort((a, b) => b[1] - a[1]).slice(0, 4), wmax = ws.length ? ws[0][1] : 1;
  $('pf-weapons').innerHTML = ws.length ? ws.map(([w, n]) => `<div class="pf-row"><span>${weaponName(w)}</span><span class="bar"><i style="width:${n / wmax * 100}%"></i></span><span>${n}</span></div>`).join('') : '<div class="pf-empty">Get some kills first</div>';
  const ms = Object.values(P.maps).sort((a, b) => b.played - a.played);
  $('pf-maps').innerHTML = ms.length ? ms.map(m => `<div class="pf-row"><span>${esc(m.name)}</span><span>${m.won}/${m.played} won</span></div>`).join('') : '<div class="pf-empty">No matches yet</div>';
  $('pf-history').innerHTML = P.history.length ? P.history.slice(0, 5).map(h => `<div class="pf-row ${h.won ? 'w' : 'l'}"><span>${esc(h.map)}</span><b>${h.won ? 'W' : 'L'} ${h.score}</b><span>${h.k}/${h.d}</span></div>`).join('') : '<div class="pf-empty">No matches yet</div>';
}
let resetArmed = false;
$('open-profile').addEventListener('click', () => { unlock(); sfx.click(); resetArmed = false; $('pf-reset').textContent = 'RESET STATS'; renderProfile(); $('profile').classList.remove('hidden'); });
$('pf-back').addEventListener('click', () => { sfx.click(); $('profile').classList.add('hidden'); });
$('pf-name').addEventListener('input', () => { S.name = $('pf-name').value.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 12); saveSettings(); });
$('pf-name').addEventListener('keydown', e => e.stopPropagation()); // typing a name shouldn't trigger game keys
$('pf-reset').addEventListener('click', () => {
  sfx.click();
  if (!resetArmed) { resetArmed = true; $('pf-reset').textContent = 'TAP AGAIN TO ERASE'; return; }
  resetProfile(); resetArmed = false; $('pf-reset').textContent = 'RESET STATS'; renderProfile(); showProfileButton();
});

// ---------- difficulty ----------
// ---------- home screen ----------
function refreshCoins() { for (const id of ['home-coins', 'shop-coins']) $(id).innerHTML = `<i class="coin"></i>${INV.coins}`; }
function refreshHome() {
  const lv = levelInfo(P.xp), rk = rankFor(lv.level);
  $('home-name').textContent = (S.name || 'Player').toUpperCase();
  $('home-level').innerHTML = `LV ${lv.level} · <span style="color:${rk.color}">${rk.name.toUpperCase()}</span>`;
  $('home-name').innerHTML = esc((S.name || 'Player').toUpperCase()) + (P.badge ? ' ' + badgeHTML(achById(P.badge), 'sm') : '');
  refreshMissions();
  $('open-missions').classList.toggle('dot', [...PG.daily.list, ...PG.weekly.list].some(q => q.done && !q.claimed));
  $('open-pass').classList.toggle('dot', Array.from({ length: passTier() }, (_, i) => i + 1).some(t => !PG.pass.claimed.includes(t)));
  $('home-cup').textContent = CUP && CUP.champion == null && !CUP.out ? STAGES[CUP.stage].toLowerCase() : TROPHIES ? `${TROPHIES} trophies` : 'knockout';
  const t = tierOf(RK.mmr); $('home-tier').textContent = RK.w + RK.l ? `${t.label} · ${RK.mmr}` : 'unranked'; 
  R.portrait($('home-mini'), myAvatar(), lookOf());
  refreshCoins();
}
const store = initStore({ R, sfx, unlock, onChange: () => { checkAwards(); refreshHome(); } });
$('open-shop').addEventListener('click', () => { unlock(); sfx.click(); store.openShop(); });
$('open-coll').addEventListener('click', () => { unlock(); sfx.click(); store.openColl(); });
$('hero-btn').addEventListener('click', () => { unlock(); sfx.click(); store.openColl(); });

// ---------- match setup: side, difficulty, map ----------
function mapThumb(canvas, def) {
  const c = canvas.getContext('2d'), rows = def.rows, th = def.theme, s = canvas.width / rows[0].length;
  canvas.height = Math.round(rows.length * s);
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[0].length; x++) {
    const t = rows[y][x];
    c.fillStyle = t === '#' ? th.wallFace : t === 'c' || t === 'p' ? th.crateDark : t === 'd' ? '#8a5a2b' : t === 'v' ? '#2b2740' : t === 'w' ? th.water : (t === 'A' || t === 'B') ? th.site : th.floor[(x + y) % 2];
    c.fillRect(x * s, y * s, s + .5, s + .5);
  }
}
function syncPlay() {
  if (!S.mode) S.mode = 'classic';
  $('mode-desc').textContent = MODES[S.mode].desc;
  for (const seg of document.querySelectorAll('.seg')) for (const b of seg.children) b.classList.toggle('on', String(S[seg.dataset.key]) === b.dataset.v);
  for (const m of document.querySelectorAll('.mapc')) m.classList.toggle('on', m.dataset.map === (S.map || 'random'));
}
function buildMapCards() {
  const box = $('maps'); if (box.children.length) return;
  const mk = (id, name, def) => {
    const b = document.createElement('button'); b.className = 'mapc stroke'; b.dataset.map = id;
    b.innerHTML = `<canvas width="128" height="72"></canvas>${name}`;
    const cv = b.querySelector('canvas');
    if (def) mapThumb(cv, def);
    else { const c = cv.getContext('2d'); c.fillStyle = '#2e2550'; c.fillRect(0, 0, 128, 72); c.font = '44px "Titan One", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffd23f'; c.fillText('?', 64, 38); }
    b.addEventListener('click', () => { sfx.click(); S.map = id; saveSettings(); syncPlay(); });
    box.appendChild(b);
  };
  mk('random', 'RANDOM', null);
  for (const m of MAPS) mk(m.id, m.name.toUpperCase(), m);
}
for (const seg of document.querySelectorAll('.seg')) for (const b of seg.children) b.addEventListener('click', () => { unlock(); sfx.click(); S[seg.dataset.key] = b.dataset.v; saveSettings(); syncPlay(); });
$('open-play').addEventListener('click', () => { unlock(); sfx.click(); buildMapCards(); syncPlay(); $('play').classList.remove('hidden'); });
$('play-back').addEventListener('click', () => { sfx.click(); $('play').classList.add('hidden'); });
$('play-start').addEventListener('click', () => {
  const attack = S.side === 'rnd' ? Math.random() < .5 : S.side !== 'def';
  const map = S.map && S.map !== 'random' ? MAPS.find(m => m.id === S.map) : null;
  $('play').classList.add('hidden');
  const mode = S.mode || 'classic';
  // a duel is against a ladder player close to your rating
  const duelOpp = mode === 'duel' ? RK.bots.slice().sort((a, b) => Math.abs(a.mmr - RK.mmr) - Math.abs(b.mmr - RK.mmr))[(Math.random() * 6) | 0] : null;
  startMatch(attack, { map, mode, bots: duelOpp ? [duelOpp] : null });
});


// ---------- awards (achievements + badges) ----------
function toast(html, sub) {
  const t = document.createElement('div'); t.className = 'toast stroke'; t.innerHTML = `${html}<span>${sub}</span>`;
  $('toasts').appendChild(t); setTimeout(() => t.remove(), 3800);
}
// unlock anything newly earned, pay out its coins and pop a toast
function checkAwards(extra = {}) {
  const got = evaluate({ P, S, INV, RK, PG, TR: TROPHIES, ...extra });
  if (!got.length) return got;
  for (const a of got) { addCoins(a.reward); if (!extra.sum) toast(badgeHTML(a, 'lg'), `<b>${esc(a.name)}</b><small>AWARD UNLOCKED · +${a.reward} coins</small>`); }
  if (!P.badge) P.badge = got[0].id; // first badge goes straight on
  saveProfile(); sfx.win(); refreshCoins();
  return got;
}
function renderAwards() {
  const ctx = { P, S, INV, RK }, n = ACH.filter(a => P.ach[a.id]).length;
  $('aw-count').textContent = `${n} / ${ACH.length} unlocked`;
  $('aw-grid').innerHTML = ACH.map(a => {
    const own = !!P.ach[a.id], pr = achProgress(a, ctx);
    const bar = !own && pr ? `<div class="bar"><i style="width:${Math.min(100, pr[0] / pr[1] * 100)}%"></i></div><small>${Math.min(pr[0], pr[1])} / ${pr[1]}</small>` : '';
    return `<button class="aw${own ? '' : ' lock'}${P.badge === a.id ? ' wear' : ''}" data-id="${a.id}">${badgeHTML(a, 'lg')}<span class="t"><b class="stroke">${esc(a.name)}</b><small>${esc(a.desc)}</small>${bar}</span>
      <span class="rw">${P.badge === a.id ? 'WEARING' : own ? 'WEAR' : `<i class="coin"></i>${a.reward}`}</span></button>`;
  }).join('');
}
$('aw-grid').addEventListener('click', e => {
  const b = e.target.closest('.aw'); if (!b) return;
  if (!P.ach[b.dataset.id]) { sfx.deny(); return; }
  P.badge = P.badge === b.dataset.id ? null : b.dataset.id; saveProfile(); sfx.buy(); renderAwards(); refreshHome();
});
$('open-awards').addEventListener('click', () => { unlock(); sfx.click(); checkAwards(); renderAwards(); $('awards').classList.remove('hidden'); });
$('aw-back').addEventListener('click', () => { sfx.click(); $('awards').classList.add('hidden'); });

// ---------- ranked ----------
let rkTab = 'near', lobbyMM = null;
const myName = () => (S.name || 'You').trim() || 'You';
function renderRanked() {
  const t = tierOf(RK.mmr), pos = myPosition(), games = RK.w + RK.l;
  $('ranked').style.setProperty('--bc', t.color);
  const placing = RK.placed < PLACEMENTS;
  if (placing) $('ranked').style.setProperty('--bc', '#8f88b0');
  $('rk-emblem').innerHTML = placing ? `?<small>${RK.placed}/${PLACEMENTS}</small>` : `${t.name[0]}<small>${t.div || '★'}</small>`;
  $('rk-tier').textContent = placing ? `PLACEMENTS ${RK.placed}/${PLACEMENTS}` : t.label.toUpperCase();
  $('rk-bar').style.width = Math.round(t.prog * 100) + '%';
  const dleft = Math.ceil((new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1) - Date.now()) / 864e5);
  $('rk-sub').innerHTML = `SEASON ${RK.season} · ends in ${dleft} day${dleft === 1 ? '' : 's'}<br>` + (placing ? `Win your placement games to find your tier<br>${RK.w}W – ${RK.l}L overall` : `${RK.mmr} rating · #${pos} of ${RK.bots.length + 1}<br>${RK.w}W – ${RK.l}L · season best ${RK.seasonPeak}`);
  $('rk-form').innerHTML = RK.history.slice(0, 10).reverse().map(h => `<i class="${h.won ? 'w' : 'l'}" title="${h.delta > 0 ? '+' : ''}${h.delta}"></i>`).join('');
  for (const b of $('rk-tabs').children) b.classList.toggle('on', b.dataset.t === rkTab);
  const lb = leaderboard();
  const row = (r, i) => { const tt = tierOf(r.mmr); return `<div class="rk-row${r.me ? ' me' : ''}"><span class="pos">#${i + 1}</span><span class="tchip" style="--bc:${tt.color}">${tt.name.slice(0, 4).toUpperCase()} ${tt.div}</span><span>${esc(r.me ? myName() : r.name)}${r.me && P.badge ? ' ' + badgeHTML(achById(P.badge), 'sm') : ''} ${r.me ? '' : roleTag(r.style)}</span><span class="m">${r.mmr}</span><span class="wl">${r.w}–${r.l}</span></div>`; };
  if (rkTab === 'top') $('rk-list').innerHTML = lb.slice(0, 50).map(row).join('') + (pos > 50 ? '<div class="rk-row"><span></span><span></span><span>…</span></div>' + row(lb[pos - 1], pos - 1) : '');
  else if (rkTab === 'near') { const a = Math.max(0, pos - 9); $('rk-list').innerHTML = lb.slice(a, a + 17).map((r, i) => row(r, a + i)).join(''); }
  else if (rkTab === 'seasons') {
    const coins = [200, 400, 700, 1000, 1500, 2200, 3000];
    $('rk-list').innerHTML = '<div class="rk-dist"><div class="rk-sub" style="text-align:left">End-of-season rewards go by your best tier that season. Then every rating is pulled halfway back to the middle and you play 5 placement games again.</div>'
      + TIERS.map((T, i) => `<div class="rk-drow" style="--bc:${T.color}"><span class="stroke" style="color:${T.color};font-family:'Titan One'">${T.name}</span><span></span><span><i class="coin"></i>${coins[i]}</span></div>`).join('')
      + (RK.past.length ? '<div class="rk-sub" style="text-align:left;margin-top:6px">PAST SEASONS</div>' + RK.past.map(s => `<div class="rk-drow"><span>Season ${s.season}</span><span style="color:${s.color}">${s.tier}${s.peak ? ' · ' + s.peak : ''}</span><span><i class="coin"></i>${s.coins}</span></div>`).join('') : '')
      + '<button class="mbtn stroke" id="rk-endseason" style="margin-top:8px">END SEASON NOW (DEMO)</button></div>';
  }
  else {
    const counts = TIERS.map(() => 0); for (const r of lb) counts[tierOf(r.mmr).idx]++;
    const max = Math.max(...counts);
    $('rk-list').innerHTML = '<div class="rk-dist">' + TIERS.map((T, i) => `<div class="rk-drow" style="--bc:${T.color}"><span class="stroke" style="color:${T.color};font-family:'Titan One'">${T.name}</span><span class="bar"><i style="width:${counts[i] / max * 100}%"></i>${t.idx === i ? `<b style="left:calc(${counts[i] / max * 100}% - 2px)" title="you"></b>` : ''}</span><span>${counts[i]} · ${Math.round(counts[i] / lb.length * 100)}%</span></div>`).join('')
      + `<div class="rk-sub" style="text-align:left">The ladder is ${RK.bots.length} bot players who keep playing each other between your matches (day ${RK.day}). Your tier is marked in white. Top 1% of players: ${lb[Math.floor(lb.length * .01)].mmr}+ rating.</div></div>`;
  }
  if (rkTab === 'near' || rkTab === 'top') { const me = $('rk-list').querySelector('.me'); if (me) me.scrollIntoView({ block: 'center' }); }
}
for (const b of $('rk-tabs').children) b.addEventListener('click', () => { sfx.click(); rkTab = b.dataset.t; renderRanked(); });
$('rk-list').addEventListener('click', e => {
  if (e.target.id !== 'rk-endseason') return;
  const before = tierOf(RK.seasonPeak), placed = RK.placed >= PLACEMENTS, s = endSeason();
  addCoins(s.coins); sfx.win(); renderRanked(); refreshHome();
  showPromo({ title: `SEASON ${s.season} OVER`, old: placed ? before : null, now: null, sub: `Best tier: ${s.tier} · +${s.coins} coins<br>Season ${RK.season} starts now · 5 placement games` });
});
$('open-ranked').addEventListener('click', () => {
  unlock(); sfx.click(); $('rk-note').textContent = '';
  if (RK.pending) { const r = finishRanked({ won: false, perf: -4 }); if (r) $('rk-note').textContent = `Unfinished match counted as a loss (${r.delta})`; }
  renderRanked(); $('ranked').classList.remove('hidden');
});
$('rk-back').addEventListener('click', () => { sfx.click(); $('ranked').classList.add('hidden'); refreshHome(); });
$('rk-sim').addEventListener('click', () => {
  sfx.click(); const r = simulateLadder(120);
  $('rk-note').innerHTML = `Day ${RK.day}: ${r.matches} bot matches played<br>Biggest climb ${esc(r.riser.name)} +${r.riser.d} · biggest drop ${esc(r.faller.name)} ${r.faller.d}`;
  renderRanked();
});
$('rk-find').addEventListener('click', () => {
  sfx.click(); lobbyMM = matchmake();
  const p = (b, me) => { const tt = tierOf(b.mmr); return `<div class="lb-p${me ? ' me' : ''}"><canvas width="72" height="72"></canvas><span class="nm">${esc(me ? myName() : b.name)} ${me ? '' : roleTag(b.style)}</span><span class="tchip" style="--bc:${tt.color}">${tt.name.slice(0, 4).toUpperCase()} ${tt.div}</span><span class="m">${b.mmr}</span></div>`; };
  $('lb-a').innerHTML = p({ mmr: RK.mmr }, true) + lobbyMM.team.map(b => p(b)).join('') + `<div class="lb-avg">avg ${lobbyMM.teamAvg}</div>`;
  $('lb-b').innerHTML = lobbyMM.enemy.map(b => p(b)).join('') + `<div class="lb-avg">avg ${lobbyMM.enemyAvg}</div>`;
  const cv = [...document.querySelectorAll('#lobby canvas')];
  R.portrait(cv[0], myAvatar(), lookOf());
  [...lobbyMM.team, ...lobbyMM.enemy].forEach((b, i) => R.portrait(cv[i + 1], avatarOf(b.name), b.look));
  const wc = Math.round(lobbyMM.winChance * 100), win = Math.round(32 * (1 - lobbyMM.winChance)), loss = Math.round(32 * lobbyMM.winChance);
  $('lb-odds').innerHTML = `Win chance ${wc}% · win about <span style="color:var(--mint)">+${Math.max(6, win)}</span> · lose about <span style="color:#ff9aa8">−${Math.max(6, loss)}</span> · random map and side`;
  $('lobby').classList.remove('hidden');
});
$('lb-cancel').addEventListener('click', () => { sfx.click(); RK.pending = null; saveRanked(); lobbyMM = null; $('lobby').classList.add('hidden'); });
$('lb-go').addEventListener('click', () => {
  if (!lobbyMM) return;
  $('lobby').classList.add('hidden'); $('ranked').classList.add('hidden');
  startMatch(Math.random() < .5, { ranked: lobbyMM }); lobbyMM = null;
});

// ---------- rank-up / placement / season overlay ----------
function emblemHTML(t) { return t ? `${t.name[0]}<small>${t.div || '★'}</small>` : '?<small>?</small>'; }
function showPromo({ title, old, now, sub }) {
  $('pr-title').textContent = title; $('pr-sub').innerHTML = sub;
  $('pr-old').innerHTML = emblemHTML(old); $('pr-old').style.setProperty('--bc', old ? old.color : '#8f88b0');
  $('pr-new').innerHTML = now ? emblemHTML(now) : '<small>NEW</small>'; $('pr-new').style.setProperty('--bc', now ? now.color : '#3fd0ff');
  $('pr-new').style.animation = 'none'; void $('pr-new').offsetWidth; $('pr-new').style.animation = '';
  $('promo').classList.remove('hidden'); sfx.win();
}
$('pr-ok').addEventListener('click', () => { sfx.click(); $('promo').classList.add('hidden'); });

// ---------- missions & weapon mastery ----------
let msTab = 'missions';
const coinsTxt = n => `<i class="coin"></i>${n}`;
function renderMissions() {
  refreshMissions();
  for (const b of $('ms-tabs').children) b.classList.toggle('on', b.dataset.t === msTab);
  const body = $('ms-body');
  if (msTab === 'mastery') {
    const guns = ['pip', 'whisper', 'buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot'];
    body.innerHTML = '<div class="cup-note">Kills with a gun raise its mastery: I 25 · II 75 · III 150 (Veteran skin) · IV 300 · V 500 (Master skin). Every level pays coins.</div><div class="mst">' + guns.map(w => {
      const m = masteryOf(w);
      return `<div class="mc"><canvas width="140" height="140" data-w="${w}" data-s="${m.lvl >= 5 ? 'master' : m.lvl >= 3 ? 'veteran' : 'none'}"></canvas><b class="stroke">${WEAPONS[w].name}</b><span class="lv">MASTERY ${MASTERY_NAMES[m.lvl]}</span><div class="bar"><i style="width:${Math.round(m.prog * 100)}%"></i></div>${m.next ? `${m.kills} / ${m.next} kills` : `${m.kills} kills · maxed`}</div>`;
    }).join('') + '</div>';
    for (const cv of body.querySelectorAll('canvas')) R.gunPreview(cv, cv.dataset.w, cv.dataset.s);
    return;
  }
  const s = PG.streak, ms = msToReset(), hh = Math.floor(ms / 36e5), mm = Math.floor(ms % 36e5 / 6e4);
  const streak = STREAK.map((c, i) => { const day = ((s.count - 1) % 7) + 1; return `<i class="${i + 1 === day ? 'on' : i + 1 < day ? 'past' : ''}">D${i + 1} ${c}</i>`; }).join('');
  const card = (q, i, daily) => `<div class="mq${q.claimed ? ' claimed' : q.done ? ' done' : ''}"><div class="t">${esc(q.text)}<div class="bar"><i style="width:${q.prog / q.n * 100}%"></i></div><small>${Math.min(q.prog, q.n)} / ${q.n} · ${coinsTxt(q.coins)} + ${q.xp} track XP</small></div>`
    + (q.claimed ? '<small>✓</small>' : q.done ? `<button data-claim="${daily ? 'd' : 'w'}${i}">CLAIM</button>` : daily && PG.rerolled !== PG.daily.day ? `<button class="rr" data-rr="${i}" title="Swap for a different mission (once a day)">↻</button>` : '') + '</div>';
  const wleft = Math.ceil(((weekNum() + 1) * 7 - 3) - (Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
  body.innerHTML = `<div class="ms-streak">LOGIN STREAK ${s.count} DAY${s.count === 1 ? '' : 'S'} ${streak}</div><div class="ms-cols">
    <div><h3 class="stroke">DAILY <small>new in ${hh}h ${mm}m</small></h3>${PG.daily.list.map((q, i) => card(q, i, true)).join('')}</div>
    <div><h3 class="stroke">WEEKLY <small>new in ${Math.max(1, wleft)} day${wleft > 1 ? 's' : ''}</small></h3>${PG.weekly.list.map((q, i) => card(q, i, false)).join('')}</div></div>`;
}
$('ms-body').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.claim) { const list = b.dataset.claim[0] === 'd' ? PG.daily.list : PG.weekly.list, q = list[+b.dataset.claim.slice(1)]; const c = claimMission(q); if (c) { addCoins(c); sfx.buy(); } }
  else if (b.dataset.rr) { if (rerollDaily(+b.dataset.rr)) sfx.click(); else sfx.deny(); }
  renderMissions(); refreshHome();
});
for (const b of $('ms-tabs').children) b.addEventListener('click', () => { sfx.click(); msTab = b.dataset.t; renderMissions(); });
$('open-missions').addEventListener('click', () => { unlock(); sfx.click(); renderMissions(); $('missions').classList.remove('hidden'); });
$('ms-back').addEventListener('click', () => { sfx.click(); $('missions').classList.add('hidden'); refreshHome(); });

// ---------- reward track ----------
function renderPass() {
  const tier = passTier(), into = PG.pass.xp - tier * PASS_XP;
  $('ps-sub').textContent = tier >= PASS_TIERS ? `All ${PASS_TIERS} tiers reached!` : `Tier ${tier} / ${PASS_TIERS} · ${into} / ${PASS_XP} XP to tier ${tier + 1}`;
  $('ps-bar').style.width = (tier >= PASS_TIERS ? 100 : into / PASS_XP * 100) + '%';
  $('ps-track').innerHTML = PASS_REWARDS.map((rw, i) => {
    const t = i + 1, got = PG.pass.claimed.includes(t), ready = t <= tier && !got, it = rw.item ? byId(rw.item) : null;
    return `<div class="pt${got ? ' got' : ready ? ' ready' : t > tier ? ' lock' : ''}${t % 10 === 0 ? ' big' : ''}"><span class="n stroke">${t}</span>${it ? `<canvas width="160" height="160" data-item="${it.id}"></canvas><span>${esc(rw.name || it.name)}</span>` : `<span class="cn stroke">${coinsTxt(rw.coins)}</span>`}${got ? '<small>✓ CLAIMED</small>' : ready ? `<button data-t="${t}">CLAIM</button>` : `<small>${t * PASS_XP} XP</small>`}</div>`;
  }).join('');
  for (const cv of $('ps-track').querySelectorAll('canvas')) store.drawItem(cv, byId(cv.dataset.item));
}
// open the track where you are: the tier you're working toward in the middle (the ones you've reached to its left)
function scrollPassToTier() {
  const tr = $('ps-track'), card = tr.children[Math.min(PASS_TIERS - 1, passTier())]; if (!card) return;
  tr.scrollLeft = Math.max(0, card.offsetLeft - tr.offsetLeft - tr.clientWidth / 2 + card.offsetWidth / 2);
}
$('ps-track').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  const rw = claimTier(+b.dataset.t); if (!rw) return sfx.deny();
  if (rw.coins) addCoins(rw.coins);
  else if (rw.item && !grant(rw.item)) addCoins(500); // already owned: coins instead
  sfx.win(); renderPass(); refreshHome(); checkAwards();
});
$('open-pass').addEventListener('click', () => { unlock(); sfx.click(); renderPass(); $('pass').classList.remove('hidden'); requestAnimationFrame(scrollPassToTier); });
$('ps-back').addEventListener('click', () => { sfx.click(); $('pass').classList.add('hidden'); refreshHome(); });

// daily login bonus and the season change, once when the app opens
setTimeout(() => {
  const ci = checkIn();
  if (ci) { addCoins(ci.coins); toast(`<span class="badge lg" style="--bc:#3fd0ff">D${((ci.day - 1) % 7) + 1}</span>`, `<b>DAY ${ci.day} LOGIN BONUS</b><small>+${ci.coins} coins</small>`); }
  const se = checkSeason();
  if (se) { addCoins(se.coins); showPromo({ title: `SEASON ${se.season} OVER`, old: null, now: null, sub: `Best tier: ${se.tier} · +${se.coins} coins<br>Season ${RK.season} starts now · 5 placement games` }); }
  checkAwards(); refreshHome();
}, 700);

// ---------- HUD layout editor ----------
function hudRect(id) { return id === 'fire' ? $('he-fire').getBoundingClientRect() : $(id).getBoundingClientRect(); }
function syncHudEdit() {
  const f = ui.fireHome, fe = $('he-fire');
  Object.assign(fe.style, { left: (f.x - f.r) + 'px', top: (f.y - f.r) + 'px', width: f.r * 2 + 'px', height: f.r * 2 + 'px' });
  for (const id of HUD_IDS) (id === 'fire' ? fe : $(id)).classList.toggle('he-sel', hudEdit && hudEdit.sel === id);
  if (hudEdit && hudEdit.sel) { $('he-size').value = Math.round(((S.hud[hudEdit.sel] || {}).s || 1) * 100); $('he-label').textContent = (hudEdit.sel === 'fire' ? 'FIRE' : $(hudEdit.sel).textContent.replace(/\d+$/, '').trim()) + ' selected · drag to move'; }
}
function openHudEdit() {
  if (!S.hud) S.hud = {};
  hudEdit = { sel: null, drag: null, fromGame: !!game };
  document.body.classList.add('hudedit'); $('btns').classList.remove('hidden');
  $('settings').classList.add('hidden'); $('hud-edit').classList.remove('hidden');
  $('he-label').textContent = 'Drag a button to move it · pick one to resize';
  layoutButtons(); syncHudEdit();
}
function closeHudEdit() {
  document.body.classList.remove('hudedit'); $('hud-edit').classList.add('hidden');
  if (!hudEdit.fromGame) $('btns').classList.add('hidden');
  hudEdit = null; saveSettings(); layoutButtons(); $('settings').classList.remove('hidden');
}
$('open-hudedit').addEventListener('click', () => { unlock(); sfx.click(); openHudEdit(); });
$('he-done').addEventListener('click', () => { sfx.click(); closeHudEdit(); });
$('he-reset').addEventListener('click', () => { sfx.click(); S.hud = {}; hudEdit.sel = null; layoutButtons(); syncHudEdit(); });
$('he-size').addEventListener('input', () => {
  if (!hudEdit || !hudEdit.sel) return;
  const o = S.hud[hudEdit.sel] || (S.hud[hudEdit.sel] = { x: 0, y: 0, s: 1 }); o.s = +$('he-size').value / 100; layoutButtons();
});
$('hud-edit').addEventListener('pointerdown', e => {
  if (e.target.closest('.he-bar')) return;
  let hit = null; for (const id of HUD_IDS) { const r = hudRect(id); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) hit = id; }
  hudEdit.sel = hit; syncHudEdit(); if (!hit) return;
  const o = S.hud[hit] || (S.hud[hit] = { x: 0, y: 0, s: 1 });
  hudEdit.drag = { id: hit, sx: e.clientX, sy: e.clientY, ox: o.x, oy: o.y }; $('hud-edit').setPointerCapture(e.pointerId); sfx.click();
});
$('hud-edit').addEventListener('pointermove', e => {
  const d = hudEdit && hudEdit.drag; if (!d) return;
  const o = S.hud[d.id]; o.x = d.ox + (e.clientX - d.sx) / R.W; o.y = d.oy + (e.clientY - d.sy) / R.H; layoutButtons();
});
for (const ev of ['pointerup', 'pointercancel']) $('hud-edit').addEventListener(ev, () => { if (hudEdit) hudEdit.drag = null; });

// ---------- heatmaps ----------
let htMap = null, htKind = 'both';
function renderHeat() {
  const played = MAPS.filter(m => P.heat && P.heat[m.id]);
  if (!htMap || !MAPS.find(m => m.id === htMap)) htMap = (played[0] || MAPS[0]).id;
  $('ht-maps').innerHTML = MAPS.map(m => `<button class="tab stroke${m.id === htMap ? ' on' : ''}" data-m="${m.id}">${m.name.toUpperCase()}</button>`).join('');
  for (const b of $('ht-kind').children) b.classList.toggle('on', b.dataset.k === htKind);
  const def = MAPS.find(m => m.id === htMap), cv = $('ht-canvas'), c = cv.getContext('2d'), rows = def.rows, th = def.theme;
  const s = Math.min(cv.width / rows[0].length, cv.height / rows.length), ox = (cv.width - rows[0].length * s) / 2, oy = (cv.height - rows.length * s) / 2;
  c.fillStyle = '#1a1333'; c.fillRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[0].length; x++) {
    const t = rows[y][x];
    c.fillStyle = t === '#' ? th.wallFace : t === 'c' || t === 'p' ? th.crateDark : t === 'w' ? th.water : (t === 'A' || t === 'B') ? th.site : th.floor[(x + y) % 2];
    c.fillRect(ox + x * s, oy + y * s, s + .5, s + .5);
  }
  c.fillStyle = 'rgba(20,15,40,.45)'; c.fillRect(ox, oy, rows[0].length * s, rows.length * s);
  const h = (P.heat && P.heat[htMap]) || { k: {}, d: {} };
  const blobs = (data, rgb) => {
    const max = Math.max(1, ...Object.values(data));
    c.globalCompositeOperation = 'lighter';
    for (const [k, n] of Object.entries(data)) {
      const [x, y] = k.split(',').map(Number), cx = ox + (x + .5) * s, cy = oy + (y + .5) * s, r = s * (1.6 + 1.4 * n / max);
      const gr = c.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(${rgb},${.35 + .55 * n / max})`); gr.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = gr; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    c.globalCompositeOperation = 'source-over';
  };
  if (htKind !== 'd') blobs(h.k, '92,240,138');
  if (htKind !== 'k') blobs(h.d, '255,77,106');
  for (const st of ['A', 'B']) { let sx = 0, sy = 0, n = 0; rows.forEach((r, y) => [...r].forEach((t, x) => { if (t === st) { sx += x; sy += y; n++; } })); if (n) { c.font = `${s * 4}px "Titan One", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = s * .8; c.strokeStyle = '#1a1333'; c.strokeText(st, ox + (sx / n + .5) * s, oy + (sy / n + .5) * s); c.fillStyle = '#fff6dc'; c.fillText(st, ox + (sx / n + .5) * s, oy + (sy / n + .5) * s); } }
  const kills = Object.values(h.k).reduce((a, b) => a + b, 0), deaths = Object.values(h.d).reduce((a, b) => a + b, 0);
  const hot = Object.entries(h.d).sort((a, b) => b[1] - a[1])[0];
  $('ht-note').innerHTML = `<span style="color:#5cf08a">■</span> where you got kills (${kills})<br><span style="color:#ff4d6a">■</span> where you died (${deaths})` + (hot && hot[1] >= 3 ? `<br><br>You die a lot in one spot (${hot[1]} times) — try a different angle or throw a flash first.` : '') + (!kills && !deaths ? '<br><br>Play a match on this map to start filling it in.' : '');
}
$('ht-maps').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; sfx.click(); htMap = b.dataset.m; renderHeat(); });
for (const b of $('ht-kind').children) b.addEventListener('click', () => { sfx.click(); htKind = b.dataset.k; renderHeat(); });
$('pf-heat').addEventListener('click', () => { sfx.click(); renderHeat(); $('heat').classList.remove('hidden'); });
$('ht-back').addEventListener('click', () => { sfx.click(); $('heat').classList.add('hidden'); });

// ---------- live matches ----------
const shortName = n => n.split(' ').pop().toUpperCase();
function renderLive() {
  const list = tickLive(), now = Date.now();
  $('live-strip').innerHTML = list.map(m => {
    const [A, B] = m.teams, fin = m.over, left = Math.max(0, Math.ceil((m.next - now) / 1000));
    const head = fin ? `FINAL · ${mapName(m.map).toUpperCase()}` : `LIVE · ${mapName(m.map).toUpperCase()} · ${m.ot ? 'OT ' : 'R'}${m.round}${m.watching ? '' : ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}`;
    return `<button class="lv${fin ? ' fin' : ''}" data-id="${m.id}" title="${esc(A.name)} vs ${esc(B.name)}"><span class="h">${head}</span><span class="s">${teamTag(A.name)}<i>${m.score[0]}–${m.score[1]}</i>${teamTag(B.name)}</span></button>`;
  }).join('');
}
$('live-strip').addEventListener('click', e => {
  const b = e.target.closest('.lv'); if (!b) return;
  const m = LIVE.matches.find(x => x.id === +b.dataset.id); if (!m) return;
  if (m.over) { sfx.deny(); return; }
  unlock(); sfx.click(); openLive(m);
});
function openLive(m) {
  watchStart(m.id);
  rvReturn = { end: false };
  $('menu').classList.add('hidden'); $('btns').classList.add('hidden');
  replayer = new LivePlayer(m, { R, sfx,
    onBanner: (t, sub, col, dur, mvp) => { R.showBanner(t, sub, col, dur); if (mvp) { const [name, line] = mvp.split('|'); R.mvp = { name, team: 0, line }; if (R.banner) R.banner.mvp = true; } else R.mvp = null; },
    onRound: (score, round, ot) => watchRound(m.id, score, round, ot),
    onEnd: w => { watchEnd(m.id, w); const W = m.teams[w]; R.showBanner(`${W.name.toUpperCase()} WIN`, `${m.score[0]}–${m.score[1]} · ${mapName(m.map)}`, w === 0 ? '#3aa8ff' : '#ff4d6a', 6); } });
  R.loadMap();
  $('rv-title').textContent = `● LIVE · ${teamTag(m.teams[0].name)} vs ${teamTag(m.teams[1].name)} · ${mapName(m.map)}`; $('rv-title').title = `${m.teams[0].name} vs ${m.teams[1].name}`;
  $('rv-marks').innerHTML = '';
  $('rv').classList.add('live'); $('rv').classList.remove('hidden');
  specHud.update(replayer.view, { focus: replayer.subject, kd: replayer.kd, names: replayer.rep.header.teamNames });
  syncReplayUI();
}
let liveT = 0;


// ---------- weekend cup ----------
let cupPick = [];
function openCup() { cupPick = []; renderCup(); $('cup').classList.remove('hidden'); }
function renderCup() {
  const body = $('cup-body'), act = $('cup-actions'), me = myName();
  $('cup-sub').textContent = `8 teams · knockout · first to 5 · trophies won: ${TROPHIES}`;
  if (!CUP) {
    // draft: pick three ladder players
    const pool = draftPool();
    body.innerHTML = '<div class="cup-note">Pick 3 teammates from the ladder players around your rating. Then fight through 7 other ladder teams.</div><div class="cup-draft">' + pool.map(b => {
      const t = tierOf(b.mmr);
      return `<button class="cd${cupPick.includes(b.id) ? ' on' : ''}" data-id="${b.id}"><canvas width="76" height="76"></canvas><span class="t"><b class="stroke">${esc(b.name)}</b><small>${roleTag(b.style)} <span class="tchip" style="--bc:${t.color}">${t.name.slice(0, 4).toUpperCase()} ${t.div}</span> ${b.mmr} · ${b.w}–${b.l}</small></span></button>`;
    }).join('') + '</div>' + (cupPick.length ? `<div class="cup-note">Team rating ${teamRating(cupPick)} · ${cupPick.length}/3 picked</div>` : '');
    const cvs = body.querySelectorAll('.cd canvas'); pool.forEach((b, i) => R.portrait(cvs[i], avatarOf(b.name), b.look));
    act.innerHTML = `<button class="btn stroke" id="cup-start" ${cupPick.length === 3 ? '' : 'disabled'}>START CUP</button>`;
    return;
  }
  // bracket
  const name = i => CUP.teams[i].name, col = (k) => {
    const st = CUP.stages[k];
    const boxes = (st || Array(4 >> k).fill(null)).map(m => {
      if (!m) return '<div class="bk"><div class="tbd">TBD</div><div class="tbd">TBD</div></div>';
      const row = (i, s) => `<div class="${m.winner == null ? '' : m.winner === i ? 'w' : 'l'}${CUP.teams[i].mine ? ' me' : ''}"><span>${esc(name(i))} <small>${CUP.teams[i].rating}</small></span><b>${s ?? ''}</b></div>`;
      return `<div class="bk">${row(m.a, m.score && m.score[0])}${row(m.b, m.score && m.score[1])}</div>`;
    }).join('');
    return `<div class="bk-col"><h4 class="stroke">${STAGES[k]}</h4>${boxes}</div>`;
  };
  body.innerHTML = `<div class="bracket">${col(0)}${col(1)}${col(2)}</div>`;
  const m = myMatch();
  if (CUP.champion != null) act.innerHTML = `<div class="trophy stroke">${CUP.teams[CUP.champion].mine ? '★ YOU WON THE CUP! ★' : esc(name(CUP.champion)) + ' won the cup'}</div><button class="btn stroke" id="cup-new">NEW CUP</button>`;
  else if (m) { const L = lineup(m); act.innerHTML = `<button class="btn violet stroke" id="cup-quit">GIVE UP</button><button class="btn stroke" id="cup-play">PLAY ${STAGES[CUP.stage]}<small style="display:block;font-size:.5em">vs ${esc(L.oppName)} (${L.oppRating})</small></button>`; }
}
$('cup-body').addEventListener('click', e => {
  const b = e.target.closest('.cd'); if (!b) return;
  const id = +b.dataset.id; sfx.click();
  cupPick = cupPick.includes(id) ? cupPick.filter(x => x !== id) : cupPick.length < 3 ? [...cupPick, id] : cupPick;
  renderCup();
});
$('cup-actions').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return; sfx.click();
  if (t.id === 'cup-start' && cupPick.length === 3) { newCup(cupPick, myName()); renderCup(); }
  else if (t.id === 'cup-new' || t.id === 'cup-quit') { abandonCup(); cupPick = []; renderCup(); }
  else if (t.id === 'cup-play') {
    const m = myMatch(); if (!m) return;
    $('cup').classList.add('hidden');
    startMatch(Math.random() < .5, { cup: lineup(m), cfg: { winScore: 5, swapAfter: 4 } });
  }
});
$('open-cup').addEventListener('click', () => { unlock(); sfx.click(); openCup(); });
$('cup-back').addEventListener('click', () => { sfx.click(); $('cup').classList.add('hidden'); });

// ---------- skin picker ----------
// carry over the hat picked in older versions
for (const b of document.querySelectorAll('[data-press]')) {
  const fire = e => { e.preventDefault(); input.pressed[b.dataset.press] = true; };
  b.addEventListener('touchstart', fire, { passive: false }); b.addEventListener('mousedown', fire);
}
{
  const a = $('b-act');
  const set = on => e => { e.preventDefault(); input.actionHeld = on; if (on) input.actionPress = true; a.classList.toggle('down', on); }; // actionPress: a quick tap still registers
  a.addEventListener('touchstart', set(true), { passive: false }); a.addEventListener('mousedown', set(true));
  for (const ev of ['touchend', 'touchcancel', 'mouseup', 'mouseleave']) a.addEventListener(ev, set(false));
}
// hold SWAP to drop your main gun for a teammate
{
  const sb = $('b-swap'); let t = 0;
  const down = () => { clearTimeout(t); t = setTimeout(() => { if (game && game.act(game.player, 'drop')) { sb.classList.remove('down'); R.text(game.player.x, game.player.y - 60, 'GUN DROPPED', '#fff36b', 20); } }, 550); };
  const up = () => clearTimeout(t);
  sb.addEventListener('touchstart', down, { passive: true }); sb.addEventListener('mousedown', down);
  for (const ev of ['touchend', 'touchcancel', 'mouseup', 'mouseleave']) sb.addEventListener(ev, up);
}
$('dc-prev').addEventListener('click', () => cycleWatch(-1));
$('dc-next').addEventListener('click', () => cycleWatch(1));
input.onKey = k => {
  if (k === 'arrowleft') cycleWatch(-1);
  if (k === 'arrowright') cycleWatch(1);
  if (k === 'x' && game) game.act(game.player, 'drop');
  if (k === 'b' && game && game.phase === 'buy') openBuy(!buyOpen);
  if (k === 'm') $('b-mute').click();
  if ((k === 'escape' || k === 'p') && game && !game.over) setPaused(!paused);
  if (k === 'z') pingAhead();
  if (game && game.player && { t: 1, y: 1, j: 1 }[k]) game.act(game.player, 'order', { t: 'go', y: 'wait', j: 'save' }[k]);
  // vote from the keyboard: 1-3 economy, 4 onward tactic
  if (game && game.phase === 'vote' && /^[1-9]$/.test(k)) {
    const n = +k;
    if (n <= 4) game.act(game.player, 'vote', 'eco', ECO[n - 1].id);
    else { const o = voteOptions()[n - 5]; if (o) game.act(game.player, 'vote', 'tac', o.id); }
  }
};
window.addEventListener('pointerdown', () => { unlock(); updateMusic(); }, { once: false });
applySettings(); showTrainingButton(); refreshHome();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(refreshHome);

// music: menu and end screen loud, vote/buy phase quieter, silent while a round is being played
function updateMusic() {
  const ph = game && game.phase;
  setMusic(!game || game.over ? 'menu' : ph === 'vote' || ph === 'buy' ? 'buy' : null);
}
buildCards();

// ---------- loop ----------
let rvUiT = 0, recorder = null;
let last = performance.now(), uiT = 0, fpsN = 0, fpsT = 0, fpsLast = performance.now(), heroAng = -.6;
const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
function frame(now) {
  // frame-rate cap (30 / 60 / 120); 120 only if the screen refreshes that fast
  if (now - last < 1000 / (S.fps || 60) - 2) { requestAnimationFrame(frame); return; }
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  fpsN++; fpsT += (now - fpsLast) / 1000; fpsLast = now;
  if (fpsT >= .5) { ui.fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; }
  ui.showFps = S.showFps;
  if (replayer) {
    // the part of the screen the camera can use: minus the spectator panels down the sides, the top bar and the controls
    { const side = specOn ? Math.min(180, Math.max(128, R.W * .19)) + 12 : 0, top = specOn ? 60 : 20, bottom = 120;
      replayer.viewArea = { w: (R.W - side * 2) / R.scale, h: (R.H - top - bottom) / R.scale, dy: (bottom - top) / 2 / R.scale }; }
    replayer.update(dt);
    const v = replayer.view;
    const cm = replayer.camMode, D = replayer.director;
    const camPoint = cm === 'free' ? { x: replayer.free.x, y: replayer.free.y } : D.point;
    const rui = { replay: true, viewer: cm === 'free' || replayer.noFog ? null : v.player, camTarget: v.player, camPoint, camSnap: cm === 'free', camZoom: cm === 'free' ? replayer.free.zoom : D.zoom, spectator: specOn, sticks: [], touch: false, safeTop: ui.safeTop, safeLeft: ui.safeLeft, safeRight: ui.safeRight, safeBottom: ui.safeBottom, fps: ui.fps, showFps: false };
    R.draw(v, rui, dt);
    rvUiT -= dt; if (rvUiT <= 0) { rvUiT = .1; syncReplayUI(); }
  }
  else if (game && paused) { /* frozen: keep the last frame on screen */ }
  else if (game) {
    const p = game.player;
    if (killcam && (killcam.t -= dt) <= 0) killcam = null;
    viewer = p.alive ? p : killcam ? killcam.by : watchMate(0);
    ui.viewer = viewer; ui.killcam = !p.alive && killcam ? killcam : null;
    syncDeadcam();
    // nearest visible enemy for aim assist
    let near = null, nd = 760;
    if (p.alive) for (const e of game.ents) {
      if (!e.alive || e.team === p.team || (R.vis.get(e.id) || 0) < .5) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < nd) { nd = d; near = Math.atan2(e.y - p.y, e.x - p.x); }
    }
    const [scx, scy] = R.toScreen(p.x, p.y, R.iso ? 34 : 0), scr = { x: scx, y: scy, scale: R.scale }; // the gun's height: you aim at bodies, not the floor behind them
    const c = input.frame(p, scr, dt, near);
    if (buyOpen) { c.fire = false; c.tap = false; c.throw = null; }
    // Longshot: hold fire to scope (the camera eases out, nothing fires), let go to take the shot along the aim
    // you were holding; the zoom ends with the shot. A quick tap is just a shot.
    const scoped = p.alive && p.slots[p.cur] && p.slots[p.cur].id === 'longshot';
    // Let go over CANCEL (the knife button while scoped), or right-click, and the shot is called off.
    if (scoped && scopeT > 0 && input.scopeCancel) { scopeT = -1; c.fire = false; c.tap = false; }    // -1: wait for the trigger to come up
    else if (scopeT < 0) { c.fire = false; c.tap = false; if (!input.aim.on && !input.mouse.down) scopeT = 0; }
    else if (scoped && c.tap && !c.fire) scopeT = 0;                                  // a quick tap: the game fires it as it is
    else if (scoped && c.fire) { scopeT += dt; scopeAim = c.aimAng; c.fire = false; c.tap = false; }
    else if (scoped && scopeT > 0) { c.fire = true; c.tap = false; c.aimAng = scopeAim; scopeT = 0; }
    else scopeT = 0;
    input.scopeCancel = false;
    const scoping = scoped && scopeT > 0; if (scoping !== input.scoping) { input.scoping = scoping; if (!scoping) input.aimOver = false; input.showCancel(); }
    ui.camZoom = scoped && scopeT > .25 ? SCOPE_ZOOM : null;
    // (the command is submitted per tick below)
    // aim + throw previews for touch play
    ui.touch = input.touchMode || coarse;
    ui.aimLine = p.alive && input.aim.on && input.aim.moved >= .3 ? { ang: c.aimAng, len: WEAPONS[p.slots[p.cur].id].range, firing: c.fire, spread: WEAPONS[p.slots[p.cur].id].spread * (1 + p.spray) } : null;
    const np = p.alive ? input.nadePreview(p) : null;
    ui.nadeAim = np && p[np.type] > 0 ? np : null;
    ui.nadeStick = input.nade ? { ox: input.nade.cx, oy: input.nade.cy, dx: input.nade.dx, dy: input.nade.dy } : null;
    for (const id of ['flash', 'frag', 'molly', 'smoke']) $('b-' + id).classList.toggle('aiming', !!(input.nade && input.nade.type === id));
    // fixed 60 Hz simulation: the same tick length on every device and at every frame rate, which is what
    // networked play needs. Taps, throws and other one-shots ride on the first tick of the frame only.
    tickAcc = Math.min(tickAcc + dt, TICK * 4);
    if (carry) { for (const k of ['reload', 'swap', 'knife', 'tap']) if (carry[k]) c[k] = true; if (carry.throw && !c.throw) Object.assign(c, { throw: carry.throw, throwAng: carry.throwAng, power: carry.power }); carry = null; }
    let first = true;
    while (tickAcc >= TICK - 1e-6) {
      game.submit(p, first ? c : { mx: c.mx, my: c.my, aimAng: c.aimAng, fire: c.fire, action: c.action, power: c.power });
      game.update(TICK); tickAcc -= TICK; first = false;
      if (recorder && !game.over) recorder.sample();
      if (!game || game.over) break;
    }
    if (game && first && (c.reload || c.swap || c.knife || c.tap || c.throw)) carry = { reload: c.reload, swap: c.swap, knife: c.knife, tap: c.tap, throw: c.throw, throwAng: c.throwAng, power: c.power }; // no tick this frame (120 FPS): keep the button presses for the next one
    // training: check the current step after the simulation moves on
    if (tut && !tut.finished && TUTORIAL[tut.i] && game) {
      if (tut.wait > 0) { if ((tut.wait -= dt) <= 0) nextStep(); }
      else if (TUTORIAL[tut.i].done(game, tut.data, dt)) { sfx.buy(); R.showBanner('NICE!', '', '#39b98a', .9); tut.wait = .9; setHint(null); }
    }
    if (!game) { requestAnimationFrame(frame); return; }
    // draw players part-way between the last two ticks so motion stays smooth at any frame rate
    const alpha = Math.max(0, Math.min(1, tickAcc / TICK)), saved = [];
    for (const e of game.ents) if (e.px != null && e.alive && Math.abs(e.x - e.px) + Math.abs(e.y - e.py) < 120) { saved.push([e, e.x, e.y]); e.x = e.px + (e.x - e.px) * alpha; e.y = e.py + (e.y - e.py) * alpha; }
    R.draw(game, ui, dt);
    for (const [e, x, y] of saved) { e.x = x; e.y = y; }

    uiT -= dt;
    if (uiT <= 0) {
      uiT = .1;
      // fire crackle from the closest burning patch
      if (game.fires.length) { let best = 0; for (const f of game.fires) best = Math.max(best, vol(f.x, f.y)); if (Math.random() < .8) sfx.crackle(best); }
      tickVote(); updateMusic();
      const act = $('b-act'), can = p.alive && game.phase !== 'vote' && game.phase !== 'buy' && (game.phase === 'live' && game.canPlant(p) ? 'PLANT' : game.phase === 'live' && game.canDefuse(p) ? 'DEFUSE' : p.lootPrompt ? 'TAKE ' + WEAPONS[p.lootPrompt.id].name.toUpperCase() : null);
      act.classList.toggle('hidden', !can); if (can) act.textContent = can; else input.actionHeld = false;
      $('b-buy').classList.toggle('hidden', !(game.phase === 'buy' && !buyOpen && game.cfg.buy));
      if (game.phase !== 'buy' && buyOpen) openBuy(false);
      // only show what you can use right now: grenades you carry, SWAP with two guns, RELOAD when it would do something
      for (const id of ['flash', 'frag', 'molly', 'smoke']) { const b = $('b-' + id); b.classList.toggle('gone', !p[id]); b.querySelector('.cnt').textContent = p[id]; }
      $('b-swap').classList.toggle('gone', !p.slots[0]);
      $('b-orders').classList.toggle('gone', !game.cfg.bomb || game.cfg.teamSize < 2 || game.tutorial || !p.alive);
      { const n = game.cfg.bomb && !game.cfg.oneSite && game.cfg.teamSize > 1 && game.bomb.state !== 'planted' ? game.siteNext(p.team) : null, t = n ? (game.role(p) === 'atk' ? '⇆ ' : 'ALL ') + n : '—';
        $('b-ping').classList.toggle('gone', !n || !p.alive); if ($('b-site').textContent !== t) $('b-site').textContent = t; }
      { const o = game.orders && game.orders[p.team]; for (const b of $('b-orders').children) b.classList.toggle('on', !!o && o.type === b.dataset.o); }
      const sl = p.slots[p.cur]; $('b-reload').classList.toggle('gone', !(sl.mag < WEAPONS[sl.id].mag && sl.res > 0 && !(p.reloadT > 0)));
      if (buyOpen) $('buy-cash').textContent = '$' + p.money;
    }
  }
  else {
    menuMusicT -= dt; if (menuMusicT <= 0) { menuMusicT = .5; updateMusic(); }
    liveT -= dt; if (liveT <= 0) {
      liveT = 1;
      // safety net: never leave the player on an empty screen
      if (!replayer && ![...document.querySelectorAll('.screen')].some(s => s.id !== 'rotate' && !s.classList.contains('hidden'))) $('menu').classList.remove('hidden');
      if (!$('menu').classList.contains('hidden')) renderLive();
    }
    if (!replayer && !$('menu').classList.contains('hidden')) { heroAng += dt * .5; R.preview($('home-hero'), lookOf(), 0, Math.PI / 2 - Math.cos(heroAng) * Math.PI / 4); } // your character sways between facing bottom-right and bottom-left
  }
  requestAnimationFrame(frame);
}
let menuMusicT = 0;
resize();
requestAnimationFrame(frame);

// version stamp on the home screen: app version, build number and the art pack's version
function showVersion() { $('ver').textContent = `v${VERSION.app} · build ${VERSION.build} · ${VERSION.date}${PX.pack && PX.pack.v ? ' · art ' + PX.pack.v.slice(0, 6) : ''}`; }
showVersion(); setTimeout(showVersion, 1500); setTimeout(showVersion, 5000);
