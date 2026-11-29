// Flash Attack — cosmetics: the item catalog, the player's inventory (coins, owned, equipped)
// and the daily shop rotation. Everything is stored on the device; there is no real money involved.

export const RARITY = {
  common:    { name: 'Common',    color: '#b9c3d6' },
  rare:      { name: 'Rare',      color: '#3aa8ff' },
  epic:      { name: 'Epic',      color: '#b388ff' },
  legendary: { name: 'Legendary', color: '#ffb020' },
};

export const CATS = [
  { id: 'hat',  name: 'HATS' },
  { id: 'suit', name: 'SUITS' },
  { id: 'wrap', name: 'WRAPS' },
  { id: 'fx',   name: 'KILL FX' },
];

// key = what the renderer draws for this item
const I = (cat, key, name, rarity, price) => ({ id: `${cat}_${key}`, cat, key, name, rarity, price });
export const CATALOG = [
  I('hat', 'none', 'No Hat', 'common', 0),
  I('hat', 'cap', 'Ball Cap', 'common', 300),
  I('hat', 'bandana', 'Bandana', 'common', 300),
  I('hat', 'beanie', 'Beanie', 'common', 300),
  I('hat', 'shades', 'Shades', 'rare', 600),
  I('hat', 'antenna', 'Antenna', 'rare', 600),
  I('hat', 'party', 'Party Hat', 'rare', 600),
  I('hat', 'headphones', 'Headphones', 'rare', 700),
  I('hat', 'mohawk', 'Mohawk', 'epic', 1200),
  I('hat', 'horns', 'Horns', 'epic', 1200),
  I('hat', 'tophat', 'Top Hat', 'epic', 1400),
  I('hat', 'viking', 'Viking', 'epic', 1400),
  I('hat', 'crown', 'Crown', 'legendary', 2500),
  I('hat', 'halo', 'Halo', 'legendary', 2500),

  I('suit', 'none', 'Standard Issue', 'common', 0),
  I('suit', 'stripes', 'Racing Stripes', 'common', 400),
  I('suit', 'dots', 'Polka', 'common', 400),
  I('suit', 'camo', 'Camo', 'rare', 800),
  I('suit', 'checker', 'Checkers', 'rare', 800),
  I('suit', 'flames', 'Hot Rod', 'epic', 1500),
  I('suit', 'neon', 'Neon Night', 'epic', 1500),
  I('suit', 'gold', 'Solid Gold', 'legendary', 3000),
  I('suit', 'galaxy', 'Galaxy', 'legendary', 3000),

  I('wrap', 'none', 'Stock', 'common', 0),
  I('wrap', 'camo', 'Woodland', 'common', 300),
  I('wrap', 'ice', 'Glacier', 'rare', 700),
  I('wrap', 'candy', 'Candy Cane', 'rare', 700),
  I('wrap', 'carbon', 'Carbon', 'rare', 700),
  I('wrap', 'lava', 'Magma', 'epic', 1300),
  I('wrap', 'neon', 'Toxic', 'epic', 1300),
  I('wrap', 'gold', 'Gilded', 'legendary', 2800),
  I('wrap', 'rainbow', 'Prism', 'legendary', 2800),

  I('fx', 'pop', 'Pop', 'common', 0),
  I('fx', 'confetti', 'Confetti', 'rare', 600),
  I('fx', 'stars', 'Seeing Stars', 'rare', 600),
  I('fx', 'hearts', 'Heartbreaker', 'rare', 600),
  I('fx', 'pixels', 'Glitch', 'epic', 1200),
  I('fx', 'fireworks', 'Fireworks', 'legendary', 2400),
];
export const byId = id => CATALOG.find(i => i.id === id);
const DEFAULT_EQUIP = { hat: 'hat_none', suit: 'suit_none', wrap: 'wrap_none', fx: 'fx_pop' };

const KEY = 'flashattack.inventory.v1';
export let INV = { coins: 1500, owned: Object.values(DEFAULT_EQUIP), equipped: { ...DEFAULT_EQUIP }, fresh: true };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (saved) INV = { ...INV, ...saved, fresh: false, equipped: { ...DEFAULT_EQUIP, ...saved.equipped } };
} catch (e) { /* storage unavailable: start fresh */ }
export function saveInv() { try { localStorage.setItem(KEY, JSON.stringify({ coins: INV.coins, owned: INV.owned, equipped: INV.equipped })); } catch (e) { /* storage unavailable */ } }

export const owns = id => INV.owned.includes(id);
export function addCoins(n) { INV.coins = Math.max(0, INV.coins + Math.round(n)); saveInv(); }
export function buy(id, price) {
  const it = byId(id);
  if (!it || owns(id) || INV.coins < price) return false;
  INV.coins -= price; INV.owned.push(id); saveInv();
  return true;
}
export function equip(id) { const it = byId(id); if (!it || !owns(id)) return false; INV.equipped[it.cat] = id; saveInv(); return true; }

// what the renderer needs for a character
export function lookOf(equipped = INV.equipped) {
  const k = cat => (byId(equipped[cat]) || byId(DEFAULT_EQUIP[cat])).key;
  return { hat: k('hat'), suit: k('suit'), wrap: k('wrap'), fx: k('fx') };
}
// bots dress up at random, mostly in cheaper stuff
export function randomLook() {
  const pickCat = cat => {
    const items = CATALOG.filter(i => i.cat === cat);
    if (Math.random() < (cat === 'hat' ? .3 : .5)) return items[0].key;
    const weighted = items.slice(1).flatMap(i => Array(i.rarity === 'common' ? 4 : i.rarity === 'rare' ? 3 : i.rarity === 'epic' ? 2 : 1).fill(i));
    return weighted[(Math.random() * weighted.length) | 0].key;
  };
  return { hat: pickCat('hat'), suit: pickCat('suit'), wrap: pickCat('wrap'), fx: pickCat('fx') };
}

// Daily shop: 4 featured items at 30% off, the same for everyone on the same day
export function featured(now = new Date()) {
  const day = now.getFullYear() * 1000 + Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
  let s = day * 9301 + 49297;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pool = CATALOG.filter(i => i.price > 0), out = [];
  while (out.length < 4 && pool.length) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  return out.map(i => ({ ...i, sale: Math.round(i.price * .7 / 10) * 10 }));
}
export function msToNextDay(now = new Date()) { const t = new Date(now); t.setHours(24, 0, 0, 0); return t - now; }
