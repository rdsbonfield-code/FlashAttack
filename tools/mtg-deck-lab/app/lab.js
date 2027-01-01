// Built on engine.js: deck generator, optimiser, mana tuner, splitting cards between decks, shopping and shared cards.
(E=>{
const{isCr,get,fit,isLand,isBasic,subset,expand,simulate,buildDeck,combosIn,themes,themeFit,roleOf,swap,bracket,upgrades,play,BASIC,COL,bit,MAXT,WINRES,comboMV}=E;
const price=(n,own)=>isBasic(n)||own.get(n)>0?0:get(n)?.e||0;
const toBuy=(deck,own)=>{const l=[deck.cmd,...Object.keys(deck.cards)].filter(n=>!isBasic(n)&&!(own.get(n)>0));return{n:l.length,cost:l.reduce((a,n)=>a+(get(n)?.e||0),0)}};
const optOf=b=>+b===2?{maxGC:0,casual:true}:+b===3?{maxGC:3,slow:true}:{maxGC:99};
const LABEL={artifacts:'artifacts',enchantments:'enchantments',auras:'auras',equipment:'equipment',landfall:'landfall',tokens:'tokens',sacrifice:'sacrifice',graveyard:'graveyard',counters:'+1/+1 counters',lifegain:'life gain',spells:'instants and sorceries',draw:'card draw',discard:'discard',mill:'mill',combat:'attacking',blink:'blink',voltron:'voltron',flying:'flyers',legends:'legends'};

/* ---------- generator ---------- */
function wide(cmdName,own){const c=get(cmdName),m=new Map();for(const n of Object.keys(E.edh(cmdName)?.c||{}))m.set(n,1);for(const[n,k]of E.all())if(!m.has(n)&&(k.r||1e9)<=6000&&subset(k.ci,c.ci)&&!k.ban)m.set(n,1);for(const[n,q]of own)if(q>0)m.set(n,1);return m}
function onBudget(cmdName,own,o,budget){if(!budget)return buildDeck(cmdName,own,o);const pool=wide(cmdName,own),left=budget-price(cmdName,own);let lo=0,hi=40,best=null;
  let d=buildDeck(cmdName,pool,{...o,own,lam:0});if(toBuy(d,own).cost<=budget)return d;
  for(let i=0;i<9;i++){const lam=(lo+hi)/2;d=buildDeck(cmdName,pool,{...o,own,lam,each:Math.max(1,left/2)});if(toBuy(d,own).cost<=budget){best=d;hi=lam}else lo=lam}
  return best||buildDeck(cmdName,own,o)}
function comboSeed(cmdName,own,o,budget,many=2){ // the combo that fits this commander best, with every piece affordable
  const c=get(cmdName),L=[];E.combos().forEach((x,i)=>{if(!x.r.some(r=>WINRES.test(r))||x.z&&!x.z.every(n=>n===cmdName)||o.loops===false&&E.loopy(x))return;let mv=0,cost=0,f=0,has=false;for(const n of x.c){if(n===cmdName){has=true;continue}const k=get(n);if(!subset(k.ci,c.ci)||k.ban)return;if(k.g&&o.maxGC<1||o.ban?.has(n)||!budget&&!(own.get(n)>0))return;mv+=k.v;cost+=price(n,own);f+=fit(k,c)}
    if(cost>budget*.6||(o.slow&&x.c.length===2&&comboMV(x)<=7))return;const m=x.c.length-(has?1:0);L.push([f/m+(has?14:0)-m*5-mv*.7-i/1500-cost*.05,x])});
  return L.sort((a,b)=>b[0]-a[0]).slice(0,many).map(x=>x[1])}
function themeChoices(cmdName){const c=get(cmdName);const w=[...(c.tr||[]),...(c.w||[])];const e=E.edh(cmdName)?.c;if(e){const k={};for(const[n,[i,s]]of Object.entries(e))for(const h of get(n)?.h||[])k[h]=(k[h]||0)+Math.max(0,s);for(const[h]of Object.entries(k).sort((a,b)=>b[1]-a[1]))w.push(h)}return[...new Set(w)]}
function generate(cmdName,own,{bracket:b=3,budget=50,theme='',style='',loops=true,tap}={},tick=()=>{}){
  const o={...optOf(b),style,loops,tap},out=[],seen=[];if(style==='combo')b=Math.max(b,2.5);
  const push=(kind,title,sub,deck)=>{const k=new Set(Object.keys(deck.cards));if(seen.some(s=>{let d=0;for(const n of k)if(!s.has(n))d++;return d<5}))return;seen.push(k);
    const sim=simulate(deck,500);const r={kind,title,sub,deck,sim,b:bracket(deck,sim).b,buy:toBuy(deck,own)};out.push(r);tick(out.slice())};
  const ow=new Map(own);
  push('own','Only cards you have spare',own.get(cmdName)>0?'Straight from your binder':'Your binder plus the commander',buildDeck(cmdName,ow,{...o,theme:theme||undefined}));
  if(budget)push('budget',`Best for €${budget}`,theme?`Built around ${LABEL[theme]||theme}`:'Your spare cards plus the most useful buys',onBudget(cmdName,own,{...o,theme:theme||undefined},budget));
  if(+b>2){const s=comboSeed(cmdName,own,o,budget);if(s.length)push('combo','Combo finish',`Wins with ${s[0].c.join(' + ')}`,onBudget(cmdName,own,{...o,seed:[...new Set(s.flatMap(x=>x.c))]},budget))}
  const ch=themeChoices(cmdName).filter(t=>t!==theme&&!['draw','legends'].includes(t)).slice(0,budget?2:4);
  for(const t of ch)push('theme','Leaning on '+(LABEL[t]||t),budget?`Within €${budget}`:'From your spare cards',onBudget(cmdName,own,{...o,theme:t},budget));
  if(['','combo','aggro'].includes(style)){ // speed is only worth chasing for these
  // tune the quickest list so far with the optimiser, spending only what is left of the budget
  const q=out.slice().sort((a,b)=>b.sim.win.slice(6,12).reduce((x,y)=>x+y,0)-a.sim.win.slice(6,12).reduce((x,y)=>x+y,0))[0];
  const left=budget-q.buy.cost,t=optimise(q.deck,ow,{goal:'speed',buy:budget>0&&left>2,max:Math.max(1,Math.min(left/6,5)),cap:Math.floor(b),built:false,limit:8,ms:5000});
  if(t.sw.length>1&&t.z>t.a+1){const d=swap(q.deck,t.sw);if(!(loops===false&&E.loopsIn(d).length)&&toBuy(d,own).cost<=Math.max(budget,q.buy.cost)){const sim=simulate(d,500);out.push({kind:'fast',title:'Tuned for speed',sub:`“${q.title}” after ${t.sw.length} optimiser swaps`,deck:d,sim,b:bracket(d,sim).b,buy:toBuy(d,own)});tick(out.slice())}}}
  if(budget)push('max','No price limit','What EDHREC players run, at any price',buildDeck(cmdName,wide(cmdName,own),{...o,own,lam:0,theme:theme||undefined}));
  return out}

/* ---------- deck wizard ----------
   w: {style, theme, cmd, ci, bracket, loops, gc, no:[], curve, lands, want:{}, budget, each, must:[], avoid:[], mine, jig} */
const ciOk=(ci,f)=>!f||(f==='3'?ci.length>2:+f?ci.length===+f:[...f].every(x=>ci.includes(x)));
// Commanders that suit the chosen style, judged by the spare cards each could use for it. n: how many of those cards there are.
function rank(own,w){const S=w.style||'',pool=[...own].filter(x=>x[1]>0).map(x=>get(x[0])).filter(c=>c&&!c.ban&&!isLand(c)),need=[...new Set((w.must||[]).flatMap(n=>[...(get(n)?.ci||'')]))],by=new Map();
  // most styles ask the same thing of a card whoever leads, so count once per colour combination
  const fixed=w.theme||!['','synergy'].includes(S),tally=c=>{const k=fixed?c.ci:c.n;if(!by.has(k))by.set(k,pool.reduce((a,x)=>a+(x!==c&&subset(x.ci,c.ci)&&E.onStyle(x,c,w)),0));return by.get(k)};
  const wins=new Map();if(S==='combo')for(const x of E.combos()){if(!x.r.some(r=>WINRES.test(r))||w.loops===false&&E.loopy(x))continue;for(const n of x.c)if(get(n).lg&&(!x.z||x.z.every(k=>k===n))&&x.c.every(k=>k===n||own.get(k)>0))wins.set(n,(wins.get(n)||0)+1)}
  const src=w.mine===false?[...E.all().values()].filter(c=>c.lg&&!c.ban&&((c.r||1e9)<9000||own.get(c.n)>0)):pool.filter(c=>c.lg),L=[];
  for(const c of src){if(!ciOk(c.ci,w.ci)||!subset(need,c.ci)||w.avoid?.includes(c.n))continue;if(!(own.get(c.n)>0)&&(c.e||1e9)>Math.min(w.budget||0,w.each||Infinity))continue;
    const n=tally(c),cov=E.coverage(c.n,own)||0;let s=Math.min(n,45)*(fixed?.7:.5)+cov*(fixed?5:22);
    if(w.theme)s+=(c.w?.includes(w.theme)||c.tr?.includes(w.theme)?14:0)+(E.onTheme(c,w.theme)?9:0);
    if(S==='voltron')s+=(c.w||[]).some(t=>['voltron','auras','equipment'].includes(t))?14:0;if(S==='aggro')s+=(c.w?.includes('combat')?8:0)+(c.v<=4?4:-3);if(S==='big')s+=c.v>=5?5:0;if(S==='control')s+=(c.ci.includes('U')?4:0)+(c.w?.includes('spells')?7:0);
    if(S==='combo')s+=Math.min(18,(wins.get(c.n)||0)*6);if(['hug','chaos'].includes(S))s+=c.s?.includes(S)?16:0;if(S==='fun')s+=(c.r||0)>4000?8:0;
    L.push({n:c.n,ci:c.ci,s,on:n,cov})}
  return L.sort((a,b)=>b.s-a.s||a.n.localeCompare(b.n))}
function craft(w,own,tick=()=>{}){
  const S=w.style||'',budget=+w.budget||0,o=optOf(w.bracket||3),out=[],must=w.must||[],say=w.theme?'are on theme':(E.STYLES[S]||E.STYLES['']).say;
  if(w.gc!=null&&w.gc!=='')o.maxGC=Math.min(o.maxGC,+w.gc);
  Object.assign(o,{style:S,loops:w.loops!==false,no:w.no||[],curve:w.curve||'',lands:+w.lands||0,tap:w.tap===''||w.tap==null?undefined:+w.tap,want:w.want||{},theme:w.theme||undefined,cap:+w.each||undefined,mix:w.mix==null||w.mix===''?undefined:+w.mix,must,ban:new Set(w.avoid||[])});
  const make=(cmd,title,sub,x={},money=budget)=>{const q={...o,...x,seed:[...new Set([...must,...(x.seed||[])])].filter(n=>n!==cmd)},deck=onBudget(cmd,own,q,money),k=new Set(Object.keys(deck.cards));
    if(out.some(r=>r.deck.cmd===cmd&&[...k].filter(n=>!(n in r.deck.cards)).length<5))return;
    const sim=simulate(deck,500),L=expand(deck).filter(c=>!isLand(c)),on=L.filter(c=>E.onStyle(c,get(cmd),o)).length;
    const pg=E.edh(cmd)?.c;out.push({title,sub,off:pg?L.filter(c=>!pg[c.n]).length:0,deck,sim,b:bracket(deck,sim).b,buy:toBuy(deck,own),on,say,note:S==='combo'&&!x.seed?`No ${w.loops===false?'combo without a loop':'combo'} fits these choices, so this is a general list`:'',loops:E.loopsIn(deck).length,left:must.filter(n=>n!==cmd&&!deck.cards[n])});tick(out.slice())};
  const cmds=w.cmd?[w.cmd]:rank(own,w).slice(0,4).map(x=>x.n),jig=+w.jig||0,seeds=c=>S==='combo'?comboSeed(c,own,o,budget,3):[];
  if(!w.cmd)for(const c of cmds){const s=seeds(c)[0];make(c,c,s?`Wins with ${s.c.join(' + ')}`:'',{jig,seed:s?.c})}
  else{const c=w.cmd,s=seeds(c);
    if(s.length)s.forEach(x=>make(c,x.c.filter(n=>n!==c).join(' + '),'Built to find this combo',{jig,seed:x.c}));
    else make(c,'Best match','Your choices, as closely as the cards allow',{jig});
    if(w.theme||S&&S!=='combo')make(c,'Turned up','Leans harder into the style',{jig,str:1.8,want:{draw:8,removal:5,ramp:9,...o.want}});
    make(c,'A different take','The same choices with some other cards',{jig:jig+101,seed:s[1]?.c||s[0]?.c});
    if(budget)make(c,'From spare cards','The same choices without buying, apart from cards you asked for',{jig,seed:s.find(x=>x.c.every(n=>n===c||own.get(n)>0))?.c},0)}
  return out}

/* ---------- optimiser ----------
   Each game is played with a random mix of the deck's weakest cards and the candidates, so one batch of games
   measures every card at once. The best trades are then re-tested with games the search never saw. */
const gameScore={speed:g=>Math.max(0,Math.min(8,g.w?13-g.t:0))/8,steady:g=>.6*Math.max(0,Math.min(7,g.w?15-g.t:0))/7-(g.short?.4:0)-(g.off?.25:0)};
gameScore.cheap=gameScore.speed;
const MIN={ramp:9,draw:8,removal:7,wipe:2,protect:2,counter:2};
function measure(deck,goal,n,seed){const a=expand(deck),c=get(deck.cmd),cb=combosIn(deck).filter(x=>x.win).slice(0,40).map(x=>({p:x.c.map(get),m:x.m||0})),rng=E.rngOf(seed);let s=0;for(let i=0;i<n;i++)s+=gameScore[goal](play(a,c,cb,rng,goal==='steady'||i%2===1));return s/n*100}
function optimise(deck,own,{goal='speed',buy=false,max=5,cap=4,built=true,limit=10,ms=22000}={},tick=()=>{}){
  const cmd=get(deck.cmd),th=themes(deck),names=new Set([deck.cmd,...Object.keys(deck.cards)]),cards=[...new Set(expand(deck))];
  const winners=new Set(combosIn(deck).filter(x=>x.win).flatMap(x=>x.c)),keep=new Set([...(deck.keep||[]),...winners]);
  const cost=n=>built?get(n).e||0:price(n,own),val=c=>fit(c,cmd)+themeFit(c,th);
  // EDHREC keeps the search honest: a card hardly anyone runs here, or one most people do, outranks a small simulated gain.
  const e=E.edh(deck.cmd)?.c,listed=c=>!e||E.own(c,cmd)>=17||Object.keys(e).length<120||e[c.n]||(c.r||1e9)<=900||(c.tr||[]).some(t=>(cmd.tr||[]).includes(t)),loved=c=>(e?.[c.n]?.[0]||0)>=.5;
  let cuts=cards.filter(c=>!isLand(c)&&!keep.has(c.n)&&!loved(c));
  cuts=goal==='cheap'?cuts.filter(c=>cost(c.n)>=1).sort((a,b)=>cost(b.n)-cost(a.n)).slice(0,20):cuts.sort((a,b)=>val(a)-val(b)).slice(0,28);
  if(!cuts.length)return{sw:[],note:goal==='cheap'?'Nothing in this deck costs €1 or more.':'Every card is locked.'};
  const gc0=[cmd,...cards].filter(c=>c.g).length,gcCap=cap<=2?0:cap===3?3:99,floor=val(cuts.slice().sort((a,b)=>val(a)-val(b))[Math.floor(cuts.length/4)])-5;
  const src=new Map();for(const[n,q]of own)if(q>0)src.set(n,0);if(buy)for(const n of wide(deck.cmd,own).keys())if(!src.has(n)&&get(n).e&&get(n).e<=max)src.set(n,get(n).e);
  const dear=goal==='cheap'?Math.max(...cuts.map(c=>cost(c.n))):0;
  const cand=[...src.keys()].map(get).filter(c=>c&&!names.has(c.n)&&!isLand(c)&&!isBasic(c.n)&&!c.ban&&!c.mld&&subset(c.ci,cmd.ci)&&listed(c)&&!(c.g&&gcCap===0)&&!(c.xt&&cap<4)&&(goal!=='cheap'||src.get(c.n)<dear*.5))
    .map(c=>[c,val(c)]).filter(x=>x[1]>=floor).sort((a,b)=>b[1]-a[1]).slice(0,42).map(x=>x[0]);
  if(!cand.length)return{sw:[],note:'No unused cards fit this deck well enough to test.'};
  const pool=[...cuts,...cand],fixed=expand(deck).filter(c=>!cuts.includes(c)),k=cuts.length,N=pool.length,inS=new Float64Array(N),inN=new Float64Array(N);let all=0,games=0;
  const u={cmd:deck.cmd,cards:{...deck.cards}};for(const c of cand)u.cards[c.n]=1;const cb=combosIn(u).filter(x=>x.win).slice(0,60).map(x=>({p:x.c.map(get),m:x.m||0}));
  const rng=E.rngOf(11),idx=pool.map((_,i)=>i),t0=Date.now();let last=0;
  while(games<24000){if(games%200===0){const el=Date.now()-t0;if(el>ms)break;if(el-last>400){last=el;tick({games,pc:Math.round(Math.max(el/ms,games/24000)*80)})}}
    for(let i=0;i<k;i++){const j=i+(rng()*(N-i)|0);[idx[i],idx[j]]=[idx[j],idx[i]]}
    const d=fixed.slice();for(let i=0;i<k;i++)d.push(pool[idx[i]]);const y=gameScore[goal](play(d,cmd,cb,rng,goal==='steady'||games%2===1))*100;all+=y;games++;for(let i=0;i<k;i++){inS[idx[i]]+=y;inN[idx[i]]++}}
  const eff=new Map(pool.map((c,i)=>[c,inS[i]/Math.max(1,inN[i])-(all-inS[i])/Math.max(1,games-inN[i])]));
  // pair the best newcomers with the worst current cards, without dropping below the interaction minimums
  const count={};for(const c of cards)for(const r of c.R)count[r]=(count[r]||0)+1;const base={...count};
  const ok=(a,c)=>c.R.every(r=>!MIN[r]||a.R.includes(r)||count[r]-1>=Math.min(MIN[r],base[r]));
  const pairs=[],used=new Set();let gc=gc0;
  const order=goal==='cheap'?cuts:cuts.slice().sort((a,b)=>eff.get(a)-eff.get(b));
  const rank=cand.slice().sort((a,b)=>(eff.get(b)+val(b)*.04)-(eff.get(a)+val(a)*.04));
  const take=(a,c)=>{used.add(a);used.add(c);if(a.g)gc++;if(c.g)gc--;for(const r of c.R)count[r]--;for(const r of a.R)count[r]=(count[r]||0)+1;pairs.push({add:a.n,cut:c.n,d:eff.get(a)-eff.get(c),e:src.get(a.n)||0,save:cost(c.n)-(src.get(a.n)||0),g:a.g})};
  if(goal==='cheap'){for(const c of order){if(pairs.length>=limit)break;const a=rank.find(a=>!used.has(a)&&(src.get(a.n)||0)<=cost(c.n)*.5&&ok(a,c)&&!(a.g&&gc>=gcCap)&&eff.get(a)-eff.get(c)>-1);if(a)take(a,c)}}
  else for(const a of rank){if(pairs.length>=limit)break;if(a.g&&gc>=gcCap)continue;const c=order.find(c=>!used.has(c)&&ok(a,c));if(!c)continue;if(eff.get(a)-eff.get(c)<1.2)continue;take(a,c)}
  let sw=pairs.filter(()=>true);
  while(sw.length&&bracket(swap(deck,sw)).b>Math.max(cap,bracket(deck).b)){sw=sw.slice(0,-1)}
  tick({games,pc:86});
  if(!sw.length)return{sw,games,note:'None of the trades tested were a clear improvement.'};
  // choose how many to keep on one set of games, then report on another
  if(goal!=='cheap'){const sizes=[...new Set([Math.ceil(sw.length/3),Math.ceil(sw.length*2/3),sw.length])];let bs=-1e9,bk=0;for(const z of sizes){const v=measure(swap(deck,sw.slice(0,z)),goal,1600,101);if(v>bs){bs=v;bk=z}}sw=sw.slice(0,bk)}
  tick({games,pc:93});const after=swap(deck,sw);
  return{sw,games,a:measure(deck,goal,3000,977),z:measure(after,goal,3000,977),s0:simulate(deck,1500,goal==='steady',55),s1:simulate(after,1500,goal==='steady',55),save:sw.reduce((t,x)=>t+x.save,0)}}

/* ---------- tapped lands ---------- */
// For each land that enters tapped, the best land to play instead: one you own, one at most `max` euros, or a basic.
function untap(deck,own,max=0){
  const cmd=get(deck.cmd),lands=expand(deck).filter(isLand),bits=c=>(c.m?.[1]||0)&[...cmd.ci].reduce((a,x)=>a|bit(x),0),n=b=>[1,2,4,8,16].filter(x=>b&x).length,lf=(cmd.w||[]).includes('landfall'),used=new Set();
  const have={},need={};for(const x of cmd.ci){const i=COL.indexOf(x);have[x]=lands.filter(c=>bits(c)&bit(x)).length;need[x]=expand(deck).reduce((a,c)=>a+(isLand(c)?0:c.pip[i]),0)+cmd.pip[i]*3}
  const pool=[...E.all().values()].filter(c=>isLand(c)&&!isBasic(c.n)&&!c.et&&!c.lim&&!c.ban&&!c.g&&c.m?.[0]===1&&!deck.cards[c.n]&&subset(c.ci,cmd.ci)&&(own.get(c.n)>0||c.e&&c.e<=max)&&n(bits(c))>=Math.min(2,cmd.ci.length)&&!/\bsac/.test(c.f.map(e=>e[0]).join()));
  // lands with an ability of their own, and land searchers under a landfall commander, are worth the wait
  const extra=c=>c.f.length>0||c.R.includes('ramp')||(c.w||[]).length>0||(c.h||[]).some(t=>t!=='lands')||c.g||lf&&bits(c)===bits({m:[1,31]})&&cmd.ci.length>0||(deck.keep||[]).includes(c.n);
  const sw=[];for(const c of[...new Set(lands.filter(E.isSlow))].sort((a,b)=>extra(a)-extra(b)||fit(a,cmd)-fit(b,cmd))){const was=bits(c);
    const best=pool.filter(x=>!used.has(x.n)).map(x=>[x,n(bits(x)&was)*9+n(bits(x))*2+fit(x,cmd)*.6+(own.get(x.n)>0?6:0)]).sort((a,b)=>b[1]-a[1])[0]?.[0];let to=best&&n(bits(best)&was)>=Math.min(2,n(was))?best:null;
    if(!to){const x=[...cmd.ci].filter(x=>!was||was&bit(x)).sort((a,b)=>have[a]/(need[a]||1)-have[b]/(need[b]||1))[0];to=get(x?BASIC[x]:'Wastes')}
    if(!to)continue;used.add(to.n);const gone=[...cmd.ci].filter(x=>was&bit(x)&&!(bits(to)&bit(x)));for(const x of cmd.ci)have[x]+=(bits(to)&bit(x)?1:0)-(was&bit(x)?1:0);
    sw.push({cut:c.n,add:to.n,e:price(to.n,own),gone,extra:!!extra(c)})}
  // tick every swap that costs no colour, then others only until the deck is down to a sensible number
  const slow=lands.filter(E.isSlow).length,aim=E.SLOW[cmd.ci.length];let left=slow;for(const s of sw)if((s.on=!s.extra&&!s.gone.length))left--;
  for(const s of sw)if(left>aim&&!s.extra&&!s.on){s.on=true;left--}
  return{sw:sw.sort((a,b)=>b.on-a.on),slow,lands:lands.length,aim,left}}

/* ---------- mana tuner ---------- */
function tune(deck,own,tick=()=>{}){
  const cmd=get(deck.cmd),th=themes(deck),keep=new Set([...(deck.keep||[]),...combosIn(deck).filter(x=>x.win).flatMap(x=>x.c)]),cards=[...new Set(expand(deck))],val=c=>fit(c,cmd)+themeFit(c,th)+(c.R.includes('tutor')?5:0);
  const spells=cards.filter(c=>!isLand(c)),weak=spells.filter(c=>!keep.has(c.n)).sort((a,b)=>val(a)-val(b));
  const spare=[...own].filter(([n,q])=>q>0&&n!==deck.cmd&&!deck.cards[n]).map(x=>get(x[0])).filter(c=>c&&!isLand(c)&&!c.ban&&!c.g&&!c.mld&&!c.xt&&subset(c.ci,cmd.ci)).sort((a,b)=>val(b)-val(a));
  const cols=[...cmd.ci],need={},have={};for(const x of cols){const i=COL.indexOf(x);need[x]=spells.reduce((a,c)=>a+c.pip[i],0)+cmd.pip[i]*3;have[x]=expand(deck).filter(c=>isLand(c)&&(c.m?.[1]||0)&bit(x)).length}
  const nl=expand(deck).filter(isLand).length,rp=spells.filter(c=>c.R.includes('ramp')).length;
  const basicsByNeed=()=>cols.slice().sort((a,b)=>have[a]/(need[a]||1)-have[b]/(need[b]||1));
  const rows=[{kind:'now',label:`Now: ${nl} lands, ${rp} ramp`,sw:[]}];
  const lands=d=>{const sw=[],q={...deck.cards},h={...have};for(let i=0;i<Math.abs(d);i++){const s=cols.slice().sort((a,b)=>h[a]/(need[a]||1)-h[b]/(need[b]||1));if(d>0){if(!weak[i]||!s.length)return null;sw.push({add:BASIC[s[0]],cut:weak[i].n});h[s[0]]++}else{const x=s.reverse().find(x=>q[BASIC[x]]>2);if(!x||!spare[i])return null;sw.push({add:spare[i].n,cut:BASIC[x]});q[BASIC[x]]--;h[x]--}}return sw};
  for(const d of[-4,-3,-2,-1,1,2,3,4]){if(nl+d<30||nl+d>42)continue;const sw=lands(d);if(sw)rows.push({kind:'land',label:`${nl+d} lands`,sw})}
  if(cols.length>1)for(const a of cols)for(const b of cols){if(a===b||!(deck.cards[BASIC[a]]>3))continue;if(have[a]/(need[a]||1)<have[b]/(need[b]||1))continue;rows.push({kind:'col',label:`2 ${BASIC[a]} become ${BASIC[b]}`,sw:[{add:BASIC[b],cut:BASIC[a]},{add:BASIC[b],cut:BASIC[a]}]})}
  const real=c=>c.m||c.f.some(e=>['ramp','treasure'].includes(e[1]));const ramps=spare.filter(c=>real(c)&&c.R.includes('ramp')&&c.v<=3),soft=weak.filter(c=>!c.R.includes('ramp')),wr=weak.filter(c=>c.R.includes('ramp')),nr=spare.filter(c=>!c.R.includes('ramp'));
  for(const d of[2,4])if(ramps.length>=d&&soft.length>=d)rows.push({kind:'ramp',label:`${d} more ramp`,sw:Array.from({length:d},(_,i)=>({add:ramps[i].n,cut:soft[i].n}))});
  for(const d of[2,4])if(rp>=8+d&&wr.length>=d&&nr.length>=d)rows.push({kind:'ramp',label:`${d} less ramp`,sw:Array.from({length:d},(_,i)=>({add:nr[i].n,cut:wr[i].n}))});
  rows.forEach((r,i)=>{const s=simulate(swap(deck,r.sw),2500,false,33);Object.assign(r,{short:s.short,off:s.off,flood:s.flood,win:s.win[10],avg:s.win.slice(6,13).reduce((a,b)=>a+b,0)/7});tick({pc:Math.round((i+1)/rows.length*100)})});
  const b=rows[0];rows.forEach(r=>r.score=-.2*r.sw.length+(r.avg-b.avg)+(b.short-r.short)*.15+(b.off-r.off)*.1+(b.flood-r.flood)*.08);
  const best=rows.slice().sort((a,c)=>c.score-a.score)[0];return{rows,best:best.score>1.5?rows.indexOf(best):0}}

/* ---------- several decks from one pool ---------- */
function split(cmds,own,b){
  const o=optOf(b),pool=new Map(own);for(const c of cmds)pool.set(c,(pool.get(c)||0)-1);const bans=cmds.map(()=>new Set()),lost=cmds.map(()=>[]);let D,fought=new Set();
  for(let round=0;round<40;round++){D=cmds.map((c,i)=>buildDeck(c,pool,{...o,ban:bans[i]}));const want=new Map();D.forEach((d,i)=>{for(const n in d.cards)if(!isBasic(n))want.set(n,[...(want.get(n)||[]),i])});let clash=0;
    for(const[n,w]of want){const q=pool.get(n)||0;if(w.length<=q)continue;clash++;fought.add(n);const s=w.map(i=>[fit(get(n),get(cmds[i])),i]).sort((a,b)=>b[0]-a[0]);for(const[,i]of s.slice(q)){bans[i].add(n);if(!lost[i].includes(n))lost[i].push(n)}}
    if(!clash)break}
  return{decks:D.map((deck,i)=>{const sim=simulate(deck,500);return{deck,sim,b:bracket(deck,sim).b,lost:lost[i].sort((a,b)=>fit(get(b),get(cmds[i]))-fit(get(a),get(cmds[i])))}}),fought:fought.size}}

/* ---------- buying and sharing ---------- */
function shop(decks,own,{budget=50,max=10}={}){const M=new Map();
  for(const d of decks){if(d.status==='planned')for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])if(!isBasic(n)&&!(own.get(n)>0)&&get(n)?.e&&get(n).e<=max){const r=M.get(n)||{n,e:get(n).e,for:[]};r.for.push({id:d.id,name:d.name,gain:30});M.set(n,r)}
    for(const u of upgrades(d,own,{buy:true,max,limit:25,maxGC:bracket(d).gc.length>3?99:bracket(d).gc.length?3:0})){const r=M.get(u.add)||{n:u.add,e:u.e,for:[]};r.for.push({id:d.id,name:d.name,cut:u.cut,gain:u.gain});M.set(u.add,r)}}
  const L=[...M.values()].map(r=>({...r,v:r.for.reduce((a,x)=>a+x.gain,0)})).sort((a,b)=>b.v/Math.pow(b.e+.4,.2)-a.v/Math.pow(a.e+.4,.2));let left=budget;const pick=[];for(const r of L)if(r.e<=left&&pick.length<40){pick.push(r);left-=r.e}
  return{pick,spent:budget-left}}
