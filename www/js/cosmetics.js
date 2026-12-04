// Flash Attack — cosmetics: the item catalog, the player's inventory (coins, owned, equipped)
// and the daily shop rotation. Everything is stored on the device; there is no real money involved.

export const RARITY = {
  common:    { name: 'Common',    color: '#b9c3d6' },
  rare:      { name: 'Rare',      color: '#3aa8ff' },
  epic:      { name: 'Epic',      color: '#b388ff' },
  legendary: { name: 'Legendary', color: '#ffb020' },
};

export const CATS = [
  { id: 'char', name: 'CHARACTERS' },
  // hats, suits and wraps are retired until they are remade for the new character art
  { id: 'gun',  name: 'GUN SKINS' },
  { id: 'fx',   name: 'KILL FX' },
];

const STYLE = { tiger: 'Tiger', bubble: 'Bubblegum', royal: 'Royal', gold: 'Gilded', carbon: 'Carbon', digital: 'Digital', neon: 'Toxic', rainbow: 'Prism', camo: 'Woodland', candy: 'Candy', lava: 'Magma', ice: 'Glacier',
  sakura: 'Sakura', zebra: 'Zebra', hazard: 'Hazard', dragon: 'Dragonscale', galaxy: 'Galaxy', circuit: 'Circuit', chrome: 'Chrome', sunset: 'Sunset', arctic: 'Arctic', ocean: 'Ocean' };
const GUN = { pip: 'Pip', whisper: 'Whisper', buzzer: 'Buzzer', thumper: 'Thumper', triad: 'Triad', lancer: 'Lancer', hammer: 'Hammer', longshot: 'Longshot' };
// key = what the renderer draws for this item
const I = (cat, key, name, rarity, price) => ({ id: `${cat}_${key}`, cat, key, name, rarity, price });
export const CATALOG = [
  // characters: a whole different fighter (own art for every gun and animation); team colours stay red / blue
  I('char', 'trooper', 'Trooper', 'common', 0),
  I('char', 'major', 'Major', 'epic', 1500),
  I('char', 'scout', 'Scout', 'epic', 1500),
  I('char', 'hazmat', 'Hazmat', 'epic', 1500),
  I('char', 'ghost', 'Ghost', 'epic', 1500),
  I('char', 'ct01', 'CT-01', 'legendary', 2500),

  // per-gun skins: [weapon, style, rarity, price]
  ...[
    ['pip', 'tiger', 'common', 200], ['pip', 'bubble', 'rare', 450], ['pip', 'royal', 'epic', 900], ['pip', 'gold', 'legendary', 1800],
    ['whisper', 'carbon', 'common', 250], ['whisper', 'digital', 'rare', 500], ['whisper', 'neon', 'epic', 1000], ['whisper', 'rainbow', 'legendary', 2000],
    ['buzzer', 'camo', 'common', 250], ['buzzer', 'candy', 'rare', 500], ['buzzer', 'digital', 'epic', 1000], ['buzzer', 'lava', 'legendary', 2000],
    ['thumper', 'tiger', 'common', 250], ['thumper', 'carbon', 'rare', 500], ['thumper', 'lava', 'epic', 1000], ['thumper', 'royal', 'legendary', 2000],
    ['triad', 'digital', 'common', 300], ['triad', 'ice', 'rare', 600], ['triad', 'bubble', 'epic', 1100], ['triad', 'gold', 'legendary', 2200],
    ['lancer', 'camo', 'common', 300], ['lancer', 'tiger', 'rare', 600], ['lancer', 'neon', 'epic', 1200], ['lancer', 'rainbow', 'legendary', 2400],
    ['hammer', 'carbon', 'common', 300], ['hammer', 'royal', 'rare', 600], ['hammer', 'lava', 'epic', 1200], ['hammer', 'gold', 'legendary', 2400],
    ['longshot', 'ice', 'common', 300], ['longshot', 'digital', 'rare', 650], ['longshot', 'royal', 'epic', 1300], ['longshot', 'rainbow', 'legendary', 2600],
    // second wave
    ['pip', 'sakura', 'rare', 500], ['whisper', 'zebra', 'common', 250], ['buzzer', 'hazard', 'common', 250], ['thumper', 'dragon', 'epic', 1100],
    ['triad', 'galaxy', 'legendary', 2300], ['lancer', 'circuit', 'epic', 1200], ['lancer', 'chrome', 'legendary', 2500], ['hammer', 'sunset', 'epic', 1200],
    ['longshot', 'arctic', 'rare', 650], ['longshot', 'ocean', 'rare', 650],
  ].map(([w, k, r, p]) => ({ id: `gun_${w}_${k}`, cat: 'gun', key: k, weapon: w, name: `${STYLE[k]} ${GUN[w]}`, rarity: r, price: p })),

  I('fx', 'pop', 'Pop', 'common', 0),
  I('fx', 'confetti', 'Confetti', 'rare', 600),
  I('fx', 'stars', 'Seeing Stars', 'rare', 600),
  I('fx', 'hearts', 'Heartbreaker', 'rare', 600),
  I('fx', 'pixels', 'Glitch', 'epic', 1200),
  I('fx', 'fireworks', 'Fireworks', 'legendary', 2400),
  I('fx', 'coins', 'Cash Out', 'rare', 700),
  I('fx', 'frost', 'Deep Freeze', 'rare', 700),
  I('fx', 'nova', 'Shockwave', 'epic', 1200),
  I('fx', 'ghost', 'Ghosted', 'epic', 1300),
  I('fx', 'skull', 'Skull Pop', 'epic', 1300),
  I('fx', 'vortex', 'Black Hole', 'legendary', 2600),

  // earned, not bought: reward track and weapon mastery
  { ...I('fx', 'lightning', 'Lightning', 'legendary', 0), unlock: 'Reward track tier 20' },
  ...Object.entries(GUN).flatMap(([w, n]) => [
    { id: `gun_${w}_veteran`, cat: 'gun', key: 'veteran', weapon: w, name: `Veteran ${n}`, rarity: 'epic', price: 0, unlock: `${n} mastery III` },
    { id: `gun_${w}_master`, cat: 'gun', key: 'master', weapon: w, name: `Master ${n}`, rarity: 'legendary', price: 0, unlock: `${n} mastery V` },
  ]),
];
export const byId = id => CATALOG.find(i => i.id === id);
const DEFAULT_EQUIP = { char: 'char_trooper', fx: 'fx_pop' };
const RETIRED = ['hat', 'suit', 'wrap'];   // old equip slots: drawn as 'none' until the new art exists

