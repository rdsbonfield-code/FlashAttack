// EDHREC against the app's own reading. A: how well each blend tells the cards of the four real decks from every other legal card (50 is a coin toss). B: how the lists it builds play.
import{decks,free}from'./test3.mjs';const E=globalThis.Engine;
const auc=(y,n)=>{const a=[...y.map(v=>[v,1]),...n.map(v=>[v,0])].sort((p,q)=>p[0]-q[0]);let r=0,i=0;while(i<a.length){let j=i;while(j<a.length&&a[j][0]===a[i][0])j++;for(let k=i;k<j;k++)if(a[k][1])r+=(i+j+1)/2;i=j}return(r-y.length*(y.length+1)/2)/y.length/n.length*100};
const M=[0,1/3,.5,.75,1];console.log('>> A',M.map(m=>m.toFixed(2)).join('\t'));const sum=M.map(()=>0);
for(const d of decks){const cmd=E.get(d.cmd),pool=[...E.all().values()].filter(c=>!E.isLand(c)&&!c.ban&&c.n!==d.cmd&&E.subset(c.ci,cmd.ci)&&(c.r||1e9)<20000),row=M.map((m,i)=>{
  // leave each card out of the draft it is judged against
  const sc=c=>{const q=d.cards[c.n]?{cmd:d.cmd,cards:Object.fromEntries(Object.entries(d.cards).filter(x=>x[0]!==c.n))}:d;return E.fit(c,cmd,m)+1.5*m*.8*(d.cards[c.n]?E.linker(q):full)(c)},full=E.linker(d);const a=auc(pool.filter(c=>d.cards[c.n]).map(sc),pool.filter(c=>!d.cards[c.n]).map(sc));sum[i]+=a/4;return a.toFixed(1)});console.log('>>  ',d.name.slice(0,16).padEnd(16),row.join('\t'))}
console.log('>>   average         ',sum.map(x=>x.toFixed(1)).join('\t'));
const L=E.leaders(free).filter(x=>x.cov!=null).sort((a,b)=>b.cov-a.cov).slice(0,80).filter((_,i)=>i%5===0);
for(const m of M){let g=0,h=0,l=0,o=0;const t=Date.now();for(const x of L){const d=E.buildDeck(x.n,free,{maxGC:3,slow:true,mix:m});g+=E.simulate(d,300).avg/L.length;h+=E.simulate(d,300,true).avg/L.length;const k=E.linker(d),cs=Object.keys(d.cards).map(E.get).filter(c=>!E.isLand(c));l+=cs.reduce((a,c)=>a+k(c),0)/cs.length/L.length;o+=cs.filter(c=>E.edh(x.n).c[c.n]).length/cs.length*100/L.length}
  console.log('>> B mix',m.toFixed(2),'average win turn',g.toFixed(2),'typical table',h.toFixed(2),'links',l.toFixed(1),'on EDHREC page',o.toFixed(0)+'%',Date.now()-t+'ms')}
const r=(a,b)=>{const n=a.length,x=a.reduce((p,q)=>p+q)/n,y=b.reduce((p,q)=>p+q)/n;let s=0,u=0,v=0;a.forEach((p,i)=>{s+=(p-x)*(b[i]-y);u+=(p-x)**2;v+=(b[i]-y)**2});return s/Math.sqrt(u*v)},C=[...E.all().values()].filter(c=>!E.isLand(c)&&c.r&&c.r<14000);console.log('>> C power against popularity',r(C.map(E.power),C.map(c=>-Math.log(c.r))).toFixed(2));
