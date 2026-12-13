# Bot AI: audit and improvement plan

Covers enemy and teammate bots: economy, save/clutch, site defence, the hit and the plant, post-plant and
retakes, utility, perception and gunfights, playing with humans, comms, strategy and difficulty.

---

## 1. What we have today

| Area | Where | What it does now | Main limits |
|---|---|---|---|
| **Economy** | `strategy.js` `recommendEco`, `game.js` `botBuy`, `teamDrops` | Team **average** cash decides ECO / PARTIAL / FULL / FORCE. Forces after the pistol round, at their match point, or after 2 losses in a row. Personas shape buys (sniper→Longshot, support→util, anchor→kit+molly). A rich bot buys the human a rifle, and broke bots ask the human for a drop. | Only looks at the average. Ignores next round's money, guns players kept, enemy money, half and match context. Bots buy **nothing** on pistol rounds. Utility and kits are random rolls. Bots never drop for other bots. |
| **Save vs clutch** | `ai.js` `lastStand`, `hunting` | Only the **last** player alive decides, **once**, with a dice roll weighted by enemy count (plus a time check). Saving means running to a hidden nook away from enemies. The other team hunts savers to take the gun. | Random, not reasoned. Never re-checked. Ignores score, gun value, HP and what the team knows. No team-wide save when 2+ are alive. No real clutch play (it just plays normally). |
| **Site defence** | `applyDefense`, `DEF_SLOTS`, `coverSpots`, `holdSpotFor` | Picks cover spots per site (next to a crate or wall, sees the site, not in the doorway). Claims free spots. Watches about 5–9 tiles down **one** route toward the enemy spawn. Pre-aims where the human has killed them before. Rotators, mid and floater move on `g.intel`. | One entrance per site, so no crossfires. `g.intel` is one global flag that any single sighting sets, so fakes always work. Nobody falls back when outnumbered. Little delaying utility. |
| **Attack / plant** | `pickGoal` (atk), `stageFor`, `hitGo`, `applyAttack` | Push / split / fake. Bots wait just outside the site at their own door, then go together when ready, on contact, if the human is in, or late. Lurker holds the other site. Support pre-flashes and bots smoke the site centre. GO = rush. | No entry order or trading. Plant spot is a random site tile. The carrier runs in with everyone else. No mid-round re-call when the hit stalls. Utility is "centre of site", not the real angles. |
| **Post-plant / retake** | `postSpots`, retake block in `pickGoal`, molly-on-defuse | Raiders hold spots that see the charge and molly a defuse. Guards gather within 780 and then push (or go at 16s). Some guards try a ninja defuse. One flash or frag on the way in. | Guards walk into a charge they can't defuse in time and die in the blast. The retake ignores how many raiders are left and who has a kit. Raiders don't leave the blast radius. No synchronised re-peek. |
| **Utility** | `think()` | Random throws in fights. Retake flash, support pre-flash, smoke on the hit, guard smoke on the watched door, molly on defuse. | **Fight flashes blind the thrower.** No teammate safety check. No real lineups. Bots don't react to enemy utility, apart from walking out of fire. |
| **Perception / combat** | `think()` | 1.8 rad view cone, about 1050 range, smoke and vents block sight. Reaction time depends on skill and on standing still. Aim error, leading the target, burst at range, strafing, anchors hold the angle, knife at point blank. Bots turn toward gunfire within 800. | Bots never hear footsteps. Team knowledge is ad hoc (pings plus global `intel`). Closest enemy is always the target. No cover use, reloading in cover, trading, jiggle or wide peeks. `peekDelay` is never used. |
| **With humans** | `ping`/`reactToPing`, `order`, `swapSite`, `hitGo`, `readHuman`, `read.kills` | Pings (enemy / site / spot), GO / WAIT / SAVE / SITE orders. The hit waits up to 10s for a human. Bots follow a human carrier's site change. Enemy bots learn the human's favourite site and kill spots. | No "follow me" (the `follow` mode and `onme` lines exist but nothing uses them). Bots don't trade or cover the human. Everything assumes one human (`this.player`, `find(o => o.isPlayer)`). |
| **Comms** | `bots.js` `LINES`, `say`, `botCallout` | Lots of good flavour lines. Spot callouts with a count. Death callouts with killer HP. Rate limits. | Places are only "at A / mid / near spawn". Text only, so other bots don't learn from it. No rotation, timer, util or weapon calls. |
| **Strategy** | `autoTactic`, `readHuman` | Random tactic, plus a one-round memory (repeat what won, switch after a loss), plus "they read your favourite site". | No learning across the match. No read on the enemy team's setups or economy. No default / map-control play. No in-game leader. |
| **Difficulty** | `DIFFICULTY`, `skill` | Scales aim error and reaction time only. | Tactics are the same on Easy and Hard. |

The strengths are worth keeping: the plan/stage/hit flow, cover-spot ranking, the hunt-the-saver logic,
danger-weighted pathing, the persona system and the banter.

---

## 2. Bugs and gaps found while reading (fix first)

1. **Fight flashes blind the thrower.** At `ai.js:593-598` the flash is thrown at the target the bot is
   facing, with no `lookAwayT`. `flashBang` blinds anyone facing the pop, so the bot blinds itself for about
   2s at mid range. It also never checks whether teammates will be flashed.
2. **Bots buy nothing on pistol rounds.** At $800, `recommendEco` returns `eco` and `botBuy('eco')` returns
   straight away, so bots skip the vest, the Whisper and the flash.
