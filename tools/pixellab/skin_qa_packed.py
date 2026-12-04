# QA over the packed skin atlases (what the game draws): GUN GONE / TURNED frames, and the Major's eye-patch side.
#   python3 tools/pixellab/skin_qa_packed.py www/assets/px <out.json>   (then skin_fix_packed.py)
import json, os, sys, statistics
from collections import Counter, defaultdict
from PIL import Image
PX, OUT = sys.argv[1], sys.argv[2]
DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']
SIDE = {'east': 1, 'south-east': 1, 'north-east': 1, 'west': -1, 'south-west': -1, 'north-west': -1}
SKIN = {(0x8a, 0x4a, 0x2e), (0xcf, 0x8a, 0x62), (0xf2, 0xb4, 0x8a)}; OUTL = (0x1a, 0x13, 0x33)
TEAM = {(0x5c, 0x0e, 0x58), (0x8e, 0x16, 0x89), (0xd4, 0x24, 0xc8), (0xff, 0x5c, 0xf4), (0xff, 0xb0, 0xfa)}
N8 = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]
def comps(pts):
    left = set(pts); out = []
    while left:
        st = [left.pop()]; c = []
        while st:
            q = st.pop(); c.append(q)
            for dx, dy in N8:
                n = (q[0] + dx, q[1] + dy)
                if n in left: left.remove(n); st.append(n)
        out.append(c)
    return out
def info(im, gm):
    px = im.load(); mp = gm.load(); W, H = im.size
    op = [(x, y) for y in range(H) for x in range(W) if px[x, y][3]]
    if not op: return None
    gun = [(x, y) for (x, y) in op if mp[x, y][3] and mp[x, y][0] > 128]
    body = [p for p in op if mp[p][3] == 0 or mp[p][0] <= 128]
    ys = [p[1] for p in body]; top, bot = min(ys), max(ys); h = bot - top + 1
    axis = statistics.median([p[0] for p in body if top + .35 * h <= p[1] <= top + .8 * h] or [p[0] for p in body])
    gx = sum(p[0] for p in gun) / len(gun) if gun else None
    # eye patch: band just under the beret (team-coloured rows in the top third)
    patch = None
    tr = [p[1] for p in body if px[p][:3] in TEAM and p[1] < top + .35 * h]
    if tr:
        b0 = max(tr) + 1; band = [p for p in body if b0 <= p[1] <= b0 + 5]
        sk = [p for p in band if px[p][:3] in SKIN]
        if len(sk) >= 5:
            fx = sum(p[0] for p in sk) / len(sk)
            dark = [p for p in band if px[p][:3] == OUTL and all(0 <= p[0] + dx < W and 0 <= p[1] + dy < H and px[p[0] + dx, p[1] + dy][3] for dx, dy in N8)]
            cs = [c for c in comps(dark) if len(c) >= 4]
            if cs:
                c = max(cs, key=len); cx = sum(p[0] for p in c) / len(c)
                patch = 'L' if cx < fx - 1 else 'R' if cx > fx + 1 else 'C'
            else: patch = 'none'
    return dict(g=len(gun), gx=gx, axis=axis, patch=patch)
pack = json.load(open(os.path.join(PX, 'pack.json'))); flags = []; pat = defaultdict(Counter)
ONLY = sys.argv[sys.argv.index('--skins') + 1].split(',') if '--skins' in sys.argv else None   # e.g. --skins hazmat,ghost
for sk, s in pack['skins'].items():
    if ONLY and sk not in ONLY: continue
    for part, p in s['parts'].items():
        if part == 'base' or not p.get('mask'): continue
        A = Image.open(os.path.join(PX, p['file'])).convert('RGBA'); M = Image.open(os.path.join(PX, p['mask'])).convert('RGBA'); S = p['size']
        for anim, m in p['anims'].items():
            if anim == 'death': continue
            for di, d in enumerate(DIRS):
                fr = []
                for f in range(m['n']):
                    b = (f * S, (m['row'] + di) * S, f * S + S, (m['row'] + di) * S + S); fr.append(info(A.crop(b), M.crop(b)))
                med = statistics.median([x['g'] for x in fr if x]) if fr else 0
                for f, x in enumerate(fr):
                    if not x: continue
                    key = [sk, part, anim, d, f]
                    if anim in ('idle', 'walk', 'shoot', 'walkshoot') and med >= 15 and x['g'] < .35 * med and 'north' not in d:
                        flags.append(key + ['GUN GONE', f"{x['g']} gun px vs {med:.0f}"])
                    if anim in ('idle', 'walk', 'shoot', 'walkshoot') and d in SIDE and x['gx'] is not None and (x['gx'] - x['axis']) * SIDE[d] < -3:
                        flags.append(key + ['TURNED', f"gun {x['gx'] - x['axis']:+.0f}px from body, should be on the {'right' if SIDE[d] > 0 else 'left'}"])
                    if sk == 'major' and x['patch']: pat[d][x['patch']] += 1; key.append(x['patch']); flags.append(key + ['PATCH', x['patch']])
json.dump(flags, open(OUT, 'w'))
c = Counter((f[0], f[5]) for f in flags if f[5] != 'PATCH'); print(c)
print({d: dict(v) for d, v in pat.items()})
