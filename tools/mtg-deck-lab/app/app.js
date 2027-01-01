{
const $=s=>document.querySelector(s),M=$('#main'),E=Engine,esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const eur=x=>x?'€'+(x<100?x.toFixed(2):Math.round(x).toLocaleString('en-GB')):'',slug=n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const pips=ci=>[...(ci||'C')].map(c=>`<span class="pip p${c}">${c}</span>`).join(''),pl=(n,w)=>`${n.toLocaleString('en-GB')} ${w}${n===1?'':'s'}`;
const link=n=>`<a href="https://scryfall.com/search?q=${encodeURIComponent('!"'+n+'"')}" target="_blank" rel="noopener">${esc(n)}</a>`;
const T0=4,T1=14,TURNS=Array.from({length:T1-T0+1},(_,i)=>i+T0);
let binder,starters,meta,combosN,store,main={},docs={},live=false;
const ui={hard:false,bracket:'3',ci:'',q:'',sort:'fit',shown:25,cq:'',cfree:false,cshown:100,buy:false,max:'5',paste:'',...(window.claude?.hot?.data||{})};
window.claude?.hot?.snapshot?.(()=>ui);

/* ---------- workers: one answers the open page, one works through suggestions ---------- */
function mk(){const w=new Worker('worker.js'),p=new Map();let id=0;w.onmessage=({data:d})=>{const q=p.get(d.id);p.delete(d.id);if(q)d.err?q[1](Error(d.err)):q[0](d.r)};w.onerror=e=>{for(const q of p.values())q[1](Error(e.message||'The simulator could not start'));p.clear()};
  return(op,m={})=>new Promise((a,b)=>{p.set(++id,[a,b]);w.postMessage({id,op,...m})})}
let fg,bgw;const cache=new Map();
const dk=d=>JSON.stringify([d.cmd,Object.entries(d.cards).sort()]);
const sim=(d,hard,n=1000)=>{const k=dk(d)+hard+n;if(!cache.has(k))cache.set(k,fg('sim',{deck:{cmd:d.cmd,cards:d.cards},hard,n}));return cache.get(k)};

/* ---------- saved state ----------
   state/main {owned?: JSON of everything owned (after an import), adj?: JSON of +/- edits}
   decks/<id> {name, cmd, cards: JSON, status: built|planned|gone, keep: JSON}
   Nothing is written until the saved copy has been read. */
const LS='decklab1';
async function openStore(){
  let db=null;try{db=await Promise.race([window.claude?.use?.('db')??null,new Promise(r=>setTimeout(r,12000,null))])}catch{}
  if(db){let a,b;const ok=()=>{if(a&&b&&!live){live=true;note('')}changed()};
    const fail=()=>note('Your saved decks could not be loaded, so changes are off for now. Reload to try again.');
    store={async put(path,data){const r=db.doc(path);data?await r.set(data):await r.delete()}};
    db.doc('state/main').onSnapshot(s=>{if(!s.exists&&s.metadata?.fromCache)return;a=1;main=s.exists?{...s.data()}:{};ok()},fail);
    db.collection('decks').onSnapshot(s=>{if(!s.docs.length&&s.metadata?.fromCache)return;b=1;docs={};s.docs.forEach(d=>docs[d.id]={...d.data()});ok()},fail);
  }else{try{const j=JSON.parse(localStorage.getItem(LS)||'{}');main=j.main||{};docs=j.docs||{}}catch{}
    store={async put(path,data){const[c,id]=path.split('/');if(c==='state')main=data||{};else if(data)docs[id]=data;else delete docs[id];localStorage.setItem(LS,JSON.stringify({main,docs}));changed()}};
    live=true;note('Changes are saved in this browser only, because shared storage isn’t available here.');changed()}
}
const note=t=>{const n=$('#note');n.textContent=t;n.hidden=!t};
const J=(s,d)=>{try{return s?JSON.parse(s):d}catch{return d}};
let D=[],OWNED=new Map(),FREE=new Map(),USE=new Map(),sig='';
function derive(){
  const m=new Map(starters.map(d=>[d.id,{...d,status:'built'}]));
  for(const[id,d]of Object.entries(docs))m.set(id,{id,name:d.name,cmd:d.cmd,cards:J(d.cards,{}),status:d.status,keep:J(d.keep,[])});
  D=[...m.values()].filter(d=>d.status!=='gone');
  const add=(mp,n,q)=>mp.set(n,(mp.get(n)||0)+q);OWNED=new Map();
  const o=J(main.owned,null);if(o)for(const[n,q]of Object.entries(o))add(OWNED,n,q);
  else{for(const x of binder)add(OWNED,x.n,x.q);for(const d of starters){add(OWNED,d.cmd,1);for(const[n,q]of Object.entries(d.cards))if(!E.isBasic(n))add(OWNED,n,q)}}
  for(const[n,q]of Object.entries(J(main.adj,{})))add(OWNED,n,q);
  FREE=new Map(OWNED);USE=new Map();
  for(const d of D)if(d.status==='built')for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)]){if(E.isBasic(n))continue;FREE.set(n,(FREE.get(n)||0)-q);USE.set(n,[...(USE.get(n)||[]),d.name])}
  const s=JSON.stringify([...FREE].filter(x=>x[1]>0).sort());if(s!==sig){sig=s;suggestAll()}
}
function changed(){derive();route()}
const pack=d=>({name:d.name,cmd:d.cmd,cards:JSON.stringify(d.cards),status:d.status,keep:JSON.stringify(d.keep||[])});
// Every change goes through here so it can be undone as one step.
async function commit(msg,{decks=[],adj,owned}){
  if(!live){toast('Still loading your saved decks. Try again in a moment.');return false}
  const back=[];const puts=[];
  for(const d of decks){back.push(['decks/'+d.id,docs[d.id]||null]);puts.push(['decks/'+d.id,pack(d)])}
  if(adj||owned){back.push(['state/main',{...main}]);const a=owned?{}:J(main.adj,{});for(const[n,q]of Object.entries(adj||{})){a[n]=(a[n]||0)+q;if(!a[n])delete a[n]}
    const o=owned?JSON.stringify(owned):main.owned;puts.push(['state/main',{adj:JSON.stringify(a),...(o?{owned:o}:{})}])}
  try{for(const[p,v]of puts)await store.put(p,v)}catch(e){toast('That change was not saved: '+(e.message||'storage refused it'));return false}
  toast(msg,async()=>{try{for(const[p,v]of back)await store.put(p,v);toast('Undone')}catch{toast('Could not undo that')}});return true;
}
let tt;function toast(m,undo){const t=$('#toast');t.replaceChildren(document.createTextNode(m));if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{t.hidden=true;undo()};t.append(b)}t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,undo?12000:5000)}
function ask(title,body,ok){return new Promise(r=>{const d=document.createElement('dialog');d.innerHTML=`<h2>${esc(title)}</h2>${body}<div class="row" style="margin-top:18px"><button class="go" value="y">${esc(ok)}</button><button value="n">Cancel</button></div>`;document.body.append(d);d.onclick=e=>{if(e.target.value&&e.target.tagName==='BUTTON')d.close(e.target.value)};d.onclose=()=>{r(d.returnValue==='y');d.remove()};d.showModal()})}

