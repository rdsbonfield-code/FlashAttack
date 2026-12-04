"""Builds www/assets/px (the Pixel graphics pack) from PixelLab output.
usage: python3 tools/pack_px.py <pixellab out dir>
       python3 tools/pack_px.py <finished dir> --skins-only   (rebuild just the character skins, keep the rest of the pack)
       python3 tools/pack_px.py <out dir> --items-only        (rebuild just items.png: gun icons, grenades, props)
       python3 tools/pack_px.py <dir with tiles/> --tiles-only (rebuild just the map tilesets)
       python3 tools/pack_px.py <dir with fx/> --fx-only       (rebuild just the effect sprites)
       python3 tools/pack_px.py <dir with props/> --deco-only  (rebuild just deco.png: level scenery, props/<map>/<name>.png)"""
import json, os, sys
from PIL import Image
SRC = [a for a in sys.argv[1:] if not a.startswith('--')][0]; DST = os.path.join(os.path.dirname(__file__), '..', 'www', 'assets', 'px'); os.makedirs(DST, exist_ok=True)
SKINS_ONLY = '--skins-only' in sys.argv
ITEMS_ONLY = '--items-only' in sys.argv
TILES_ONLY = '--tiles-only' in sys.argv
FX_ONLY = '--fx-only' in sys.argv
DECO_ONLY = '--deco-only' in sys.argv
PARTIAL = SKINS_ONLY or ITEMS_ONLY or TILES_ONLY or FX_ONLY or DECO_ONLY
pack = {'chars': {}, 'items': {}, 'tiles': {}}
if PARTIAL: pack = json.load(open(os.path.join(DST, 'pack.json')))
DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']  # index = angle / 45deg
ANIMS = {'idle': 'breathing_idle', 'walk': 'walking', 'crouch': 'crouching', 'death': 'falling_backward', 'sneak': 'walking_while_crouched', 'throw': 'throw_object'}

def paste_centered(atlas, im, x, y, S):
    # some clips (the firing ones) come back on a bigger canvas at the same scale: centre them in the cell, don't crop the corner
    if im.size != (S, S):
        ox, oy = (im.width - S) // 2, (im.height - S) // 2
        im = im.crop((ox, oy, ox + S, oy + S))
    atlas.paste(im, (x, y))

def trim(im):
    bb = im.getbbox(); return im.crop(bb) if bb else im

# ---- troopers: one atlas per team, a row per (anim, direction), a column per frame
for team in (() if PARTIAL else ('blue', 'red')):
    base = os.path.join(SRC, 'chars', team, 'Idle'); rows = []; meta = {}
    for key, folder in ANIMS.items():
        frames_by_dir = []
        for d in DIRS:
            p = os.path.join(base, 'animations', folder, d)
            fr = sorted(os.listdir(p)) if os.path.isdir(p) else []
            frames_by_dir.append([os.path.join(p, f) for f in fr] or [os.path.join(base, 'rotations', d + '.png')])
        meta[key] = {'row': len(rows), 'n': max(len(f) for f in frames_by_dir), 'real': any(os.path.isdir(os.path.join(base, 'animations', folder, d)) for d in DIRS)}
        rows += frames_by_dir
    S = 48; cols = max(len(r) for r in rows)
    atlas = Image.new('RGBA', (cols * S, len(rows) * S))
    for y, r in enumerate(rows):
        for x in range(cols): atlas.paste(Image.open(r[x % len(r)]).convert('RGBA'), (x * S, y * S))
    atlas.save(os.path.join(DST, f'trooper_{team}.png'), optimize=True)
    pack['chars'][team] = {'file': f'trooper_{team}.png', 'size': S, 'anims': meta}