function shared(decks,own){const use=new Map();for(const d of decks)if(d.status==='built')for(const n in d.cards)if(!isBasic(n)&&!(own.get(n)>0)){const c=get(n);if(c&&!isBasic(n))use.set(n,[...(use.get(n)||[]),d])}
  const out=[];for(const d of decks){const pool=new Map();for(const[n,ds]of use)if(!ds.some(x=>x.id===d.id))pool.set(n,1);
    for(const u of upgrades(d,pool,{limit:12,maxGC:bracket(d).gc.length>3?99:3})){const from=use.get(u.add)[0],here=fit(get(u.add),get(from.cmd))+themeFit(get(u.add),themes(from)),there=fit(get(u.add),get(d.cmd))+themeFit(get(u.add),themes(d));out.push({n:u.add,e:u.e,from:from.id,fromName:from.name,to:d.id,toName:d.name,cut:u.cut,gain:u.gain,better:there-here,e2:get(u.add).e})}}
  return out.sort((a,b)=>b.gain-a.gain).slice(0,40)}
// Cards that could take the place of one card: same job, similar cost, good fit. With a search, anything legal that matches.
function subs(deck,out,own,{all=false,q='',limit=8}={}){
  const cmd=get(deck.cmd),th=themes(deck),o=get(out),land=o&&isLand(o),gcs=[deck.cmd,...Object.keys(deck.cards)].filter(n=>get(n)?.g).length,s=q.trim().toLowerCase(),bits=c=>(c.m?.[1]||0)&[...cmd.ci].reduce((a,x)=>a|bit(x),0),cnt=b=>[1,2,4,8,16].filter(x=>b&x).length,L=[];
  for(const c of E.all().values()){const n=c.n,b=isBasic(n),have=own.get(n)>0||b;if(n===out||n===deck.cmd||c.ban||!subset(c.ci,cmd.ci)||deck.cards[n]&&!b&&!c.any||!have&&!all)continue;
    if(s){if(!n.toLowerCase().includes(s))continue;L.push([c,(n.toLowerCase().startsWith(s)?1000:0)+(have?500:0)-Math.log10(c.r||1e5)*10]);continue}
    if(!o||isLand(c)!==land||c.g&&!o.g&&gcs<4||c.mld||c.xt||c.lim||/^(Snow-Covered|Wastes)/.test(n)&&cmd.ci)continue;
    let v=fit(c,cmd)+themeFit(c,th);if(land)v+=cnt(bits(c)&bits(o))*6+cnt(bits(c))*2-(c.et||0)*6;else{const r=roleOf(o);v+=(roleOf(c)===r?r==='synergy'?4:12:0)+c.R.filter(x=>o.R.includes(x)).length*4-Math.abs(c.v-o.v)*3+(isCr(c)===isCr(o)?6:0)}L.push([c,v])}
  return L.sort((a,b)=>b[1]-a[1]||a[0].n.localeCompare(b[0].n)).slice(0,limit).map(([c])=>({n:c.n,why:E.why(c,cmd),have:own.get(c.n)>0||isBasic(c.n)}))}