/* ---------- suggestions ---------- */
let IDEA=new Map(),run=0,total=0;
const optOf=b=>b==='2'?{maxGC:0,casual:true}:b==='3'?{maxGC:3,slow:true}:{maxGC:99};
async function suggestAll(){
  if(!bgw)return;const r=++run,free=[...FREE].filter(x=>x[1]>0),L=E.leaders(new Map(free));IDEA=new Map();total=L.length;
  L.forEach(l=>l.fit=(l.cov??.05)+.02*Math.log10(l.decks+1));L.sort((a,b)=>b.fit-a.fit);const opt=optOf(ui.bracket);
  let last=0;for(const l of L){try{const x=await bgw('suggest',{cmd:l.n,free,opt,n:200});if(r!==run)return;IDEA.set(slug(l.n),{...l,...x})}catch{if(r!==run)return}
    const now=Date.now();if(now-last>900||IDEA.size===total){last=now;if(VIEW==='suggest')drawIdeas();if(VIEW==='decks')drawNext()}}
}

/* ---------- shared pieces ---------- */
const heat=(w)=>TURNS.map(t=>{const v=w[t],a=Math.round(Math.pow(v/100,.8)*100);return`<span style="background:color-mix(in srgb,var(--hi) ${a}%,var(--tint));color:${a>48?'var(--bg)':'var(--ink)'}" title="Turn ${t}: ${v}%">${v>=99.5?'99+':Math.round(v)}</span>`}).join('');
const med=s=>s.med?`typical win turn ${s.med}`:'rarely wins by turn 15';
const turnsHead=`<div class="turns" aria-hidden="true"><span></span><div class="strip">${TURNS.map(t=>`<span>T${t}</span>`).join('')}</div><span></span></div>`;
const rowHTML=(href,name,ci,sub,win,b)=>`<a class="deck" href="${href}"><div><h3>${esc(name)}</h3><div class="sm soft">${pips(ci)} ${sub}</div></div><div class="strip">${win}</div><div class="br">${b??'–'}<small>bracket</small></div></a>`;
const ideaRow=x=>rowHTML('#idea-'+slug(x.n),x.n,x.ci,`${x.cov==null?'no EDHREC data':`own ${Math.round(x.cov*100)}% of the staples`}, ${med(x.sim)}`,heat(x.sim.win),x.b);
const blankStrip=TURNS.map(()=>'<span style="background:var(--tint)">&nbsp;</span>').join('');

