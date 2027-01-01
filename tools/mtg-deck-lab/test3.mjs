// node test3.mjs gen|opt|tune|split|shop|shared|almost
import fs from'node:fs';import{decks,free}from'./test.mjs';import'./app/lab.js';const E=globalThis.Engine;
E.more(Object.fromEntries(JSON.parse(fs.readFileSync('dist/edhrec2.json')).map(x=>[x.n,x])));
const D=decks.map(d=>({...d,status:'built'})),[,,op,a,b]=process.argv,t=Date.now(),J=JSON.stringify;
const bad=(d,own)=>E.check(d).join(';')||'legal';
if(op==='gen')for(const n of a.split('|'))for(const br of[2,3,4]){console.log('\n'+n,'bracket',br);for(const r of E.generate(n,free,{bracket:br,budget:50}))console.log(' ',r.title,'|',r.sub,'| med',r.sim.med,'t10',r.sim.win[10],'B'+r.b,'buy',r.buy.n,'€'+r.buy.cost.toFixed(2),bad(r.deck))}
if(op==='opt'){const d=D[+a];for(const o of[{goal:'speed'},{goal:'steady',buy:true,max:5},{goal:'cheap'}]){const r=E.optimise(d,free,{...o,cap:4,ms:12000});console.log('\n'+d.name,J(o),r.games,r.note||'',r.a?.toFixed(1),'->',r.z?.toFixed(1),'save',r.save?.toFixed(1),bad(E.swap(d,r.sw)),'win10',r.s0?.win[10],r.s1?.win[10],'short',r.s0?.short,r.s1?.short);r.sw.forEach(s=>console.log('   +',s.add,'-',s.cut,s.d.toFixed(1),s.e))}}
if(op==='tune'){const r=E.tune(D[+a],free);console.log(D[+a].name,'best',r.best);r.rows.forEach(x=>console.log('  ',x.label.padEnd(30),'short',x.short,'col',x.off,'flood',x.flood,'t10',x.win,'score',x.score.toFixed(1),J(x.sw).slice(0,110)))}
if(op==='split'){const c=['Auntie Ool, Cursewretch','Kardur, Doomscourge','Alesha, Who Laughs at Fate','Meren of Clan Nel Toth'];const r=E.split(c,free,3);const u={};r.decks.forEach(x=>Object.entries(x.deck.cards).forEach(([n,q])=>E.isBasic(n)||(u[n]=(u[n]||0)+q)));console.log('fought',r.fought,'overused',Object.entries(u).filter(([n,q])=>q>(free.get(n)||0)).length);r.decks.forEach(x=>console.log(' ',x.deck.cmd,bad(x.deck),x.sim.med,x.b,x.lost.slice(0,5)))}
if(op==='shop'){const r=E.shop(D,free,{budget:50,max:10});console.log(r.spent);r.pick.slice(0,14).forEach(p=>console.log('  ',p.n,p.e,p.for.map(f=>f.name+' -'+f.cut).join(' | ')))}
const own=new Map(free);for(const d of D)for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])own.set(n,(own.get(n)||0)+q);
if(op==='shared'){const r=E.shared(D,free);r.slice(0,14).forEach(p=>console.log('  ',p.n,p.fromName,'->',p.toName,'cut',p.cut,p.gain,'better',p.better.toFixed(0),'refill',E.refill(D.find(d=>d.id===p.from),p.n,free)))}
if(op==='almost'){const r=E.almost(own,D);console.log(r.length);r.slice(0,10).forEach(p=>console.log('  ',p.n,p.e,p.wins,p.all,p.near?.name,J(p.ex[0].c)))}
console.log(op,Date.now()-t,'ms');