# ---- armed troopers (the gun is part of the pose, drawn in a lime key colour the game recolours)
if not PARTIAL: pack['armed'] = {}
ARMED_ANIMS = {'idle': 'breathing_idle', 'walk': 'walking', 'shoot': 'shoot'}
adir = '' if PARTIAL else os.path.join(SRC, 'armed')
for k in sorted(os.listdir(adir)) if os.path.isdir(adir) else []:
    base = os.path.join(adir, k, 'Idle')
    if not os.path.isdir(base): continue
    rows = []; meta = {}
    for key, folder in ARMED_ANIMS.items():
        fb = []
        # the shooting pose is generated for the right-hand directions only and mirrored for the left (always matches;
        # straight down borrows south-east and the game picks the mirrored one when aiming down-left)
        SRC_DIR = {'south': 'south-east', 'south-west': '~south-east', 'west': '~east', 'north-west': '~north-east'} if key == 'shoot' else {}
        # left-facing directions that weren't made are mirrors of the right-facing ones; a missing south borrows south-east
        if folder:
            for d_, m_ in (('west', '~east'), ('south-west', '~south-east'), ('north-west', '~north-east'), ('south', 'south-east')):
                if not os.path.isdir(os.path.join(base_dir, 'animations', folder, d_)): SRC_DIR.setdefault(d_, m_)
                elif d_ in SRC_DIR and key == 'shoot' and d_ == 'south': SRC_DIR.pop(d_)
        for d in DIRS:
            sd = SRC_DIR.get(d, d); flip = sd.startswith('~'); sd = sd.lstrip('~')
            p = os.path.join(base, 'animations', folder, sd); fr = sorted(os.listdir(p)) if os.path.isdir(p) else []
            fb.append([(os.path.join(p, f), flip) for f in fr] or [(os.path.join(base, 'rotations', d + '.png'), False)])
        meta[key] = {'row': len(rows), 'n': max(len(f) for f in fb), 'real': any(os.path.isdir(os.path.join(base, 'animations', folder, d)) for d in DIRS)}
        rows += fb
    S = Image.open(rows[0][0][0]).size[0]; cols = max(len(r) for r in rows); atlas = Image.new('RGBA', (cols * S, len(rows) * S))   # 48 or 64 px cells
    for y, r in enumerate(rows):
        for x in range(cols):
            f, flip = r[x % len(r)]; im = Image.open(f).convert('RGBA')
            paste_centered(atlas, im.transpose(Image.FLIP_LEFT_RIGHT) if flip else im, x * S, y * S, S)
    atlas.save(os.path.join(DST, f'armed_{k}.png'), optimize=True)
    team, gun = k.split('_'); pack['armed'].setdefault(team, {})[gun] = {'file': f'armed_{k}.png', 'size': S, 'anims': meta}

# ---- character skins: one atlas per (skin, part). part 'base' = unarmed (idle pose, crouch, death, throw);
# each weapon part = that skin holding that gun (idle, walk, shoot). Team colours and the gun are key colours the game paints.
def build(base_dir, anims, out_name):
    rows = []; meta = {}
    for key, folder in anims.items():
        # real frames wherever they exist. Only a direction that wasn't made borrows another: left-facing ones mirror the
        # right-facing ones (which makes him left-handed, so animate all 8 for anything new) and a missing south uses south-east
        SRC_DIR = {}
        if folder:
            for d_, m_ in (('west', '~east'), ('south-west', '~south-east'), ('north-west', '~north-east'), ('south', 'south-east')):
                if not os.path.isdir(os.path.join(base_dir, 'animations', folder, d_)): SRC_DIR[d_] = m_
        fb = []
        for d in DIRS:
            sd = SRC_DIR.get(d, d); flip = sd.startswith('~'); sd = sd.lstrip('~')
            p = os.path.join(base_dir, 'animations', folder, sd) if folder else ''
            fr = sorted(os.listdir(p)) if p and os.path.isdir(p) else []
            fb.append([(os.path.join(p, f), flip) for f in fr] or [(os.path.join(base_dir, 'rotations', d + '.png'), False)])
        meta[key] = {'row': len(rows), 'n': max(len(f) for f in fb), 'real': bool(folder) and any(os.path.isdir(os.path.join(base_dir, 'animations', folder, d)) for d in DIRS)}
        rows += fb
    S = Image.open(rows[0][0][0]).size[0]; cols = max(len(r) for r in rows); atlas = Image.new('RGBA', (cols * S, len(rows) * S))   # 48 or 64 px cells
    for y, r in enumerate(rows):
        for x in range(cols):
            f, flip = r[x % len(r)]; im = Image.open(f).convert('RGBA')
            paste_centered(atlas, im.transpose(Image.FLIP_LEFT_RIGHT) if flip else im, x * S, y * S, S)
    atlas.save(os.path.join(DST, out_name), optimize=True)
    return {'file': out_name, 'size': S, 'anims': meta}