function refill(deck,out,own){const c=get(deck.cmd),th=themes(deck),o=get(out),L=[...own].filter(([n,q])=>q>0&&n!==deck.cmd&&!deck.cards[n]&&!isBasic(n)).map(x=>get(x[0])).filter(x=>x&&isLand(x)===isLand(o)&&!x.ban&&!x.g&&subset(x.ci,c.ci)).map(x=>[x,fit(x,c)+themeFit(x,th)+(roleOf(x)===roleOf(o)?6:0)]).sort((a,b)=>b[1]-a[1]);
  if(L[0])return L[0][0].n;const b=[...c.ci][0];return b?BASIC[b]:'Wastes'}
function almost(owned,decks){const G=new Map();E.combos().forEach((x,i)=>{const miss=x.c.filter(n=>!(owned.get(n)>0));if(miss.length!==1||get(miss[0]).ban)return;const win=x.r.some(r=>WINRES.test(r)),n=miss[0];
    let near=null;for(const d of decks){const ci=get(d.cmd).ci;if(!x.c.every(k=>subset(get(k).ci,ci)))continue;const h=x.c.filter(k=>k===d.cmd||d.cards[k]).length;if(h&&(!near||h>near.h))near={h,name:d.name,id:d.id}}
    const r=G.get(n)||{n,e:get(n).e||0,ci:get(n).ci,all:0,wins:0,ex:[]};r.all++;if(win)r.wins++;r.ex.push({c:x.c,r:x.r,win,near,i});G.set(n,r)});
  for(const r of G.values()){r.ex.sort((a,b)=>(b.near?.h||0)/b.c.length-(a.near?.h||0)/a.c.length||b.win-a.win||a.i-b.i);r.near=r.ex[0].near&&r.ex[0].near.h===r.ex[0].c.length-1?r.ex[0].near:null;r.ex=r.ex.slice(0,3)}
  return[...G.values()].sort((a,b)=>!!b.near-!!a.near||b.wins*3+b.all-a.wins*3-a.all)}
