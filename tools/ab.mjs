// Flash Attack — A/B match test for bot behaviour flags.
// Plays bot-only matches where one team's bots get `ai[FLAG] = true` every round (the team alternates each match,
// and teams swap sides at halftime, so neither side is favoured) and counts match wins for each team.
//   node tools/ab.mjs <flag> [matches=100] [seed=3000]
//   e.g. node tools/ab.mjs noSave 100 3000      (bots that never save vs bots that may)
// Env SAVE_SCALE=<n> scales the bots' save threshold (ai.js SAVE.scale), GO_SCALE=<n> the gaps between players
// going in on a hit (ai.js GO.scale), for both teams.
import { Game } from '../www/js/game.js';
import { MAPS } from '../www/js/maps.js';
import { resetBot, SAVE, GO } from '../www/js/ai.js';
if (process.env.SAVE_SCALE) SAVE.scale = +process.env.SAVE_SCALE;
if (process.env.GO_SCALE) GO.scale = +process.env.GO_SCALE;
const [, , FLAG, N = '100', SEED = '3000'] = process.argv;
if (!FLAG) { console.error('usage: node tools/ab.mjs <flag> [matches] [seed]'); process.exit(1); }
const wins = [0, 0], rounds = [0, 0]; // [without flag, with flag]
for (let i = 0; i < +N; i++) {
  let g;
  const T = i % 2; // the team that gets the flag
  const flag = () => { for (const e of g.ents) if (e.ai && e.team === T) e.ai[FLAG] = true; };
  g = new Game(t => { if (t === 'round') flag(); }, { seed: +SEED + i });
  g.start(i % 4 < 2, MAPS[i % MAPS.length], { banter: false, mode: 'classic' });
  // entity 0 is the "human": make it an ordinary bot so both teams are bots of equal skill
  const p = g.ents[0]; p.isPlayer = false; p.ai = {}; p.persona = 'entry'; g.player = null; resetBot(g, p);
  flag();
  while (!g.over && g.tick < 700000) g.update(1 / 60);
  if (g.over) { wins[g.winner === T ? 1 : 0]++; rounds[0] += g.score[1 - T]; rounds[1] += g.score[T]; }
}
console.log(`${FLAG}: without ${wins[0]} match wins (${rounds[0]} rounds) | with ${wins[1]} match wins (${rounds[1]} rounds)`);
