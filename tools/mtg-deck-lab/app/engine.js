// Deck rules, goldfish simulator, deck builder, upgrades and bracket estimate.
// Plain script: used by the page, the worker and the Node tests.
globalThis.Engine=(()=>{
const BASIC={W:'Plains',U:'Island',B:'Swamp',R:'Mountain',G:'Forest'},COL='WUBRG',BN=new Set([...Object.values(BASIC),'Wastes']);
const isBasic=n=>BN.has(n)||/^Snow-Covered /.test(n),bit=c=>1<<COL.indexOf(c);
const isLand=c=>/Land/.test(c.t),isCr=c=>/Creature/.test(c.t),isPerm=c=>!/Instant|Sorcery/.test(c.t);
let DB=new Map(),EDH={},COMBO=[],LOOSE=[];
function load(cards,edh,combos){DB=new Map(cards.map(c=>{c.f||=[];c.R||=[];c.pip=pips(c.c);c.x=/\{X\}/.test(c.c);return[c.n,c]}));EDH=edh||{};
  COMBO=(combos||[]).filter(x=>!x.q);LOOSE=(combos||[]).filter(x=>x.q)}
function pips(s){const p=[0,0,0,0,0];for(const m of(s||'').matchAll(/\{([^}]+)\}/g)){if(/[2P]/.test(m[1])&&m[1].includes('/'))continue;const k=[...m[1]].filter(x=>COL.includes(x));if(k.length===1)p[COL.indexOf(k[0])]++}return p}
const get=n=>DB.get(n)||DB.get(n.split(' // ')[0]);
function match(c,f){if(f.startsWith('pip'))return!!c.pip?.[+f[3]];switch(f){case'any':return true;case'multi':return(c.t.split(' - ')[0].match(/Artifact|Creature|Enchantment|Land|Instant|Sorcery|Planeswalker|Kindred|Battle/g)||[]).length>1;
  case'spell':return!isPerm(c);case'noncreature':return!isCr(c)&&!isLand(c);case'gear':return/Aura|Equipment/.test(c.t);case'historic':return/Artifact|Legendary|Saga/.test(c.t);case'legendary':return/Legendary/.test(c.t);
  case'aura':return/Aura/.test(c.t);case'equipment':return/Equipment/.test(c.t);default:return c.t.toLowerCase().includes(f)}}

/* ---------- goldfish ---------- */
const rngOf=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const MAXT=15;
// What the rest of the table does. block: chance each attacker without evasion is stopped. spot, wipe, grave: chance per turn from turn `from`.
// counter: chance a spell of mana value 3+ or a combo is stopped. clock: the turns on which an opponent may win.
const TYP={block:.55,from:4,wipe:.1,spot:.3};
const OPP={typical:{name:'Typical table',sub:'some blockers, removal and board wipes',...TYP},removal:{name:'Heavy removal',sub:'your best permanent is removed most turns from turn 3',...TYP,from:3,spot:.7},wipes:{name:'Board wipes',sub:'a wipe about every third turn from turn 4',...TYP,wipe:.3},blocks:{name:'Walls of blockers',sub:'most attackers without evasion are stopped',...TYP,block:.85},grave:{name:'Graveyard hate',sub:'your graveyard is exiled every other turn from turn 3',...TYP,grave:.5},counter:{name:'Counterspells',sub:'a third of your bigger spells and combos are stopped',...TYP,counter:.35},race:{name:'Fast combo deck',sub:'an opponent wins between turns 6 and 10 unless you answer it',...TYP,clock:[6,10]}};
const oppOf=h=>!h?null:h===true?OPP.typical:OPP[h]||null;
// opt.hand: start from this hand, with opt.bottom under the library. opt.mull: mulligans already taken. opt.trk: turns each card spent in hand.
function play(deck,cmd,combos,rng,hard,opt={}){
  const P=typeof hard==='object'?hard:oppOf(hard);
  const S={lib:deck.slice(),hand:[],gy:[],bf:[],tok:[],lands:0,bonus:0,goad:0,base:[0,0,0,0,0],src:[0,0,0,0,0],treasure:0,opp:[40,40,40],cd:[0,0,0],tax:0,inZone:!!cmd,t:0,types:{},log:{}};
  const L=S.lib;
  const shuffle=()=>{for(let i=L.length-1;i>0;i--){const j=rng()*(i+1)|0;[L[i],L[j]]=[L[j],L[i]]}};
  const isL=c=>isLand(c)||c.ml;
  if(opt.hand){for(const c of[...opt.hand,...opt.bottom||[]]){const i=L.indexOf(c);if(i>=0)L.splice(i,1)}shuffle();L.unshift(...opt.bottom||[]);S.hand=opt.hand.slice();S.mull=opt.mull||0}
  else for(let m=opt.mull||0;;m++){shuffle();S.hand=L.splice(-7);const l=S.hand.filter(isLand).length,l2=S.hand.filter(isL).length,r=S.hand.filter(c=>c.R.includes('ramp')&&c.v<=2).length;
    if(m>=3||l2>=2&&l<=5&&(l2>=3||r)){for(let i=1;i<m;i++){const worst=S.hand.slice().sort((a,b)=>b.v-a.v)[0];S.hand.splice(S.hand.indexOf(worst),1);L.unshift(worst)}S.mull=m;break}
    L.push(...S.hand)}
  let won=null,mana=0,used,extra=0,landsLeft,anth=0,turnPump=0;
  const out=()=>S.opp.every(x=>x<=0);
  const cnt=k=>{if(k==='creature')return S.bf.reduce((a,p)=>a+(isCr(p.c)?1:0),0)+S.tok.reduce((a,t)=>a+t.n,0);if(k==='land')return S.lands;if(k==='scute')return S.lands<6?1:Math.max(1,S.tok.reduce((a,t)=>a+(t.p===1&&!t.e?t.n:0),0)+1);if(k==='artifact')return S.bf.reduce((a,p)=>a+(/Artifact/.test(p.c.t)?1:0),0)+S.treasure;return S.bf.reduce((a,p)=>a+(match(p.c,k)?1:0),0)};
  const val=n=>typeof n==='number'?n:n==='X'?Math.max(1,Math.min(10,xmana)):n[0]==='#'?cnt(n.slice(1)):1;
  let xmana=3,depth=0;
  const draw=n=>{for(;n>0;n--){if(!L.length){if(S.bf.some(p=>p.c.lab))win('Empty library');return}S.hand.push(L.pop())}};
  const win=w=>{won||=w};
  const dmgAll=n=>{for(let i=0;i<3;i++)S.opp[i]-=n;S.drained=(S.drained||0)+n;if(out())win('Drain')};
  const hit=n=>{const i=S.opp.findIndex(x=>x>0);if(i>=0)S.opp[i]-=n;if(out())win('Drain')};
  const wantPiece=()=>{for(const b of combos){const miss=b.p.filter(c=>c!==cmd&&!S.hand.includes(c)&&!S.bf.some(p=>p.c===c));if(miss.length===1&&L.includes(miss[0]))return miss[0]}return null};
  const pw=c=>typeof c.p==='number'?c.p:c.p?cnt(c.p.slice(1)):0;
  const addLand=mask=>{S.lands++;for(let i=0;i<5;i++)if(mask>>i&1){S.base[i]++;S.src[i]++}};
  const landIn=mask=>{addLand(mask);fire('L')};
  const addSrc=(mask,n)=>{for(let i=0;i<5;i++)if(mask>>i&1)S.src[i]+=n};
  const perm=(c,p)=>{p||={c,sick:true,cnt:0};S.bf.push(p);if(c.m&&!isCr(c)){const n=val(c.m[0]);addSrc(c.m[1],n);mana+=n}if(c.an)anth+=c.an;
    fireOwn(p,'E');fire('N',c);return p};
  const eff=(e,p)=>{if(won||depth>6)return;depth++;const[,k,n,x]=e;
    switch(k){case'draw':draw(Math.min(val(n),12));break;case'loot':if(L.length&&S.hand.length){draw(1);S.hand.sort((a,b)=>worth(a)-worth(b));S.gy.push(S.hand.shift())}break;
      case'tok':{const q=Math.min(val(n),60);if(q>0){S.tok.push({n:q,p:x[0],e:x[1],sick:true});for(let i=0;i<Math.min(q,8);i++)fire('N',TOKEN)}break}
      case'drain':dmgAll(val(n));break;case'hit':hit(val(n));break;
      case'ramp':{const q=Math.min(val(n),8);for(let i=0;i<q;i++){const j=L.findIndex(c=>isLand(c)&&isBasic(c.n));if(j<0)break;const c=L.splice(j,1)[0];landIn(c.m?c.m[1]:31)}break}
      case'treasure':S.treasure+=val(n);mana+=val(n);break;
      case'count':if(p)p.cnt+=val(n);break;case'team':for(const q of S.bf)if(isCr(q.c))q.cnt+=val(n);for(const q of S.tok)q.p+=val(n);break;
      case'goad':S.goad+=n;break;case'mill':for(let i=0;i<val(n)&&L.length;i++)S.gy.push(L.pop());break;
      case'tutor':{let c=x==='gy'?null:wantPiece();if(c&&!(n==='any'||match(c,n)))c=null;if(!c){let b=-1;for(const q of L)if(!isLand(q)&&(n==='any'||match(q,n))&&(x!=='gy'||isCr(q)||/Artifact/.test(q.t))){const w=x==='gy'||x==='bf'?q.v+worth(q):worth(q)-Math.max(0,q.v-S.lands-2)*3;if(w>b){b=w;c=q}}}
        if(c){L.splice(L.indexOf(c),1);if(x==='gy')S.gy.push(c);else if(x==='bf'&&isPerm(c)&&c.v<=S.lands+3)perm(c);else if(x==='top')L.push(c);else S.hand.push(c)}break}
      case'rean':{let c=null,b=-1;for(const q of S.gy)if(isPerm(q)&&!isLand(q)&&match(q,n)&&q.v>b){b=q.v;c=q}if(c&&c!==p?.c){S.gy.splice(S.gy.indexOf(c),1);perm(c)}break}
      case'gear':{if(!S.bf.some(q=>isCr(q.c)))break;const back=S.gy.filter(q=>q.ge&&q!==p?.c).sort((a,b)=>b.v-a.v).slice(0,n);for(const q of back){S.gy.splice(S.gy.indexOf(q),1);S.back=(S.back||0)+1;perm(q)}break}}
    depth--};
  const fireOwn=(p,t)=>{for(const e of p.c.f)if(e[0]===t)eff(e,p)};
  const fire=(t,c)=>{for(const p of S.bf.slice())for(const e of p.c.f){const k=e[0];if(k===t&&t!=='E'&&t!=='T'||(t==='N'||t==='C')&&k.startsWith(t+':')&&c&&match(c,k.slice(2)))eff(e,p)}};
  const worth=c=>{let w=3;const T=S.t;if(combos.some(b=>b.p.includes(c)))w+=4;if(c.R.includes('ramp'))w+=T<5?9-T:0;if(c.R.includes('draw'))w+=4;if(c.R.includes('tutor'))w+=3;if(c.R.includes('threat'))w+=3;if(c.ge)w+=3;if(c.f.length)w+=1;if(isCr(c))w+=Math.min(pw(c),7)*.4;if(c.R.includes('wipe'))w-=6;if((c.R.includes('removal')||c.R.includes('counter')||c.R.includes('protect'))&&!isPerm(c)&&c.R.length===1)w-=5;return w};
  const cost=c=>{let k=c.v;for(const p of S.bf)if(p.c.cr&&match(c,p.c.cr[0]))k-=p.c.cr[1];return Math.max(k,c.pip.reduce((a,b)=>a+b,0))};
  const colours=c=>c.pip.every((n,i)=>!n||S.src[i]+S.treasure>=n+Math.min(used[i],Math.max(0,S.src[i]-n)));
  const payable=(c,x=0)=>cost(c)+x<=mana&&colours(c);
  const pay=(c,x=0)=>{mana-=cost(c)+x;c.pip.forEach((n,i)=>used[i]+=n);if(mana<S.treasure){S.treasure=Math.max(0,mana)}};
  const attached=new Map();
  const castCard=(c,fromZone)=>{
    const tx=fromZone?S.tax:0;pay(c,tx);xmana=c.x?mana:3;if(c.x){mana=Math.max(0,mana-xmana);}
    if(fromZone){S.inZone=false;S.tax+=2;S.log.cmd||=S.t}else S.hand.splice(S.hand.indexOf(c),1);
    if(P?.counter&&c.v>=3&&stopped()){fromZone?S.inZone=true:S.gy.push(c);xmana=3;return}
    fire('C',c);
    if(isPerm(c)){const p=perm(c);if(c.x&&isCr(c)){p.cnt+=xmana;if(c.n==='The Master of Keys')for(let i=0;i<2*xmana&&L.length;i++)S.gy.push(L.pop())}}
    else{for(const e of c.f)if(e[0]==='E')eff(e);if(c.ri)mana+=c.ri;if(c.xt){extra++;if(c.n!=='Nexus of Fate')S.gy.push(c);else L.splice(rng()*L.length|0,0,c)}else S.gy.push(c);if(c.ov)turnPump+=val(c.ov);if(c.xc)S.xc=1}
    xmana=3};
  // exile the three cards least worth having, and other good enchantments last
  const escape=c=>{pay(c);S.gy.splice(S.gy.indexOf(c),1);S.gy.sort((a,b)=>(/Enchantment/.test(a.t)?20:0)+worth(a)-(/Enchantment/.test(b.t)?20:0)-worth(b));S.gy.splice(0,3);if(P?.counter&&c.v>=3&&stopped()){S.gy.push(c);return}S.back=(S.back||0)+1;fire('C',c);perm(c)};
  const guard=c=>c.R.includes('counter')||c.R.includes('protect');
  const stopped=()=>rng()<P.counter&&!(S.hand.some(guard)&&rng()<.6);
  const comboCheck=()=>{if(S.foiled===S.t)return;for(const b of combos){let need=b.m||0,ok=true;for(const c of b.p){if(S.bf.some(p=>p.c===c))continue;if(S.hand.includes(c)||c===cmd&&S.inZone){need+=cost(c)+(c===cmd?S.tax:0);if(!colours(c))ok=false}else ok=false}
    if(ok&&need<=mana){if(P?.counter&&stopped()){S.foiled=S.t;const c=b.p.filter(c=>S.hand.includes(c)).sort((x,y)=>y.v-x.v)[0];if(c){S.hand.splice(S.hand.indexOf(c),1);S.gy.push(c)}mana=Math.max(0,mana-need);return}
      S.log.combo=b.p.map(c=>c.n).join(' + ');win('Combo');return}}};
  const mainPhase=()=>{for(let guard=0;guard<40&&!won;guard++){
      if(landsLeft>0){let best=null,bw=-1;for(const c of S.hand)if(isLand(c)||c.ml){let w=isLand(c)?5:S.lands<4?2:-2;const m=(c.ml?c.ml[1]:c.m?.[1])||0;for(let i=0;i<5;i++)if(m>>i&1)w+=S.src[i]?.3:cmd?.ci.includes(COL[i])?2:.5;const et=c.ml?c.ml[0]:c.et||0;w+=et?S.t<3?.5:-1:0;if(w>bw){bw=w;best=c}}
        if(best){S.hand.splice(S.hand.indexOf(best),1);landsLeft--;const m=best.ml?best.ml:best.m||[1,0],et=best.ml?best.ml[0]:best.et||0;const mask=m[1];addLand(mask);const ex=!best.ml&&typeof m[0]==='number'&&m[0]>1?m[0]-1:0;S.bonus+=ex;if(!(et===1||et&&rng()<et))mana+=1+ex;if(!best.ml&&best.f.length){const p={c:best,sick:true,cnt:0};S.bf.push(p);fireOwn(p,'E')}if(match(best,'multi'))fire('C:multi');fire('L');continue}}
      comboCheck();if(won)return;
      let best=null,bw=-99,zone=false;
      const pieces=combos.length?new Set(combos.flatMap(b=>b.p)):null;
      for(const c of S.hand){if(isLand(c)||!payable(c))continue;let w=worth(c);if(w<1)continue;if(c.x&&mana-cost(c)<2)continue;if(c.ge&&!S.bf.some(p=>isCr(p.c))&&!/Equipment/.test(c.t))continue;if(c.ov&&!isPerm(c)&&(cnt('creature')<4))continue;if(pieces?.has(c)&&!isPerm(c)&&!c.R.includes('draw')&&!c.R.includes('ramp'))w-=4;
        if(!isPerm(c)&&c.f.some(e=>e[1]==='rean')&&!S.gy.some(q=>isCr(q)&&q.v>3))continue;w+=c.v*.35;if(w>bw){bw=w;best=c}}
      if(cmd&&S.inZone&&payable(cmd,S.tax)&&!(cmd.x&&mana-cost(cmd)-S.tax<1)){const w=7+Math.min(cmd.v,6)*.35+(S.t>3?1.5:0);if(w>bw){best=cmd;zone=true}}
      // enchantments in the graveyard compete with the hand for the same mana while the commander that gives them escape is out
      let esc=null;if(cmd?.n==='The Master of Keys'&&S.gy.length>3&&S.bf.some(p=>p.c===cmd))for(const c of S.gy){if(!/Enchantment/.test(c.t)||!payable(c)||worth(c)<=3)continue;const w=worth(c)+c.v*.35-.5;if(w>bw){bw=w;esc=c}}
      if(esc){escape(esc);continue}
      if(!best)break;castCard(best,zone)}
    // leftover mana: activated abilities. Equipping happens in combat
    if(won)return;
    for(const p of S.bf.slice()){for(const e of p.c.f)if(e[0].startsWith('T:')&&!p.tapped&&!(isCr(p.c)&&p.sick)){const[,m,sac]=e[0].split(':');if(+m>mana)continue;if(sac==='sac'){const t=S.tok.find(t=>t.n>0&&t.p<=1);if(!t)continue;t.n--;fire('D')}mana-=+m;p.tapped=true;eff(e,p);if(sac==='self')kill(p);if(won)return;if(sac==='self')break}}
  };
  const combat=()=>{
    if(won)return;
    let best=null;for(const p of S.bf)if(isCr(p.c)&&(!p.sick||p.c.k?.includes('h'))&&(p.c===cmd||!best||best.c!==cmd&&pw(p.c)>pw(best.c)))best=p;
    let gp=0,gd=false,ge=false;
    if(best)for(const p of S.bf)if(p.c.ge){const g=p.c.ge;if(g[2]&&p.on!==best){if(g[2]>mana)continue;mana-=g[2];p.on=best}gp+=val(g[0]);gd||=!!g[1];ge||=!!g[3];for(const e of p.c.f)if(e[0]==='A')eff(e,p)}
    const at=[];
    for(const p of S.bf)if(isCr(p.c)&&(!p.sick||p.c.k?.includes('h'))){if(p.c.m&&p.c.v<=2&&p!==best&&cnt('creature')<12&&!p.cnt)continue;
      let d=pw(p.c)+p.cnt+anth+turnPump;let dbl=p.c.k?.includes('d'),ev=p.c.k?.includes('e');if(p===best){d+=gp;dbl||=gd;ev||=ge}if(d<=0)continue;for(const e of p.c.f)if(e[0]==='A')eff(e,p);at.push({d:dbl?d*2:d,ev,cmd:p.c===cmd})}
    for(const k of S.tok)if(!k.sick)for(let i=0;i<k.n&&i<80;i++){const d=k.p+anth+turnPump;if(d>0)at.push({d,ev:k.e})}
    at.sort((a,b)=>(b.cmd?1:0)-(a.cmd?1:0)||b.d-a.d);
    const rounds=S.xc?2:1;S.xc=0;
    for(let r=0;r<rounds;r++)for(const a of at){let d=a.d;if(P&&!a.ev){if(rng()<P.block)continue}let i=-1;
      if(a.cmd){for(let j=0;j<3;j++)if(S.opp[j]>0&&(i<0||S.cd[j]>S.cd[i]))i=j}else for(let j=0;j<3;j++)if(S.opp[j]>0&&(i<0||S.opp[j]<S.opp[i]))i=j;
      if(i<0)break;S.opp[i]-=d;if(a.cmd){S.cd[i]+=d;if(S.cd[i]>=21&&S.opp[i]>0){S.opp[i]=0;S.log.cdk=(S.log.cdk||0)+1}}}
    if(out())win(S.log.cdk>=2?'Commander damage':'Combat');
  };
  const TOKEN={n:'token',t:'Token Creature',f:[],R:[]};
  let clock=P?.clock?P.clock[0]+Math.floor(rng()*(P.clock[1]-P.clock[0]+1)):0;
  for(let t=1;t<=MAXT&&!won;t++){
    S.t=t;
    do{ if(extra)extra--;
      turnPump=0;used=[0,0,0,0,0];landsLeft=1;
      for(const p of S.bf){p.sick=false;p.tapped=false;if(p.c.el)landsLeft+=p.c.el}for(const k of S.tok)k.sick=false;
      mana=S.lands+S.bonus+S.treasure;for(const p of S.bf)if(p.c.m&&!isLand(p.c)){const n=val(p.c.m[0]);mana+=n}
      srcs();
      draw(1);fire('U');if(S.goad)dmgAll(Math.round(S.goad*2*(P?.4:.7)));if(won)break;mainPhase();combat();
      while(S.hand.length>7){S.hand.sort((a,b)=>worth(a)-worth(b));S.gy.push(S.hand.shift())}
      if(!S.ko&&S.opp.some(x=>x<=0))S.ko=t;
    }while(extra>0&&!won);
    (S.ms||=[])[t]=S.maxMana||0;
    if(!won){if(t===4)S.short=S.lands+S.bonus+S.bf.reduce((a,p)=>a+(p.c.m&&!isLand(p.c)?val(p.c.m[0]):0),0)<4;
      if(t>=3&&t<=6)for(const c of S.hand)if(!isLand(c)&&cost(c)<=S.maxMana&&c.pip.some((n,i)=>n&&S.src[i]<n)){S.off=true;break}
      if(t===8)S.flood=S.hand.filter(isLand).length>=3}
    if(opt.trk)for(const c of S.hand)if(!isLand(c))opt.trk.set(c,(opt.trk.get(c)||0)+1);
    if(P?.grave&&t>=3&&!won&&rng()<P.grave)S.gy=[];
    if(P&&t>=P.from&&!won){
      if(rng()<P.wipe){for(const p of S.bf.slice())if(isCr(p.c)&&!(p.c.k?.includes('p')&&rng()<.5))kill(p);S.tok=[]}
      else if(rng()<P.spot){const tg=S.bf.filter(p=>!isLand(p.c)).sort((a,b)=>(b.c===cmd)-(a.c===cmd)||worth(b.c)-worth(a.c))[0];if(tg&&!(S.hand.some(c=>c.R.includes('protect')||c.R.includes('counter'))&&rng()<.6))kill(tg)}
    }
    if(clock&&t>=clock&&!won){const i=S.hand.findIndex(c=>!isPerm(c)&&(c.R.includes('counter')||c.R.includes('removal')));if(i>=0&&rng()<.5)S.gy.push(...S.hand.splice(i,1));else{S.lost=t;break}}
  }
  function srcs(){S.maxMana=mana;for(let i=0;i<5;i++)S.src[i]=S.base[i];for(const p of S.bf)if(p.c.m&&!isLand(p.c))addSrc(p.c.m[1],val(p.c.m[0]))}
  function kill(p){const i=S.bf.indexOf(p);if(i<0)return;
    // Auras sit on the commander, or on your biggest creature without one, and go to the graveyard with it. Equipment stays.
    if(isCr(p.c)&&(p.c===cmd||!S.bf.some(q=>q!==p&&isCr(q.c)&&(q.c===cmd||pw(q.c)>pw(p.c)))))for(const q of S.bf.slice())if(q.c.ge&&/Aura/.test(q.c.t)){S.bf.splice(S.bf.indexOf(q),1);S.gy.push(q.c)}
    S.bf.splice(S.bf.indexOf(p),1);if(p.c.an)anth-=p.c.an;if(isCr(p.c))fire('D');if(p.c===cmd)S.inZone=true;else S.gy.push(p.c)}
  return{t:won?S.t:0,w:won,ko:S.ko||(won?S.t:0),back:S.back||0,cmd:S.log.cmd||0,ms:S.ms,mull:S.mull,combo:S.log.combo,lib:S.lib,lost:S.lost||0,short:!!S.short,off:!!S.off,flood:!!S.flood}
}

function expand(deck){const out=[];for(const[n,q]of Object.entries(deck.cards)){const c=get(n);if(c)for(let i=0;i<q;i++)out.push(c)}return out}
const WINRES=/infinite (combat )?damage|infinite (life ?loss|combat|turns|mill|lifeloss)|win the game|lose the game|infinite (creature )?tokens|infinite draw|infinite card draw|exile .* librar|near-infinite damage|each opponent/i;
// A loop that only makes infinite triggers or mana wins once its payoff is in the deck, so pair it with each one.
function combosIn(deck){const has=n=>n===deck.cmd||deck.cards[n],out=COMBO.filter(x=>x.c.every(has)&&(!x.z||x.z.every(n=>n===deck.cmd))).map(x=>({...x,win:x.r.some(r=>WINRES.test(r))}));return withPayoffs(out,deck)}
function withPayoffs(out,deck){
  if(out.every(x=>x.win))return out;
  const u=[get(deck.cmd),...new Set(expand(deck))].filter(Boolean),hurts=(c,t)=>c.f.some(e=>t.test(e[0])&&['drain','hit'].includes(e[1])),lab=u.filter(c=>c.lab);
  for(const x of out.slice()){if(x.win)continue;const r=x.r.join(';'),pay=[],mana=/(^|;)infinite (((colored|colorless|white|blue|black|red|green) )?mana|mana [^;]*can produce)(;|$)/i.test(r),dies=/(^|;)infinite (death|creature sacrifice)/i.test(r);
    // c.pay, read from the card text, says which endless event hurts the table: creatures or artifacts dying or entering
    const on=[dies&&'D',(/(^|;)infinite artifact sacrifice/i.test(r)||dies&&/(^|;)infinite artifact LTB/i.test(r))&&'AD',/(^|;)infinite creature ETB(;|$)/i.test(r)&&'N',/(^|;)infinite artifact ETB/i.test(r)&&'AN',mana&&'M'].filter(Boolean);
    for(const c of u){if(on.some(k=>c.pay?.includes(k))||/infinite landfall/i.test(r)&&hurts(c,/^L$/))pay.push([c]);
      if(/infinite landfall/i.test(r)&&c.f.some(e=>e[0]==='L'&&e[1]==='draw')||mana&&c.f.some(e=>e[1]==='draw'&&e[2]==='X'))for(const l of lab)pay.push([c,l])}
    for(const p of pay){const c=[...new Set([...x.c,...p.map(q=>q.n)])];if(c.length>5||out.some(y=>y.win&&y.c.every(n=>c.includes(n))))continue;out.push({c,m:x.m,r:['Win the game'],win:true,via:p.map(q=>q.n)})}}
  return out}
function simulate(deck,n=1000,hard=false,seed=7,opt){
  const main=expand(deck),cmd=get(deck.cmd),rng=rngOf(seed);
  const cb=combosIn(deck).filter(x=>x.win).slice(0,40).map(x=>({p:x.c.map(get),m:x.m||0}));
  const win=Array(MAXT+1).fill(0),ko=win.slice(),mana=win.slice(),how={};let cs=0,cn=0,mull=0,sh=0,of=0,fl=0;const combo={};
  const games=[];let back=0;
  for(let i=0;i<n;i++){const g=play(main,cmd,cb,rng,hard,opt);games.push(g.w?g.t:99);
    if(g.w){for(let t=g.t;t<=MAXT;t++)win[t]++;how[g.w]=(how[g.w]||0)+1;if(g.combo)combo[g.combo]=(combo[g.combo]||0)+1}
    if(g.ko)for(let t=g.ko;t<=MAXT;t++)ko[t]++;
    for(let t=1;t<=MAXT;t++)mana[t]+=g.ms[t]??g.ms.at(-1);
    back+=g.back;if(g.cmd){cs+=g.cmd;cn++}if(g.mull)mull++;sh+=g.short;of+=g.off;fl+=g.flood}
  games.sort((a,b)=>a-b);const med=games[n>>1];
  const pc=a=>a.map(x=>Math.round(x/n*1000)/10);
  const avg=games.reduce((a,t)=>a+Math.min(t,MAXT+1),0)/n;
  return{n,hard,avg,back:Math.round(back/n*10)/10,win:pc(win),ko:pc(ko),mana:mana.map(x=>Math.round(x/n*10)/10),med:med===99?null:med,how:Object.fromEntries(Object.entries(how).map(([k,v])=>[k,Math.round(v/n*100)])),
    cmdT:cn?Math.round(cs/cn*10)/10:null,mull:Math.round(mull/n*100),short:Math.round(sh/n*1000)/10,off:Math.round(of/n*1000)/10,flood:Math.round(fl/n*1000)/10,combo:Object.entries(combo).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>[k,Math.round(v/n*100)])}
}