/* ---------- start from cards ---------- */
function from(names,own,{bracket:b=3,budget=50,mine=false,count=6,style='',loops=true,tap}={},tick=()=>{}){
  const S=names.map(get),need=[...new Set(S.flatMap(c=>[...c.ci]))],o={...optOf(b),style,loops,tap,must:names},pop=c=>Math.max(0,9-Math.log10(c.r||40000)*1.9);
  const made=new Map();for(const x of E.combos()){if(!x.r.some(r=>WINRES.test(r))||!x.c.some(n=>names.includes(n)))continue;for(const n of x.c)if(get(n).lg&&!names.includes(n)&&(!x.z||x.z.every(k=>k===n))&&x.c.every(k=>k===n||names.includes(k)||own.get(k)>0))made.set(n,(made.get(n)||0)+1)}
  const L=[];for(const c of E.all().values()){if(!c.lg||c.ban||!subset(need,c.ci)||mine&&!(own.get(c.n)>0))continue;const rest=S.filter(s=>s!==c);
    let s=0,top=null,tv=-1;for(const k of rest){let v=fit(k,c)-pop(k);for(const w of k.w||[])if(c.h?.includes(w))v+=3;s+=v;if(v>tv){tv=v;top=k}}s/=Math.max(1,rest.length);
    if(rest.length<S.length)s+=40;if(own.get(c.n)>0)s+=6;else if(!budget||(c.e||0)>budget)continue;s+=Math.min(9,(made.get(c.n)||0)*3)+1.5*Math.log10((E.edh(c.n)?.d||0)+1);L.push({c,s,top})}
  L.sort((a,b)=>b.s-a.s);const short=L.slice(0,count*3).map(x=>({...x,s:x.s+12*(E.coverage(x.c.n,own)||0)})).sort((a,b)=>b.s-a.s).slice(0,count),out=[];
  for(const{c,top}of short){const seed=names.filter(n=>n!==c.n),deck=onBudget(c.n,own,{...o,seed},budget),sim=simulate(deck,500),m=made.get(c.n);
    out.push({cmd:c.n,sub:names.includes(c.n)?'One of your cards, as the commander':[top?E.why(top,c).split(', EDHREC')[0]&&`${top.n}: ${E.why(top,c)}`:'',m?`completes ${m} more combo${m>1?'s':''}`:''].filter(Boolean).join('; '),left:seed.filter(n=>!deck.cards[n]),deck,sim,b:bracket(deck,sim).b,buy:toBuy(deck,own)});tick(out.slice())}
  return out}