/* ---------- decks ---------- */
let VIEW='';
function vDecks(){
  const built=D.filter(d=>d.status==='built'),plan=D.filter(d=>d.status==='planned');
  M.innerHTML=`<section class="band"><div class="head"><div><h1>How fast your decks win</h1><p class="soft">Chance of having beaten all three opponents by each turn, as a percentage, from 1,000 goldfish games per deck.</p></div>
  <div class="seg" role="group" aria-label="Opponents"><button data-act="hard" data-v="" aria-pressed="${!ui.hard}">No opposition</button><button data-act="hard" data-v="1" aria-pressed="${ui.hard}">Under pressure</button></div></div>
  ${turnsHead}<div id="built">${built.map(d=>`<div data-d="${esc(d.id)}"></div>`).join('')||'<p>No built decks. Pick one from Suggested and mark it built.</p>'}</div>
  ${plan.length?`<h2 style="margin-top:32px">Planned</h2><p class="soft">Saved lists. Their cards stay free until you mark the deck built.</p><div>${plan.map(d=>`<div data-d="${esc(d.id)}"></div>`).join('')}</div>`:''}</section>
  <div class="wide"><section class="band"><div class="head"><div><h2>Build next from your spare cards</h2><p class="soft" id="prog"></p></div><a href="#suggest">See all suggestions</a></div>${turnsHead}<div id="next"></div></section></div>
  <section class="band"><details><summary>Add a deck you already own</summary><p>Paste a list with the commander first, one card per line, like “1 Sol Ring”. ManaBox, Moxfield and Archidekt text exports all work.</p><textarea id="paste" aria-label="Decklist">${esc(ui.paste)}</textarea>
  <div class="row" style="margin:10px 0"><label><input type="radio" name="src" id="srcb" checked> Cards come from my binder</label><label><input type="radio" name="src" id="srcs"> Cards are extra to my binder</label></div><button class="go" data-act="paste">Add as built</button></details>
  <details><summary>How the numbers work</summary><p>The simulator shuffles, mulligans, plays lands, casts spells on curve, sends its attackers at one opponent at a time and tracks 40 life and 21 commander damage for each. It reads each card’s rules text for mana, draw, tokens, drains, tutors, auras and land triggers, and looks for combos listed on Commander Spellbook.</p><p>“No opposition” means no blockers, removal or wipes, so real games run slower. “Under pressure” blocks about half of the attackers without evasion and adds random removal and board wipes from turn 4. Cards with unusual text are simplified, so use the numbers to compare decks and swaps rather than as a prediction of your win rate.</p><p>Brackets follow the published rules on Game Changers, mass land denial, extra turns and two-card infinites, then move up if the deck goldfishes very fast. The app can’t judge intent, so it never gives bracket 1 or 5.</p><p class="soft">Card data from Scryfall, deck statistics from EDHREC and combos from Commander Spellbook, downloaded ${esc(meta.date)}. Prices are Cardmarket trend in euros where available. Unofficial fan content, not endorsed by Wizards of the Coast.</p></details></section>`;
  drawNext();fillRows([...built,...plan]);
}
async function fillRows(list){const hard=ui.hard;await Promise.all(list.map(async d=>{const put=(s,b)=>{const el=M.querySelector(`[data-d="${CSS.escape(d.id)}"]`);if(!el||hard!==ui.hard)return;const c=E.get(d.cmd);el.innerHTML=rowHTML('#deck-'+d.id,d.name,c?.ci,s?`${med(s)}, ${pl(E.stats(d).n,'card')}`:'simulating…',s?heat(s.win):blankStrip,b)};
  put();try{const p=await sim(d,false),s=hard?await sim(d,true):p;put(s,E.bracket(d,p).b)}catch(e){note(e.message)}}))}
function drawNext(){const el=$('#next');if(!el)return;const x=[...IDEA.values()].slice(0,5);el.innerHTML=x.map(ideaRow).join('')||'<p>Building the first lists…</p>';$('#prog').textContent=progress()}
const progress=()=>IDEA.size<total?`Goldfished ${IDEA.size} of ${total} possible decks…`:`${total} decks built from cards no other deck is using, each goldfished 200 times.`;

/* ---------- suggested ---------- */
function vSuggest(){
  M.innerHTML=`<section class="band"><h1>Decks you could build now</h1><p class="soft" id="prog"></p>
  <div class="row" style="margin:16px 0 20px"><label>Aim for <select id="fb" data-ui="bracket"><option value="2">Bracket 2</option><option value="3">Bracket 3</option><option value="4">Bracket 4</option></select></label>
  <label>Sort by <select id="fs" data-ui="sort"><option value="fit">Best match to my cards</option><option value="fast">Fastest win</option><option value="pop">Most popular</option></select></label>
  <label>Colours <select id="fc" data-ui="ci"><option value="">Any</option>${['W','U','B','R','G'].map(c=>`<option value="${c}">Includes ${{W:'white',U:'blue',B:'black',R:'red',G:'green'}[c]}</option>`).join('')}<option value="1">One colour</option><option value="2">Two colours</option><option value="3">Three or more</option></select></label>
  <input id="fq" type="search" placeholder="Find a commander" aria-label="Find a commander" value="${esc(ui.q)}"></div>${turnsHead}<div id="ideas"></div></section>`;
  $('#fb').value=ui.bracket;$('#fs').value=ui.sort;$('#fc').value=ui.ci;drawIdeas();
}
function drawIdeas(){const el=$('#ideas');if(!el)return;$('#prog').textContent=progress();
  let L=[...IDEA.values()].filter(x=>(!ui.q||x.n.toLowerCase().includes(ui.q.toLowerCase()))&&(!ui.ci||(ui.ci==='3'?x.ci.length>2:+ui.ci?x.ci.length===+ui.ci:x.ci.includes(ui.ci))));
  if(ui.sort==='fast')L.sort((a,b)=>(a.sim.med||99)-(b.sim.med||99)||b.sim.win[10]-a.sim.win[10]);if(ui.sort==='pop')L.sort((a,b)=>b.decks-a.decks);
  el.innerHTML=L.slice(0,ui.shown).map(ideaRow).join('')+(L.length>ui.shown?`<p><button data-act="more">Show ${Math.min(25,L.length-ui.shown)} more of ${L.length}</button></p>`:L.length?'':`<p>${IDEA.size<total?'Nothing yet. Lists are still being built.':'No commander matches those filters.'}</p>`)}