/* ---------- scoring ---------- */
const subset=(a,b)=>[...a].every(x=>b.includes(x));
const WANT={ramp:10,draw:10,removal:8,wipe:2,protect:3,counter:2,tutor:2,recur:2};
const ORDER=['ramp','draw','tutor','removal','wipe','counter','protect','recur','threat'];
const roleOf=c=>isLand(c)?'land':ORDER.find(r=>c.R.includes(r))||'synergy';
function fit(c,cmd){
  const e=EDH[cmd.n]?.c?.[c.n];let s=Math.max(0,9-Math.log10((c.r||40000))*1.9);
  if(e)s+=26*Math.pow(e[0],.6)+22*Math.max(-.2,e[1]);
  let th=0;for(const w of cmd.w||[]){if(c.h?.includes(w))th+=3.5;if(c.w?.includes(w))th+=2}
  s+=Math.min(th,9)*(e?.6:1);
  for(const t of cmd.tr||[]){if(new RegExp('\\b'+t+'\\b').test(c.t))s+=5;if(c.tr?.includes(t))s+=3}
  if(c.g)s+=3;
  return s;
}
// What this particular list is doing: themes far more common in it than in the card pool at large.
let BASE=null;
function themes(deck){if(!BASE){BASE={};let n=0;for(const c of DB.values()){if(isLand(c))continue;n++;for(const h of c.h||[])BASE[h]=(BASE[h]||0)+1}for(const k in BASE)BASE[k]/=n}
  const cs=expand(deck).filter(c=>!isLand(c)),k={};for(const c of cs)for(const h of c.h||[])k[h]=(k[h]||0)+1;
  return Object.entries(k).filter(([h,n])=>n>=8&&n/cs.length>BASE[h]*1.7).sort((a,b)=>b[1]/BASE[b[0]]-a[1]/BASE[a[0]]).slice(0,4).map(x=>x[0])}