3. **The last round before halftime isn't treated as all-in.** `resetGear(e, true)` wipes money at the
   swap, so saving in round `swapAfter` throws money away.
4. **Hardcoded rules in `strategy.js`.** `RULES_SWAP = 6` and `theirs >= 6` ignore the mode's settings:
   Wingman uses `swapAfter: 5` and `winScore: 6`, and overtime has its own rules.
5. **Guards die in the blast.** With 2 or more guards alive after the plant, they always go for the
   defuse, even when `b.t < travel + defuse time` (`ai.js:430-439`). Raiders playing the timer 180–420
   units from the charge take blast damage too, and can lose guns they'd otherwise keep.
6. **Guards hear everything.** The footstep rule (`ai.js:548-553`) gives every guard instant knowledge of
   any running raider near a site, even when no guard is close enough to hear it.
7. **One sighting rotates everyone.** `g.intel` is a single value that one sighting within 1300 of a site
   sets, and all rotators commit to it.
8. **The retake ignores the human.** Retake readiness only counts bots.
9. **Kits are a 50% roll per bot**, so a guard team can end up with no kit at all.
10. **Dead code.** `peekDelay`, the `follow` goal mode and the `onme` lines are never used.

---

## 3. Foundations (build these first, everything else uses them)

### 3.1 Team knowledge board (`ai/knowledge.js`)
This replaces `g.intel`, ad-hoc `lastSeen` copying and the instant footstep rule. Each team gets
`g.know[team]`:

```js
{
  tracks: Map<enemyId, { x, y, t, conf, src: 'seen'|'heard'|'callout'|'death'|'nade', hp?, gun?, carrier? }>,
  siteHeat: { A: number, B: number },   // decaying evidence the attack is going to each site
  alive: number, gunsSeen: Set,         // how many enemies are alive, and which guns they've shown
  enemyEco: 'eco'|'force'|'full',       // estimated from loss bonus, what survived and the guns seen
  cleared: Set<areaId>,                 // areas checked recently
}
```
- **Writes:** sightings (straight away for the bot that saw them), **sounds** (see 3.3) and **radio**,
  with a 0.3–0.8s delay before teammates learn it. Humans need time to read comms too.
- **Confidence** decays over time. Old tracks are moved forward toward the enemy's likely goal (along the
  route to the nearest site) so bots pre-aim where the enemy probably is now.
- **Per-site evidence:** count of distinct raiders, whether the charge was seen, weapons. This drives
  rotations (§5) instead of a yes/no flag.

### 3.2 Win-chance estimate (`ai/odds.js`)
One function that the save/clutch logic, retakes, the in-game leader and the debug overlay all share:
```
strength(e)  = effHP(hp, armor) × gunPower(weapon) × (utility bonus) × (position: holding / on the timer)
P(teamA wins) ≈ ΣstrA^k / (ΣstrA^k + ΣstrB^k)     (Lanchester-style, k≈1.5)
then the objective: time left vs time to plant, time left vs time to get there and defuse (kit or not)
```
Tune `k` and the weights with the sim (3.4) so the estimate matches real outcomes. Check it with a
calibration plot: rounds where it says ~30% should be won about 30% of the time.

### 3.3 Sound model
- Bots hear `step` events from anyone running within `RULES.hearing × 0.6`, less through walls (count
  wall tiles along the line). Walking stays silent, which is fair to humans who walk.
- Hearing something writes a `heard` track to the knowledge board and makes the bot turn toward it.
  Sounds also include reloads, defuse or plant starts, jumping into water, doors and breaking planks.

### 3.4 Headless sim and metrics (`tools/sim.mjs`)
`game.js` already loads in Node and is deterministic. Build a runner that plays N bot-only matches per
map with seeds and prints:
- side win rate per map, plant rate, retake success, average round time
- **save quality:** when a bot saved, how often would clutching have won? Compare against
  `odds.js`'s estimate.
- utility: enemies blinded vs **teammates or self** blinded, molly damage, smokes that blocked a real
  sightline
- trade rate (the killer dies within 3s), opening-duel win rate by persona, economy breaks
- **A/B mode:** team 0 runs `brain: 'v2'`, team 1 runs `'v1'`, then swap. Gate each phase on v2 winning
  ≥ 55% without making sides lopsided (keep CT/T balance within about 45–55%).

### 3.5 Debug overlay
A settings toggle (hidden in release). It shows each bot's goal mode, current target, hold or watch
spot, the knowledge board's tracks with confidence, the team's win chance and the leader's current call.
It makes tuning much faster.

---

## 4. Economy

**Replace the average-cash rule with a forward-looking team decision.**

1. **Count what's already bought.** Survivors with rifles count as bought. Compute "cash needed to
   full-buy" per player: rifle + vest + util (+ kit on defence) minus what they already own.
2. **Look one round ahead:** `nextIfLose = money left after this buy + loss bonus(lossStreak+1)`.
   - If an eco now means **every** player can full-buy next round, eco.
   - If a force now still leaves a full buy next round after a loss, force (a free force).
   - Otherwise, partial or eco.
3. **Special rounds** (read from `g.cfg`, no hardcoded 6):
   - **Pistol rounds** (round 1 and `swapAfter+1`): personas pick vest, Whisper + flash, or flash + smoke
     + kit. Fixes bug 2.
   - **Last round of a half** (`round === swapAfter`) and **any round where losing ends the match**:
     spend everything.
   - Our match point: don't force; protect the economy for a second try.
   - Overtime: full buy every round (money is max anyway).