/* ---------- combos in and near one deck ---------- */
function near(deck){const has=n=>n===deck.cmd||deck.cards[n]>0,ci=get(deck.cmd).ci,inn=[],G=new Map();
  for(const x of[...E.combos(),...E.loose()]){if(x.z&&!x.z.every(n=>n===deck.cmd))continue;let miss=null,k=0;for(const n of x.c)if(!has(n)){miss=n;if(++k>1)break}if(k>1||k&&x.c.length<2)continue;
    const win=!x.q&&x.r.some(r=>WINRES.test(r));if(!k){inn.push({x,win});continue}
    const c=get(miss);if(c.ban||!subset(c.ci,ci))continue;const g=G.get(miss)||{n:miss,wins:0,L:[]};g.L.push({x,win});g.wins+=win;G.set(miss,g)}
  // a loop also wins when a card that turns it into damage, or a way to win off an empty library, is in the deck
  const paid=(L,d,skip)=>E.withPayoffs(L.filter(y=>!y.x.q).map(y=>({...y.x,win:y.win})),d).filter(x=>x.via&&!skip.has(x.c.slice().sort().join())).map(x=>({x:{...x,of:x.c.filter(n=>!x.via.includes(n)),r:[`Wins through ${x.via.join(' and ')}`]},win:true}));
  const key=L=>new Set(L.map(y=>y.x.c.slice().sort().join()));for(const y of paid(inn,deck,key(inn)))inn.push(y);
  const had=key(inn);for(const g of G.values()){const more=paid(g.L,{cmd:deck.cmd,cards:{...deck.cards,[g.n]:1}},had);g.wins+=more.length;g.L.push(...more)}
  inn.sort((a,b)=>b.win-a.win||!!a.x.q-!!b.x.q);for(const g of G.values())g.L.sort((a,b)=>b.win-a.win||!!a.x.q-!!b.x.q);
  return{inn,add:[...G.values()].sort((a,b)=>b.wins*3+b.L.length-a.wins*3-a.L.length)}}
