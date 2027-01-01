importScripts('engine.js');
// One job at a time; the page sends {id, op, ...} and gets {id, r} or {id, err}.
let ready;
onmessage=async({data:m})=>{
  try{
    if(m.op==='load'){Engine.load(m.cards,m.edh,m.combos);ready=true;postMessage({id:m.id,r:1});return}
    const free=m.free&&new Map(m.free);let r;
    if(m.op==='sim')r=Engine.simulate(m.deck,m.n,m.hard);
    if(m.op==='suggest'){const deck=Engine.buildDeck(m.cmd,free,m.opt);const sim=Engine.simulate(deck,m.n||200);r={deck,sim,b:Engine.bracket(deck,sim).b}}
    if(m.op==='compare'){const d=Engine.swap(m.deck,m.sw);r=[Engine.simulate(m.deck,m.n),Engine.simulate(d,m.n)]}
    postMessage({id:m.id,r});
  }catch(e){postMessage({id:m.id,err:String(e&&e.message||e)})}
};
