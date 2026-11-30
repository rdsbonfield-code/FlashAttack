"""Step 4b: remove stray detached bits PixelLab sometimes leaves around a character.
  python3 tools/pixellab/skin_clean.py <skin>
- firing clips: keep only the character (the game draws its own muzzle flash), so detached smoke, shells,
  streaks and 'bullets' go
- every other clip: detached specks under 25 px, and any detached bit with team-key magenta in it, go
  (they'd show up as red / blue blobs in game)
- firing clips again: pixels that stick out more than 3 px past the clip's first frame (trails, hooks, flung-out hands,
  ejected shells still touching the body) go, and so do PixelLab's own muzzle flashes and smoke (white / yellow pixels
  that weren't in the first frame) - the game draws its own flash at the muzzle, pointing the right way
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
            shoot = os.sep + 'shoot' + os.sep in p
            drop = [c for c in cs[1:] if shoot or len(c) < 25 or any(px[q][:3] in TEAM for q in c)]
            if not drop: continue
            mp_path = p.replace(os.sep + 'hand' + os.sep, os.sep + 'hand_mask' + os.sep, 1)
            m = Image.open(mp_path).convert('RGBA') if os.path.exists(mp_path) else None; mp = m.load() if m else None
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
    print(f'cleaned {n} of {frames} frames, trimmed {m2} firing frames')
if __name__ == '__main__': main()