const KEY = 'flashattack.inventory.v1';
export let INV = { coins: 1500, owned: Object.values(DEFAULT_EQUIP), equipped: { ...DEFAULT_EQUIP, guns: {} }, fresh: true };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved) INV = { ...INV, ...saved, fresh: false, equipped: { ...DEFAULT_EQUIP, guns: {}, ...saved.equipped } };
  for (const c of RETIRED) delete INV.equipped[c];
} catch (e) { /* storage unavailable: start fresh */ }
if (!INV.owned.includes('char_trooper')) INV.owned.push('char_trooper');
export function saveInv() { try { localStorage.setItem(KEY, JSON.stringify({ coins: INV.coins, owned: INV.owned, equipped: INV.equipped })); } catch (e) { /* storage unavailable */ } }

export const owns = id => INV.owned.includes(id);
export function grant(id) { if (!byId(id) || owns(id)) return false; INV.owned.push(id); saveInv(); return true; }
export function addCoins(n) { INV.coins = Math.max(0, INV.coins + Math.round(n)); saveInv(); }
export function buy(id, price) {
  const it = byId(id);
  if (!it || owns(id) || INV.coins < price) return false;
  INV.coins -= price; INV.owned.push(id); saveInv();
  return true;
}
export function equip(id) {
  const it = byId(id); if (!it || !owns(id)) return false;
  if (it.cat === 'gun') INV.equipped.guns[it.weapon] = id; else INV.equipped[it.cat] = id;
  saveInv(); return true;
}
export function unequipGun(weapon) { delete INV.equipped.guns[weapon]; saveInv(); }
export const isEquipped = it => it.cat === 'gun' ? INV.equipped.guns[it.weapon] === it.id : INV.equipped[it.cat] === it.id;

// what the renderer needs for a character
export function lookOf(equipped = INV.equipped) {
  const k = cat => (byId(equipped[cat]) || byId(DEFAULT_EQUIP[cat])).key;
  const guns = {}; for (const [w, id] of Object.entries(equipped.guns || {})) { const it = byId(id); if (it) guns[w] = it.key; }
  return { char: k('char'), hat: 'none', suit: 'none', wrap: 'none', fx: k('fx'), guns };
}
// bots dress up at random, mostly in cheaper stuff
export function randomLook() {
  const pickCat = cat => {
    const items = CATALOG.filter(i => i.cat === cat && !i.unlock);
    if (items.length < 2 || Math.random() < .5) return items[0].key;
    const weighted = items.slice(1).flatMap(i => Array(i.rarity === 'common' ? 4 : i.rarity === 'rare' ? 3 : i.rarity === 'epic' ? 2 : 1).fill(i));
    return weighted[(Math.random() * weighted.length) | 0].key;
  };
  const guns = {}; for (const it of CATALOG) if (it.cat === 'gun' && !it.unlock && !guns[it.weapon] && Math.random() < .07) guns[it.weapon] = it.key;
  return { char: pickCat('char'), hat: 'none', suit: 'none', wrap: 'none', fx: pickCat('fx'), guns };
}

// Daily shop: 4 featured items at 30% off, the same for everyone on the same day
export function featured(now = new Date()) {
  const day = now.getFullYear() * 1000 + Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  let s = day * 9301 + 49297;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pool = CATALOG.filter(i => i.price > 0 && !i.unlock), out = [];
  while (out.length < 4 && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out.map(i => ({ ...i, sale: Math.round(i.price * .7 / 10) * 10 }));
}
export function msToNextDay(now = new Date()) { const t = new Date(now); t.setHours(24, 0, 0, 0); return t - now; }
