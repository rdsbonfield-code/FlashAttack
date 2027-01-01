importScripts('engine.js','lab.js');
// One job at a time; the page sends {id, op, ...} and gets {id, p} while it runs, then {id, r} or {id, err}.
onmessage=({data:m})=>{
  try{
    const E=Engine,tick=p=>postMessage({id:m.id,p});
    if(m.op==='load'){E.load(m.cards,m.edh,m.combos);postMessage({id:m.id,r:1});return}
    if(m.op==='more'){E.more(m.edh);postMessage({id:m.id,r:1});return}
    const free=m.free&&new Map(m.free);let r;
    if(m.op==='sim')r=E.simulate(m.deck,m.n,m.hard,m.seed||7);
    if(m.op==='suggest'){const deck=E.buildDeck(m.cmd,free,m.opt);const sim=E.simulate(deck,m.n||200);r={deck,sim,b:E.bracket(deck,sim).b}}
    if(m.op==='compare'){const d=E.swap(m.deck,m.sw);r=[E.simulate(m.deck,m.n),E.simulate(d,m.n)]}
    if(m.op==='generate')r=E.generate(m.cmd,free,m.opt,tick);
    if(m.op==='optimise')r=E.optimise(m.deck,free,m.opt,tick);
    if(m.op==='tune')r=E.tune(m.deck,free,tick);
    if(m.op==='craft')r=E.craft(m.w,free,tick);
    if(m.op==='split')r=E.split(m.cmds,free,m.bracket);
    if(m.op==='shop')r=E.shop(m.decks,free,m.opt);
    if(m.op==='shared')r=E.shared(m.decks,free);
    if(m.op==='almost')r=E.almost(new Map(m.owned),m.decks).slice(0,300);
    if(m.op==='from')r=E.from(m.cards,free,m.opt,tick);
    if(m.op==='report')r=E.report(m.deck,m.opt,tick);
    if(m.op==='hand')r=E.hand(m.deck,m.opt);
    postMessage({id:m.id,r});
  }catch(e){postMessage({id:m.id,err:String(e&&e.message||e)})}
};
