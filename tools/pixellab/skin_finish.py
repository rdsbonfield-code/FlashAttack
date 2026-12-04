"""Step 4: finish the downloaded frames.
  python3 tools/pixellab/skin_finish.py <skin> [--team-hue 0.5,0.72] [--hat-team] [--team-min 0.45,0.6]
- the character goes onto the game's fixed palette, with its team-coloured parts (blue by default) as the magenta team key
  the game paints red / blue per side
- the gun: lime pixels -> the gun's body ramp, magenta pixels -> its accent ramp (guns.json), so it matches its shop icon
  from every angle; a gun mask is written alongside (gun skins and the firing flash use it)
- the character's own greens (a beret, cuffs, a vest) are told apart from the lime gun key by hue and saturation (the key
  is a yellow-green, h ~0.24, s > 0.6; cloth greens are bluer and duller) and kept on a green ramp
- --team-min s,v: only colours at least this saturated and bright count as team parts (a navy jacket stays navy-grey),
  and pale near-whites (a white beard, blue-tinted highlights) go on a light ramp instead of the team colour
- --hat-team: the biggest green patch in each frame (a green beret / cap) becomes team-coloured as well
Output: <work>/<skin>/finished/{hand,hand_mask}/<skin>/<gun>/{rotations,animations/<anim>/<dir>}/... (pack_px.py --skins-only)"""
import colorsys, json, os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('PIXELLAB_WORK', os.path.join(os.getcwd(), '.pixellab-work'))
GUNS = {k: v for k, v in json.load(open(os.path.join(HERE, 'guns.json'))).items() if not k.startswith('_')}
# the trooper palette (team parts are a magenta key the game recolours per side; the gun stays out of it)
PAL = {'o': '#1a1333', 'T': '#5c0e58', 't': '#8e1689', 'm': '#d424c8', 'l': '#ff5cf4', 'h': '#ffb0fa',
       'S': '#8a4a2e', 's': '#cf8a62', 'k': '#f2b48a', 'a': '#2b2f3d', 'b': '#3f4456', 'c': '#5d6378', 'd': '#8a90a8', 'w': '#ffffff',
       'e': '#c4cad8', 'G': '#1f4a26', 'g': '#2f6b34', 'J': '#4a8a45'}
RAMPS = {'team': 'Ttmlh', 'skin': 'Ssk', 'grey': 'abcd', 'green': 'GgJ', 'pale': 'ew'}
HAT = 'tml'  # a team-coloured hat: the middle of the team ramp
# gun colour ramps (dark -> specular), the same ones the shop icons use
GR = {'m': ['#0f1322', '#222a44', '#384566', '#566790', '#8597c0', '#cfe0f6'], 'k': ['#0a0b12', '#171a27', '#262b3d', '#3a4159', '#58627f', '#8b97b8'],
      'bl': ['#1b2a6e', '#293f94', '#3b5fc0', '#5a8ee3', '#8cc2f5', '#d0f0ff'], 'or': ['#6a1e1a', '#a83a1c', '#e2661f', '#ff9a3a', '#ffc874', '#fff0c4'],
      'te': ['#0b3b45', '#11616a', '#1a9393', '#36c4b8', '#86ecdc', '#d8fff6'], 'ye': ['#6a3a12', '#a8670f', '#e09f17', '#ffcf33', '#ffe98a', '#fffbd8'],
      'w': ['#3a1a14', '#5e2c1a', '#8a4824', '#b46a34', '#d9965a', '#f2c890'], 'pu': ['#1f1050', '#341c7c', '#5232b0', '#7a54de', '#ad8cf6', '#e2d6ff'],
      'gr': ['#0f3a2e', '#1c5e34', '#2f8a3c', '#55b44c', '#93dc72', '#d6f7b6']}
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
HEXP = {k: rgb(v) for k, v in PAL.items()}; GRR = {k: [rgb(c) for c in v] for k, v in GR.items()}
HAT_TEAM = '--hat-team' in sys.argv
TEAM_MIN = tuple(float(x) for x in sys.argv[sys.argv.index('--team-min') + 1].split(',')) if '--team-min' in sys.argv else None
TEAM_HUE = tuple(float(x) for x in (sys.argv[sys.argv.index('--team-hue') + 1].split(',') if '--team-hue' in sys.argv else ('0.5', '0.72')))
def kind(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255); L = .3 * r + .59 * g + .11 * b
    if .78 < h < .95 and s > .45 and v > .3: return 'accent', L
    if .18 < h < .29 and s > .6 and g > 70: return 'lime', L
    if .18 < h < .45 and s > .25 and g > 50: return 'green', L
    if L < 42: return 'o', None
    if L > 235 and s < .15: return 'w', None
    if TEAM_MIN:
        if TEAM_HUE[0] < h < TEAM_HUE[1] and s >= TEAM_MIN[0] and v >= TEAM_MIN[1]: return 'team', L
        if L > 165 and s < .3: return 'pale', L
    elif TEAM_HUE[0] < h < TEAM_HUE[1] and (s > .25 or L > 150): return 'team', L
    if (h < .12 or h > .95) and s > .2 and r > 90: return 'skin', L
    return 'grey', L
