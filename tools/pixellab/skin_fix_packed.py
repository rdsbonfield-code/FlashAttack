# Fix the packed skin atlases in place from skin_qa_packed.py output: hold the last good frame over turned / gun-gone
# frames, paste the Major's idle eye band into his front-facing idle / walk / fire frames (patch stays on his right eye),
# and strip smoke left in idle / fire clips. Run on a clean checkout of www/assets/px (it re-applies from the original art).
#   python3 tools/pixellab/skin_fix_packed.py www/assets/px <qa.json>
import json, os, sys, statistics
from collections import defaultdict
from PIL import Image
PX, QA = sys.argv[1], sys.argv[2]; DRY = '--dry' in sys.argv
DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']
SKIN = {(0x8a, 0x4a, 0x2e), (0xcf, 0x8a, 0x62), (0xf2, 0xb4, 0x8a)}
TEAM = {(0x5c, 0x0e, 0x58), (0x8e, 0x16, 0x89), (0xd4, 0x24, 0xc8), (0xff, 0x5c, 0xf4), (0xff, 0xb0, 0xfa)}
PALE = {(0xff, 0xff, 0xff), (0xc4, 0xca, 0xd8), (0xd0, 0xf0, 0xff), (0xcf, 0xe0, 0xf6), (0x8a, 0x90, 0xa8), (0x8c, 0xc2, 0xf5)}
N8 = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]
F = json.load(open(QA)); pack = json.load(open(os.path.join(PX, 'pack.json')))['skins']
if '--skins' in sys.argv: pack = {k: v for k, v in pack.items() if k in sys.argv[sys.argv.index('--skins') + 1].split(',')}   # only these (others are already fixed)
holds = defaultdict(set); patch = defaultdict(dict)
for f in F:
    if f[5] in ('TURNED', 'GUN GONE'): holds[tuple(f[:4])].add(f[4])
    if f[0] == 'major' and len(f) > 6 and f[6] == 'PATCH' and f[3] in ('south', 'south-east', 'south-west'): patch[tuple(f[:4])][f[4]] = f[5]
atl = {}
def get(sk, g):
    p = pack[sk]['parts'][g]
    if (sk, g) not in atl: atl[(sk, g)] = (Image.open(os.path.join(PX, p['file'])).convert('RGBA'), Image.open(os.path.join(PX, p['mask'])).convert('RGBA'), p)
    return atl[(sk, g)]
def cell(p, a, d, f): S = p['size']; r = p['anims'][a]['row'] + DIRS.index(d); return (f * S, r * S, f * S + S, r * S + S)
log = []
# 1. holds: frames from the first bad one on take the last good frame
for (sk, g, a, d), bad in holds.items():
    A, M, p = get(sk, g); first = min(bad)
    if first >= 3: first -= 1   # the turn starts a frame before the gun crosses over
    if first == 0: log.append(f'SKIP hold {sk} {g} {a} {d}: frame 0 bad'); continue
    src = cell(p, a, d, first - 1); ca, cm = A.crop(src), M.crop(src)
    for f in range(first, p['anims'][a]['n']):
        b = cell(p, a, d, f); A.paste(ca, b[:2]); M.paste(cm, b[:2])
    log.append(f'hold {sk} {g} {a} {d}: frames {first}-{p["anims"][a]["n"] - 1} <- {first - 1}')
# 2. eye patch: copy the eye band (under the beret) from a frame with the patch on his right eye (viewer's left)
def anchor(im, gm):
    px = im.load(); mp = gm.load(); W, H = im.size
    body = [(x, y) for y in range(H) for x in range(W) if px[x, y][3] and not (mp[x, y][3] and mp[x, y][0] > 128)]
    if not body: return None
    top = min(p[1] for p in body); h = max(p[1] for p in body) - top + 1
    rows = sorted({p[1] for p in body if px[p][:3] in TEAM and p[1] < top + .35 * h})
    if not rows: return None
    b0 = rows[0]
    while b0 + 1 in rows: b0 += 1          # the beret: the unbroken run of team rows from the top (not the shoulder pads)
    b0 += 1; sk = [p[0] for p in body if b0 <= p[1] <= b0 + 5 and px[p][:3] in SKIN]
    return (b0, round(statistics.median(sk))) if len(sk) >= 5 else None
for g in (pack['major']['parts'] if 'major' in pack else []):
    A, M, p = get('major', g)
    for d in ('south-east', 'south', 'south-west'):
        rb = cell(p, 'idle', d, 0); ri, rm = A.crop(rb), M.crop(rb); ra = anchor(ri, rm)
        if not ra: log.append(f'SKIP face {g} {d}: no anchor'); continue
        rp, rmp = ri.load(), rm.load()
        for a in ('idle', 'walk', 'shoot'):
            for f in range(p['anims'][a]['n']):
                if a == 'idle' and f == 0: continue
                tb = cell(p, a, d, f); ti, tm = A.crop(tb), M.crop(tb); ta = anchor(ti, tm)
                if not ta: log.append(f'SKIP face {g} {a} {d} f{f}: no anchor'); continue
                dy, dx = ta[0] - ra[0], ta[1] - ra[1]; tp, tmp = ti.load(), tm.load(); n = 0
                for y in range(ra[0], ra[0] + 6):
                    for x in range(ra[1] - 8, ra[1] + 9):
                        X, Y = x + dx, y + dy
                        if not (0 <= x < ri.width and 0 <= y < ri.height and 0 <= X < ti.width and 0 <= Y < ti.height): continue
                        if not rp[x, y][3] or not tp[X, Y][3]: continue
                        if (rmp[x, y][3] and rmp[x, y][0] > 128) or (tmp[X, Y][3] and tmp[X, Y][0] > 128): continue
                        if tp[X, Y] != rp[x, y]: tp[X, Y] = rp[x, y]; n += 1
                A.paste(ti, tb[:2]); log.append(f'face {g} {a} {d} f{f}: {n} px')
