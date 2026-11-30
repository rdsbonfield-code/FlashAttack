"""Builds workbench drawings (exact pixel rows) for every finished frame of a skin; skin_lint.mjs sends and lints them.
  python3 tools/pixellab/skin_lint_build.py <skin>"""
import json, os, sys, string
from PIL import Image
WORK = os.environ.get('PIXELLAB_WORK', os.path.join(os.getcwd(), '.pixellab-work'))
skin = sys.argv[1]; root = os.path.join(WORK, skin, 'finished', 'hand', skin); out = os.path.join(WORK, skin, 'lint')
os.makedirs(out, exist_ok=True)
for f in os.listdir(out): os.remove(os.path.join(out, f))
pool = [c for c in string.ascii_letters + string.digits + '!#$%&()*+,-/:;<=>?@[]^_{|}~']
cols = {}
def rows_of(p):
    im = Image.open(p).convert('RGBA'); px = im.load(); rows = []
    for y in range(im.height):
        r = ''
        for x in range(im.width):
            c = px[x, y]
            if c[3] < 128: r += '.'; continue
            h = '#%02x%02x%02x' % c[:3]
            if h not in cols: cols[h] = pool[len(cols)]
            r += cols[h]
        rows.append(r)
    return rows, im.width
jobs = []
for w in sorted(os.listdir(root)):
    for anim in sorted(os.listdir(os.path.join(root, w, 'animations'))):
        base = os.path.join(root, w, 'animations', anim); dirs = sorted(os.listdir(base))
        n = max(len(os.listdir(os.path.join(base, d))) for d in dirs); per = max(1, 32 // n)
        for ci in range(0, len(dirs), per):
            vs = dirs[ci:ci + per]; views = {}; size = 64
            for d in vs:
                files = sorted(os.listdir(os.path.join(base, d))); poses = {}; frames = []
                for i in range(n):
                    rows, size = rows_of(os.path.join(base, d, files[i % len(files)])); poses[f'f{i + 1}'] = {"body": {"draw": [{"op": "grid", "at": [0, 0], "legend": None, "rows": rows}]}}; frames.append(f'f{i + 1}')
                views[d] = {"nodes": {"body": {"layer": "body", "at": [0, 0], "draw": []}}, "poses": poses, "frames": frames}
            jobs.append((f'{w}_{anim}_{ci}', size, n, vs, views))
pal = {k: h for h, k in cols.items()}; legend = {k: k for k in pal}
for key, size, n, vs, views in jobs:
    for v in views.values():
        for p in v['poses'].values(): p['body']['draw'][0]['legend'] = legend
    json.dump({"job": {"canvas": [size, size], "frame_count": n, "views": [{"id": d, "offset": [0, 0]} for d in vs], "source_bookends_exact": False},
               "scene": {"palette": pal, "layers": [{"id": "body", "name": "Body - figure"}], "views": views}}, open(os.path.join(out, key + '.json'), 'w'))
print(len(jobs), 'drawings ->', out)
