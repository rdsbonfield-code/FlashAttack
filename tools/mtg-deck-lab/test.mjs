import fs from'node:fs';import'./app/engine.js';
const J=f=>JSON.parse(fs.readFileSync('dist/'+f));const E=globalThis.Engine;
export const edh=Object.fromEntries(J('edhrec.json').map(x=>[x.n,x]));E.load(J('cards.json'),edh,J('combos.json'));
export const free=new Map(J('binder.json').map(x=>[x.n,x.q])),decks=J('decks.json');
if(process.argv[2]==='tags'){const d=decks[+process.argv[3]];for(const n of[d.cmd,...Object.keys(d.cards)]){const{n:_,c,v,t,ci,r,e,pip,x,w,h,...k}=E.get(n);console.log(n,'|',JSON.stringify(k))}process.exit()}
if(!/test[2-9]/.test(process.argv[1]))for(const d of decks){const t=Date.now(),s=E.simulate(d,600),p=E.simulate(d,600,true),ms=Date.now()-t,b=E.bracket(d,s);
 console.log('\n'+d.name,E.check(d).join(';'),'med',s.med,'/',p.med,JSON.stringify(s.how),'cmdT',s.cmdT,ms+'ms','B'+b.b);console.log(' win',s.win.slice(4).join(' '));console.log(' ko ',s.ko.slice(4).join(' '));console.log(' mana',s.mana.slice(1,11).join(' '));console.log(' combo',s.combo,b.why)}