pack.setdefault('skins', {})
if not PARTIAL: pack['skins'] = {}
sdir = '' if ITEMS_ONLY or TILES_ONLY or FX_ONLY else os.path.join(SRC, 'skins')
for sk in sorted(os.listdir(sdir)) if os.path.isdir(sdir) else []:
    # every download of a character group holds all its states; use the fullest one
    cands = [os.path.join(sdir, sk, d) for d in os.listdir(os.path.join(sdir, sk)) if os.path.isdir(os.path.join(sdir, sk, d))]
    if not cands: continue
    root = max(cands, key=lambda d: len(os.listdir(d)))
    parts = {}
    if os.path.isdir(os.path.join(root, 'Idle')):
        parts['base'] = build(os.path.join(root, 'Idle'), {'idle': None, 'crouch': 'crouching', 'death': 'falling_backward', 'throw': 'throw_object'}, f'skin_{sk}_base.png')
    for w in ['pip', 'whisper', 'buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot']:
        if os.path.isdir(os.path.join(root, w, 'rotations')):
            parts[w] = build(os.path.join(root, w), {'idle': 'breathing_idle', 'walk': 'walking', 'shoot': 'shoot'}, f'skin_{sk}_{w}.png')
    if 'base' in parts: pack['skins'][sk] = {'parts': parts}

# finished skins (one character, a set per gun, finished in the PixelLab workbench): SRC/hand/<skin>/<gun>/ with the
# matching gun-pixel masks in SRC/hand_mask/<skin>/<gun>/ (same layout) for gun skins and the firing flash
GUN_IDS = ['pip', 'whisper', 'buzzer', 'thumper', 'triad', 'lancer', 'hammer', 'longshot']
HELD = {'idle': 'idle', 'walk': 'walk_armed', 'shoot': 'shoot', 'walkshoot': 'walkfire', 'crouch': 'crouch', 'death': 'death', 'throw': 'throw'}
hdir = '' if ITEMS_ONLY or TILES_ONLY or FX_ONLY else os.path.join(SRC, 'hand')
for sk in sorted(os.listdir(hdir)) if os.path.isdir(hdir) else []:
    root = os.path.join(hdir, sk); parts = {}
    for w in GUN_IDS:
        d = os.path.join(root, w)
        if not os.path.isdir(os.path.join(d, 'rotations')): continue
        anims = {k: v for k, v in HELD.items() if os.path.isdir(os.path.join(d, 'animations', v))}
        parts[w] = build(d, anims, f'skin_{sk}_{w}.png')
        md = os.path.join(SRC, 'hand_mask', sk, w)
        if os.path.isdir(md):
            build(md, anims, f'skin_{sk}_{w}_gun.png'); parts[w]['mask'] = f'skin_{sk}_{w}_gun.png'
    if parts: pack['skins'][sk] = {'parts': {**pack['skins'].get(sk, {}).get('parts', {}), **parts}}  # keep parts not rebuilt (e.g. base)

# ---- items: trimmed single sprites
# guns: the PixelLab icons picked in QA (side view, pointing right, one shared pixel size; matching the held guns)
ITEMS = {'gun_pip': 'icon_pip', 'gun_whisper': 'icon_whisper', 'gun_buzzer': 'icon_buzzer', 'gun_thumper': 'icon_thumper',
         'gun_triad': 'icon_triad', 'gun_lancer': 'icon_lancer', 'gun_hammer': 'icon_hammer', 'gun_longshot': 'icon_longshot',
         'nade_frag': 'nade_frag_0', 'nade_flash': 'nade_flash_0', 'nade_molly': 'nade_molly_0', 'nade_smoke': 'nade_smoke_0',
         'charge': 'charge_0', 'planks': 'planks_0', 'vent': 'vent_0', 'door': 'door_soft0',
         'crate_dustbowl': 'crate_dustbowl_soft0', 'crate_frostbite': 'crate_frostbite_soft0', 'crate_ruins': 'crate_ruins_soft0',
         'crate_docks': 'crate_docks_soft0', 'crate_foundry': 'crate_foundry_soft1'}
FLIP = set()  # every icon is drawn pointing right
sheet = []; x = 0
for k, f in ({} if SKINS_ONLY or TILES_ONLY or FX_ONLY or DECO_ONLY else ITEMS).items():
    im = trim(Image.open(os.path.join(SRC, 'img', f + '.png')).convert('RGBA'))
    if k in FLIP: im = im.transpose(Image.FLIP_LEFT_RIGHT)  # generated pointing left; every gun must point right
    sheet.append((k, im, x)); x += im.width + 2
