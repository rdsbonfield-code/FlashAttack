# Commander deck lab

Unrelated to the game: a Magic: The Gathering deck app, published as a private claude.ai artifact.

- `node build.mjs <manabox.csv> <deck.txt>...` downloads card data to `data/` and writes the app to `dist/`. Both are git-ignored because `dist/` holds a personal collection. Delete `data/` to refresh prices, sets and EDHREC statistics.
- `tag.mjs` turns rules text into simulator effects; `fixes.mjs` corrects single cards.
- `app/engine.js` has the goldfish simulator, deck builder, upgrades and bracket estimate.
- `app/lab.js` adds the generator, optimiser, mana tuner, card splitting, shopping and shared cards. Long jobs run in `app/worker.js`.
- `combos.mjs` downloads every Commander Spellbook combo (about four minutes, resumable). `build.mjs` keeps the popular ones and all those you are at most one card short of.
- `extras.mjs` adds combos Commander Spellbook does not list, such as Sharuum with Hulking Metamorph.
- `pay.mjs` reads from the card text which endless loops a card turns into a win.
- `feel.mjs` tags cards for the deck styles: group hug, chaos, stealing, locking, and the Magic world a card is from.
- Card scores are two thirds EDHREC play rates and one third the app's own reading (`own`, `power` and `linker` in `app/engine.js`). `test11.mjs` compares other blends.
- `test10.mjs x 0|1|2` builds decks for every wizard style and checks the limits are kept.
- `untap` in `app/lab.js` suggests replacements for lands that enter tapped. `SLOW` in `app/engine.js` is how many a generated deck gets by default, and `test12.mjs x <colours>` measures other limits.
- `test7.mjs` lists each deck's combo payoffs, `test8.mjs` the payoffs it suggests, `test9.mjs` win rates and graveyard returns.
- Checks: `node test.mjs`, `node test2.mjs c`, `node test3.mjs gen|opt|tune|split|shop|shared|almost|opp|from|report|hand`, `node test4.mjs <deck>`, and `node shot.mjs <out-dir> [csv | db | mobile | gen | lab | play | hist | test]` (browser).
