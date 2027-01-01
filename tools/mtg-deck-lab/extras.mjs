// Combos that Commander Spellbook does not list, and results it leaves out. Add one only after reading the cards.
// Sharuum + anything that enters as a copy of her: the legend rule puts Sharuum in the graveyard and her own trigger brings her back, forever.
const S='Sharuum the Hegemon',clones=['Hulking Metamorph','Waxen Shapethief','Mirrorhall Mimic','Naga Fleshcrafter','Omni-Changeling','Pirated Copy','Copycrook','Undercover Operative','Visage Bandit','Deceptive Frostkite','Flesh Duplicate'];
// Sharuum is an artifact too, so each pass also counts for cards that watch artifacts, such as Marionette Master.
const ALL=['Infinite death triggers','Infinite creature ETB','Infinite creature LTB','Infinite artifact ETB','Infinite artifact LTB'];
export default function extras(list){
  for(const x of list)if(x.c.length===2&&x.c.includes(S)&&/legend rule/.test(x.d)){for(const r of ALL)if(!x.r.includes(r))x.r.push(r);
    if(/^Cast .* by paying/.test(x.d))x.m=0} // the listed mana is only the cost of casting the clone, which the simulation already pays
  const have=new Set(list.filter(x=>x.c.length===2&&x.c.includes(S)).flatMap(x=>x.c));
  for(const n of clones)if(!have.has(n))list.push({id:'own-'+n.toLowerCase().replace(/[^a-z]+/g,'-'),c:[S,n],z:[],q:[],m:0,r:[...ALL],p:0,n:'Sharuum on the battlefield.',
    d:[`Cast ${n}${n==='Hulking Metamorph'?' (the {2}{U}{U} prototype is enough)':''}, entering as a copy of Sharuum.`,'The legend rule applies. Put the original Sharuum into your graveyard.',`The trigger from ${n} returns Sharuum to the battlefield.`,'The legend rule applies again. Put the original Sharuum into your graveyard.','Her own enter trigger returns her to the battlefield.','Repeat from step 4.'].join('\n')});
  return list}
