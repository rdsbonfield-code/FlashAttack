// How many tapped lands should a generated deck play? Same commanders, different limits. Argument: number of colours
import{decks,free}from'./test3.mjs';const E=globalThis.Engine,k=+process.argv[3]||2;
const L=E.leaders(free).filter(x=>x.cov!=null&&x.ci.length===k).sort((a,b)=>b.cov-a.cov).slice(0,14);
for(const tap of[0,3,5,8,10,99]){let t=0,g=0,h=0,o=0,s=0;for(const x of L){const d=E.buildDeck(x.n,free,{maxGC:3,slow:true,tap}),q=E.simulate(d,1500,false,7),p=E.simulate(d,1500,true,7);t+=E.expand(d).filter(E.isSlow).length/L.length;g+=q.avg/L.length;h+=p.avg/L.length;o+=q.off/L.length;s+=q.short/L.length}
console.log('>>',k,'colours, limit',String(tap).padStart(2),'played',t.toFixed(1).padStart(4),'win turn',g.toFixed(2),'typical table',h.toFixed(2),'wrong colours',o.toFixed(1),'short',s.toFixed(1))}