4. **Read the enemy's economy** (`know.enemyEco`): loss streak, guns they kept, guns seen last round.
   - Enemy eco: buy Buzzers and Thumpers (cheap, good kill reward). Guards play aggressive for picks.
     Raiders don't rush into close angles.
   - Enemy full buy and we're broke: a stacked eco (all at one site, Thumpers and Whispers, close fights).
5. **Gear for the whole team, not each bot:**
   - Guarantee kits: at least 1 per 2 guards, given to rotators and retakers first.
   - Share out utility: the support always gets 2 smokes, nobody buys a 3rd molly, a Longshot only if the
     team doesn't already have one.
   - **Bot-to-bot drops:** the richest bot `buyFor`s the poorest when the team calls FULL. During the
     round, a bot with a pistol near a teammate who has spare money asks for a drop, and that teammate
     buys for them in the buy phase.
6. **Bots vote too** (with a human on the team): each bot casts its recommended eco vote and gives one
   short reason on the radio ("Save — we full buy next round"). The human can still out-vote them. This
   also makes the economy easier for new players to understand.

## 5. Site defence

1. **Find all entrances per site** (once per map): flood from the raider spawn, and the site tiles
   reached from outside the site ring are entrances. Group them into 1–3 chokepoints per site with
   a name ("A long", "A short").
2. **Crossfire pairs:** two guards on one site get spots that watch the **same main entrance from angles
   at least 60° apart**, or each watches a different entrance. Score each spot for how much of the site
   and its entrance it covers.
3. **Off-angles and variety:** keep a small per-site rotation of spots. Leave out the spot a guard died
   on in the last 2 rounds (the danger map already has this information). Close angles (Thumper) and
   long angles (Longshot) depend on the gun.
4. **Rotations from evidence:**
   - Single raider seen: **1** rotator moves, and only partway (to a midpoint).
   - 3 or more raiders, the charge seen, or utility landing on a site: the full rotation.
   - The other site goes quiet and we hear a hit there: rotate back.
   - Anchors never leave before the charge is down.
5. **Delay, then fall back:** when the hit arrives, guards on that site throw a molly or smoke at the
   choke. If one guard faces 3 or more raiders, they back off to a retake spot instead of dying 1v3. The
   anchor persona can stay if its odds are reasonable.
6. **Early aggression and info plays:** against an enemy eco or after a read, the mid player or a rotator
   takes an early peek or pushes for a pick, then falls back on contact. Raise how often this happens
   when the human keeps rushing the same way.
7. **New defensive setups:** *retake setup* (0–1 guard on a site, everyone else ready to retake it), and
   *aggressive* (push forward for picks).

## 6. The hit and the plant (attack)

1. **Default / map control** (new tactic): spread to take mid and the entrances, gather information for
   about 30–45s, then the leader (§12) calls the site where the fewest guards were seen.
2. **Entry order and trades** on GO: entry first, **trader 1–1.5s behind at an offset angle**, carrier
   third, support throwing. If the entry dies, the trader swings straight away at the killer's position
   (taken from the knowledge board).
3. **Execute utility from real lineups:**
   - Per site, compute the guard spots that can see each entrance (`coverSpots(def)` with line of sight
     to the entrance). Those are the smoke and molly targets.
   - **Lineup solver:** at map load, run the actual `stepNades` physics from staging tiles and search
     throw angle and power until the nade lands within 40 units of each target. Store the results. Bots
     then throw over walls from safety instead of needing line of sight to the target.
   - Timing: smokes at GO−2s, molly on the deepest spot at GO−1s, flash at GO, entry swings at GO+0.9s.
4. **Plant spot choice:** score site tiles by cover between the tile and the guards' retake entrances,
   how many of our post-plant spots can see it, and distance from the entrance. Use a **safe plant**
   behind a crate when the site isn't cleared, and an **open plant** when it's clear (watched from long
   range).
5. **Carrier discipline:** the carrier stays behind the entry and never peeks first. When the carrier
   dies, the nearest trader picks it up under cover. If a human lurker carries it, a bot asks "Drop the
   charge?"
6. **Re-call a stalled hit:** if 2 have died with no kills and more than 45s are left, the leader calls a
   rotate through the safest route (using the danger map) or regroups. After an early pick elsewhere, hit
   the weakened side.
7. **Lurker 2.0:** listens for rotations, calls them ("Two rotating from B"), then hits rotators from
   behind or goes for the late flank plant.
8. **Contact play** (new tactic): walk silently to the site and go on first contact. This works well now
   that bots hear footsteps.

## 7. Post-plant and retakes

**Raiders after the plant**
- Post-plant spots form crossfires around the charge, and at least one covers each retake entrance.
- **Play the timer:** don't peek when the odds or the clock favour us. Hold, listen, and only swing on the
  defuse sound, all together (the "synchronised re-peek").
- Move out of the 420 blast radius in the last 3s (keeps the guns).
- Utility: molly on the defuse (already done), frag on a heard defuser, smoke the charge to block a stick
  defuse when they have no kit and time is low.

**Guard retakes**
- Plan from `odds.js`: raiders alive (from the knowledge board), time left, kits, our utility.
  - If it can't be defused in time, **everyone saves or leaves the blast radius**. Fixes bug 5.
  - If it's winnable: gather at **1–2 entrances** (not everyone at one door), then dump utility (smoke the
    post-plant spots, molly the common hides, flash, then swing).
