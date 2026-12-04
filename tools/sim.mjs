#!/usr/bin/env node
// Headless bot-vs-bot match runner. Plays full matches with every player driven by the bot brain and prints
// balance / behaviour metrics (see docs/AI_PLAN.md 3.4). Does not touch www/.
//   node tools/sim.mjs --matches 20 --seed 1 --map all [--mode classic] [--maxRounds N] [--json] [--oddsK x] [--calOnly]
import { Game, CRATE_H, tileAt, los } from '../www/js/game.js';
import { TILE } from '../www/js/config.js';
import { MAPS } from '../www/js/maps.js';
import { MODES } from '../www/js/modes.js';
import { resetBot } from '../www/js/ai.js';
import { PERSONA_IDS } from '../www/js/bots.js';
import { winChance, ODDS } from '../www/js/odds.js';

// ---------- CLI ----------
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[i + 1]); };
const NMATCH = +opt('matches', 20), SEED = +opt('seed', 1), MODE = opt('mode', 'classic'), JSON_OUT = !!opt('json', false);
const MAXR = +opt('maxRounds', 0), MAXTICKS = +opt('maxTicks', 600000), mapArg = opt('map', 'all');
if (!MODES[MODE]) { console.error('unknown mode', MODE, 'have', Object.keys(MODES).join(',')); process.exit(1); }
const maps = mapArg === 'all' ? MAPS : MAPS.filter(m => m.id === mapArg);
if (!maps.length) { console.error('unknown map', mapArg, 'have', MAPS.map(m => m.id).join(',')); process.exit(1); }
const CAL_ONLY = !!opt('calOnly', false), ODDS_K = opt('oddsK', null);
if (ODDS_K !== null) { if (!isFinite(+ODDS_K)) { console.error('--oddsK needs a number'); process.exit(1); } ODDS.K = +ODDS_K; }
const TICK = 1 / 60;
const calSamples = []; // { p: predicted attacker win chance, y: 1 if attackers won, post: bomb planted when sampled }

// ---------- counters: one flat bag of numbers per map, summed for the overall column ----------
const newBag = () => ({});
const inc = (b, k, n = 1) => { b[k] = (b[k] || 0) + n; };
const merge = (a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; };