const themeFit=(c,th)=>Math.min(18,th.reduce((a,t)=>a+(c.h?.includes(t)?7:0)+(c.w?.includes(t)?5:0),0));
function why(c,cmd){const e=EDH[cmd.n]?.c?.[c.n],o=[];if(e)o.push(`in ${Math.round(e[0]*100)}% of ${cmd.n.split(',')[0]} decks`);
  const th=(cmd.w||[]).filter(w=>c.h?.includes(w)||c.w?.includes(w));if(th.length)o.push(`fits ${th.slice(0,2).join(' and ')}`);
  const tr=(cmd.tr||[]).filter(t=>c.t.includes(t));if(tr.length)o.push(tr[0]);if(!o.length&&c.r)o.push(`EDHREC rank ${c.r.toLocaleString('en-GB')}`);return o.join(', ')}
const combosWith=(names)=>COMBO.filter(x=>x.c.every(n=>names.has(n)));

const comboMV=x=>x.c.reduce((a,n)=>a+(get(n)?.v||0),0)+(x.m||0);
function buildDeck(cmdName,free,opt={}){
  // Bracket 1-2: no Game Changers, chained turns or two-card infinites. Rebuild without the offending piece until clean.
  // Bracket 3: no cheap two-card infinites.
  const d=build1(cmdName,free,opt);if(!opt.casual&&!opt.slow)return d;
  const ban=new Set(opt.ban);for(const x of combosIn(d))if(!x.via&&x.c.length===2&&(opt.casual||comboMV(x)<=7)){const p=x.c.find(n=>n!==cmdName);ban.add(p)}
  return ban.size>(opt.ban?.size||0)?buildDeck(cmdName,free,{...opt,ban}):d;
}
function build1(cmdName,free,opt){
  const cmd=get(cmdName),ci=cmd.ci,pool=[];
  for(const[n,q]of free){const c=get(n);if(!c||q<1||n===cmdName||isBasic(n)||!subset(c.ci,ci)||c.mld)continue;if(opt.ban?.has(n)||opt.casual&&c.xt)continue;
    let s=fit(c,cmd);if(opt.theme){const a=c.h?.includes(opt.theme),b=c.w?.includes(opt.theme)||c.tr?.includes(opt.theme),t=new RegExp('\\b'+opt.theme+'\\b').test(c.t);s+=t?16:b?13:a?11:-4}
    if(opt.own){if(opt.own.get(n)>0)s+=2;else{if(!c.e||c.e>(opt.each??Infinity))continue;s-=c.e*(opt.lam||0)}}
    pool.push([c,s])}
  pool.sort((a,b)=>b[1]-a[1]);
  const deck={cmd:cmdName,cards:{}},inD=new Set();let gc=cmd.g?1:0;
  const add=c=>{if(inD.has(c))return false;if(c.g){if(gc>=(opt.maxGC??3))return false;gc++}deck.cards[c.n]=1;inD.add(c);return true};
  for(const n of opt.seed||[]){const c=get(n);if(c&&n!==cmdName&&!isBasic(n)&&!opt.ban?.has(n))add(c)}
  const spells=pool.filter(([c])=>!isLand(c)),lands=pool.filter(([c])=>isLand(c));
  const nLand=Math.max(34,Math.min(38,ci.length?36+(cmd.v>=6?1:0)+((cmd.w||[]).includes('landfall')?1:0):36));
  const slots=99-nLand,count={};for(const c of inD)for(const r of c.R)count[r]=(count[r]||0)+1;
  for(const r of['ramp','draw','removal','wipe','protect'])for(const[c]of spells){if((count[r]||0)>=WANT[r])break;if(inD.has(c)||!c.R.includes(r))continue;
    if(r==='ramp'&&c.v>4)continue;if(add(c))for(const x of c.R)count[x]=(count[x]||0)+1}
  let heavy=[...inD].filter(c=>c.v>=6).length;
  const CAP={ramp:14,removal:11,wipe:4,counter:6,protect:7,tutor:8,draw:18};
  for(const[c]of spells){if(inD.size>=slots)break;if(inD.has(c))continue;const r=roleOf(c);if(CAP[r]&&(count[r]||0)>=CAP[r])continue;if(c.v>=6&&heavy>=8)continue;if(add(c)){if(c.v>=6)heavy++;for(const x of c.R)count[x]=(count[x]||0)+1}}
  for(const[c]of spells){if(inD.size>=slots)break;add(c)}
  // lands
  const pip=[0,0,0,0,0];for(const c of[...inD,cmd])c.pip.forEach((n,i)=>pip[i]+=n);
  const cols=[...ci],maxNB=ci.length<=1?10:ci.length===2?20:ci.length===3?27:32;let nb=0;
  for(const[c,sc]of lands.map(([c,s])=>{const m=c.m?.[1]||0,k=cols.filter(x=>m&bit(x)).length;return[c,s+k*3-(c.et||0)*2-(k===0?6:0)]}).sort((a,b)=>b[1]-a[1])){const k=cols.filter(x=>(c.m?.[1]||0)&bit(x)).length;
    if(nb>=maxNB||inD.size>=99)break;if(k<Math.min(2,cols.length)&&!EDH[cmdName]?.c?.[c.n]&&sc<9)continue;if(add(c))nb++}
  let left=99-inD.size;const tot=cols.reduce((a,x)=>a+pip[COL.indexOf(x)],0)||1;
  if(!cols.length)deck.cards.Wastes=left;
  else cols.forEach((x,i)=>{const q=i===cols.length-1?left:Math.min(left,Math.max(1,Math.round((99-inD.size)*pip[COL.indexOf(x)]/tot)));if(q>0){deck.cards[BASIC[x]]=q;left-=q}});
  return deck;
}
function coverage(cmdName,free){const e=EDH[cmdName]?.c;if(!e)return null;const top=Object.entries(e).filter(([n])=>{const c=get(n);return c&&!isLand(c)}).sort((a,b)=>b[1][0]-a[1][0]).slice(0,80);
  let g=0,t=0;for(const[n,[inc]]of top){t+=inc;if((free.get(n)||0)>0)g+=inc}return t?g/t:null}
