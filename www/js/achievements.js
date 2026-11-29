// Flash Attack — achievements and badges. Each achievement pays coins once and unlocks a badge you can wear.
// ctx: { P (profile), S (settings), INV (inventory), RK (ranked), sum (match summary, if any), g (finished game, if any) }

const done = ([x, n]) => x >= n;
export const ACH = [
  { id: 'first_win', name: 'First Blood', desc: 'Win a match', code: '1ST', color: '#5cf08a', reward: 100, check: c => c.sum && c.sum.won },
  { id: 'graduate', name: 'Graduate', desc: 'Finish training', code: 'EDU', color: '#39b98a', reward: 100, check: c => !!c.S.tutorialDone },
  { id: 'sharp', name: 'Sharpshooter', desc: '40%+ accuracy in a match (30+ shots)', code: '40%', color: '#3aa8ff', reward: 200, check: c => c.g && c.g.player.shots >= 30 && c.g.player.hits / c.g.player.shots >= .4 },
  { id: 'ace', name: 'Ace', desc: 'Kill all 4 enemies in one round', code: 'ACE', color: '#ffd23f', reward: 500, check: c => c.sum && c.sum.rounds.some(r => r.k >= 4) },
  { id: 'clutch', name: 'Clutch King', desc: 'Win a 1v3 (or bigger) clutch', code: '1v3', color: '#ff9d2e', reward: 400, check: c => c.g && (c.g.player.bestClutch || 0) >= 3 },
  { id: 'ninja', name: 'Ninja', desc: 'Pull off a ninja defuse', code: 'NIN', color: '#b388ff', reward: 300, check: c => c.P.ninjas >= 1 },
  { id: 'mvp5', name: 'MVP Machine', desc: '5 MVPs in one match', code: 'MVP', color: '#ffd23f', reward: 300, check: c => c.g && c.g.player.mvps >= 5 },
  { id: 'flawless', name: 'Flawless', desc: 'Win a match 7–0', code: '7-0', color: '#ffd23f', reward: 500, check: c => c.sum && c.sum.won && c.sum.score[1] === 0 },
  { id: 'untouch', name: 'Untouchable', desc: 'Win with 3 deaths or fewer', code: 'UNT', color: '#9fdcff', reward: 300, check: c => c.sum && c.sum.won && c.g.player.deaths <= 3 },
  { id: 'comeback', name: 'Comeback Kid', desc: 'Win after trailing by 4+ rounds', code: 'CBK', color: '#5cf08a', reward: 400, check: c => c.sum && c.sum.won && maxDeficit(c.sum.rounds) >= 4 },
  { id: 'hard', name: 'No Mercy', desc: 'Beat Hard bots', code: 'HRD', color: '#ff4d6a', reward: 300, check: c => c.sum && c.sum.won && c.sum.difficulty === 'hard' },
  { id: 'k100', name: 'Centurion', desc: '100 career kills', code: '100', color: '#8dffb0', reward: 300, progress: c => [c.P.kills, 100] },
  { id: 'k500', name: 'Executioner', desc: '500 career kills', code: '500', color: '#ff4d6a', reward: 800, progress: c => [c.P.kills, 500] },
  { id: 'backstab', name: 'Backstabber', desc: '10 backstabs', code: 'STB', color: '#c9cfe0', reward: 300, progress: c => [c.P.backstabs, 10] },
  { id: 'demo', name: 'Demolition', desc: 'Plant 25 charges', code: 'BMB', color: '#ff7a1a', reward: 250, progress: c => [c.P.plants, 25] },
  { id: 'defuser', name: 'Bomb Squad', desc: 'Defuse 15 charges', code: 'DEF', color: '#3aa8ff', reward: 250, progress: c => [c.P.defuses, 15] },
  { id: 'blinder', name: 'Flashbang Pro', desc: 'Flash 50 enemies', code: 'FLS', color: '#eafcff', reward: 250, progress: c => [c.P.blinds, 50] },
  { id: 'pyro', name: 'Pyromaniac', desc: '10 grenade kills', code: 'PYR', color: '#ff7a1a', reward: 250, progress: c => [(c.P.wkills.frag || 0) + (c.P.wkills.molly || 0), 10] },
  { id: 'world', name: 'Globetrotter', desc: 'Win on all 5 maps', code: 'MAP', color: '#3aa8ff', reward: 400, progress: c => [Object.values(c.P.maps).filter(m => m.won > 0).length, 5] },
  { id: 'fashion', name: 'Fashionista', desc: 'Own 15 cosmetics', code: 'FSH', color: '#ff9ab1', reward: 200, progress: c => [Math.max(0, c.INV.owned.length - 4), 15] },
  { id: 'gold', name: 'Golden', desc: 'Reach Gold in ranked', code: 'AU', color: '#ffd23f', reward: 300, check: c => c.RK.peak >= 1100 },
  { id: 'diamond', name: 'Diamond Hands', desc: 'Reach Diamond in ranked', code: 'DIA', color: '#7ab8ff', reward: 600, check: c => c.RK.peak >= 1500 },
  { id: 'cupwin', name: 'Cup Winner', desc: 'Win the Weekend Cup', code: 'CUP', color: '#5cf08a', reward: 800, check: c => (c.TR || 0) >= 1 },
  { id: 'master3', name: 'Weapon Expert', desc: 'Reach mastery III with any gun', code: 'XP3', color: '#c0c8d2', reward: 400, check: c => c.PG && Object.values(c.PG.mastery || {}).some(k => k >= 150) },
  { id: 'streak7', name: 'Regular', desc: 'Log in 7 days in a row', code: '7D', color: '#3fd0ff', reward: 300, check: c => c.PG && c.PG.streak.count >= 7 },
  { id: 'pass30', name: 'Track Star', desc: 'Reach tier 30 on the reward track', code: 'T30', color: '#ff6bd6', reward: 1000, check: c => c.PG && c.PG.pass.xp >= 24000 },
  { id: 'champ', name: 'Champion', desc: 'Reach Champion in ranked', code: 'CHP', color: '#ff4d6a', reward: 1000, check: c => c.RK.peak >= 1900 },
];
function maxDeficit(rounds) { let me = 0, them = 0, worst = 0; for (const r of rounds) { r.mine ? me++ : them++; worst = Math.max(worst, them - me); } return worst; }

export const achById = id => ACH.find(a => a.id === id);
export function achProgress(a, ctx) { return a.progress ? a.progress(ctx) : null; }
// unlock anything newly earned; returns the list (caller pays the coins and shows them)
export function evaluate(ctx) {
  const got = [];
  for (const a of ACH) {
    if (ctx.P.ach[a.id]) continue;
    let ok = false;
    try { ok = a.check ? !!a.check(ctx) : done(a.progress(ctx)); } catch (e) { ok = false; }
    if (ok) { ctx.P.ach[a.id] = Date.now(); got.push(a); }
  }
  return got;
}
export const badgeHTML = (a, size = '') => a ? `<span class="badge ${size}" style="--bc:${a.color}" title="${a.name}">${a.code}</span>` : '';