// Play one match, adding to bag c. Returns { ticks, wallMs, rounds, over }.
function playMatch(c, seed, mapDef, atkFirst) {
  let g = null, goT = 0, rounds = 0, planted = false, recent = [];
  let curWb = false; // true while hurt() runs for a bullet that had already punched through wood
  // per-round tactic / intel tracking, filled by sampleRound() (polls g.intel / g.intelSoft; no hooks into the game)
  let rs = null;
  let calBuf = null; // winChance samples for the live round, resolved at roundend
  const sampleRound = () => {
    if (!rs) return;
    const P = g.plan || {};
    if (P.fake) rs.fake = P.fake;
    const fi = g.intel || null, so = g.intelSoft || null, t = g.time - goT;
    if (fi !== rs.firm) {
      if (fi && rs.firm) rs.flips++; // firm call changed from one site to the other
      if (fi && rs.firstFirm === null) rs.firstFirm = t;
      rs.firm = fi;
    }
    if (fi && rs.fake && fi === rs.fake) rs.fakeBit = true;
    if (so && rs.firstSoft === null) rs.firstSoft = t;
  };
  const emit = (type, d) => {
    switch (type) {
      case 'round': planted = false; recent = []; rs = null; calBuf = null; break;
      case 'go': { // live phase begins: economy snapshot
        goT = g.time; calBuf = [];
        rs = { tac: (g.plan && g.plan.tac) || '?', fake: null, firm: null, firstFirm: null, firstSoft: null, flips: 0, fakeBit: false, plantSite: null, lastFirmAtPlant: null };
        sampleRound();
        for (const t of [0, 1]) { const p = g.teamPlan[t]; if (p) inc(c, 'eco.' + p.eco); }
        for (const e of g.ents) { inc(c, 'moneyLeftSum', e.money); inc(c, 'moneyLeftN'); inc(c, 'gun.' + (e.slots[0] ? e.slots[0].id : 'none')); }
        const pistol = g.round === 1 || g.round === g.cfg.swapAfter + 1;
        if (pistol) for (const e of g.ents) { inc(c, 'pistolBots'); if (!e.buyLog || !e.buyLog.length) inc(c, 'pistolNoBuy'); }
        break;
      }
      case 'planted': {
        planted = true;
        if (rs) {
          sampleRound();
          rs.plantSite = d.site; rs.lastFirmAtPlant = g.intel || null;
          const b = g.bomb;
          let near = 0, alive = 0;
          for (const o of g.ents) if (o.alive && g.role(o) === 'def') { alive++; if (Math.hypot(o.x - b.x, o.y - b.y) <= 900) near++; }
          inc(c, 'plantN'); inc(c, 'plantGuardsNear', near); inc(c, 'plantGuardsAlive', alive);
          inc(c, 'firmAtPlantN'); if (rs.lastFirmAtPlant) { inc(c, 'firmCalled'); if (rs.lastFirmAtPlant === d.site) inc(c, 'firmRight'); } else inc(c, 'noFirmAtPlant');
        }
        break;
      }
      case 'hit': { // grenade damage to a teammate (bullets never hit teammates)
        const { e, by, wid, dmg } = d;
        if (by && by !== e && by.team === e.team && (wid === 'frag' || wid === 'molly')) inc(c, 'teamNadeDmg', dmg);
        break;
      }
      case 'kill': {
        const { e, by, wid } = d;
        if (by && by !== e && by.team === e.team) inc(c, 'teamKills'); // a teammate's grenade
        if (!by) { // the charge blast has no killer
          if (wid === 'charge') inc(c, g.role(e) === 'def' ? 'charge.guardDeaths' : 'charge.atkDeaths');
          break;
        }
        if (by === e || by.team === e.team) break; // suicide / team kill
        inc(c, 'kills'); inc(c, 'kw.' + wid);
        if (wid === 'frag') inc(c, 'u.frag.kills'); else if (wid === 'molly') inc(c, 'u.molly.kills');
        if (curWb) inc(c, 'u.wbKills'); // killing bullet had passed through wood (see the hurt wrapper) inc(c, 'kp.' + (by.persona || '?'));
        // trade: if the victim had just killed someone, that earlier kill got traded
        const prev = recent.find(r => r.by === e && g.time - r.t <= 3 && !r.traded);
        if (prev) { prev.traded = true; inc(c, 'trades'); }
        recent.push({ by, t: g.time, traded: false });
        break;
      }
      case 'roundend': {
        rounds++; inc(c, 'rounds'); inc(c, 'liveSecs', g.time - goT);
        const { winner, reason } = d, atkWon = winner === g.atkTeam;
        if (calBuf) { for (const s of calBuf) { s.y = atkWon ? 1 : 0; calSamples.push(s); } calBuf = null; }
        if (atkWon) inc(c, 'atkWins');
        if (rs) {
          sampleRound();
          const k = 'tac.' + rs.tac; inc(c, k + '.n'); if (atkWon) inc(c, k + '.w');
          if (rs.firstFirm !== null) { inc(c, 'firstFirmN'); inc(c, 'firstFirmSum', rs.firstFirm); }
          if (rs.firstSoft !== null) { inc(c, 'firstSoftN'); inc(c, 'firstSoftSum', rs.firstSoft); }
          inc(c, 'flips', rs.flips);
          if (rs.tac === 'fake' || rs.fake) {
            inc(c, 'fakeRounds'); if (atkWon) inc(c, 'fakeW');
            const b = rs.fakeBit ? 'fakeBit' : 'fakeNoBit'; inc(c, b); if (atkWon) inc(c, b + 'W');
          }
          rs = null;
        }
        inc(c, 'win.' + (reason === 'wipe' ? 'elimination' : reason));
        if (planted) { inc(c, 'planted'); inc(c, atkWon ? 'postPlantAtkWin' : 'retakeWin'); }
        // saves: bots that ended the round alive in 'save' mode, and whether their team still won
        for (const e of g.ents) if (e.alive && e.ai && e.ai.stand === 'save') { inc(c, 'saves'); if (e.team === winner) inc(c, 'saveTeamWon'); }
        break;
      }
    }
  };
  g = new Game(emit, { seed });
  // Flash accounting: wrap flashBang to learn the thrower and the real blind durations (the event has neither)
  // Utility accounting (read-only wrappers on the instance; none of them calls random() or changes state):
  //  - throwNade: tag the freshly pushed grenade with its throw point and the thrower's side
  //  - per-tick scan (main loop): mark grenades that were airborne (z >= CRATE_H) inside a crate tile
  //  - flashBang/ignite/popSmoke/fragBoom: at the pop, count it, and test los(throw point -> pop point)
  //  - hurt: real damage = hp lost, split by wid (frag / molly) into enemy / teammate; bullet kills are linked to
  //    wallbangs by finding, inside hurt, the bullet that is hitting (same owner + wid, within the hit radius);
  //    bullets are only removed after hurt returns so it is still in g.bullets; its b.wb flag is set when it
  //    went through wood. curWb carries that to the 'kill' event, which is emitted from inside hurt.
  const origThrow = g.throwNade.bind(g);
  g.throwNade = (e, type, power, ang) => {
    origThrow(e, type, power, ang);
    const n = g.nades[g.nades.length - 1];
    if (n && n.owner === e) { n._m = { sx: e.x, sy: e.y, over: false }; inc(c, 'u.' + type + '.thrown.' + g.role(e)); }
  };
  const onPop = n => { // counted at the pop so every denominator below is "grenades that went off"
    const m = n._m; if (!m) return;
    inc(c, 'u.' + n.type + '.pop'); inc(c, 'u.popAll');
    if (!los(m.sx, m.sy, n.x, n.y)) { inc(c, 'u.blind'); inc(c, 'u.' + n.type + '.blind'); }
    if (m.over) { inc(c, 'u.over'); inc(c, 'u.' + n.type + '.over'); }
  };
  const origHurt = g.hurt.bind(g);
  g.hurt = (e, dmg, by, wid, kx, ky, crit) => {
    const hp0 = e.alive ? Math.max(0, e.hp) : 0;
    let b = null;
    if (by) for (const o of g.bullets) if (o.owner === by && o.wid === wid && Math.hypot(o.x - e.x, o.y - e.y) < e.r + 5) { b = o; break; }
    curWb = !!(b && b.wb);
    origHurt(e, dmg, by, wid, kx, ky, crit);
    curWb = false;
    if (by && by !== e && (wid === 'frag' || wid === 'molly')) inc(c, 'u.' + wid + (by.team === e.team ? '.teamDmg' : '.enemyDmg'), hp0 - Math.max(0, e.hp));
  };
  const origFrag = g.fragBoom.bind(g);
  g.fragBoom = n => { onPop(n); origFrag(n); };
  const origIgnite = g.ignite.bind(g);
  g.ignite = n => { onPop(n); const k = g.fires.length; origIgnite(n); if (g.fires.length === k) inc(c, 'u.molly.fizzled'); };
  const origSmoke = g.popSmoke.bind(g);
  g.popSmoke = n => { onPop(n); origSmoke(n); const s = g.smokes[g.smokes.length - 1]; if (s) s._m = { blocked: false }; };
  const sampleSmokes = () => { // every 0.5 s: which smokes cut a plain-los attacker<->guard sightline within 1000 units
    if (!g.smokes.length) return;
    const atk = g.ents.filter(e => e.alive && g.role(e) === 'atk'), def = g.ents.filter(e => e.alive && g.role(e) === 'def');
    for (const s of g.smokes) {
      if (!s._m) continue;
      const r = g.smokeR(s) * .85;
      for (const a of atk) for (const d of def) {
        const dx = d.x - a.x, dy = d.y - a.y, L = Math.hypot(dx, dy);
        if (L > 1000 || L <= 70 || !los(a.x, a.y, d.x, d.y) || g.canSee(a.x, a.y, d.x, d.y)) continue;
        const t = Math.max(0, Math.min(1, ((s.x - a.x) * dx + (s.y - a.y) * dy) / (L * L)));
        if (Math.hypot(a.x + dx * t - s.x, a.y + dy * t - s.y) >= r) continue; // blocked by another smoke / a vent, not this one
        inc(c, 'u.smoke.pairSecs', .5);
        if (!s._m.blocked) { s._m.blocked = true; inc(c, 'u.smoke.blocked'); }
      }
    }
  };
  const scanOverCrates = () => {
    for (const n of g.nades) if (n._m && !n._m.over && n.z >= CRATE_H && tileAt(Math.floor(n.x / TILE), Math.floor(n.y / TILE)) === 'c') n._m.over = true;
  };
  const origFlash = g.flashBang.bind(g);
  g.flashBang = n => {
    onPop(n);
    const before = new Map(g.ents.map(e => [e, e.blindT]));
    origFlash(n);
    for (const e of g.ents) {
      if (!(e.blindT > 1) || e.blindT <= before.get(e)) continue; // only blinds this flash caused, longer than 1s
      inc(c, e === n.owner ? 'flash.self' : e.team === n.owner.team ? 'flash.team' : 'flash.enemy');
    }
  };
  g.start(atkFirst, mapDef, { banter: false, mode: MODE });
  // Turn entity 0 (the "human") into an ordinary bot so teams are symmetric: no vote wait, it buys, same skill.
  const p = g.ents[0];
  p.isPlayer = false; p.ai = {};
  p.persona = PERSONA_IDS.find(id => !g.ents.some(o => o.team === 0 && o !== p && o.persona === id)) || 'entry';
  g.player = null; // no human: bot skill is not scaled by difficulty against "the player"
  resetBot(g, p);
  const t0 = process.hrtime.bigint();
  while (!g.over && g.tick < MAXTICKS && !(MAXR && rounds >= MAXR)) {
    g.update(TICK);
    scanOverCrates();
    if (g.tick % 30 === 0) sampleSmokes();
    if (rs && g.tick % 15 === 0) sampleRound(); // every 0.25 s of game time
    if (calBuf && g.phase === 'live' && g.tick % 60 === 0) calBuf.push({ p: winChance(g, g.atkTeam), post: planted }); // every 1 s; read-only
  }
  const wallMs = Number(process.hrtime.bigint() - t0) / 1e6;
  inc(c, 'matches'); inc(c, 'ticks', g.tick); inc(c, 'wallMs', wallMs);
  if (!g.over) inc(c, 'unfinished');
  return { ticks: g.tick, wallMs, rounds, over: g.over };
}

