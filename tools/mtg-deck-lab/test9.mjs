// how often auras come back from the graveyard in an aura deck, and what it is worth. Arguments: hard (default no)
import{decks}from'./test3.mjs';const E=globalThis.Engine;
for(const d of decks)for(const h of[false,true]){const r=E.simulate(d,2500,h,11);console.log('>>',d.name.slice(0,18).padEnd(18),h?'typical table':'goldfish     ','T8',r.win[8],'T10',r.win[10],'T12',r.win[12],'med',r.med,'back',r.back,JSON.stringify(r.how))}