function missing(deck,free,max=Infinity){const cmd=get(deck.cmd),e=EDH[deck.cmd]?.c||{};return Object.keys(e).map(get).filter(c=>c&&!deck.cards[c.n]&&!(free.get(c.n)>0)&&!isBasic(c.n)&&(c.e||0)<=max).map(c=>({n:c.n,s:fit(c,cmd),e:c.e,why:why(c,cmd)})).sort((a,b)=>b.s-a.s).slice(0,30)}

function upgrades(deck,free,{buy=false,max=Infinity,limit=12,maxGC=99}={}){
  const cmd=get(deck.cmd),ins=expand(deck).filter((c,i,a)=>a.indexOf(c)===i),names=new Set([deck.cmd,...ins.map(c=>c.n)]);
  const th=themes(deck),keep=new Set(deck.keep||[]);
  const held=new Set([...combosIn(deck).flatMap(x=>x.c),...keep]),gcN=[cmd,...ins].filter(c=>c.g).length;
  const count={};for(const c of ins)for(const r of c.R)count[r]=(count[r]||0)+1;
  const cand=[];const src=buy?Object.keys(EDH[deck.cmd]?.c||{}):[...free.keys()];
  const extra=buy&&!src.length?[...DB.keys()]:src;
  for(const n of extra){const c=get(n);if(!c||names.has(n)||isBasic(n)||!subset(c.ci,cmd.ci)||c.mld)continue;const own=free.get(n)>0;if(buy?own||!c.e||c.e>max:!own)continue;
    let s=fit(c,cmd)+themeFit(c,th);if(isLand(c)){const k=[...cmd.ci].filter(x=>(c.m?.[1]||0)&bit(x)).length;if(k<Math.min(2,cmd.ci.length)&&!EDH[cmd.n]?.c?.[n])continue;s+=k*2-(c.et||0)*3}
    for(const r of['ramp','draw','removal'])if(c.R.includes(r)&&(count[r]||0)<WANT[r])s+=3;
    const done=combosWith(new Set([...names,n])).filter(x=>x.c.includes(n));if(done.length)s+=Math.min(6,2+done.length);
    cand.push({c,s,combo:done[0]})}
  cand.sort((a,b)=>b.s-a.s);
  const cuts=ins.map(c=>{let s=fit(c,cmd)+themeFit(c,th);const b=isBasic(c.n);if(b)s=5;else if(isLand(c)){const k=[...cmd.ci].filter(x=>(c.m?.[1]||0)&bit(x)).length;s+=k*2-(c.et||0)*3}if(held.has(c.n))s+=14;
    // EDHREC pages are cut off, so a staple that is not listed still gets credit; tutors matter more with combos to find.
    if(!b&&!isLand(c)){if(!EDH[cmd.n]?.c?.[c.n])s+=Math.max(0,14-4*Math.log10((c.r||40000)/30));if(c.R.includes('tutor'))s+=held.size?10:5}return{c,s,left:keep.has(c.n)?0:b?Math.max(0,deck.cards[c.n]-3):1}}).sort((a,b)=>a.s-b.s);
  const out=[];let gc=gcN;
  for(const a of cand){if(out.length>=limit)break;if(a.c.g&&gc>=maxGC)continue;const ra=roleOf(a.c);
    const cut=cuts.find(k=>{if(!k.left)return false;if(isLand(k.c)!==isLand(a.c))return false;const r=roleOf(k.c);return r===ra||isLand(a.c)||!WANT[r]||(count[r]||0)>WANT[r]});
    if(!cut||a.s-cut.s<4)continue;cut.left--;if(a.c.g)gc++;if(cut.c.g)gc--;const r=roleOf(cut.c);count[r]=(count[r]||1)-1;count[ra]=(count[ra]||0)+1;
    out.push({add:a.c.n,cut:cut.c.n,gain:Math.round((a.s-cut.s)*10)/10,e:a.c.e,g:a.c.g,why:why(a.c,cmd)+(a.combo?`; completes a combo with ${a.combo.c.filter(x=>x!==a.c.n).join(' + ')}`:''),cutWhy:isBasic(cut.c.n)?'basic land':EDH[cmd.n]?.c?.[cut.c.n]?`in ${Math.round(EDH[cmd.n].c[cut.c.n][0]*100)}% of decks`:'not on its EDHREC page'})}
  return out;
}
const swap=(deck,sw)=>{const d={...deck,cards:{...deck.cards}};for(const s of sw){if(!d.cards[s.cut])continue;if(--d.cards[s.cut]<1)delete d.cards[s.cut];d.cards[s.add]=(d.cards[s.add]||0)+1}return d};

