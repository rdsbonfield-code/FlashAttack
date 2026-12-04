// Flash Attack — training: a guided practice session on an empty map with target dummies.
// Each step has a setup (spawn targets, hand out gear), an optional event hook and a done() check.
import { TILE } from './config.js';
import { solid, los } from './game.js';

// an open floor spot the player can see, between min and max px away
function freeSpot(g, min, max, avoid = []) {
  const p = g.player;
  for (let tries = 0; tries < 500; tries++) {
    const a = Math.random() * Math.PI * 2, d = min + Math.random() * (max - min);
    const tx = Math.floor((p.x + Math.cos(a) * d) / TILE), ty = Math.floor((p.y + Math.sin(a) * d) / TILE);
    if (solid(tx, ty) || (solid(tx - 1, ty) && solid(tx + 1, ty))) continue;
    const x = (tx + .5) * TILE, y = (ty + .5) * TILE;
    if (!los(p.x, p.y, x, y) || avoid.some(q => Math.hypot(q.x - x, q.y - y) < 120)) continue;
    return { x, y };
  }
  return { x: p.x + min, y: p.y };
}

export const TUTORIAL = [
  { title: 'MOVE', text: 'Drag your left thumb to walk around.', keys: 'Keyboard: WASD', hint: 'move',
    setup: (g, d) => { d.dist = 0; d.lx = g.player.x; d.ly = g.player.y; },
    done: (g, d) => { const p = g.player; d.dist += Math.hypot(p.x - d.lx, p.y - d.ly); d.lx = p.x; d.ly = p.y; return d.dist > 600; } },

  { title: 'SNEAK', text: 'Push the stick only half-way to creep. Sneaking is silent; running makes footsteps enemies can hear.', keys: 'Keyboard: hold Shift', hint: 'move',
    setup: (g, d) => { d.t = 0; },
    done: (g, d, dt) => { const s = Math.hypot(g.player.vx, g.player.vy); if (s > 40 && s <= 150) d.t += dt; return d.t > 1.5; } },

  { title: 'SHOOT', text: 'Drag on the right side to aim and fire. Take out both targets.', keys: 'Mouse: aim, hold left click', hint: 'fire',
    setup: (g, d) => { const a = freeSpot(g, 260, 420), b = freeSpot(g, 260, 420, [a]); d.targets = [g.spawnDummy(a.x, a.y), g.spawnDummy(b.x, b.y)].filter(Boolean); },
    done: (g, d) => d.targets.every(t => !t.alive) },

  { title: 'TAP SHOT', text: 'Quick-tap the right side to fire one shot the way you are walking. Tap twice.', keys: 'Mouse: click', hint: 'fire',
    setup: (g, d) => { d.taps = 0; },
    on: (type, e, g, d) => { if (type === 'shot' && e.e === g.player && g.input.tap) d.taps++; },
    done: (g, d) => d.taps >= 2 },

  { title: 'GRENADES', text: 'Tap FRAG to throw it ahead of you, or press, drag and release to aim it (drag onto the CANCEL button, where KNIFE is, and let go to call it off). Hit the target.', keys: 'Keyboard: G', hint: 'b-frag',
    setup: (g, d) => { const p = g.player; p.frag = Math.max(p.frag, 1); const s = freeSpot(g, 200, 330); d.t = g.spawnDummy(s.x, s.y); },
    on: (type, e, g, d) => { if (type === 'throw' && e.e === g.player) d.thrown = true; },
    done: (g, d) => d.thrown && g.nades.length === 0 },

  { title: 'KNIFE', text: 'Creep up behind the target and tap KNIFE. A stab in the back is an instant kill.', keys: 'Keyboard: V', hint: 'b-knife',
    setup: (g, d) => { const s = freeSpot(g, 240, 340), t = g.spawnDummy(s.x, s.y); if (t) { t.ang = Math.atan2(s.y - g.player.y, s.x - g.player.x); t.hp = 100; } d.t = t; },
    done: (g, d) => !d.t || !d.t.alive },

  { title: 'PICK UP GUNS', text: 'Fallen players drop their gun. Walk over the rifle to grab it.', keys: 'With a gun already: tap TAKE (E) to swap', hint: null,
    setup: (g, d) => { const p = g.player; p.slots[0] = null; p.cur = 1; const s = freeSpot(g, 150, 240); g.dropGun({ id: 'lancer', mag: 25, res: 75 }, s.x, s.y); },
    done: g => !!g.player.slots[0] },

  { title: 'CALLOUTS', text: 'Tap anywhere on the minimap to ping a spot for your team. In a match, SITE switches which site your team hits (or, defending, sends them all to one site), and GO, WAIT and SAVE give orders.', keys: 'Keyboard: Z', hint: null,
    on: (type, e, g, d) => { if (type === 'ping' && e.by === g.player) d.pinged = true; },
    done: (g, d) => !!d.pinged },

  { title: 'PLANT THE CHARGE', text: 'You carry the charge. Follow the A arrow to the site, then hold PLANT until it is down.', keys: 'Keyboard: hold E', hint: 'b-act',
    setup: g => { g.tutorialPlant = true; },
    on: (type, e, g, d) => { if (type === 'planted') d.planted = true; },
    done: (g, d) => !!d.planted },
];