# idle smoke: white pixels outside frame 0's silhouette
nw = 0
for sk, s_ in pack.items():
    for g, p in s_['parts'].items():
        if g == 'base' or not p.get('mask'): continue
        A, M, p = get(sk, g)
        SMOKE = ((255, 255, 255), (0xc4, 0xca, 0xd8), (0x1f, 0x4a, 0x26), (0x2f, 0x6b, 0x34), (0x4a, 0x8a, 0x45))
        for a, dil in (('idle', 1), ('shoot', 3)):
          for d in DIRS:
            r0 = A.crop(cell(p, a, d, 0)); p0 = r0.load(); rng = range(-dil, dil + 1)
            for f in range(1, p['anims'][a]['n']):
                b = cell(p, a, d, f); im = A.crop(b); px = im.load(); ch = False; mim = M.crop(b); mk = mim.load()
                for y in range(im.height):
                    for x in range(im.width):
                        if px[x, y][3] and (px[x, y][:3] in SMOKE[:2] if a == 'idle' else not (mk[x, y][3] and mk[x, y][0] > 128)) and not any(0 <= x + dx < im.width and 0 <= y + dy < im.height and p0[x + dx, y + dy][3] for dx in rng for dy in rng):
                            px[x, y] = (0, 0, 0, 0); ch = True; nw += 1
                            if a == 'shoot': mk[x, y] = (0, 0, 0, 0)
                if a == 'shoot':   # green puffs (split muzzle smoke) not in frame 0, then the outline ring they leave
                    GR = SMOKE[2:]; OL = (0x1a, 0x13, 0x33); gone = set()
                    W3 = range(-3, 4)
                    cand = {(x, y) for y in range(im.height) for x in range(im.width) if px[x, y][3] and px[x, y][:3] in GR and not any(0 <= x + dx < im.width and 0 <= y + dy < im.height and p0[x + dx, y + dy][3] and p0[x + dx, y + dy][:3] in GR for dx in W3 for dy in W3)}
                    left = set(cand)
                    while left:
                        st = [left.pop()]; c = []
                        while st:
                            q = st.pop(); c.append(q)
                            for ddx, ddy in N8:
                                n_ = (q[0] + ddx, q[1] + ddy)
                                if n_ in left: left.remove(n_); st.append(n_)
                        if len(c) >= 4:
                            for (x, y) in c: px[x, y] = (0, 0, 0, 0); mk[x, y] = (0, 0, 0, 0); ch = True; nw += 1; gone.add((x, y))
                    if gone:
                        for y in range(im.height):
                            for x in range(im.width):
                                if px[x, y][3] and px[x, y][:3] == OL and any((x + dx, y + dy) in gone for dx in (-1, 0, 1) for dy in (-1, 0, 1)) and not any(0 <= x + dx < im.width and 0 <= y + dy < im.height and px[x + dx, y + dy][3] and px[x + dx, y + dy][:3] != OL for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy):
                                    px[x, y] = (0, 0, 0, 0)
                if ch: A.paste(im, b[:2]); M.paste(mim, b[:2])
log.append(f'idle smoke: removed {nw} px')
# 3. detached pale specks (smoke, shells) in idle / walk / shoot
nsp = 0
for sk, s in pack.items():
    for g, p in s['parts'].items():
        if g == 'base' or not p.get('mask'): continue
        A, M, p = get(sk, g)
        for a in ('idle', 'walk', 'shoot', 'walkshoot'):
            if a not in p['anims']: continue
            for d in DIRS:
                for f in range(p['anims'][a]['n']):
                    b = cell(p, a, d, f); im = A.crop(b); px = im.load(); W, H = im.size
                    op = {(x, y) for y in range(H) for x in range(W) if px[x, y][3]}; left = set(op); cs = []
                    while left:
                        st = [left.pop()]; c = []
                        while st:
                            q = st.pop(); c.append(q)
                            for ddx, ddy in N8:
                                n_ = (q[0] + ddx, q[1] + ddy)
                                if n_ in left: left.remove(n_); st.append(n_)
                        cs.append(c)
                    if len(cs) < 2: continue
                    main = max(cs, key=len); ch = False
                    for c in cs:
                        if c is main or len(c) > 80: continue
                        if sum(px[q][:3] in PALE for q in c) >= .6 * len(c) or len(c) <= 3:
                            for q in c: px[q] = (0, 0, 0, 0)
                            ch = True; nsp += 1
                    if ch: A.paste(im, b[:2])
log.append(f'removed {nsp} detached pale specks')
print('\n'.join(log))
if not DRY:
    for (sk, g), (A, M, p) in atl.items(): A.save(os.path.join(PX, p['file']), optimize=True); M.save(os.path.join(PX, p['mask']), optimize=True)
