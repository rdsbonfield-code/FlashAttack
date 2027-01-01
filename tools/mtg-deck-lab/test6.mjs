// combos in and one card away from each deck, with the suggested cut
import{decks,free}from'./test3.mjs';const E=globalThis.Engine;
for(const d of decks){const r=E.near(d),own=r.add.filter(g=>free.get(g.n)>0);console.log(d.name,'in',r.inn.length,'win',r.inn.filter(x=>x.win).length,'| add',r.add.length,'spare',own.length);own.slice(0,5).forEach(g=>console.log('   ',g.n,g.L.length,g.wins,'|',g.L[0].x.c.join(' + '),'| cut',E.cuts(d,g.n).slice(0,3).join(', ')))}