/* ---------- one deck ---------- */
let CUR=null,SW=[];
async function vDeck(d){
  CUR=d;const idea=d.status==='idea',c=E.get(d.cmd),st=E.stats(d),bad=E.check(d),me=d.status==='built';
  const avail=n=>(FREE.get(n)||0)+(me?(n===d.cmd?1:d.cards[n]||0):0);
  const lack=[[d.cmd,1],...Object.entries(d.cards)].filter(([n,q])=>!E.isBasic(n)&&avail(n)<q);
  const G={Creature:[],Planeswalker:[],Artifact:[],Enchantment:[],Instant:[],Sorcery:[],Land:[],Other:[]};
  for(const[n,q]of Object.entries(d.cards)){const k=E.get(n);(G[k?Object.keys(G).find(t=>t==='Land'?/Land/.test(k.t):k.t.includes(t)&&!/Land/.test(k.t))||'Other':'Other']).push([n,q,k])}
  M.innerHTML=`<section class="band"><p><a href="${idea?'#suggest':'#decks'}">${idea?'All suggestions':'All decks'}</a></p><div class="head"><div><h1>${esc(d.name)}</h1><p>${pips(c?.ci)} ${{built:'Built',planned:'Planned',idea:'Suggested from your spare cards'}[d.status]}, commander ${link(d.cmd)}</p></div>
  <div class="row">${me?'<button data-act="dismantle">Dismantle</button>':'<button class="go" data-act="build">Mark as built</button>'}${idea?'<button data-act="plan">Save as planned</button>':''}${d.status==='planned'?'<button data-act="drop">Delete plan</button>':''}<button data-act="copy">Copy list</button></div></div>
  ${bad.length?`<p><span class="tag need">Check</span> ${esc(bad.slice(0,6).join('; '))}</p>`:''}
  ${lack.length&&!me?`<p><span class="tag need">${pl(lack.length,'card')} not free</span> ${lack.slice(0,8).map(([n])=>esc(n)+(USE.get(n)?` (in ${esc(USE.get(n).join(', '))})`:'')).join('; ')}${lack.length>8?'…':''}</p>`:''}
  <div class="nums" id="nums"><div><b>…</b><span>running 2,000 goldfish games</span></div></div>
  <div class="cols"><div><h2>Win chance by turn</h2><svg id="chart" role="img" aria-label="Win chance by turn"></svg><div id="how" class="sm soft"></div></div><div id="brk"></div></div></section>
  <div class="wide"><section class="band"><div class="head"><div><h2>Upgrades</h2><p class="soft">Swaps keep the deck’s ramp, draw and removal counts, its own theme and its combos.</p></div><div class="row"><div class="seg" role="group" aria-label="Where upgrades come from"><button data-act="buy" data-v="" aria-pressed="${!ui.buy}">Cards I own</button><button data-act="buy" data-v="1" aria-pressed="${ui.buy}">Cards to buy</button></div>${ui.buy?`<label>Up to <select id="fm" data-ui="max">${[1,2,5,10,25,1000].map(v=>`<option value="${v}">${v===1000?'any price':'€'+v+' each'}</option>`).join('')}</select></label>`:''}</div></div><div id="ups"></div><div id="cmp"></div></section></div>
  <section class="band"><div class="cols"><div><h2>Mana curve</h2><div class="bars" style="margin-top:12px">${st.curve.map((n,i)=>`<span>${i===7?'7+':i}</span><i style="width:${n/Math.max(...st.curve)*100}%"></i><span>${n}</span>`).join('')}</div></div>
  <div><h2>What the cards do</h2><div class="bars" style="margin-top:12px">${[['land','Lands',37],['ramp','Ramp',10],['draw','Card draw',10],['removal','Removal',8],['wipe','Board wipes',2],['counter','Counterspells'],['protect','Protection'],['tutor','Tutors'],['recur','Recursion'],['threat','Threats']].map(([k,l,w])=>`<span>${l}</span><i style="width:${Math.min(100,(st.roles[k]||0)/38*100)}%"></i><span>${st.roles[k]||0}${w?` <span class="soft">of ${w}</span>`:''}</span>`).join('')}</div></div></div></section>
  <section class="band"><div class="head"><h2>${st.n} cards <span class="soft sm">about ${eur(st.price)||'€0'}</span></h2>${idea?'<span class="soft">Save or build the deck to edit it.</span>':'<form id="addf" class="row"><input id="addc" list="names" placeholder="Add a card" aria-label="Add a card" autocomplete="off"><datalist id="names"></datalist><button>Add</button></form>'}</div><div class="cards">${Object.entries(G).filter(x=>x[1].length).map(([t,l])=>`<section><h3>${t} <span class="soft sm">${l.reduce((a,x)=>a+x[1],0)}</span></h3>${l.sort((a,b)=>(a[2]?.v||0)-(b[2]?.v||0)||a[0].localeCompare(b[0])).map(([n,q,k])=>`<div class="card">${q>1?q+' ':''}${link(n)}${k?.g?'<span class="tag">Game Changer</span>':''}${!E.isBasic(n)&&avail(n)<q?'<span class="tag need">need</span>':''}${idea?'':`<button class="x" data-act="rm" data-n="${esc(n)}" aria-label="Remove ${esc(n)}">×</button>`}</div>`).join('')}</section>`).join('')}</div></section>
  ${idea?'<div class="wide"><section class="band"><h2>Cards that would help most if you bought them</h2><div id="miss"></div></section></div>':''}`;
  if(ui.buy)$('#fm').value=ui.max;drawUps();
  if(idea)$('#miss').innerHTML=E.missing(d,FREE).filter(x=>x.e).slice(0,10).map(x=>`<div class="own"><div>${link(x.n)}</div><div class="sm soft">${esc(x.why)}</div><div class="r">${eur(x.e)}</div><span></span></div>`).join('')||'<p>EDHREC has no missing staples with a price.</p>';
  try{const[a,b]=await Promise.all([sim(d,false),sim(d,true)]);if(CUR!==d)return;const br=E.bracket(d,a),by=s=>s.win[10]+'%';
    $('#nums').innerHTML=[[a.med?'Turn '+a.med:'15+','typical win, no opposition'],[b.med?'Turn '+b.med:'15+','typical win under pressure'],[by(a),'won by turn 10'],[a.cmdT?'Turn '+a.cmdT:'–','commander cast on average'],[a.mana[5],'mana on turn 5'],[a.mull+'%','hands mulliganed']].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('');
    $('#how').innerHTML=`How it wins: ${Object.entries(a.how).sort((x,y)=>y[1]-x[1]).map(([k,v])=>`${esc(k.toLowerCase())} ${v<1?'under 1':v}%`).join(', ')||'it did not win a game'}.`;
    $('#brk').innerHTML=`<h2>Bracket ${br.b}, ${br.name}</h2><ul class="reasons">${br.why.map(x=>`<li>${esc(x[1])}</li>`).join('')}</ul>${br.wins.length||br.combos.length?`<h3 style="margin-top:20px">Combos in this list</h3><ul class="reasons">${[...br.wins,...br.combos.filter(x=>!x.win)].slice(0,8).map(x=>`<li>${x.c.map(esc).join(' + ')}<span class="soft">, ${x.win?'wins the game':esc(x.r.slice(0,2).join(', '))}</span></li>`).join('')}</ul>`:''}`;
    chart([[a.win,'var(--hi)','no opposition',0],[b.win,'var(--act)','under pressure','7 5']]);
  }catch(e){if(CUR===d)$('#nums').innerHTML=`<p>The simulation failed: ${esc(e.message)}</p>`}
}
let ro;function chart(lines){const s=$('#chart');if(!s)return;ro?.disconnect();const draw=()=>{const w=s.clientWidth,h=280,l=42,r=12,t=14,b=30;if(!w)return;const X=i=>l+(w-l-r)*(i-1)/14,Y=v=>t+(h-t-b)*(1-v/100);
  s.setAttribute('viewBox',`0 0 ${w} ${h}`);s.innerHTML=[0,25,50,75,100].map(v=>`<path d="M${l} ${Y(v)}H${w-r}" stroke="var(--line)"/><text x="${l-8}" y="${Y(v)+5}" text-anchor="end">${v}%</text>`).join('')+Array.from({length:8},(_,i)=>i*2+1).map(i=>`<text x="${X(i)}" y="${h-8}" text-anchor="middle">${i}</text>`).join('')+
  lines.map(([v,c,,ds])=>`<path fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="${ds||''}" d="M${v.slice(1).map((y,i)=>X(i+1)+' '+Y(y)).join('L')}"/>`+v.slice(1).map((y,i)=>`<circle cx="${X(i+1)}" cy="${Y(y)}" r="9" fill="transparent"><title>Turn ${i+1}: ${y}%</title></circle>`).join('')).join('')+
  lines.map(([,c,n,ds],i)=>`<path d="M${l+10} ${t+14+i*22}h26" stroke="${c}" stroke-width="3" stroke-dasharray="${ds||''}"/><text x="${l+44}" y="${t+19+i*22}">${n}</text>`).join('')};draw();ro=new ResizeObserver(draw);ro.observe(s)}