// ---------- run ----------
const perMap = {}, matchLog = [];
for (const m of maps) {
  const c = perMap[m.id] = newBag();
  for (let i = 0; i < NMATCH; i++) {
    const r = playMatch(c, SEED + i, m, i % 2 === 0);
    matchLog.push({ map: m.id, seed: SEED + i, ...r });
    if (!JSON_OUT) process.stderr.write(`\r${m.id} ${i + 1}/${NMATCH}   `);
  }
}
if (!JSON_OUT) process.stderr.write('\r' + ' '.repeat(40) + '\r');
const total = Object.values(perMap).reduce(merge, newBag());

// ---------- derive report numbers from a bag ----------
const pct = (a, b) => b ? +(100 * (a || 0) / b).toFixed(1) : null;
const per = (a, b) => b ? +((a || 0) / b).toFixed(2) : null;
const sub = (c, pre) => Object.fromEntries(Object.keys(c).filter(k => k.startsWith(pre)).map(k => [k.slice(pre.length), c[k]]).sort((a, b) => b[1] - a[1]));
function utilReport(c) {
  const R = c.rounds || 0, u = k => c['u.' + k] || 0, out = { thrownPerRound: {}, blindThrowPct: pct(u('blind'), u('popAll')), overCrates: u('over'), overCratesPctOfPopped: pct(u('over'), u('popAll')), wallbangKills: u('wbKills'), wallbangKillPct: pct(u('wbKills'), c.kills) };
  for (const t of ['flash', 'frag', 'molly', 'smoke']) {
    const a = u(t + '.thrown.atk'), d = u(t + '.thrown.def');
    out.thrownPerRound[t] = { atk: per(a, R), def: per(d, R), total: per(a + d, R), n: a + d };
    out[t + 'BlindThrowPct'] = pct(u(t + '.blind'), u(t + '.pop'));
    out[t + 'OverCrates'] = u(t + '.over');
  }
  out.frag = { popped: u('frag.pop'), enemyDmgAvg: per(u('frag.enemyDmg'), u('frag.pop')), teamDmgAvg: per(u('frag.teamDmg'), u('frag.pop')), kills: u('frag.kills'), killsPerFrag: per(u('frag.kills'), u('frag.pop')) };
  out.molly = { popped: u('molly.pop'), fizzled: u('molly.fizzled'), enemyDmgAvg: per(u('molly.enemyDmg'), u('molly.pop')), teamDmgAvg: per(u('molly.teamDmg'), u('molly.pop')), kills: u('molly.kills') };
  out.flash = { popped: u('flash.pop'), enemyBlindsPerFlash: per(c['flash.enemy'], u('flash.pop')), teamBlindsPerFlash: per(c['flash.team'], u('flash.pop')), selfBlindsPerFlash: per(c['flash.self'], u('flash.pop')) };
  out.smoke = { popped: u('smoke.pop'), blockedPct: pct(u('smoke.blocked'), u('smoke.pop')), avgBlockedPairSecs: per(u('smoke.pairSecs'), u('smoke.pop')) };
  return out;
}
function report(c) {
  const win = sub(c, 'win.'), R = c.rounds || 0;
  return {
    matches: c.matches || 0, rounds: R, unfinished: c.unfinished || 0,
    avgRoundSec: per(c.liveSecs, R), ticksPerSec: Math.round((c.ticks || 0) / ((c.wallMs || 1) / 1000)), wallPerMatchSec: per((c.wallMs || 0) / 1000, c.matches),
    atkWinPct: pct(c.atkWins, R),
    winReasonPct: Object.fromEntries(Object.entries(win).map(([k, v]) => [k, pct(v, R)])),
    plantRatePct: pct(c.planted, R), postPlantAtkWinPct: pct(c.postPlantAtkWin, c.planted), retakeSuccessPct: pct(c.retakeWin, c.planted),
    teamNadeDmgPerRound: per(c.teamNadeDmg || 0, c.rounds), teamKills: c.teamKills || 0,
    chargeDeaths: { guards: c['charge.guardDeaths'] || 0, attackers: c['charge.atkDeaths'] || 0 },
    flashesPerRound: { enemy: per(c['flash.enemy'], R), team: per(c['flash.team'], R), self: per(c['flash.self'], R) },
    flashBlinds: { enemy: c['flash.enemy'] || 0, team: c['flash.team'] || 0, self: c['flash.self'] || 0 },
    tradeRatePct: pct(c.trades, c.kills), kills: c.kills || 0,
    eco: sub(c, 'eco.'), avgMoneyUnspentAtGo: per(c.moneyLeftSum, c.moneyLeftN),
    pistol: { bots: c.pistolBots || 0, boughtNothingPct: pct(c.pistolNoBuy, c.pistolBots) },
    saves: { count: c.saves || 0, perRound: per(c.saves, R), teamStillWonPct: pct(c.saveTeamWon, c.saves) },
    tactics: Object.fromEntries(['pushA', 'pushB', 'split', 'fake'].map(t => [t, { rounds: c['tac.' + t + '.n'] || 0, atkWinPct: pct(c['tac.' + t + '.w'], c['tac.' + t + '.n']) }])),
    firmCall: { accuracyPct: pct(c.firmRight, c.firmAtPlantN), noCallBeforePlantPct: pct(c.noFirmAtPlant, c.firmAtPlantN), plants: c.firmAtPlantN || 0 },
    secsGoToFirstFirm: per(c.firstFirmSum, c.firstFirmN), secsGoToFirstSoft: per(c.firstSoftSum, c.firstSoftN),
    firmCallRoundsPct: pct(c.firstFirmN, R), softCallRoundsPct: pct(c.firstSoftN, R),
    fake: { rounds: c.fakeRounds || 0, bitPct: pct(c.fakeBit, c.fakeRounds), atkWinPctBit: pct(c.fakeBitW, c.fakeBit), atkWinPctNoBit: pct(c.fakeNoBitW, c.fakeNoBit), atkWinPct: pct(c.fakeW, c.fakeRounds) },
    guardsAtPlant: { nearSite900: per(c.plantGuardsNear, c.plantN), alive: per(c.plantGuardsAlive, c.plantN) },
    intelFlipsPerRound: per(c.flips, R),
    utility: utilReport(c),
    gunsAtGo: sub(c, 'gun.'), killsByWeapon: sub(c, 'kw.'), killsByPersona: sub(c, 'kp.'),
  };
}
function calibration(samples) {
  const stats = ss => {
    const n = ss.length; if (!n) return { n: 0, brier: null, logLoss: null };
    let br = 0, ll = 0; const e = 1e-6;
    for (const s of ss) { br += (s.p - s.y) ** 2; const q = Math.min(1 - e, Math.max(e, s.p)); ll -= s.y ? Math.log(q) : Math.log(1 - q); }
    return { n, brier: +(br / n).toFixed(4), logLoss: +(ll / n).toFixed(4) };
  };
  const buckets = Array.from({ length: 10 }, (_, i) => ({ lo: i / 10, hi: (i + 1) / 10, n: 0, sumP: 0, sumY: 0 }));
  for (const s of samples) { const b = buckets[Math.min(9, Math.floor(s.p * 10))]; b.n++; b.sumP += s.p; b.sumY += s.y; }
  return {
    oddsK: ODDS.K,
    overall: stats(samples), prePlant: stats(samples.filter(s => !s.post)), postPlant: stats(samples.filter(s => s.post)),
    buckets: buckets.map(b => ({ lo: b.lo, hi: b.hi, n: b.n, meanPred: b.n ? +(b.sumP / b.n).toFixed(3) : null, actual: b.n ? +(b.sumY / b.n).toFixed(3) : null })),
  };
}
const cal = calibration(calSamples);
const out = { args: { matches: NMATCH, seed: SEED, mode: MODE, map: mapArg, maxRounds: MAXR || null }, overall: report(total), perMap: Object.fromEntries(Object.entries(perMap).map(([k, v]) => [k, report(v)])), matchLog, calibration: cal };
if (JSON_OUT) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }

// ---------- table output ----------
function printCal() {
  console.log(`\nwinChance calibration (oddsK=${cal.oddsK}, 1 s samples, attacker win prob vs attackers won round)`);
  console.log('bucket'.padEnd(11) + 'n'.padStart(7) + 'meanPred'.padStart(10) + 'actual'.padStart(9) + '  diff');
  for (const b of cal.buckets) console.log((b.lo.toFixed(1) + '-' + b.hi.toFixed(1)).padEnd(11) + String(b.n).padStart(7) + f(b.meanPred).padStart(10) + f(b.actual).padStart(9) + (b.n ? '  ' + (b.meanPred - b.actual >= 0 ? '+' : '') + (b.meanPred - b.actual).toFixed(3) : ''));
  for (const [k, l] of [['overall', 'overall'], ['prePlant', 'pre-plant'], ['postPlant', 'post-plant']]) console.log(`${l.padEnd(11)} n=${cal[k].n}  brier=${f(cal[k].brier)}  logLoss=${f(cal[k].logLoss)}`);
}
const names = ['ALL', ...Object.keys(perMap)], reps = [out.overall, ...Object.keys(perMap).map(k => out.perMap[k])];
const W = Math.max(10, ...names.map(n => n.length + 2));
const f = v => v === null || v === undefined ? '-' : String(v);
const row = (label, fn) => console.log(label.padEnd(26) + reps.map(r => f(fn(r)).padStart(W)).join(''));
const kv = o => Object.entries(o).map(([k, v]) => k + ' ' + v).join('  ');
if (CAL_ONLY) { printCal(); process.exit(0); }
console.log(`mode=${MODE} seed=${SEED} matches/map=${NMATCH}` + (MAXR ? ` maxRounds=${MAXR}` : ''));
console.log(''.padEnd(26) + names.map(n => n.padStart(W)).join(''));
row('matches', r => r.matches); row('rounds', r => r.rounds); row('unfinished matches', r => r.unfinished);
row('avg round time (s)', r => r.avgRoundSec); row('sim ticks/s (wall)', r => r.ticksPerSec); row('wall s / match', r => r.wallPerMatchSec);
row('attacker round win %', r => r.atkWinPct);
for (const k of ['exploded', 'defused', 'elimination', 'time']) row('  win by ' + k + ' %', r => r.winReasonPct[k] ?? 0);
row('plant rate %', r => r.plantRatePct); row('post-plant atk win %', r => r.postPlantAtkWinPct); row('retake success %', r => r.retakeSuccessPct);
row('team grenade dmg /rnd', r => r.teamNadeDmgPerRound); row('team kills', r => r.teamKills);
row('charge deaths: guards', r => r.chargeDeaths.guards); row('charge deaths: attackers', r => r.chargeDeaths.attackers);
row('flash enemy blinds /rnd', r => r.flashesPerRound.enemy); row('flash team blinds /rnd', r => r.flashesPerRound.team); row('flash self blinds /rnd', r => r.flashesPerRound.self);
row('trade rate %', r => r.tradeRatePct); row('avg $ unspent at go', r => r.avgMoneyUnspentAtGo);
row('pistol: bought nothing %', r => r.pistol.boughtNothingPct);
row('saves (count)', r => r.saves.count); row('  team still won %', r => r.saves.teamStillWonPct);
for (const t of ['pushA', 'pushB', 'split', 'fake']) row('atk tac ' + t + ' win %', r => (r.tactics[t].atkWinPct ?? '-') + ' (' + r.tactics[t].rounds + ')');
row('firm call = plant site %', r => r.firmCall.accuracyPct); row('plants, no firm call %', r => r.firmCall.noCallBeforePlantPct);
row('go->1st firm call (s)', r => r.secsGoToFirstFirm); row('go->1st soft call (s)', r => r.secsGoToFirstSoft);
row('fake rounds', r => r.fake.rounds); row('  fake bit %', r => r.fake.bitPct); row('  atk win % | bit', r => r.fake.atkWinPctBit); row('  atk win % | no bit', r => r.fake.atkWinPctNoBit);
row('guards near site @plant', r => r.guardsAtPlant.nearSite900); row('guards alive @plant', r => r.guardsAtPlant.alive);
row('intel flips /rnd', r => r.intelFlipsPerRound);
console.log('\nutility');
for (const t of ['flash', 'frag', 'molly', 'smoke']) for (const s of ['atk', 'def']) row('  ' + t + ' thrown/rnd ' + s, r => r.utility.thrownPerRound[t][s]);
row('  frag dmg enemy /frag', r => r.utility.frag.enemyDmgAvg); row('  frag dmg team /frag', r => r.utility.frag.teamDmgAvg); row('  frag kills (total)', r => r.utility.frag.kills);
row('  molly dmg enemy /molly', r => r.utility.molly.enemyDmgAvg); row('  molly dmg team /molly', r => r.utility.molly.teamDmgAvg); row('  molly kills (total)', r => r.utility.molly.kills);
row('  flash enemy >1s /flash', r => r.utility.flash.enemyBlindsPerFlash); row('  flash team >1s /flash', r => r.utility.flash.teamBlindsPerFlash); row('  flash self >1s /flash', r => r.utility.flash.selfBlindsPerFlash);
row('  smoke blocked a sight %', r => r.utility.smoke.blockedPct); row('  smoke pair-secs /smoke', r => r.utility.smoke.avgBlockedPairSecs);
row('  thrown blind (no los) %', r => r.utility.blindThrowPct);
for (const t of ['flash', 'frag', 'molly', 'smoke']) row('    blind % ' + t, r => r.utility[t + 'BlindThrowPct']);
row('  over crates (count)', r => r.utility.overCrates); row('  over crates % popped', r => r.utility.overCratesPctOfPopped);
row('  wallbang kills', r => r.utility.wallbangKills); row('  wallbang kills % kills', r => r.utility.wallbangKillPct);
console.log('\nflash blinds >1s (totals)   ' + names.map((n, i) => `${n}: ${kv(reps[i].flashBlinds)}`).join(' | '));
console.log('eco calls (team-rounds)     ' + kv(out.overall.eco));
console.log('kills by weapon             ' + kv(out.overall.killsByWeapon));
console.log('kills by persona            ' + kv(out.overall.killsByPersona));
console.log('\nper match wall time (s): ' + matchLog.map(m => (m.wallMs / 1000).toFixed(1) + (m.over ? '' : '!')).join(' '));
printCal();
