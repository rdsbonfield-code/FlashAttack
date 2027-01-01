// payoffs suggested for the loops in each deck, and with the deck's own payoffs taken out
import{decks,free}from'./test3.mjs';const E=globalThis.Engine;
const go=(t,d)=>{const s=Date.now(),p=E.payoffs(d);console.log('>>',t,'loops',p.loops,'open',p.open,'cards',p.add.length,'spare',p.add.filter(g=>free.get(g.n)>0).map(g=>g.n).slice(0,8).join(', '),'| top',p.add.slice(0,8).map(g=>g.n+' '+g.fresh+'/'+g.wins).join(', '),Date.now()-s+'ms')};
for(const d of decks){go(d.name,d);const v=new Set(E.near(d).inn.flatMap(x=>x.x.via||[]));if(v.size)go('  without payoffs',{...d,cards:Object.fromEntries(Object.entries(d.cards).filter(([n])=>!v.has(n)))})}
console.log('>> mana',[...E.all().values()].filter(c=>c.pay?.includes('M')).map(c=>c.n).join(', '));console.log('>> lab',[...E.all().values()].filter(c=>c.lab).map(c=>c.n).join(', '))