function drawUps(){const el=$('#ups');if(!el||!CUR)return;SW=E.upgrades(CUR,FREE2(),{buy:ui.buy,max:+ui.max,maxGC:{2:0,3:3}[bracketCap()]??99});
  el.innerHTML=SW.map((s,i)=>`<div class="swap"><input type="checkbox" id="sw${i}" aria-label="Swap in ${esc(s.add)}"><div><b>Add</b> ${link(s.add)} ${s.g?'<span class="tag">Game Changer</span>':''} ${ui.buy?`<span class="tag">${eur(s.e)}</span>`:''}<p>${esc(s.why)}</p></div><div><b>Cut</b> ${link(s.cut)}<p>${esc(s.cutWhy)}</p></div>${CUR.status==='idea'||E.isBasic(s.cut)?'<span></span>':`<button data-act="keep" data-n="${esc(s.cut)}">Never cut</button>`}</div>`).join('')+(SW.length?`<div class="row" style="margin-top:14px"><button data-act="test">Goldfish these swaps</button>${CUR.status==='idea'?'':`<button class="go" data-act="apply">${ui.buy?'Bought them, apply swaps':'Apply ticked swaps'}</button>`}<span class="soft sm">With nothing ticked, the goldfish tests all of them.</span></div>`:'<p>No clear upgrades here. '+(ui.buy?'Try a higher price.':'Look at cards to buy instead.')+'</p>')}
