"""Step 4b: remove stray detached bits PixelLab sometimes leaves around a character.
  python3 tools/pixellab/skin_clean.py <skin>
- firing clips: keep only the character (the game draws its own muzzle flash), so detached smoke, shells,
  streaks and 'bullets' go
- every other clip: detached specks under 25 px, and any detached bit with team-key magenta in it, go
  (they'd show up as red / blue blobs in game); crouch clips also lose loose bits that aren't the gun (sprouts, props)
- firing clips again: pixels that stick out more than 3 px past the clip's first frame (trails, hooks, flung-out hands,
  ejected shells still touching the body) go, and so do PixelLab's own muzzle flashes and smoke (white / yellow pixels
  that weren't in the first frame) - the game draws its own flash at the muzzle, pointing the right way
- death clips: the gun is removed (the dead drop it as a pickup), so bodies never look like they're aiming
- holds.json in the skin's work folder: clips that hold one good frame for the rest of the clip
Runs on <work>/<skin>/finished and clears the same pixels from the gun masks."""
import os, sys
from PIL import Image
WORK = os.environ.get('PIXELLAB_WORK', os.path.join(os.getcwd(), '.pixellab-work'))
TEAM = {(0x5c, 0x0e, 0x58), (0x8e, 0x16, 0x89), (0xd4, 0x24, 0xc8), (0xff, 0x5c, 0xf4), (0xff, 0xb0, 0xfa)}
def comps(im):
    px = im.load(); W, H = im.size; seen = set(); out = []
    for y in range(H):
        for x in range(W):
            if px[x, y][3] < 128 or (x, y) in seen: continue
            st = [(x, y)]; seen.add((x, y)); c = []
            while st:
                p = st.pop(); c.append(p)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        q = (p[0] + dx, p[1] + dy)
                        if 0 <= q[0] < W and 0 <= q[1] < H and q not in seen and px[q][3] >= 128: seen.add(q); st.append(q)
            out.append(c)
    return sorted(out, key=len, reverse=True)