/* ---------- bracket ---------- */
function bracket(deck,sim){
  const cs=[get(deck.cmd),...expand(deck)].filter(Boolean),u=[...new Set(cs)],gc=u.filter(c=>c.g).map(c=>c.n),mld=u.filter(c=>c.mld).map(c=>c.n),xt=u.filter(c=>c.xt).map(c=>c.n),tut=u.filter(c=>c.R.includes('tutor')).length;
  const all=combosIn(deck).filter(x=>!x.via),two=all.filter(x=>x.c.length===2&&x.r.some(r=>/infinite|win the game|lose the game/i.test(r)));
  const early=two.filter(x=>comboMV(x)<=7);
  let b=2;const why=[];const at=(n,t)=>{b=Math.max(b,n);why.push([n,t])};
  if(gc.length)at(gc.length>3?4:3,`${gc.length} Game Changer${gc.length>1?'s':''}: ${gc.join(', ')}`);else why.push([1,'No Game Changers']);
  if(mld.length)at(4,`Mass land denial: ${mld.join(', ')}`);
  if(early.length)at(4,`Cheap two-card infinite: ${early[0].c.join(' + ')}${early.length>1?` and ${early.length-1} more`:''}`);
  else if(two.length)at(3,`Two-card infinite, but slow to assemble: ${two[0].c.join(' + ')}${two.length>1?` and ${two.length-1} more`:''}`);
  else why.push([1,all.length?`${all.length} combo${all.length>1?'s':''} of three or more cards`:'No known combos']);
  if(xt.length>=3)at(4,`${xt.length} extra-turn cards, which can be chained: ${xt.join(', ')}`);else if(xt.length)why.push([2,`Extra turns in low quantity: ${xt.join(', ')}`]);
  if(sim){const m=sim.med;if(m&&m<=5)at(4,`Typical goldfish win on turn ${m}`);else if(m&&m<=7)at(3,`Typical goldfish win on turn ${m}`);else why.push([1,m?`Typical goldfish win on turn ${m}`:'Usually no goldfish win by turn 15'])}
  return{b,wins:combosIn(deck).filter(x=>x.win),name:['','Exhibition','Core','Upgraded','Optimized','cEDH'][b],why:why.sort((a,c)=>c[0]-a[0]),gc,tut,combos:all,two:two.length};
}
function stats(deck){const cs=expand(deck),nl=cs.filter(c=>!isLand(c));const curve=Array(8).fill(0);nl.forEach(c=>curve[Math.min(7,c.v|0)]++);const roles={};for(const c of cs)for(const r of c.R)roles[r]=(roles[r]||0)+1;
  return{n:cs.length+1,lands:cs.length-nl.length,avg:nl.reduce((a,c)=>a+c.v,0)/(nl.length||1),curve,roles,price:cs.reduce((a,c)=>a+(isBasic(c.n)?0:c.e||0),0)+(get(deck.cmd)?.e||0)}}