const bracketCap=()=>{const gc=[CUR.cmd,...Object.keys(CUR.cards)].filter(n=>E.get(n)?.g).length;return CUR.status==='idea'?+ui.bracket:gc>3?4:gc?3:2};
const FREE2=()=>{if(CUR.status==='built')return FREE;const f=new Map(FREE);for(const n of Object.keys(CUR.cards))f.set(n,(f.get(n)||0)-1);return f};
const ticked=()=>SW.filter((_,i)=>$('#sw'+i)?.checked);

/* ---------- collection ---------- */
function vColl(){
  let cards=0,val=0,un=0,fr=0;for(const[n,q]of OWNED)if(q>0){cards+=q;un++;val+=q*(E.get(n)?.e||0);fr+=Math.max(0,FREE.get(n)||0)}
  M.innerHTML=`<section class="band"><h1>Your collection</h1><div class="nums">${[[cards.toLocaleString('en-GB'),'cards owned'],[un.toLocaleString('en-GB'),'different cards'],[fr.toLocaleString('en-GB'),'free to build with'],[eur(val),'rough value, one printing per card']].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
  <div class="row" style="margin-bottom:16px"><input id="cq" type="search" placeholder="Search name or type" aria-label="Search your collection" value="${esc(ui.cq)}"><label><input type="checkbox" id="cfree" ${ui.cfree?'checked':''}> Free cards only</label></div><div id="list"></div></section>
  <div class="wide"><section class="band"><h2>Update from ManaBox</h2><p>Choose a new CSV export to replace the card counts. Your decks stay as they are.</p><div class="row" style="margin:10px 0"><label><input type="radio" name="csv" id="csvb" checked> It lists my binder, without cards in built decks</label><label><input type="radio" name="csv" id="csva"> It lists everything I own</label></div><input type="file" id="csv" accept=".csv,text/csv" aria-label="ManaBox CSV file"></section></div>`;drawList()}
function drawList(){const el=$('#list');if(!el)return;const q=ui.cq.toLowerCase();const L=[...OWNED].filter(([n,k])=>k>0&&(!ui.cfree||FREE.get(n)>0)&&(!q||n.toLowerCase().includes(q)||(E.get(n)?.t||'').toLowerCase().includes(q))).sort((a,b)=>(E.get(b[0])?.e||0)-(E.get(a[0])?.e||0)||a[0].localeCompare(b[0]));
  el.innerHTML=`<p class="soft">${pl(L.length,'card')}, dearest first. The count is free copies out of copies owned.</p>`+L.slice(0,ui.cshown).map(([n,k])=>`<div class="own"><div>${link(n)}</div><div class="sm soft">${USE.has(n)?'in '+esc(USE.get(n).join(', ')):''}</div><div class="r">${eur(E.get(n)?.e)}</div><div class="qty"><button class="x" data-act="dec" data-n="${esc(n)}" aria-label="One fewer ${esc(n)}">−</button><span>${Math.max(0,FREE.get(n)||0)} of ${k}</span><button class="x" data-act="inc" data-n="${esc(n)}" aria-label="One more ${esc(n)}">+</button></div></div>`).join('')+(L.length>ui.cshown?'<p><button data-act="cmore">Show 100 more</button></p>':'')}
function parseCSV(t){const R=[];let r=[],f='',q=false;t=t.replace(/^\uFEFF/,'');for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){r.push(f);f=''}else if(c==='\n'){r.push(f.replace(/\r$/,''));R.push(r);r=[];f=''}else f+=c}if(f||r.length){r.push(f);R.push(r)}return R}
const front=n=>n.split(' // ')[0].trim();
async function importCSV(file,all){const[h,...rs]=parseCSV(await file.text()),a=h.indexOf('Name'),b=h.indexOf('Quantity');if(a<0||b<0){toast('That file has no Name and Quantity columns, so nothing changed.');return}
  const o={};for(const r of rs)if(r[a])o[front(r[a])]=(o[front(r[a])]||0)+(+r[b]||0);
  if(!all)for(const d of D)if(d.status==='built')for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])if(!E.isBasic(n))o[n]=(o[n]||0)+q;
  const unk=Object.keys(o).filter(n=>!E.get(n)).length,sum=Object.values(o).reduce((x,y)=>x+y,0);
  if(await ask('Replace your card counts?',`<p>The new total is ${sum.toLocaleString('en-GB')} cards${all?'':', including the cards in built decks'}. Counts you changed by hand are replaced.${unk?` ${pl(unk,'name')} ${unk===1?'is':'are'} not in the card data and will not be used in decks.`:''}</p>`,'Replace counts'))commit('Collection updated',{owned:o})}