// Cards that would turn a loop already in the deck into a win. open: loops with no such card yet.
function payoffs(deck,inn=near(deck).inn){const cmd=get(deck.cmd),key=c=>c.slice().sort().join(),raw=inn.filter(y=>!y.win&&!y.x.q&&!y.x.via&&y.x.r.some(r=>/^infinite/i.test(r))).map(y=>({...y.x,win:false}));if(!raw.length)return{loops:0,open:0,add:[]};
  const done=new Set(inn.filter(y=>y.x.via).map(y=>key(y.x.of))),th=themes(deck),add=[];
  for(const c of E.all().values()){if(c.ban||c.n===deck.cmd||deck.cards[c.n]>0||!subset(c.ci,cmd.ci)||!(c.pay||c.lab||c.f.some(e=>e[0]==='L'&&/^(drain|hit|draw)$/.test(e[1])||e[1]==='draw'&&e[2]==='X')))continue;
    const L=E.withPayoffs(raw.slice(),{cmd:deck.cmd,cards:{...deck.cards,[c.n]:1}}).filter(x=>x.via?.includes(c.n)).map(x=>({x:{...x,of:x.c.filter(n=>!x.via.includes(n)),r:[`Wins through ${x.via.join(' and ')}`]},win:true}));if(!L.length)continue;
    const own=new Map(L.map(y=>[key(y.x.of),y]));add.push({n:c.n,L:[...own.values()],wins:own.size,fresh:[...own.keys()].filter(k=>!done.has(k)).length,s:fit(c,cmd)+themeFit(c,th)})}
  return{loops:raw.length,open:raw.filter(x=>!done.has(key(x.c))).length,add:add.sort((a,b)=>b.fresh-a.fresh||b.wins-a.wins||b.s-a.s)}}
