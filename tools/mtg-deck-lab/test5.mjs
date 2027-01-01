import{decks,free}from'./test3.mjs';const E=globalThis.Engine;
const own=new Map(free);for(const d of decks)for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])own.set(n,(own.get(n)||0)+q);
const C=E.combos(),win=x=>x.r.some(r=>E.WINRES.test(r)),f=m=>x=>x.c.every(n=>m.get(n)>0);
console.log('combos in data',C.length,'| own all pieces',C.filter(f(own)).length,'winning',C.filter(f(own)).filter(win).length,'| all pieces spare',C.filter(f(free)).length,'winning',C.filter(f(free)).filter(win).length);
const L=C.filter(f(own)).filter(x=>!win(x));const k={};L.forEach(x=>x.r.forEach(r=>k[r]=(k[r]||0)+1));console.log(Object.entries(k).sort((a,b)=>b[1]-a[1]).slice(0,25));
console.log('spare commanders',E.leaders(free).length);const Q=E.loose();console.log('needing a kind of card: own',Q.filter(f(own)).length,'spare',Q.filter(f(free)).length)