def frames(root):
    for dp, _, fs in os.walk(root):
        for f in fs:
            if f.endswith('.png'): yield os.path.join(dp, f)
def main():
    skin = sys.argv[1]; dl = os.path.join(WORK, skin, 'download')
    parts = {w: os.path.join(dl, f'{skin}_{w}') for w in GUNS if os.path.isdir(os.path.join(dl, f'{skin}_{w}'))}
    if not parts: sys.exit(f'nothing downloaded in {dl}')
    # one set of shading thresholds for the whole skin, so frames and guns don't flicker between bands
    Ls = {r: [] for r in RAMPS}
    for root in parts.values():
        for p in frames(root):
            for (r, g, b, a) in Image.open(p).convert('RGBA').getdata():
                if a >= 128:
                    c, L = kind(r, g, b)
                    if c in Ls: Ls[c].append(L)
    TH = {r: ([sorted(v)[int(len(v) * i / len(RAMPS[r]))] for i in range(1, len(RAMPS[r]))] if v else []) for r, v in Ls.items()}
    out = os.path.join(WORK, skin, 'finished'); n = 0
    for w, root in parts.items():
        g = GUNS[w]
        for p in frames(root):
            rel = os.path.relpath(p, root); im = Image.open(p).convert('RGBA'); px = im.load()
            o = Image.new('RGBA', im.size); op = o.load(); m = Image.new('RGBA', im.size); mp = m.load(); gun = {'lime': [], 'accent': []}; greens = {}
            for y in range(im.height):
                for x in range(im.width):
                    r, gg, b, a = px[x, y]
                    if a < 128: continue
                    c, L = kind(r, gg, b)
                    if c in gun: gun[c].append((x, y, L)); continue
                    if c == 'green': greens[(x, y)] = L
                    ch = c if L is None else RAMPS[c][sum(1 for t in TH[c] if L >= t)]
                    op[x, y] = HEXP[ch] + (255,)
            # specks of lime under 4 px aren't gun (green eyes, a badge): keep them as cloth green
            pts = {(x, y): L for (x, y, L) in gun['lime']}; left = set(pts); keep = []
            while left:
                st = [left.pop()]; comp = []
                while st:
                    q = st.pop(); comp.append(q)
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            nb = (q[0] + dx, q[1] + dy)
                            if nb in left: left.remove(nb); st.append(nb)
                if len(comp) < 4:
                    for (x, y) in comp: op[x, y] = HEXP['J' if pts[(x, y)] > 110 else 'g'] + (255,)
                else: keep += [(x, y, pts[(x, y)]) for (x, y) in comp]
            gun['lime'] = keep
            hat = set()
            if HAT_TEAM and greens:   # the biggest 8-connected green patch is the hat
                left = set(greens); best = []
                while left:
                    st = [left.pop()]; comp = []
                    while st:
                        q = st.pop(); comp.append(q)
                        for dx in (-1, 0, 1):
                            for dy in (-1, 0, 1):
                                nb = (q[0] + dx, q[1] + dy)
                                if nb in left: left.remove(nb); st.append(nb)
                    if len(comp) > len(best): best = comp
                hat = set(best)
            for (x, y) in hat: op[x, y] = HEXP[HAT[sum(1 for t in TH['green'] if greens[(x, y)] >= t)]] + (255,)
            for key, pts in gun.items():
                if not pts: continue
                ramp = GRR[g['body_ramp'] if key == 'lime' else g['accent_ramp']]
                q = sorted(p_[2] for p_ in pts); q = [q[int(len(q) * i / 5)] for i in range(1, 5)]
                for (x, y, L) in pts: op[x, y] = ramp[min(5, 1 + sum(1 for k in q if L >= k))] + (255,); mp[x, y] = (255, 255, 255, 255)
            for base, img in (('hand', o), ('hand_mask', m)):
                d = os.path.join(out, base, skin, w, rel); os.makedirs(os.path.dirname(d), exist_ok=True); img.save(d)
            n += 1
    print(f'finished {n} frames for {", ".join(parts)} -> {out}')
if __name__ == '__main__': main()