// The weakest cards to take out for a newcomer: never a combo piece, a locked card, or the last of your ramp, draw or removal.
function cuts(deck,add){const c=get(deck.cmd),a=get(add),th=themes(deck),keep=new Set([...(deck.keep||[]),...near(deck).inn.flatMap(x=>x.x.c),...E.combos().filter(x=>x.c.includes(add)).filter(x=>x.c.every(n=>n===add||n===deck.cmd||deck.cards[n])).flatMap(x=>x.c)]),L=[...new Set(expand(deck))],count={};for(const k of L)for(const r of k.R)count[r]=(count[r]||0)+1;
  return L.filter(k=>isLand(k)===isLand(a)&&!keep.has(k.n)&&(!isBasic(k.n)||deck.cards[k.n]>3)&&(isLand(k)||k.R.every(r=>!MIN[r]||a.R.includes(r)||count[r]>MIN[r]))).map(k=>[k.n,isBasic(k.n)?5:fit(k,c)+themeFit(k,th)+(k.R.includes('tutor')?8:0)]).sort((x,y)=>x[1]-y[1]).slice(0,10).map(x=>x[0])}

/* ---------- card report ----------
   Each game is played twice with the same shuffle: once as built and once with a card that does nothing in place of the one being measured.
   Games where the card never left the library would be identical, so those are not replayed. Half the games face a typical table. */
