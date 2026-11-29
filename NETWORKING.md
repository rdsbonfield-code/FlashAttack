# Networking groundwork

The game logic (`www/js/game.js`, `ai.js`, `strategy.js`, `modes.js`) is already shaped for online play.
It doesn't open any sockets yet. This is what's in place and how a server would plug in.

## What's in place

**Fixed tick.** The simulation always advances in steps of exactly 1/60 s (`TICK` in `main.js`), whatever
the screen's frame rate. Drawing interpolates player positions between the last two ticks, so 30, 60 and
120 FPS all play the same and stay smooth. `game.tick` counts ticks.

**Commands.** Each tick, every player is driven by one small command:
`{ mx, my, aimAng, fire, tap, reload, swap, action, knife, throw, throwAng, power }`.
- `game.submit(entity, cmd)` queues it for the next tick. The local player, a remote player and a test
  harness all use it. Bots make the same shape of command themselves.
- Commands travel as short arrays (`packCmd` / `unpackCmd` in `game.js`). The game always simulates the
  rounded, unpacked version, so what runs locally is exactly what a server or a re-run would see.
- One-shot buttons (tap, reload, swap, knife, throw) apply once. If a player sends nothing for a tick, the
  game reuses their last held movement and aim (network jitter just looks like holding still).
- Only changed commands are logged or need sending.

**Actions.** Everything else a player does goes through one call, `game.act(entity, kind, ...args)`:
`buy`, `undo`, `vote`, `gift` (buy a teammate a gun), `drop`, `ping`, `order`. The UI never calls the game
any other way.

**Deterministic simulation.** All game-logic randomness comes from `rng.js`, a seeded generator with a
saveable state. Each `Game` keeps its own stream (`new Game(emit, { seed })`), so several games can run at
once. Same seed, same start options and the same log gives the same match tick for tick.
- `game.log` records every command and action as `[tick, 'c', entityId, packedCmd]` or
  `[tick, 'a', entityId, kind, ...args]`.
- `Game.replayLog(emit, seed, startArgs, log, ticks)` re-simulates a match from that.
- `game.stateHash()` fingerprints the whole state for comparisons.

A test that proves it: same seed and bots only gives an identical match; a match with scripted human input
(moving, aiming, firing, throwing, buying, voting, pings, orders) re-simulated from `(seed, log)` gives an
identical state hash.

## How multiplayer would plug in

Recommended: **server-authoritative with client-side prediction**, the usual setup for shooters.

1. **Server** (Node can run the game logic as-is, with no browser code in it): creates `new Game(emit, { seed })`,
   calls `start()` with the lobby's players, and steps `update(TICK)` 60 times a second.
2. **Clients** send their packed command each tick (or only when it changes) with the tick number, and
   send `act` calls as messages. The server applies them with `submit` / `act` for that player's entity.
3. **Server → clients**: a snapshot every 2–3 ticks. The replay recorder's frame format
   (`Recorder.sample()` in `replay.js`) is already a compact snapshot of everything the renderer needs,
   plus the event stream (shots, hits, kills, banners) for effects and sound.
4. **Clients** draw the snapshots, interpolated, like the replay viewer does. For your own character, run
   the same game logic locally on your own commands and correct when the server's snapshot disagrees
   (prediction plus reconciliation). Determinism makes those corrections rare.
5. **Spectators** need only the snapshot stream: the replay viewer, auto director and esports overlay
   already work on it.

Notes:
- Bit-exact lockstep *across different devices* isn't guaranteed: JavaScript maths functions like `sin`,
  `atan2` and `hypot` can differ slightly between engines. That's why the server is the authority. The
  determinism is for prediction, re-simulation, tests and very small input-log replays on one device.
- The `isPlayer` / `game.player` idea of a single local human is still used by the UI and a few game
  touches (banter, reading your habits). For more than one human, give each entity an owner and let those
  touches look at "any human" (several already do: `ents.find(o => o.isPlayer)`).
