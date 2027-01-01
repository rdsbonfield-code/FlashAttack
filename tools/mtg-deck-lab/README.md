# Commander deck lab

Unrelated to the game: a Magic: The Gathering deck app, published as a private claude.ai artifact.

- `node build.mjs <manabox.csv> <deck.txt>...` downloads card data to `data/` and writes the app to `dist/`. Both are git-ignored because `dist/` holds a personal collection. Delete `data/` to refresh prices, sets and EDHREC statistics.
- `tag.mjs` turns rules text into simulator effects; `fixes.mjs` corrects single cards.
- `app/engine.js` has the goldfish simulator, deck builder, upgrades and bracket estimate.
- Checks: `node test.mjs`, `node test2.mjs c`, and `node shot.mjs <out-dir> [csv | db | mobile]` (browser).