const held=c=>!isLand(c)&&!/Artifact|Creature|Enchantment|Planeswalker|Battle/.test(c.t)&&(c.R.includes('wipe')||c.R.length===1&&['removal','counter','protect'].includes(c.R[0]));
function report(deck,{ms=22000,max=1600,from=0}={},tick=()=>{}){
  const cmd=get(deck.cmd),main=expand(deck),cb=combosIn(deck).filter(x=>x.win).slice(0,40).map(x=>({p:x.c.map(get),m:x.m||0})),cards=[...new Set(main)].filter(c=>!isLand(c));
  const run=(d,c,i,trk)=>play(d,c,cb,E.rngOf(i*7919+13),i%2===1,{trk});
  const pre=[];for(let i=0;i<400;i++){const g=run(main,cmd,90000+i);pre.push(g.w?g.t:99)}pre.sort((a,b)=>a-b);const T=Math.max(5,Math.min(12,pre[200]));
  const blank=c=>({n:'blank',t:'Sorcery',v:c.v,c:'',ci:'',pip:[0,0,0,0,0],f:[],R:['removal'],k:''}),R=cards.map(c=>{const b=blank(c);return{c,d:main.map(x=>x===c?b:x),seen:0,stuck:0,s:0,q:0}});
  const C={c:cmd,cmdr:true,seen:0,stuck:0,s:0,q:0},no={...blank(cmd),n:'no commander',ci:cmd.ci,v:99};
  const t0=Date.now();let n=0,base=0,last=0;
  for(;n<max;n++){const el=Date.now()-t0;if(n>=200&&el>ms)break;if(el-last>400){last=el;tick({pc:Math.round(Math.max(el/ms,n/max)*100),games:n})}
    const trk=new Map(),g=run(main,cmd,from+n,trk),w=+(!!g.w&&g.t<=T),lib=new Set(g.lib);base+=w;
    for(const r of R){if(lib.has(r.c))continue;r.seen++;if((trk.get(r.c)||0)>=3)r.stuck++;const h=run(r.d,cmd,n),x=w-(h.w&&h.t<=T?1:0);r.s+=x;r.q+=x*x}
    const h=run(main,no,n),x=w-(h.w&&h.t<=T?1:0);C.seen++;C.s+=x;C.q+=x*x}
  return{turn:T,n,base:base/n*100,rows:[C,...R].map(r=>{const m=r.s/n;return{n:r.c.n,cmdr:r.cmdr,seen:r.seen/n*100,stuck:r.cmdr?null:r.seen?r.stuck/r.seen*100:0,d:m*100,se:Math.sqrt(Math.max(r.q/n-m*m,1/n/n)/n)*100,held:held(r.c),v:r.c.v}})}}

/* ---------- opening hands ---------- */
function hand(deck,{hand:h,bottom=[],mull=0,n=900}){const H={hand:h.map(get),bottom:bottom.map(get),mull};
  const mix=opt=>{const a=simulate(deck,n/2,false,21,opt),b=simulate(deck,n/2,true,22,opt);return{avg:(a.avg+b.avg)/2,win:a.win.map((x,i)=>(x+b.win[i])/2),short:(a.short+b.short)/2,cmdT:a.cmdT}};
  return{keep:mix(H),mull:mull<3?mix({mull:mull+1}):null}}
Object.assign(E,{subs,untap,rank,craft,near,payoffs,cuts,from,report,hand,generate,optimise,tune,split,shop,shared,refill,almost,toBuy,themeChoices,LABEL,measure});
})(Engine);
