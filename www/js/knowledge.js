// Flash Attack — what each team knows about the enemy.
// Each team keeps a board of tracks: where each enemy was last seen, heard or called out, how sure the team is,
// and anything else it learned (HP from a death callout, who has the charge). The bot that sees or hears
// something reacts straight away; its teammates only learn it over the radio a moment later. The guards'
// calls on where the attack is going (g.intel, g.intelSoft) are worked out from this board, not from the
// true positions.
import { RULES } from './config.js';
import { SITES, rand } from './game.js';

const CONF = { seen: 1, death: .9, callout: .9, heard: .6, nade: .5 };
const FADE = 7;          // seconds for a track's confidence to fall to about a third
const RECENT = 12;       // a track counts toward a site call for this long
const SOFT_R = 1100, FIRM_R = 800; // ...if it's this close to the site (and closer to it than to the other one):
                                    // a raider on the way in is a hint, one right at the site can move the rotators
export const STEP_HEAR = RULES.hearing * .6; // running footsteps carry this far in the open (less through walls)

const fresh = () => [0, 1].map(() => ({ tracks: new Map(), pending: [] }));
// every round starts with a clean board and no calls
export function resetKnow(g) { g.know = fresh(); g.intel = null; g.intelSoft = null; g.intelFlips = 0; }
const board = (g, team) => (g.know || (g.know = fresh()))[team];
export const conf = (g, tr) => CONF[tr.src] * Math.exp(-(g.time - tr.t) / FADE);
export const track = (g, team, o) => board(g, team).tracks.get(o.id);

// Put what a team member perceived on the board. A new report replaces the old one unless the old one is
// still more reliable (a rough footstep doesn't overwrite a sighting from a second ago). HP and the charge
// carrier are kept from earlier reports until something newer says otherwise.
function write(g, team, o, src, x, y, extra) {
  if (!o.alive) return;                       // everyone sees the kill feed: the dead aren't tracked
  const tr = board(g, team).tracks, old = tr.get(o.id);
  if (old && conf(g, old) > CONF[src]) { if (extra && extra.hp != null) old.hp = extra.hp; return; }
  tr.set(o.id, { e: o, x, y, t: g.time, src, hp: extra && extra.hp != null ? extra.hp : old ? old.hp : null, carrier: g.bomb.carrier === o && (src === 'seen' || src === 'callout') ? true : !!(old && old.carrier && g.bomb.carrier === o) });
}

// A team member passes something on over the radio. onArrive(g, item) runs for the rest of the team when it
// lands (it's how bots turn toward a callout); the sender itself already knows.
export function share(g, from, o, src, x = o.x, y = o.y, extra = null) {
  board(g, from.team).pending.push({ at: g.time + rand(.3, .8), from, o, src, x, y, extra });
}

// Once a tick: deliver radio messages that have arrived, then update the guards' calls.
export function stepKnow(g, onArrive) {
  for (const team of [0, 1]) {
    const k = board(g, team);
    if (!k.pending.length) continue;
    const due = k.pending.filter(m => g.time >= m.at);
    if (!due.length) continue;
    k.pending = k.pending.filter(m => g.time < m.at);
    for (const m of due) {
      if (!m.o.alive) continue;
      write(g, team, m.o, m.src, m.x, m.y, m.extra);
      if (onArrive && m.extra && m.extra.react) onArrive(g, team, m);
    }
  }
  updateCalls(g);
}

// An enemy died: nobody needs to track them any more (the kill feed tells everyone)
export function forget(g, e) {
  for (const team of [0, 1]) if (team !== e.team && g.know) g.know[team].tracks.delete(e.id);
}

// How strongly a team's board says the enemy is at a site: distinct enemies seen or heard near it recently,
// their summed confidence, and whether the charge carrier is one of them
export function siteEvidence(g, team, siteId, r = FIRM_R) {
  const s = SITES[siteId], out = { n: 0, w: 0, carrier: false };
  if (!s) return out;
  for (const tr of board(g, team).tracks.values()) {
    const d = Math.hypot(tr.x - s.cx, tr.y - s.cy);
    if (!tr.e.alive || g.time - tr.t > RECENT || d > r) continue;
    if (Object.values(SITES).some(o => o !== s && Math.hypot(tr.x - o.cx, tr.y - o.cy) < d)) continue;
    out.n++; out.w += conf(g, tr); if (tr.carrier) out.carrier = true;
  }
  return out;
}

// The guards' calls. Soft: any raider known on the way to a site (the mid player and the floater go and look).
// Firm: two different raiders there, or the charge carrier, or every raider still alive (the rotators commit).
// A firm call only moves to the other site when the evidence there is stronger than at the current one,
// so stale info can't flip the team back and forth; a human's call stands until the bots know better.
function updateCalls(g) {
  if (g.cfg.bomb !== true || g.phase !== 'live' || g.bomb.state === 'planted') return;
  const def = 1 - g.atkTeam, raiders = g.ents.filter(o => o.alive && o.team === g.atkTeam).length;
  if (!raiders) return;
  let firm = null, fw = 0, soft = null, sw = 0;
  const ev = {};
  for (const id of Object.keys(SITES)) {
    const v = ev[id] = siteEvidence(g, def, id), h = siteEvidence(g, def, id, SOFT_R);
    if (h.n && h.w > sw) { sw = h.w; soft = id; }
    if ((v.n >= Math.min(2, raiders) || v.carrier) && v.w > fw) { fw = v.w; firm = id; }
  }
  if (soft) g.intelSoft = soft;
  if (firm && firm !== g.intel && (!g.intel || !ev[g.intel] || fw > ev[g.intel].w)) {
    if (g.intel) g.intelFlips = (g.intelFlips || 0) + 1;
    g.intel = firm;
  }
}