- **Kit holder defuses, everyone else covers.** Without a kit and with little time, clear first and then
  defuse.
- **Fake defuse:** tap the defuse for 0.3s to bait a peek while pre-aiming the likely spot, then defuse
  properly.
- **Stick:** if the last raider is low and the defuse finishes before they can get there, stick the
  defuse. Count the human toward retake readiness (bug 8).
- Retakes mode gets all of this for free.

## 8. Save vs clutch

Replace the dice roll with a value decision that is **re-checked every second, with hysteresis**.

```
EV(play)  = P(win) × roundValue  −  (1 − P(win)) × gearLoss
EV(save)  = gearValue × nextRoundImpact   (how much saving changes next round's buy)
roundValue: + a lot at match point or the last round of a half, + loss-bonus swing,
            + the plant bonus (the 600 team plant bonus makes a raider plant worth it even if lost)
```
- **Works for 2 or more players too:** a 2v4 with 20s left and no plant leads to a team save call.
- **Never save** a pistol, at match point, in the last round of a half, or when next round is a full buy
  either way.
- **Change mind:** a saver re-commits if the odds jump (an enemy is revealed at 10 HP, a guard alone on
  the defuse with no kit). A clutcher bails if the clock or HP make it hopeless.
- **Human in the decision:** if a bot decides to save, it says why ("3 left, no time — saving"). If the
  human is the last one alive, dead bots act as coaches: "Save it, they're 3 with rifles" or "Go, he's
  20 HP at B". The human's SAVE / GO orders always win.

**Clutch play (new behaviour in a 1vN):**
- **Fight one at a time:** pick routes and spots that only one known enemy can see at once (score with
  line of sight to the knowledge-board tracks).
- **Walk silently** and use sound and teammates' death callouts.
- **Time:** raider post-plant, hide and wait for the defuse sound. Guard pre-plant, go to where they'll
  plant. Guard post-plant with a kit, fake defuse.
- **Ninja plant:** if all known enemies are at the other site, sneak to the empty site.

## 9. Utility

1. **Fix fight flashes:** pick a pop point near the enemy, set `throwAng` and the look-away the same way
   the retake flash already does. Prefer **bounce flashes**: search the angle with the lineup physics so
   the flash pops where the enemy sees it and the thrower doesn't.
2. **Teammate safety check** before any throw. Friendly fire rule: bullets never hit teammates; flashes,
   frags and molotov fire hit everyone (the thrower takes half frag and fire damage). So: no flash a
   teammate is facing, no frag popping within 290 of a teammate, no molotov landing on one, and no
   strafing into fire mid-fight. *(Done in Phase 0, using a throw predictor that copies the grenade physics.)*
3. **Guards' delay utility:** molly or frag the choke on a confirmed hit, smoke the long sightline.
4. **Raiders' execute utility:** see §6.3. Smoke crossings over long sightlines while moving.
5. **Wallbangs:** shoot through planks, crates and doors at a high-confidence heard or callout track
   (guns already have `pen`).
6. **React to enemy utility:** turn away from a flash seen in flight within the view cone (the delay
   depends on skill). Don't push blind through smoke, hold the exit instead. Step away from a frag
   landing nearby. Spray into smoke at a heard track.
7. **Save utility on eco** and keep at least 1 flash for the retake.

## 10. Perception and gunfights

1. **Target choice:** score threats as *aiming at me* + *distance* + *low HP* + *planter or defuser* +
   *already engaged by a teammate (crossfire)*, instead of just the nearest.
2. **Peeking:** use `peekDelay`. Snipers **jiggle peek** (show for a moment to bait a shot). Rifles
   **wide swing** against a known close angle. **Don't re-peek the same angle**; reposition first.
3. **Cover:** reload only when no track can see you, otherwise back into the nearest tile without line of
   sight first. Back off when hurt and outnumbered. Sit behind crates while holding.
4. **Trading:** each bot keeps within about 250 of a buddy at an offset angle while moving together. When
   a teammate dies close by, refrag their killer's position straight away.
5. **Hold vs push:** when a track is coming toward you, hold the angle (anchor-style) instead of strafing
   into the open.
6. **Spray and first shot:** tap at long range, spray close; Hammer setups hold a choke and pre-spray it.

## 11. Teammates and human players

1. **FOLLOW ME order** (uses the dead `follow` mode and `onme` lines): 1–2 bots follow the human at
   an offset and **look where the human isn't looking** (cover their back and flank).
2. **Trade and support the human:** a bot stays in trade range of the human during hits. When the human
   dies, the nearest bot refrags. If the human carries the charge, bots clear the site ahead and cover the
   plant.
3. **Fit around the human's habits as a teammate:** track where they play (the same idea as `read`, but
   for teammates). If they always lurk, the bots run a 3-player hit. If they always anchor B, the other
   guards spread elsewhere.
4. **More ping-wheel requests:** "hold here", "flash for me" (the support throws a lineup at that spot),
   "smoke this", "drop me a gun", "give me the charge", "rotate". Bots acknowledge, or say why not
   ("No smokes left").
5. **More than one human:** replace `this.player` and `find(o => o.isPlayer)` in `readHuman`,
   `teamDrops`, `hitGo`, `watchHuman`, `banterKill` and `ping` acks with per-team lists of humans. Reading
   habits is tracked per human. Orders come from the most recent human caller, and bots wait for all
   humans in `hitGo`.