if sheet:
    H = max(im.height for _, im, _ in sheet); S2 = Image.new('RGBA', (x, H))
    for k, im, x0 in sheet: S2.paste(im, (x0, 0)); pack['items'][k] = [x0, 0, im.width, im.height]
    S2.save(os.path.join(DST, 'items.png'), optimize=True)

# ---- tilesets: wang 2x2-corner tiles, indexed by NW*8 + NE*4 + SW*2 + SE (1 = upper terrain)
for f in ([] if PARTIAL and not TILES_ONLY else sorted(os.listdir(os.path.join(SRC, 'tiles')))):
    if not f.endswith('.json'): continue
    name = f[:-5]; m = json.load(open(os.path.join(SRC, 'tiles', f))); idx = [None] * 16
    for t in m['tileset_data']['tiles']:
        c = t['corners']; i = sum(b for k, b in (('NW', 8), ('NE', 4), ('SW', 2), ('SE', 1)) if c[k] == 'upper')
        bb = t['bounding_box']; idx[i] = [bb['x'], bb['y']]
    Image.open(os.path.join(SRC, 'tiles', name + '.png')).save(os.path.join(DST, f'tiles_{name}.png'), optimize=True)
    pack['tiles'][name] = {'file': f'tiles_{name}.png', 'size': m['tile_size']['width'], 'idx': idx}
# ---- effects: PixelLab sprites (smoke, fire, explosion, scorch, charge...). fx/<name>.png (one frame) or
# fx/<name>/*.png (frames in order) -> fx_<name>.png, one strip of frames
fxdir = os.path.join(SRC, 'fx')
if os.path.isdir(fxdir) and (FX_ONLY or not PARTIAL):
    pack['fx'] = {}
    for n in sorted(os.listdir(fxdir)):
        p = os.path.join(fxdir, n)
        frames = [Image.open(os.path.join(p, f)).convert('RGBA') for f in sorted(os.listdir(p)) if f.endswith('.png')] if os.path.isdir(p) else [Image.open(p).convert('RGBA')] if n.endswith('.png') else []
        if not frames: continue
        key = n[:-4] if n.endswith('.png') else n; w, hh = frames[0].size
        strip = Image.new('RGBA', (w * len(frames), hh))
        for i, f in enumerate(frames): strip.paste(f.resize((w, hh), Image.NEAREST) if f.size != (w, hh) else f, (i * w, 0))
        strip.save(os.path.join(DST, f'fx_{key}.png'), optimize=True)
        pack['fx'][key] = {'file': f'fx_{key}.png', 'w': w, 'h': hh, 'n': len(frames)}

# ---- level scenery: props/<map>/<name>.png, trimmed to their pixels, in one sheet -> deco.png + pack['deco'][map][name]
ddir = os.path.join(SRC, 'props')
if os.path.isdir(ddir) and (DECO_ONLY or not PARTIAL):
    pack['deco'] = {}; sheet = []; x = 0
    for m in sorted(os.listdir(ddir)):
        if not os.path.isdir(os.path.join(ddir, m)): continue
        for f in sorted(os.listdir(os.path.join(ddir, m))):
            if not f.endswith('.png'): continue
            im = Image.open(os.path.join(ddir, m, f)).convert('RGBA'); bb = im.getbbox()
            if not bb: continue
            im = im.crop(bb); sheet.append((m, f[:-4], im, x)); x += im.width + 2
    H = max(im.height for *_, im, _ in sheet); S3 = Image.new('RGBA', (x, H))
    for m, n, im, x0 in sheet: S3.paste(im, (x0, 0)); pack['deco'].setdefault(m, {})[n] = [x0, 0, im.width, im.height]
    S3.save(os.path.join(DST, 'deco.png'), optimize=True)

import hashlib, time
h = hashlib.sha1()
for f in sorted(os.listdir(DST)):
    if f.endswith('.png'): h.update(open(os.path.join(DST, f), 'rb').read())
pack['v'] = h.hexdigest()[:10]  # changes whenever any art changes, so apps never show a cached old pack
json.dump(pack, open(os.path.join(DST, 'pack.json'), 'w'), separators=(',', ':'))
print('packed', {k: len(v) for k, v in pack.items()}, pack['chars'])
