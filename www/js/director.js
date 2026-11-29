// Flash Attack — the auto director: picks who the camera should watch so it follows the action.
// Works on anything game-shaped (a live Game or a replay view), so the same camera can drive replays now
// and spectators in multiplayer later. Feed it events with note(); call update() every frame.
//
// Each living player gets an interest score from:
//   recent action (shots, damage dealt and taken, kills; decays over a couple of seconds)
//   enemies they can see right now (a fight about to happen)
//   the objective (planting, defusing, carrying, guarding a planted charge)
//   being the last one alive on their team (a clutch)
//   in replays only: a kill they're about to get or about to suffer (the director can peek ahead)
// The camera sticks with someone for a few seconds unless something clearly bigger is happening,
// lingers briefly on a player who just died, and frames a duel from between the two fighters.

const HALF_LIFE = 1.6;
export const CAM_MODES = ['auto', 'player', 'free'];

export class Director {
  constructor() { this.reset(); }
  reset() { this.heat = new Map(); this.cur = null; this.hold = 0; this.linger = null; this.reason = ''; this.point = null; this.zoom = 1; this.t = 0; }

  // something happened: e = who did it (or who it happened to), w = how interesting
  note(e, w) { if (e) this.heat.set(e, (this.heat.get(e) || 0) + w); }
  // convenience for the usual event names
  event(type, a, b) {
    if (type === 'shot') this.note(a, 1);
    else if (type === 'hit') { this.note(a, 1.5); this.note(b, 2.5); }      // a got hit by b
    else if (type === 'kill') { this.note(b, 7); this.note(a, 2); }         // a killed by b
    else if (type === 'plant' || type === 'defuse') this.note(a, 6);
    else if (type === 'flash' || type === 'nade') this.note(a, 1.5);
  }

  // upcoming: [{ by, e, dt }] kills that will happen soon (replays know the future; live games pass nothing)
  update(g, dt, upcoming = []) {
    this.t += dt;
    const decay = Math.pow(.5, dt / HALF_LIFE);
    for (const [e, h] of this.heat) { const n = h * decay; if (n < .05) this.heat.delete(e); else this.heat.set(e, n); }
    const alive = g.ents.filter(e => e.alive);
    if (!alive.length) { this.point = null; return null; }

    // the one we were watching just died: stay on the spot for a moment
    if (this.cur && !this.cur.alive && !this.linger) this.linger = { x: this.cur.x, y: this.cur.y, until: this.t + 1.1, who: this.cur };
    if (this.linger) {
      if (this.t < this.linger.until) { this.point = { x: this.linger.x, y: this.linger.y }; this.zoom = 1.08; return this.linger.who; }
      this.linger = null; this.cur = null;
    }

    const b = g.bomb || {}, why = new Map();
    const score = e => {
      let s = (this.heat.get(e) || 0) * 1.4, r = '';
      let seen = 0;
      for (const o of alive) if (o.team !== e.team && Math.hypot(o.x - e.x, o.y - e.y) < 750 && g.canSee(e.x, e.y, o.x, o.y)) seen++;
      if (seen) { s += 3 + seen * 2; r = seen > 1 ? `facing ${seen}` : 'in a fight'; }
      if (e.acting === 'plant') { s += 10; r = 'planting'; }
      if (e.acting === 'defuse') { s += 12; r = 'defusing'; }
      if (b.state === 'carried' && b.carrier === e) { s += 1.5; if (!r) r = 'has the charge'; }
      if (b.state === 'planted') { const d = Math.hypot(e.x - b.x, e.y - b.y); if (d < 700) { s += 2.5 * (1 - d / 700) + 1; if (!r) r = 'near the charge'; } }
      const mates = alive.filter(o => o.team === e.team).length, foes = alive.filter(o => o.team !== e.team).length;
      if (mates === 1 && foes >= 1) { s += 4 + foes; r = `1v${foes} clutch`; }
      for (const u of upcoming) {
        if (u.by === e) { s += 14 * (1 - u.dt / 3); r = 'about to strike'; }
        else if (u.e === e) s += 6 * (1 - u.dt / 3);
      }
      if (e === this.cur) s += 3;            // don't flick around
      if (e.isPlayer) s += .8;               // the human gets a slight edge when nothing's happening
      why.set(e, r || 'moving up');
      return s;
    };
    let best = null, bs = -1, cs = -1;
    for (const e of alive) { const s = score(e); if (s > bs) { bs = s; best = e; } if (e === this.cur) cs = s; }
    if (!this.cur || !this.cur.alive || (best !== this.cur && (this.t >= this.hold || bs > cs + 8))) {
      if (best !== this.cur) this.hold = this.t + 2.6;
      this.cur = best;
    }
    const c = this.cur; this.reason = why.get(c) || '';
    // frame a fight: aim between the subject and the enemy they're facing, pull back a little
    let foe = null, fd = 760;
    for (const o of alive) if (o.team !== c.team) { const d = Math.hypot(o.x - c.x, o.y - c.y); if (d < fd && g.canSee(c.x, c.y, o.x, o.y)) { fd = d; foe = o; } }
    if (foe) { this.point = { x: c.x * .62 + foe.x * .38, y: c.y * .62 + foe.y * .38 }; this.zoom = fd > 450 ? .86 : .95; }
    else { this.point = { x: c.x + Math.cos(c.ang) * 90, y: c.y + Math.sin(c.ang) * 90 }; this.zoom = 1; }
    return c;
  }
}

// Free camera: drag to pan, pinch or scroll to zoom. pos is in world units.
export class FreeCam {
  constructor() { this.x = 0; this.y = 0; this.zoom = 1; }
  place(x, y) { this.x = x; this.y = y; }
  pan(dxScreen, dyScreen, scale) { this.x -= dxScreen / scale; this.y -= dyScreen / scale; }
  zoomBy(f) { this.zoom = Math.max(.55, Math.min(1.6, this.zoom * f)); }
}
