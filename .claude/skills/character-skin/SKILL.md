---
name: character-skin
description: Make a new Flash Attack character skin (or remake the trooper) with PixelLab - the same character holding every gun correctly, with idle / walk / fire / crouch / throw / death in all 8 directions, guns coloured to match their shop icons, then QA'd, packed and wired into the game. Use when asked for a new character, skin, outfit, or to redo character animations.
---

# Character skin pipeline

Builds one character as 8 held-gun versions (one per gun) with every animation, finished so the guns match their shop
icons and team colours stay red / blue, then packs it into `www/assets/px` as a skin the game loads per player.

Scripts live in `tools/pixellab/`. Work files go to `$PIXELLAB_WORK` (default `./.pixellab-work`, git-ignored). Run node
with `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` (the PixelLab API key is a saved network
secret the proxy injects; it is never in the repo or in a command). If PixelLab calls fail with 401/403, ask the user to
add the api.pixellab.ai credential to the environment.

**Ask first.** This uses PixelLab AI generation and costs generations (about 80 for the held-gun versions + 240 for the
animations of one skin, plus retries). Get the user's go-ahead with the cost before step 1 and before step 3.

## Steps (with the checks between them)

0. **Base character.** Either an existing PixelLab character id (the trooper is `38d8ca90-de3b-492f-849c-110fae4e3c85`),
   or a new one made with `create_character` (view `high top-down`, size 48, `chunky cartoon mobile-game style like
   Brawl Stars, bold black outline, bright saturated colours`, team-coloured parts in **blue**). New characters need the
   user's approval (AI from scratch). Show the user its 8 rotations before going on.

1. **Held-gun versions** - `node tools/pixellab/skin_states.mjs <skin> <base-id>`
   One `create_character_state` per gun from `tools/pixellab/guns.json`: same character, 64px canvas, gun body in bright
   lime and its accent parts in bright magenta (the two key colours).

2. **Check them** - `node tools/pixellab/skin_download.mjs <skin> && python3 tools/pixellab/skin_preview.py <skin> --states`
   Look at `<work>/<skin>/preview/states.png` at zoom. Each row must be the same character, holding that gun properly
   (pistols: ONE pistol, both hands on the grip), magenta on the right parts, nothing cut off (the report flags
   CUT-OFF). Redo a bad gun with `--guns <gun>` after deleting its id from `<work>/<skin>/states.json`.
   **Show the user before animating.**

3. **Animate** - `node tools/pixellab/skin_animate.mjs <skin>` then `node tools/pixellab/skin_download.mjs <skin>`
   v3 mode only (redraws the actual character each frame, so the gun stays in his hands). All 8 directions - never mirror
   the left-facing ones (a mirror swaps his hands; he must be right-handed everywhere). Resumable: re-run to continue.

4. **Finish** - `python3 tools/pixellab/skin_finish.py <skin> && python3 tools/pixellab/skin_clean.py <skin>`
   (firing: make a second held-gun version in a firing stance - stock in the shoulder, gun level, pointing straight ahead
   in every direction - and animate `shoot` from it; firing from the normal holding pose drifts back to a hip hold)
   Character -> the game palette (team parts become the magenta team key the game paints red / blue); lime -> the gun's
   body ramp, magenta -> its accent ramp (`guns.json`), so every gun matches its icon from every angle; gun masks written
   alongside for gun skins and the firing flash.
   If a clip goes wrong only in its later frames (a second gun, a prop on the ground), list it in
   `<work>/<skin>/holds.json` (`{"whisper/throw/north": 2}`) and `skin_clean.py` holds that good frame for the rest.
   `skin_clean.py` then strips the stray bits PixelLab leaves around frames (smoke trails, shells, 'bullets', hooks off
   the back in the firing clips; magenta specks that would show as red / blue blobs). The game draws its own muzzle flash.

5. **QA** - `python3 tools/pixellab/skin_preview.py <skin>` and
   `python3 tools/pixellab/skin_lint_build.py <skin> && node tools/pixellab/skin_lint.mjs <skin>`
   Watch every `<gun>_walk.gif` and look through every `<gun>_sheet.png`. The report flags CUT-OFF frames and GUN COUNT
   frames (gun vanished / doubled / swapped); the lint flags outline gaps and stray pixels. Fix by regenerating that
   animation (`skin_animate.mjs <skin> --guns g --anims a` after removing its keys from `animations.json`) or with
   workbench `edit` / `patch_pixels`. **Send the user the walk GIFs and get a yes before it goes in the game.**

6. **Pack and wire up**
   - `python3 tools/pack_px.py <work>/<skin>/finished --skins-only` (rebuilds only skins; tiles / items stay).
   - The trooper is the default (`e.char || 'trooper'`). For another skin, add `I('char', '<skin>', '<Name>', '<rarity>',
     <price>)` to `CATALOG` in `www/js/cosmetics.js` and un-comment the `char` entry in `CATS` so the shop and collection
     show the Characters tab.
   - Test in the browser: the shop preview, a match (walk, fire, plant = crouch, grenade = throw, death), both teams.
   - `python3 tools/stamp_version.py`, commit, push, `npx cap sync`.

## Mistakes we already made (don't repeat them)

- **Deaths holding the gun** ended face-down with the gun out front, which looked like lying prone and aiming. Make one
  death per skin (the gun flies out of his hands, he ends lying still, empty-handed), use it for every gun, and let
  `skin_clean.py` strip any gun pixels - the dead drop their gun as a pickup anyway.

- **Template animations** (`walking-8-frames`, `breathing-idle`, ...) animate a generic mannequin: the gun vanishes,
  jumps hands, a pistol becomes two pistols, key colours leak onto the armour. Only v3 for armed characters.
- **48px canvas**: long guns (sniper, LMG) get cut off. Always 64.
- **One key colour + guessing parts by position** along the barrel: colours swap ends at different angles. Use the two
  key colours so PixelLab marks the parts itself.
- **One description for every direction** when firing: guns ended up held at the hip or angled off, so bullets didn't look
  like they came out of the barrel. Firing is now asked per direction ("pointing straight toward the bottom-right corner"),
  stock at the shoulder. Walking north hid pistols behind the body and flipped long guns between shoulders: the north walk
  raises pistols beside the head and pins long guns to the left shoulder.
- **Mirroring the left-facing directions** made him left-handed in west / south-west / north-west (the user spotted the gun
  swapping hands). Animate all 8 directions and say he's right-handed; PixelLab can turn the wrong way in those directions,
  so check facing (the TURNED check and the preview sheet) and redo any that do.
- **Bigger canvases on some clips**: `pack_px.py` centres frames in the cell - never paste from the corner.
- **Drawing arms / guns onto frames by code** looks bad at this resolution. Let PixelLab draw poses; use the workbench
  for exact fixes (recolours, stray pixels, small patches) and QA.
- New guns: add them to `guns.json` (and `GUN_IDS` in `tools/pack_px.py`) with a lime / magenta split that matches the
  new icon.
