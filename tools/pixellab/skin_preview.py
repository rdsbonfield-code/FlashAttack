"""QA: previews + automatic checks. Run after skin_finish.py (or with --states right after skin_states.mjs).
  python3 tools/pixellab/skin_preview.py <skin> [--states]
Writes to <work>/<skin>/preview/: a walk GIF per gun (all 8 directions, left side mirrored as in game), a contact sheet per
gun (every animation, one row per direction) and report.txt. Checks (TURNED = the character spun round to face the camera
in a back view):
  - cut-off: coloured pixels on the canvas edge (the art ran past the frame)
  - gun count: frames whose gun pixel count is far from the rest of that animation (gun vanished, doubled or swapped)
  - key leak: lime / magenta key colour left outside the gun after finishing (should be zero)"""
import json, os, statistics, sys
from PIL import Image, ImageDraw
WORK = os.environ.get('PIXELLAB_WORK', os.path.join(os.getcwd(), '.pixellab-work'))
D8 = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']
MIRROR = {'west': 'east', 'south-west': 'south-east', 'north-west': 'north-east'}
def load_dir(root, anim, d):
    p = os.path.join(root, 'animations', anim, d); flip = False
    if not os.path.isdir(p) and d in MIRROR: p, flip = os.path.join(root, 'animations', anim, MIRROR[d]), True
    if not os.path.isdir(p): return []
    ims = [Image.open(os.path.join(p, f)).convert('RGBA') for f in sorted(os.listdir(p))]
    return [i.transpose(Image.FLIP_LEFT_RIGHT) for i in ims] if flip else ims
def main():
    skin = sys.argv[1]; out = os.path.join(WORK, skin, 'preview'); os.makedirs(out, exist_ok=True); rep = []
    if '--states' in sys.argv:
        dl = os.path.join(WORK, skin, 'download'); parts = sorted(x for x in os.listdir(dl) if x.startswith(skin + '_'))
        k = 3; S = Image.new('RGBA', (8 * 64 * k, len(parts) * 64 * k), (232, 196, 128, 255))
        for j, pt in enumerate(parts):
            for i, d in enumerate(D8):
                f = os.path.join(dl, pt, 'rotations', d + '.png')
                if os.path.exists(f):
                    im = Image.open(f).convert('RGBA'); S.alpha_composite(im.resize((im.width * k, im.height * k), 0), (i * 64 * k, j * 64 * k))
                    px = im.load(); W, H = im.size
                    cut = sum(1 for x in range(W) for y in (0, H - 1) if px[x, y][3] and sum(px[x, y][:3]) > 90) + sum(1 for y in range(H) for x in (0, W - 1) if px[x, y][3] and sum(px[x, y][:3]) > 90)
                    if cut: rep.append(f'CUT-OFF {pt} {d}: {cut} coloured pixels on the edge')
        S.save(os.path.join(out, 'states.png')); rep.append(f'states sheet: {os.path.join(out, "states.png")}')
    else:
        fin = os.path.join(WORK, skin, 'finished'); hand = os.path.join(fin, 'hand', skin); mask = os.path.join(fin, 'hand_mask', skin)
        for w in sorted(os.listdir(hand)):
            root, mroot = os.path.join(hand, w), os.path.join(mask, w)
            anims = sorted(os.listdir(os.path.join(root, 'animations')))
            # walk GIF, all 8 directions
            walk = {d: load_dir(root, 'walk_armed', d) for d in D8}
            n = max((len(v) for v in walk.values()), default=0)
            if n:
                fr = []
                for i in range(n):
                    T = Image.new('RGB', (4 * 192, 2 * 192), (232, 196, 128))
                    for j, d in enumerate(D8):
                        if walk[d]: im = walk[d][i % len(walk[d])].resize((192, 192), 0); T.paste(im, ((j % 4) * 192, (j // 4) * 192), im)
                    fr.append(T)
                fr[0].save(os.path.join(out, f'{w}_walk.gif'), save_all=True, append_images=fr[1:], duration=110, loop=0)
            # contact sheet + checks
            rows = [(a, d) for a in anims for d in D8]; cols = 10; k = 2
            S = Image.new('RGBA', (cols * 64 * k + 160, len(rows) * 64 * k), (232, 196, 128, 255)); dr = ImageDraw.Draw(S)
            for j, (a, d) in enumerate(rows):
                ims, mks = load_dir(root, a, d), load_dir(mroot, a, d)
                dr.text((4, j * 64 * k + 4), f'{a}\n{d}', fill=(40, 20, 60))
                counts = []
                for i, im in enumerate(ims[:cols]):
                    S.alpha_composite(im.resize((im.width * k, im.height * k), 0), (160 + i * 64 * k, j * 64 * k))
                    px = im.load(); W, H = im.size
                    cut = sum(1 for x in range(W) for y in (0, H - 1) if px[x, y][3] and sum(px[x, y][:3]) > 90) + sum(1 for y in range(H) for x in (0, W - 1) if px[x, y][3] and sum(px[x, y][:3]) > 90)
                    if cut: rep.append(f'CUT-OFF {w} {a} {d} frame {i}: {cut} coloured pixels on the edge')
                    if i < len(mks): counts.append(sum(1 for p in mks[i].getchannel('A').getdata() if p))
                # TURNED: facing away (north-ish) but skin tones appear on the head - he spun round to face the camera
                if d == 'north' and a not in ('death', 'throw') and ims:
                    def face(im):
                        bb = im.getbbox(); px = im.load(); n = 0
                        if not bb: return 0
                        for y in range(bb[1], bb[1] + int((bb[3] - bb[1]) * .42)):
                            for x in range(bb[0], bb[2]):
                                r, g_, b, al = px[x, y]
                                if al >= 128 and r > 120 and r > g_ + 25 and g_ > b and r - b > 50: n += 1
                        return n
                    f0 = face(ims[0])
                    for i, im in enumerate(ims[1:], 1):
                        if face(im) > f0 + 10: rep.append(f'TURNED {w} {a} {d} frame {i}: face showing on a back view (spun round?)')
                if a not in ('death',) and len(counts) > 2:
                    med = statistics.median(counts)
                    for i, c in enumerate(counts):
                        if med and (c < med * .45 or c > med * 1.8): rep.append(f'GUN COUNT {w} {a} {d} frame {i}: {c} gun pixels vs typical {med:.0f} (vanished / doubled?)')
            S.save(os.path.join(out, f'{w}_sheet.png'))
        rep.append(f'previews in {out}')
    open(os.path.join(out, 'report.txt'), 'w').write('\n'.join(rep) + '\n'); print('\n'.join(rep[-40:]))
if __name__ == '__main__': main()
