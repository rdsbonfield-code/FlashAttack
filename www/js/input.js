// Flash Attack — twin-stick touch controls + keyboard/mouse for desktop
//
// Touch:
//   left half   — floating move stick
//   right half  — floating fire stick: drag a direction to aim and fire continuously
//                 at the gun's rate; a quick tap fires one shot the way you're facing;
//                 pressing and holding without dragging fires continuously that way
//   FLASH / FRAG buttons — tap to throw where you're facing at a set power;
//                 press, drag a direction and release to throw that way
//                 (drag distance sets the range)
const TAP_MS = 250;        // a press shorter than this with little movement is a tap
const DEAD = .3;           // stick deflection (0..1) before a drag counts as aiming
export const TAP_POWER = .75;

// screen directions -> world directions: set by the game for the isometric camera (identity when top-down)
const ident = (x, y) => [x, y];
const diff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export class Input {
  constructor(canvas) {
    this.cv = canvas;
    this.move = { on: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0, hot: false };
    this.aim = { on: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0, hot: false, t0: 0, moved: 0 };
    this.keys = {}; this.mouse = { x: 0, y: 0, down: false, used: false };
    this.touchMode = false; this.radius = 52;
    this.pendingTap = 0;     // a tapped single shot waiting for the gun to be ready
    this.nade = null;        // grenade button currently held
    // the knife button turns into CANCEL while a grenade is held or the Longshot is scoped: let go over it to call it off
    this.cancelEl = null; this.scoping = false; this.aimOver = false; this.scopeCancel = false;
    this.nadeThrow = null;   // grenade throw waiting to happen
    this.lastCtrl = null;
    this.toWorldDir = ident;   // screen direction -> world direction (same length)
    this.toWorldDist = null;   // screen offset -> world distance
    this.pressed = { reload: false, swap: false, flash: false, frag: false, molly: false, smoke: false, knife: false, ping: false }; this.actionHeld = false;

    const opt = { passive: false };
    canvas.addEventListener('touchstart', e => this.onTouch(e, 0), opt);
    canvas.addEventListener('touchmove', e => this.onTouch(e, 1), opt);
    canvas.addEventListener('touchend', e => this.onTouch(e, 2), opt);
    canvas.addEventListener('touchcancel', e => this.onTouch(e, 2), opt);
    canvas.addEventListener('mousemove', e => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.used = true; });
    canvas.addEventListener('mousedown', e => { if (this.minimapTap && this.minimapTap(e.clientX, e.clientY)) return; if (e.button === 0) this.mouse.down = true; if (e.button === 2 && this.scoping) this.scopeCancel = true; this.mouse.used = true; });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase(); if (this.keys[k]) return; this.keys[k] = true;
      if (k === 'r') this.pressed.reload = true; if (k === 'e') this.actionPress = true; if (k === 'q') this.pressed.swap = true;
      if (k === 'f') this.pressed.flash = true; if (k === 'g') this.pressed.frag = true; if (k === 'h') this.pressed.molly = true; if (k === 'c') this.pressed.smoke = true; if (k === 'v') this.pressed.knife = true; if (k === 'z') this.pressed.ping = true;
      if (this.onKey) this.onKey(k);
    });
    window.addEventListener('keyup', e => { this.keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.mouse.down = false; this.nade = null; });
  }

  onTouch(e, phase) {
    e.preventDefault(); this.touchMode = true;
    const now = performance.now(), R = this.radius;
    for (const t of e.changedTouches) {
      if (phase === 0) {
        if (this.minimapTap && this.minimapTap(t.clientX, t.clientY)) continue; // tapped the minimap: that's a ping
        const s = (t.clientX < window.innerWidth / 2) !== !!this.leftHanded ? this.move : this.aim; // left-handed swaps the halves
        if (s.on) continue;
        Object.assign(s, { on: true, id: t.identifier, ox: t.clientX, oy: t.clientY, dx: 0, dy: 0, hot: false, t0: now, moved: 0 });
      } else {
        const s = this.move.id === t.identifier && this.move.on ? this.move : this.aim.id === t.identifier && this.aim.on ? this.aim : null;
        if (!s) continue;
        if (phase === 1) {
          let dx = (t.clientX - s.ox) / R, dy = (t.clientY - s.oy) / R; const l = Math.hypot(dx, dy);
          s.moved = Math.max(s.moved, l);
          if (l > 1) { // stick base trails the thumb
            s.ox += (dx - dx / l) * R; s.oy += (dy - dy / l) * R; dx /= l; dy /= l;
          }
          s.dx = dx; s.dy = dy;
          if (s === this.aim) { this.aimOver = this.scoping && this.overCancel(t.clientX, t.clientY); this.showCancel(); }
        } else {
          if (s === this.aim && this.scoping && this.overCancel(t.clientX, t.clientY)) this.scopeCancel = true;
          if (s === this.aim) { this.aimOver = false; this.showCancel(); }
          if (s === this.aim && now - s.t0 < TAP_MS && s.moved < DEAD) this.pendingTap = .5; // tap = one shot
          s.on = false; s.dx = s.dy = 0; s.hot = false; s.id = null;
        }
      }
    }
  }

  // Grenade buttons: tap throws the way you face, drag-and-release aims the throw.
  bindNade(el, type) {
    el.style.touchAction = 'none';
    const R = () => this.radius;
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); if (this.nade) return;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
      const r = el.getBoundingClientRect();
      this.nade = { type, el, id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: r.left + r.width / 2, cy: r.top + r.height / 2, dx: 0, dy: 0, t0: performance.now(), moved: 0, over: false };
      this.showCancel();
    });
    el.addEventListener('pointermove', e => {
      const n = this.nade; if (!n || n.id !== e.pointerId) return;
      let dx = (e.clientX - n.sx) / R(), dy = (e.clientY - n.sy) / R(); const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      n.dx = dx; n.dy = dy; n.moved = Math.max(n.moved, l);
      // cancel: drag onto the knife button (it shows CANCEL while you hold a grenade) and let go there
      n.over = this.overCancel(e.clientX, e.clientY); this.showCancel();
    });
    const release = e => {
      const n = this.nade; if (!n || n.id !== e.pointerId) return;
      this.nade = null; this.showCancel();
      if (e.type === 'pointercancel' || n.over) return; // let go on CANCEL: no throw
      const l = Math.hypot(n.dx, n.dy);
      if (n.moved < DEAD) this.nadeThrow = { type, ang: null, power: TAP_POWER, t: .6 };
      else if (l >= DEAD) { const [wx, wy] = this.toWorldDir(n.dx, n.dy); this.nadeThrow = { type, ang: Math.atan2(wy, wx), power: dragPower(l), t: .6 }; }
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  // the CANCEL button (the knife button while a grenade is held or the Longshot is scoped)
  overCancel(x, y) {
    const el = this.cancelEl; if (!el || !el.offsetParent) return false;
    const r = el.getBoundingClientRect(), p = r.width * .25;   // a little bigger than it looks, for thumbs
    return x > r.left - p && x < r.right + p && y > r.top - p && y < r.bottom + p;
  }
  showCancel() {
    const el = this.cancelEl; if (!el) return;
    const on = !!this.nade || this.scoping, hot = (this.nade && this.nade.over) || (this.scoping && this.aimOver);
    if (on !== el.classList.contains('canx')) { el.classList.toggle('canx', on); el.innerHTML = on ? '<b>✕</b>CANCEL' : '<b>✕</b>KNIFE'; }
    el.classList.toggle('cancel', !!(on && hot));
  }
  // What the held grenade button would do right now (for the aim preview)
  nadePreview(player) {
    const n = this.nade; if (!n || n.over) return null;
    const l = Math.hypot(n.dx, n.dy);
    if (n.moved < DEAD) return { type: n.type, ang: player.ang, power: TAP_POWER };
    if (l < DEAD) return null;
    const [wx, wy] = this.toWorldDir(n.dx, n.dy);
    return { type: n.type, ang: Math.atan2(wy, wx), power: dragPower(l) };
  }

  // Build a control frame for the player. `nearest` is the angle to the closest visible enemy or null.
  frame(player, screen, dt, nearest) {
    const now = performance.now(), lc = this.lastCtrl;
    if (lc) { if (lc.tapDone) this.pendingTap = 0; if (lc.throwDone) this.nadeThrow = null; }
    this.pendingTap = Math.max(0, this.pendingTap - dt);
    if (this.nadeThrow && (this.nadeThrow.t -= dt) <= 0) this.nadeThrow = null;

    const c = { mx: 0, my: 0, aimAng: player.ang, fire: false, tap: false, reload: this.pressed.reload, swap: this.pressed.swap, throw: null, throwAng: null, power: 1, action: this.actionHeld || !!this.keys['e'] || !!this.actionPress };
    this.actionPress = false;
    const knife = this.pressed.knife;
    const kbNade = this.pressed.flash ? 'flash' : this.pressed.frag ? 'frag' : this.pressed.molly ? 'molly' : this.pressed.smoke ? 'smoke' : null;
    this.pressed.reload = this.pressed.swap = this.pressed.flash = this.pressed.frag = this.pressed.molly = this.pressed.smoke = this.pressed.knife = false;
    const k = this.keys;
    c.mx = (k['d'] || k['arrowright'] ? 1 : 0) - (k['a'] || k['arrowleft'] ? 1 : 0) + this.move.dx;
    c.my = (k['s'] || k['arrowdown'] ? 1 : 0) - (k['w'] || k['arrowup'] ? 1 : 0) + this.move.dy;
    [c.mx, c.my] = this.toWorldDir(c.mx, c.my);   // up on the stick / W is up the screen, whichever way the camera looks
    if (k['shift']) { c.mx *= .5; c.my *= .5; } // walk quietly

    // where you "face" when you're not aiming: the way you're walking (or last aimed, when standing still)
    const facing = () => {
      if (Math.hypot(c.mx, c.my) > .25) return player.ang + diff(Math.atan2(c.my, c.mx), player.ang) * Math.min(1, dt * 10);
      return player.ang;
    };

    if (this.touchMode || !this.mouse.used) {
      const a = this.aim, al = Math.hypot(a.dx, a.dy);
      if (a.on && a.moved >= DEAD) {
        if (al >= DEAD) {          // dragging: aim that way and keep firing
          const [wx, wy] = this.toWorldDir(a.dx, a.dy); let ang = Math.atan2(wy, wx);
          if (this.aimAssist !== false && nearest != null && Math.abs(diff(nearest, ang)) < .2) ang += diff(nearest, ang) * .5; // gentle aim assist
          c.aimAng = ang; c.fire = true;
        }                          // pulled back to the middle: hold fire, keep aim
      } else if (a.on && now - a.t0 > TAP_MS) {
        c.aimAng = facing(); c.fire = true; // pressed and held without dragging
      } else c.aimAng = facing();
      a.hot = c.fire;
      if (this.pendingTap > 0) c.tap = true;
      if (this.nadeThrow) { c.throw = this.nadeThrow.type; c.power = this.nadeThrow.power; c.throwAng = this.nadeThrow.ang ?? c.aimAng; }
      else if (kbNade) { c.throw = kbNade; c.power = TAP_POWER; c.throwAng = c.aimAng; }
    } else {
      // mouse: aim at the cursor, hold to fire, grenades land near the cursor
      const sx = this.mouse.x - screen.x, sy = this.mouse.y - screen.y, [wx, wy] = this.toWorldDir(sx, sy);
      const dist = this.toWorldDist ? this.toWorldDist(sx, sy) : Math.hypot(sx, sy) / screen.scale; // in world units
      c.aimAng = Math.atan2(wy, wx);
      c.fire = this.mouse.down;
      const mpow = Math.min(1, Math.max(.35, dist / 460));
      if (this.nadeThrow) { c.throw = this.nadeThrow.type; c.power = this.nadeThrow.ang == null ? mpow : this.nadeThrow.power; c.throwAng = this.nadeThrow.ang ?? c.aimAng; }
      else if (kbNade) { c.throw = kbNade; c.power = mpow; c.throwAng = c.aimAng; }
    }
    c.knife = knife;
    this.lastCtrl = c;
    return c;
  }
}

// drag length (DEAD..1) -> throw power (.35..1)
function dragPower(l) { return .35 + .65 * Math.min(1, Math.max(0, (l - DEAD) / (1 - DEAD))); }