/* ---------- actions ---------- */
const need=d=>{const a={};for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])if(!E.isBasic(n)){const k=q-Math.max(0,FREE.get(n)||0);if(k>0)a[n]=k}return a};
const freshId=n=>{let id=slug(n),i=2;while(docs[id]&&docs[id].status!=='gone'||starters.some(s=>s.id===id))id=slug(n)+'-'+i++;return id};
const edit=(msg,cards,more={})=>commit(msg,{decks:[{...CUR,cards,...more.deck}],adj:more.adj});
const A={
  hard(v){ui.hard=!!v;vDecks()},buy(v){ui.buy=!!v;vDeck(CUR)},more(){ui.shown+=25;drawIdeas()},cmore(){ui.cshown+=100;drawList()},
  async build(){const d=CUR,a=need(d),k=Object.keys(a);if(k.length&&!await ask(`${pl(k.length,'card')} you don’t have free`,`<p>Marking this built adds them to your collection, as if you bought them: ${k.slice(0,20).map(esc).join(', ')}${k.length>20?'…':''}.</p>`,'Add them and mark built'))return;
    const id=d.status==='idea'?freshId(d.cmd):d.id;if(await commit(`${d.name} is built. Its cards are now in use.`,{decks:[{...d,id,status:'built'}],adj:k.length?a:null}))location.hash='deck-'+id},
  async plan(){const id=freshId(CUR.cmd);if(await commit(`${CUR.name} saved as planned`,{decks:[{...CUR,id,status:'planned'}]}))location.hash='deck-'+id},
  async dismantle(){if(await ask(`Dismantle ${CUR.name}?`,'<p>Its cards go back to your free pool and the list is kept under Planned.</p>','Dismantle'))commit(`${CUR.name} dismantled. Its cards are free again.`,{decks:[{...CUR,status:'planned'}]})},
  async drop(){if(await commit(`${CUR.name} deleted`,{decks:[{...CUR,status:'gone'}]}))location.hash='decks'},
  async copy(){const t=[[CUR.cmd,1],...Object.entries(CUR.cards)].map(([n,q])=>q+' '+n).join('\n');try{await navigator.clipboard.writeText(t);toast('List copied, commander first')}catch{ask('Copy this list',`<textarea readonly>${esc(t)}</textarea>`,'Done')}},
  async test(_,b){const s=ticked().length?ticked():SW;b.disabled=true;$('#cmp').innerHTML='<p>Goldfishing both versions…</p>';try{const[x,y]=await fg('compare',{deck:{cmd:CUR.cmd,cards:CUR.cards},sw:s,n:1500}),df=y.win[10]-x.win[10];$('#cmp').innerHTML=`<h3 style="margin-top:20px">${Math.abs(df)<3?'About the same speed':df>0?'Faster with the swaps':'Slower with the swaps'}: ${x.win[10]}% to ${y.win[10]}% won by turn 10</h3>${turnsHead}<div class="deck"><b>Now</b><div class="strip">${heat(x.win)}</div><span>${x.med?'T'+x.med:''}</span></div><div class="deck"><b>With ${pl(s.length,'swap')}</b><div class="strip">${heat(y.win)}</div><span>${y.med?'T'+y.med:''}</span></div><p class="soft sm">A goldfish can’t see the value of removal, protection or life gain, so a slower result isn’t always a worse deck.</p>`}catch(e){$('#cmp').innerHTML=`<p>That test failed: ${esc(e.message)}</p>`}b.disabled=false},
  async apply(){const s=ticked();if(!s.length){toast('Tick the swaps you want first.');return}const adj={};if(ui.buy)s.forEach(x=>adj[x.add]=1);edit(`${pl(s.length,'swap')} applied${CUR.status==='built'?'. The cards you cut are free again.':''}`,E.swap(CUR,s).cards,{adj:ui.buy?adj:null})},
  keep(n){edit(`${n} will not be suggested as a cut`,CUR.cards,{deck:{keep:[...(CUR.keep||[]),n]}})},
  rm(n){const c={...CUR.cards};if(--c[n]<1)delete c[n];edit(`${n} removed`,c)},
  inc(n){commit(`Added one ${n}`,{adj:{[n]:1}})},
  dec(n){if((FREE.get(n)||0)<1){toast(`Every copy of ${n} is in a built deck.`);return}commit(`Removed one ${n}`,{adj:{[n]:-1}})},
  paste(){const cards={};let cmd=null;const bad=[];for(const l of $('#paste').value.split('\n')){const m=l.trim().match(/^(\d+)x?\s+(.+?)(?:\s+\([^)]*\).*|\s+\*F\*)?$/i);if(!m)continue;const c=E.get(front(m[2]));if(!c){bad.push(m[2]);continue}if(!cmd&&c.lg)cmd=c.n;else cards[c.n]=(cards[c.n]||0)+ +m[1]}
    if(!cmd){toast('No commander found. Put a legendary creature on the first line.');return}const d={name:cmd,cmd,cards,status:'built',keep:[]};let adj=need(d);if($('#srcs').checked){adj={};for(const[n,q]of[[cmd,1],...Object.entries(cards)])if(!E.isBasic(n))adj[n]=q}
    d.id=freshId(cmd);ui.paste='';commit(`${cmd} added${bad.length?`, without ${bad.slice(0,3).join(', ')}${bad.length>3?'…':''}, which the card data doesn’t have`:''}`,{decks:[d],adj}).then(ok=>ok&&(location.hash='deck-'+d.id))},
};
M.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)A[b.dataset.act](b.dataset.v??b.dataset.n,b)});
M.addEventListener('change',e=>{const t=e.target;if(t.dataset.ui){ui[t.dataset.ui]=t.value;if(t.dataset.ui==='bracket'){suggestAll();drawIdeas()}else if(t.dataset.ui==='max')drawUps();else drawIdeas()}if(t.id==='cfree'){ui.cfree=t.checked;drawList()}if(t.id==='csv'&&t.files[0]){importCSV(t.files[0],$('#csva').checked);t.value=''}});
M.addEventListener('input',e=>{const t=e.target;if(t.id==='fq'){ui.q=t.value;drawIdeas()}if(t.id==='cq'){ui.cq=t.value;ui.cshown=100;drawList()}if(t.id==='paste')ui.paste=t.value;
  if(t.id==='addc'){const q=t.value.toLowerCase(),ci=E.get(CUR.cmd).ci;if(q.length<2)return;$('#names').innerHTML=[...E.all().values()].filter(c=>c.n.toLowerCase().includes(q)&&[...c.ci].every(x=>ci.includes(x))).sort((a,b)=>(FREE.get(b.n)>0)-(FREE.get(a.n)>0)||(a.r||1e9)-(b.r||1e9)).slice(0,15).map(c=>`<option value="${esc(c.n)}">${FREE.get(c.n)>0?'you own this':'not owned'}</option>`).join('')}});