function check(deck){const o=[],cmd=get(deck.cmd);const t=Object.values(deck.cards).reduce((a,b)=>a+b,0)+1;if(t!==100)o.push(`${t} cards instead of 100`);if(!cmd){o.push('Commander not in the card data');return o}
  for(const[n,q]of Object.entries(deck.cards)){const c=get(n);if(!c){o.push(`${n} is not in the card data`);continue}if(!subset(c.ci,cmd.ci))o.push(`${n} is outside the colour identity`);if(q>1&&!isBasic(n)&&!c.any)o.push(`${q} copies of ${n}`);if(c.ban)o.push(`${n} is banned`)}return o}
function leaders(free){const o=[];for(const[n,q]of free){const c=get(n);if(q>0&&c?.lg&&!c.ban)o.push({n,ci:c.ci,cov:coverage(n,free),decks:EDH[n]?.d||0})}return o}
const more=e=>{Object.assign(EDH,e)};
return{OPP,load,more,edh:n=>EDH[n],combos:()=>COMBO,loose:()=>LOOSE,themeFit,comboMV,subset,WINRES,BASIC,COL,bit,get,themes,WANT,isBasic,isLand,isCr,simulate,buildDeck,coverage,missing,upgrades,swap,bracket,stats,check,leaders,roleOf,combosIn,withPayoffs,fit,why,play,rngOf,expand,all:()=>DB,MAXT}
})();