6. **Enemy bots vs humans:** keep the current reads and make them deeper. Learn the human's favourite
   **hold spots** and **routes** too, and use them for lineups (molly where the human always sits).
   Clear the human's favourite spots on purpose and taunt about it ("Same spot again?").

## 12. Communication and strategy

**Comms**
- **Named callouts per map:** add a `callouts` list of `{ name, rect }` regions to `maps.js`, or derive
  them from the chokepoint grouping in §5.1. Then "One at A long", not "One at A".
- **Structured radio:** every `say` carries a data payload (`{ kind, pos, count, hp, gun }`) that writes
  to the knowledge board (§3.1) after the delay. Bots learn from comms just like a human does.
- **New call types:** rotations ("2 rotating to B"), weapons ("Longshot at mid"), damage ("Hit him for
  60, he's at B door"), timer ("No time without a kit"), "Reloading", "Flashing out", "Charge spotted A".
- **Priority queue:** important calls (charge spotted, defuse, low time) replace flavour lines when the
  radio is busy.

**Strategy**
- **In-game leader (IGL):** one bot per team (the highest skill, or the support) owns mid-round calls and
  explains them on the radio. A human's order always overrides.
- **Learning over the match:** a Thompson-sampling bandit over (tactic × site) for each side, updated
  with round results and **what we saw** (stack spotted at A means lower odds for A). This replaces the
  one-round memory in `autoTactic`.
- **Read the opposing team**, not just the human: their early-round setups (how many seen at each site in
  the first 30s), rush frequency and economy.
- **Score and time context** feeds the leader and the economy: our match point vs theirs, half end,
  momentum.

## 13. Difficulty

Split difficulty into **aim** (the existing `skill`) and **brain** (a tactics tier):
- **Easy:** no lineups, slow rotations, no trading or jiggle peeks, uses little utility, never wallbangs.
- **Normal:** most systems, with slower reactions to information.
- **Hard:** everything, with radio information shared faster.
- Teammates get Normal brain by default and **Smart** as an option, so good teammates don't make the
  enemy harder.

---

## Phase 0 status (done)

Bugs 1–9 are fixed. Bug 10 (unused code) is left for the phases that use it: FOLLOW ME in Phase 5 and
peeking in Phase 3. `tools/sim.mjs` (headless runner) and the `?botdebug` / F9 overlay are in. While
fixing bug 2 the sim showed an old rule forcing a buy after every 2 losses. Once bots spent their pistol
money, that rule kept losing teams broke, so Phase 2's forward-looking eco rule was brought forward:
- full buy if affordable, counting guns kept from last round
- on a losing run, save if that guarantees a full buy next round
- force only on pistol rounds, the last round of a half, or when a loss ends the match

Friendly fire was also changed: frags and molotov fire now hurt teammates (bullets still don't). Kill
credit and kill reward already ignore team kills.

Same seeds, 100 matches, before → after:

| Metric | Before | After |
|---|---|---|
| Thrower blinded by own flash, per round | 0.89 | 0.01 |
| Teammates blinded, per round | 1.44 | 0.20 |
| Enemies blinded, per round (unsafe flashes are held back) | 2.13 | 1.39 |
| Deaths in the charge blast (guards / raiders) | 3 / 20 | 0 / 0 |
| Pistol rounds with no purchase | 100% | 0% |
| Grenade damage to teammates, per round (new rule) | n/a | 1.22 |
| Team kills from grenades (new rule) | n/a | 11 in 1194 rounds |
| Retake success | 27.8% | 29.9% |
| Attacker round win % | 48.4 | 51.1 |

## Phase 1 status (done)

`www/js/knowledge.js` gives each team a board of enemy tracks, with source, confidence that fades over
time, HP from death callouts, and whether that enemy carries the charge.
- **Radio delay:** the bot that sees or hears something reacts at once. Teammates learn it over the radio
  0.3–0.8s later (sightings, callouts, death calls).
- **Hearing:** every bot hears running footsteps (288 units through walls, 480 in the open), gunfire and
  grenades. It turns to the sound, keeps an eye on it while holding, and passes on a rough position.
- **Rotation calls from the board:**
  - Soft call (the mid player and the floater go and look): any raider within 1100 of a site, counted
    toward the nearer site only.
  - Firm call (rotators commit): 2 raiders within 800, or the charge carrier, or every raider still alive.
  - A firm call only switches site when the other site's evidence is stronger, so stale info can't flip it.
- **Target choice:** whoever is aiming at the bot, planting or defusing, closest or known to be hurt. Bots
  stick with their current target and lean toward a target a teammate is already shooting.
- **Debug overlay:** draws each team's tracks (`?` marks a heard one).

Same seeds, 100 matches, Phase 0 → Phase 1:

| Metric | Phase 0 | Phase 1 |
|---|---|---|
| Guards' firm call flips per round | 0.69 | 0.35 |
| Fakes that worked on the guards | 88.9% | 85.0% |
| Firm call = plant site | 80.0% | 78.2% |
| Plants with no firm call | 12.0% | 17.8% |
| Average round length | 48.3s | 41.9s |
| Attacker round win % | 51.1 | 53.9 |

Guards call a little later and slightly less often. That's expected: they no longer get instant
footsteps they couldn't hear, and calls wait for the radio.

A tried variant used one 1100 radius for both calls. It gave 81.8% accuracy but raised attackers to
58.6%, because rotators left their sites for raiders seen in mid, so it was dropped. Wingman (50
matches) runs clean.

## Phase 2 status (done)

**Win chance** (`www/js/odds.js`):
- **Fight strength:** effective HP (armour counts) × gun quality (+ utility), compared Lanchester-style.
- **Objective clock:** before the plant, time to get the charge to a site. After it, whether a guard can
  still reach the charge and finish the defuse.
- **Tuned with the sim's calibration table:** K = 2 before the plant and 3 after it, guards get a ×1.15
  edge before the plant, results are capped to 3–97%.
- **Results:** Brier score (lower is better) after the plant went from 0.103 to about 0.075. Before the
  plant it's 0.17–0.185.
- **Bots only use what their team knows.** Enemy HP comes from callouts, otherwise full. Guns and armour
  match our own team unless the economy guess says they're saving. Guards don't know the attackers'
  plan or where an unseen carrier or a dropped charge is.

**Save vs clutch** (`standFor` in `ai.js`):
- **The decision:** every bot re-checks it each second. It saves only when outnumbered or out of time,
  and only if the win chance is below a threshold. The threshold rises with the gun's value and falls
  when it could rebuy the gun anyway, at our match point, or after a plant. It goes back in only once the
  odds are clearly better (+0.15).
- **Never save:** a gun under $1500, in retakes, in the last round of a half, when losing ends the match,
  or after a human's GO.
- **Clutch play:**
  - sneak near known enemies when the clock allows
  - back off when two or more enemies can see you
  - a lone guard holds the site the team called
  - a lone guard with time fakes the defuse once
  - a last raider with the charge switches to the empty site
- **Coaching:** when a human is the last one alive, a dead bot tells them to save or go, quoting a hurt
  enemy's HP if known.

**Economy** (Sonnet agent, reviewed):
- **Reading the enemy:** a guess at the enemy's economy built only from public information (round, loss
  bonus, survivors' guns, the guess carried over from last round).
- **Buys:** SMGs against a team on a save round, at most one Longshot and two molotovs per team, a flash
  for every bot on a full buy.
- **Teammates:** bots buy guns for gunless teammates.
- **Radio:** the buy call is explained when a human is on the team. The shop allows only 1 smoke each,
  so the support gets 1, not 2.

**Measured honestly:**
- **Save A/B:** bots that may save vs bots that never do (`tools/ab.mjs noSave`, 400 matches per
  setting). The saving team won 47–50% at every threshold scale (0.5, 1, 2), which is no measurable
  match-win effect either way. The value is that saves now look sensible instead of being random rolls.
  - The economy guess was first used to assume rifles on every unseen enemy. That doubled saves and lost
    more matches (88 vs 112 of 200), so it's only trusted when it says the enemy is saving.
- **Clutch play:** 524 clutch situations in 40 matches, 23% won. Back-offs, sneak plants (35) and fake
  defuses (6) all trigger.
- **Attacker round win rose to 56.6%** (Phase 1: 53.9%). Guards now walk away from lost retakes, so 12.5%
  of rounds end in an explosion. Phase 3's retake planning should win some of these back. Wingman: 39.9%.

## Phase 3 status (done)

**Behaviour** (`ai.js`):
- **Entry and trade order on a hit:** the entry player goes first, support 0.5s later, traders 1s later,
  and the charge carrier last (2s) once someone's on the site.
- **Post-plant crossfire:** raiders take spots around the charge at least ~60° apart. If they have no
  molotov for a defuse, they frag the defuser.
- **Retake plan:**
  - The defuser is whoever has a kit, else the nearest guard.
  - The others clear and cover from spots that can see the charge.
  - The defuser waits in cover while raiders are known near the charge, unless time is short or it's
    alone.
  - A defuser keeps defusing (sticks) while a teammate covers the charge and no enemy is within 300.
- **Delay and fall back:**
  - A guard molotovs the doorway it watches once the attack is called on its site and raiders are known
    near that doorway.
  - A guard alone on a site that 3 or more raiders are hitting (anchors: 4) falls back about 11 tiles
    toward its spawn to play the retake.
- **Peek delay:** a holder that loses sight of an enemy waits its peek delay before swinging back out.

**Map analysis** (`www/js/mapinfo.js`, Sonnet agent, reviewed):
- **What it computes:** site entrances (grouped, named, raider-side or guard-side, distance from each
  spawn), ranked plant spots, and watch points.
- **Finding:** on all five maps the sites are open rooms, so most "entrances" are slices of open floor,
  not doorways, and site tiles almost never have cover next to them.
- **Used for:**
  - guards on a site watching different raider entrances
  - retakes gathering outside the guards' two quickest ways in
- **Not used:** ranked plant spots lost their A/B (47.7% over 400 matches), so carriers still plant on a
  random tile.

**Measured honestly** (match wins, `tools/ab.mjs`, team with the feature vs the same bots without it):

| Feature | Matches | With the feature won |
|---|---|---|
| Retake plan (defuser + cover + stick) | 400 | 50.5% |
| Fall back when outnumbered | 400 | 50.7% |
| Entry/trade order (current waits) | 800 | 49.7% (half the waits: 47.0% of 400) |
| Guards watch different entrances | 800 | 51.0% |
| Retake gathers at guard-side entrances | 800 | 51.6% |

None of these makes bots measurably stronger against other bots: all are within noise of 50%. They are
kept because they're what a coordinated team does and they cost nothing.

Round-level effect, Phase 2 → Phase 3 on the same 100 matches:
- attacker round win 56.6% → 54.8% (back inside the 45–55% band)
- plant rate 52% → 54%
- retake success 28.2% → 27.4% (unchanged within noise)
- trade rate ~18% (unchanged)

Wingman, Retakes mode and a browser match all run clean.

Each feature has a per-bot off switch for A/B testing (`noRetakePlan`, `noFallback`, `noGoOrder`,
`noWatchSplit`, `noRetakeStage`, plus `noSave` from Phase 2). `SAVE.scale` and `GO.scale` are tuning
knobs.

## Site redesign (between Phases 3 and 4)

`www/js/maps.js` (Sonnet agent, reviewed against before and after renders of every map):
- **Changes:** all ten bomb sites gained 2–5 crates on or touching the site, and short walls, pillars or a
  plank wall at their edges. Wide open edges became 2–4 tile gaps.
- **Constraints held:** spawns, map size, vents, doors and drops are untouched. Every walkable tile is
  still reachable from both spawns, and routes changed by at most 5%.
- **mapinfo results:** top plant spots now have cover (before, almost all were 0), and entrances are
  mostly 2–4 wide instead of 4–6.

## Phase 4 status (done)

**Step 1: grenades fly in an arc** (`game.js` newNade / stepNade / unstickNade):
- **Height:** follows a parabola from hand height (28) up to a peak of 51–84 depending on throw strength,
  and lands after 0.46–0.75 s.
- **What it clears:** above crate height (30) a grenade passes over crates; walls, planks and doors
  always stop it. Coming down over a crate, it rests on top, and when it goes off it acts from the floor
  beside the crate.
- **Range unchanged:** throws go as far as they did before.
- **Drawing:** airborne grenades are drawn raised, with a floor shadow. Replays record heights in a
  separate list, so older replays still play.
- **Bot prediction:** `ai.js` predictNade runs the same stepNade, with 0 error over 442 real throws.

**Throw finder** (`findThrow`):
- searches throw angles (±50°) and strengths through the exact predictor, coarse then fine
- finds banked and lobbed throws with no line of sight
- cached per tile pair, with fresh searches rationed to one per game tick

**Utility uses:**
- **Attack execute:** in the beat after GO, a waiting raider smokes the guard spot covering its way in,
  or molotovs the deepest guard spot (each spot once per hit). The old site smoke is the fallback.
- **Guards:** delay molotovs and doorway smokes thrown via lineups, no line of sight needed.
- **Retakes:** molotov the raiders' most likely post-plant spot.
- **Pop flash:** a flash on an enemy just round a corner before pushing. The thrower turns away for the
  whole fuse, and it's never thrown with a teammate within 500.
- **Reacting to enemy utility:**
  - turn away from an enemy flash about to pop in view (chance scales with skill)
  - get out of the blast of an enemy frag about to land nearby
  - hold at the edge of a smoke instead of chasing into it
- **Shooting blind:** wallbangs through 1–2 tiles of wood (guns with penetration ≥ 0.5), and sprays into
  smokes, at a spot the bot saw an enemy or heard one in the last 1.5 s. Bursts of 0.5 s with 1.2 s
  gaps, only with half a magazine or more.
- **Guards keep their last flash** for a retake (the support role excepted).

**Measured** (match-win A/B, 400 matches each, on the new maps):

| Feature | Team using it won |
|---|---|
| Wallbangs + smoke sprays | **78.0%** |
| Reacting to enemy utility | 53.5% |
| Pop flash | 53.2% |
| Lineups (execute, guard delay, retake molly) | 52.5% |

Wallbangs are the first decisive strength gain. They only use what the bot itself saw or heard, the same
information a human has. They'll be noticeable to players, so Phase 6's difficulty tiers should scale
them (e.g. off on Easy).

Utility numbers (same 100 matches; "before" = arc only, before the bot changes):

| Metric | Before | After |
|---|---|---|
| Grenades thrown with no line of sight to where they went off | 4.6% | 17.1% |
| Grenades that passed over a crate | 3.8% | 14.7% |
| Kills through wood | 2.6% | 9.4% |
| Smokes that blocked a real sightline | 65% | 67% |
| Enemies blinded per flash | 1.32 | 0.85 |
| Teammates blinded per flash | 0.17 | 0.16 |
| Damage per frag | 34 | 22 |

The last two rows dropped because the other side now reacts: bots turn away from flashes and step out of
frag blasts.

**Balance:**
- Attacker round win is **57.5%** (dustbowl 58.6, frostbite 58.9, ruins 55.9, docks 55.4, foundry 59.3),
  up from 54.8% after Phase 3.
- About 2 points come from Phase 4's utility and about 1 from the new site cover (plant rate 52% → 58%).
- Wingman 43.6%, Retakes mode runs clean.
- Sides swap at halftime, so match fairness is unaffected. Bringing rounds back to ~50% is best done
  with a game-rule tweak (e.g. a longer charge timer or plant time), which changes human play too, so
  it's left as a decision.

**Performance:**
- CPU per tick went from 0.048 ms (original code) to about 0.066 ms.
- Ticks over 4 ms: 30 in 232k when uncontended, so throw searches don't cause frame hitches.

New A/B switches: `noLineups`, `noPopFlash`, `noUtilReact`, `noWallbang`.

## Playtest fixes

- **Frozen teammates:**
  - **Symptom:** on PUSH A on Jungle Ruins, the bots sat outside the site all round.
  - **Cause:** a bot that spotted an enemy while waiting to go in kept "holding an angle", because that
    flag was only refreshed outside fights. With the enemy beyond pistol range, nobody fired or moved.
  - **Fix:** holding is now decided fresh each tick from the current job, and a bot whose target is out of
    range keeps doing its job while aiming at them.
  - **Effect:** rounds that ran out the clock fell from 6.3% to 1.2%, the average round from 43.9s to
    38.6s, and plants rose from 56% to 63%.
- **Raiders peeling off a push:**
  - **Symptom:** halfway to the site on PUSH A, before any contact the player could see, one bot turned
    round, walked back, then turned round again and rejoined. The team arrived strung out and got outnumbered.
  - **Cause 1:** a teammate's callout gives every free bot within 1100 a 3 s "go and check" on that spot. On
    the walk out, the "don't get dragged off your job" test allowed almost anything, because the job was still
    far away. The entry player skipped the test entirely. So a call from mid or behind pulled one bot
    back for 3 s.
  - **Fix 1:** `offPush` in `ai.js`. While heading to a site with the team, pre-plant (walking out, staged or
    on the hit, the charge carrier included), a raider ignores a sighting that isn't near that site and isn't
    roughly on the way (more than a 400 detour). Enemies in view still get shot at. Lurkers, the mid player and
    fakes are unaffected. Walking-away chase time fell from 71 to 12 raider-seconds per ~230 rounds.
  - **Cause 2:** the lurker rule only checked "hit not called yet and under 40 s". After FAKE (19 of 43 rounds)
    and MID → A/B (21 of 34 rounds), the lurker left the grouped team. After a fake it walked straight back
    to the site the team had just left.
  - **Fix 2:** no lurking after a FAKE or MID → A/B.
  - **Effect:** match-win A/B over 300 matches each is neutral: `oldChase` 153 vs 147, `oldLurk` 150 vs 150.
    Bot-only games rarely hit these cases. Games with a human, where the bots wait for the player, hit them more.
- **RUSH A / RUSH B tactics:** the GO GO GO hit from the start of the round. Everyone sprints straight
  onto the site, with no gathering, lurking or faking. Bot attacking teams pick one about 12% of the time.

## Mid play

**Toggle and new plans:**
- **MID PLAYER:** a toggle on the vote screen, voted alongside any plan.
  - On attack, whoever is nearest mid (humans included, never the carrier) holds mid until the hit is
    called, then joins late.
  - On defence, one guard spot becomes the mid spot.
  - A human's team has it off unless voted on. Bot teams turn it on 30% of the time on attack and 10% on
    defence.
- **MID → A / MID → B:** the whole team takes mid first, then hits the site from there.
- **RUSH MID (defence):** every guard pushes mid early for picks, then returns to its spot about 22 s in,
  or sooner on a firm call.
- **Vote screen:** tactic cards are now in two rows of four.

**Bot matches** (attacker win %, about 200 matches):

| Plan | Attacker win |
|---|---|
| MID → A / MID → B | 64–68% (PUSH A/B: 59–64%) |
| MID PLAYER on attack | about neutral |
| RUSH MID | 52–57% (EVEN SPLIT: 53–54%) |
| MID PLAYER on defence | 5–15 points worse for the guards |

MID PLAYER on defence trades a site player for information, which is why bot defences rarely use it.

## 14. Roadmap

| Phase | Contents | Measure with |
|---|---|---|
| **0 — Fixes and tooling** (small) | Bugs 1–10 from §2. `tools/sim.mjs` with metrics and A/B. Debug overlay. | Self-flash count → 0. Pistol-round buys. No guard blast deaths. |
| **1 — Knowledge and sound** | Knowledge board, hearing, radio delay, evidence-based rotations, target scoring. | Fakes work about 30–45% of the time (not 100%). Rotation timing. |
| **2 — Economy and save/clutch** | Forward-looking economy, enemy-eco read, team gear, bot-to-bot drops, `odds.js`, value-based save, clutch behaviours. | Save quality vs odds. Full-buy rounds per match. Calibration plot. |
| **3 — Hits, defence and retakes** | Entrances and crossfires, delay and fall back, entry/trade order, plant spot scoring, post-plant timer play, retake planning, fake and stick defuses. | Plant rate, retake success, trade rate, side balance per map. |
| **4 — Utility** | Lineup solver, executes, bounce flashes, teammate safety, reacting to enemy utility, wallbangs. | Enemies vs teammates blinded, utility damage. |
| **5 — Humans, comms and strategy** | FOLLOW ME, trade and cover the human, more requests, multiple humans, named callouts, structured radio, IGL, bandit strategy, team reads. | Playtests. Bot vote agreement. Rounds where bots react to calls. |
| **6 — Difficulty tiers** | Brain tiers, Smart teammates option. | Win rate vs a scripted baseline per tier. |

**Suggested file layout:** split `ai.js` into `ai/nav.js` (A*, cover, hide spots, lineups),
`ai/knowledge.js`, `ai/odds.js`, `ai/team.js` (IGL, roles, rotations, economy), and `ai/bot.js` (`think`
and gunfights). Keep the single `botThink(g, e, dt)` entry point so `game.js` doesn't change.
Determinism: all new randomness goes through `rng.js`, and new caches are keyed by `currentMap.id`.
