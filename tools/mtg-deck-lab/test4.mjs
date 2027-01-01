// node test4.mjs <deck>: how the hand trainer judges random opening hands, by land count
import{decks}from'./test3.mjs';const E=globalThis.Engine,d=decks[+process.argv[2]],rng=E.rngOf(5),out={};
const lib=E.expand(d).map(c=>c.n);let m;
for(let i=0;i<90;i++){const a=lib.slice();for(let j=0;j<7;j++){const k=j+(rng()*(a.length-j)|0);[a[j],a[k]]=[a[k],a[j]]}const h=a.slice(0,7),l=h.filter(n=>E.isLand(E.get(n))).length;const r=E.hand(d,{hand:h,n:500});m=r.mull.avg;(out[l]||=[]).push(r.keep.avg-m)}
console.log(d.name,'mulligan avg',m.toFixed(2));for(const[l,v]of Object.entries(out)){v.sort((a,b)=>a-b);console.log('  lands',l,'n',v.length,'mean later',(v.reduce((a,b)=>a+b)/v.length).toFixed(2),'min',v[0].toFixed(1),'max',v.at(-1).toFixed(1),'>.3:',v.filter(x=>x>.3).length,'>.75:',v.filter(x=>x>.75).length,'>1:',v.filter(x=>x>1).length)}