M.addEventListener('submit',e=>{e.preventDefault();const v=$('#addc').value.trim(),c=E.get(v)||[...E.all().values()].find(x=>x.n.toLowerCase()===v.toLowerCase());if(!c){toast('No card with that name in the card data.');return}
  const own=(FREE.get(c.n)||0)>0||E.isBasic(c.n);edit(`${c.n} added`,{...CUR.cards,[c.n]:(CUR.cards[c.n]||0)+1},{adj:CUR.status==='built'&&!own?{[c.n]:1}:null})});

function route(){
  const h=location.hash.slice(1)||'decks';const v=h.startsWith('deck-')?'deck':h.startsWith('idea-')?'idea':['decks','suggest','collection'].includes(h)?h:'decks';
  const nav=v==='deck'?'decks':v==='idea'?'suggest':v;document.querySelectorAll('nav a').forEach(a=>a.hash==='#'+nav?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  const same=route.h===h,y=scrollY;route.h=h;VIEW=v;CUR=null;
  if(v==='decks')vDecks();if(v==='suggest')vSuggest();if(v==='collection')vColl();
  if(v==='deck'){const d=D.find(d=>'deck-'+d.id===h);d?vDeck(d):live?(location.hash='decks'):M.innerHTML='<section class="band"><p>Loading this deck…</p></section>'}
  if(v==='idea'){const s=h.slice(5),x=IDEA.get(s),n=x?.n||[...FREE].find(([n,q])=>q>0&&slug(n)===s&&E.get(n)?.lg)?.[0];
    if(!n)location.hash='suggest';else vDeck({name:n,cmd:n,status:'idea',keep:[],cards:(x?.deck||E.buildDeck(n,new Map([...FREE].filter(z=>z[1]>0)),optOf(ui.bracket))).cards})}
  scrollTo(0,same?y:0);
}
addEventListener('hashchange',route);

/* ---------- start ---------- */
(async()=>{try{
  let got=0;const bar=$('#bar'),step=()=>{got++;bar.value=got/7*100};
  const get=async f=>{const r=await fetch(f);if(!r.ok)throw Error(f+' did not load');const j=await r.json();step();return j};
  const[cards,ed,combos,bi,de,me]=await Promise.all(['cards.json','edhrec.json','combos.json','binder.json','decks.json','meta.json'].map(get));
  const edh=Object.fromEntries(ed.map(x=>[x.n,x]));binder=bi;starters=de;meta=me[0];
  fg=mk();bgw=mk();await Promise.all([fg,bgw].map(w=>w('load',{cards,edh,combos})));E.load(cards,edh,combos);
  derive();route();note('Loading your saved changes…');openStore();
}catch(e){M.innerHTML=`<section class="band"><h1>The card data didn’t load</h1><p>${esc(e.message)}. Reload the page to try again.</p></section>`}})();
}