def main():
    skin = sys.argv[1]; root = os.path.join(WORK, skin, 'finished', 'hand', skin); n = 0; frames = 0
    for dp, _, fs in os.walk(root):
        for f in fs:
            if not f.endswith('.png'): continue
            p = os.path.join(dp, f); im = Image.open(p).convert('RGBA'); px = im.load(); cs = comps(im); frames += 1
            shoot = os.sep + 'shoot' + os.sep in p or os.sep + 'walkfire' + os.sep in p; crouch = os.sep + 'crouch' + os.sep in p
            mp_path = p.replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1)
            m = Image.open(mp_path).convert('RGBA') if os.path.exists(mp_path) else None; mp = m.load() if m else None
            gunbit = lambda c: mp is not None and any(mp[q][3] >= 128 for q in c)
            # crouch ('plant something') sometimes grows a sprout or a prop on the ground: drop loose bits that aren't the gun
            drop = [c for c in cs[1:] if shoot or len(c) < 25 or any(px[q][:3] in TEAM for q in c) or (crouch and (not gunbit(c) or len(c) < 80))]
            if not drop: continue
            for c in drop:
                for q in c:
                    px[q] = (0, 0, 0, 0)
                    if mp: mp[q] = (0, 0, 0, 0)
            im.save(p); n += 1
            if m: m.save(mp_path)
    # firing clips: trim what sticks out past frame 0, except at the muzzle
    m2 = 0
    for dp, ds, fs in os.walk(root):
        if os.path.basename(os.path.dirname(dp)) != 'shoot': continue
        fs = sorted(f for f in fs if f.endswith('.png'))
        if len(fs) < 2: continue
        f0 = Image.open(os.path.join(dp, fs[0])).convert('RGBA'); W, H = f0.size; a0 = f0.load()
        near0 = set()
        for y in range(H):
            for x in range(W):
                if a0[x, y][3] >= 128:
                    for dy in range(-3, 4):
                        for dx in range(-3, 4): near0.add((x + dx, y + dy))
        mk = Image.open(os.path.join(dp, fs[0]).replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1)).convert('RGBA'); mkp = mk.load()
        body = [(x, y) for y in range(H) for x in range(W) if a0[x, y][3] >= 128 and mkp[x, y][3] < 128]
        cx = sum(q[0] for q in body) / max(1, len(body)); cy = sum(q[1] for q in body) / max(1, len(body))
        gun = [(x, y) for y in range(H) for x in range(W) if mkp[x, y][3] >= 128]
        muz = max(gun, key=lambda q: (q[0] - cx) ** 2 + (q[1] - cy) ** 2) if gun else None
        for f in fs[1:]:
            fp = os.path.join(dp, f); im = Image.open(fp).convert('RGBA'); px = im.load()
            if im.size != f0.size: continue
            mp_path = fp.replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1); m = Image.open(mp_path).convert('RGBA'); mp = m.load(); ch = False
            for y in range(H):
                for x in range(W):
                    if px[x, y][3] < 128: continue
                    r, g_, b_ = px[x, y][:3]; mx, mn = max(r, g_, b_), min(r, g_, b_)
                    flash = mx > 200 and (mx - mn < 70 or (r > 200 and g_ > 170 and b_ < 140))  # white / yellow muzzle flash or smoke
                    new = a0[x, y][3] < 128
                    if (x, y) not in near0 or (flash and new):
                        px[x, y] = (0, 0, 0, 0); mp[x, y] = (0, 0, 0, 0); ch = True
            if ch: im.save(fp); m.save(mp_path); m2 += 1
    # walking while firing: the legs move, so no trimming against frame 0 - just take out PixelLab's own muzzle flashes
    # and smoke (white / yellow pixels that aren't in frame 0); the game draws its own flash at the muzzle
    wf = 0
    for dp, _, fs in os.walk(root):
        if os.path.basename(os.path.dirname(dp)) != 'walkfire': continue
        fs = sorted(f for f in fs if f.endswith('.png'))
        if not fs: continue
        a0 = Image.open(os.path.join(dp, fs[0])).convert('RGBA').load()
        for f in fs:
            fp = os.path.join(dp, f); im = Image.open(fp).convert('RGBA'); px = im.load(); ch = False
            mpth = fp.replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1); m = Image.open(mpth).convert('RGBA'); mp = m.load()
            for y in range(im.height):
                for x in range(im.width):
                    if px[x, y][3] < 128: continue
                    r, g_, b_ = px[x, y][:3]; mx, mn = max(r, g_, b_), min(r, g_, b_)
                    if mx > 200 and (mx - mn < 70 or (r > 200 and g_ > 170 and b_ < 140)) and a0[x, y][3] < 128:
                        px[x, y] = (0, 0, 0, 0); mp[x, y] = (0, 0, 0, 0); ch = True
            if ch: im.save(fp); m.save(mpth); wf += 1
    print(f'walk-fire: flashes stripped from {wf} frames')
    # deaths: the dead drop their gun as a pickup on the floor, so the body never holds one (it read as lying prone, aiming)
    dg = 0
    from skin_finish import GR, PAL, rgb
    import json as _j
    pal = {rgb(h) for h in PAL.values()}
    guns = _j.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'guns.json')))
    gun_cols = {w: {rgb(h) for r in (g['body_ramp'], g['accent_ramp']) for h in GR.get(r, [])} - pal for w, g in guns.items() if isinstance(g, dict) and 'body_ramp' in g}
    if '--gun-green' in sys.argv:
        for w in gun_cols: gun_cols[w] |= {rgb(PAL[k]) for k in 'GgJ'}
    for dp, _, fs in os.walk(root):
        if os.path.basename(os.path.dirname(dp)) != 'death': continue
        for f in fs:
            if not f.endswith('.png'): continue
            fp = os.path.join(dp, f); mpth = fp.replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1)
            if not os.path.exists(mpth): continue
            im = Image.open(fp).convert('RGBA'); px = im.load(); m = Image.open(mpth).convert('RGBA'); mp = m.load()
            gun = {(x, y) for y in range(im.height) for x in range(im.width) if mp[x, y][3] >= 128}
            # the gun's own dark outline isn't in the mask: take dark pixels touching it too (twice, for 2px outlines)
            for _ in range(2):
                edge = set()
                for (x, y) in gun:
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            q = (x + dx, y + dy)
                            if q in gun or not (0 <= q[0] < im.width and 0 <= q[1] < im.height): continue
                            r_, g_, b_, a_ = px[q]
                            if a_ >= 128 and r_ + g_ + b_ < 150: edge.add(q)
                gun |= edge
            # gun-coloured pixels the mask missed (its ramps; and stray lime-ish greens on skins with no green clothes)
            g_name = os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(dp))))
            gcols = set(gun_cols.get(g_name, ()))
            # (only within 4px of the gun, so green clothes or eyes elsewhere stay)
            zone = {(x + dx, y + dy) for (x, y) in gun for dx in range(-4, 5) for dy in range(-4, 5)}
            gun |= {(x, y) for (x, y) in zone if 0 <= x < im.width and 0 <= y < im.height and px[x, y][3] >= 128 and px[x, y][:3] in gcols}
            for q in gun: px[q] = (0, 0, 0, 0); mp[q] = (0, 0, 0, 0)
            # a gun held across the body leaves a hole that splits him in two: fill the removed pixels that sit between
            # body pixels (same row or column, within 8px) from their body neighbours, outside in
            W_, H_ = im.size
            def body(x, y): return 0 <= x < W_ and 0 <= y < H_ and px[x, y][3] >= 128
            def walled(x, y, dx, dy): return any(body(x + dx * k, y + dy * k) for k in range(1, 9))
            hole = {(x, y) for (x, y) in gun if (walled(x, y, -1, 0) and walled(x, y, 1, 0)) or (walled(x, y, 0, -1) and walled(x, y, 0, 1))}
            while hole:
                done = {}
                for (x, y) in hole:
                    ns = [px[x + dx, y + dy] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if body(x + dx, y + dy)]
                    if ns: done[(x, y)] = max(set(ns), key=ns.count)
                if not done: break
                for q, c in done.items(): px[q] = c
                hole -= set(done)
            # thin strands of the gun's outline left stuck to the body: prune 1px spurs near where the gun was
            near = {(x + dx, y + dy) for (x, y) in gun for dx in range(-2, 3) for dy in range(-2, 3)}
            for _ in range(4):
                cut = [q for q in near if body(*q) and sum(body(q[0] + dx, q[1] + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy) <= 2]
                if not cut: break
                for q in cut: px[q] = (0, 0, 0, 0)
            # then anything left floating where the gun was
            cs = comps(im)
            for c in cs[1:]:
                if len(c) < 40:
                    for q in c: px[q] = (0, 0, 0, 0)
            im.save(fp); m.save(mpth); dg += 1
    print(f'deaths: gun removed from {dg} frames')
    # holds: clips whose later frames went wrong (a second gun, a prop) keep frame N for the rest of the clip.
    # <work>/<skin>/holds.json: {"whisper/throw/north": 2, ...}
    hp = os.path.join(WORK, skin, 'holds.json'); held = 0
    if os.path.exists(hp):
        import json, shutil
        for key, k in json.load(open(hp)).items():
            w, a, d = key.split('/')
            for base in ('hand', 'hand_mask'):
                dd = os.path.join(WORK, skin, 'finished', base, skin, w, 'animations', a, d)
                if not os.path.isdir(dd): continue
                fl = sorted(os.listdir(dd))
                for f in fl[k + 1:]: shutil.copy(os.path.join(dd, fl[k]), os.path.join(dd, f))
            held += 1
    print(f'cleaned {n} of {frames} frames, trimmed {m2} firing frames, held {held} clips')
if __name__ == '__main__': main()
