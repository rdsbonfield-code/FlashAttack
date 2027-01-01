{
const $=s=>document.querySelector(s),M=$('#main'),E=Engine,esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const eur=x=>x?'€'+(x<100?x.toFixed(2):Math.round(x).toLocaleString('en-GB')):'',slug=n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const pips=ci=>[...(ci||'C')].map(c=>`<span class="pip p${c}">${c}</span>`).join(''),pl=(n,w)=>`${n.toLocaleString('en-GB')} ${w}${n===1?'':'s'}`;
const link=n=>`<a href="https://scryfall.com/search?q=${encodeURIComponent('!"'+n+'"')}" target="_blank" rel="noopener">${esc(n)}</a>`;
const T0=4,T1=14,TURNS=Array.from({length:T1-T0+1},(_,i)=>i+T0);
let binder,starters,meta,store,main={},docs={},games={},hist=null,live=false;
const ui={opp:'',fcards:[],fb:'3',fbud:'0',fmine:true,gsrc:'mine',gq:'',gci:'',gn:24,cb:{q:'',have:'spare',kind:'',ci:'',n:20},from:null,rs:'top',tr:[0,0],bracket:'3',ci:'',q:'',sort:'fit',shown:25,cq:'',cfree:false,cshown:100,buy:false,max:'5',paste:'',tab:'overview',gcmd:'',gb:'3',gbud:'0',gth:'',gen:null,team:[],tb:'3',og:'speed',osrc:'own',ocap:'',sbud:'50',smax:'10',play:null,chat:{},...(window.claude?.hot?.data||{})};
window.claude?.hot?.snapshot?.(()=>ui);

/* ---------- workers: one answers the open page, one works through suggestions ---------- */
function mk(){const w=new Worker('worker.js'),p=new Map();let id=0;w.onmessage=({data:d})=>{const q=p.get(d.id);if(d.p!==undefined){q?.[2]?.(d.p);return}p.delete(d.id);if(q)d.err?q[1](Error(d.err)):q[0](d.r)};w.onerror=e=>{for(const q of p.values())q[1](Error(e.message||'The simulator could not start'));p.clear()};
  const call=(op,m={},on)=>new Promise((a,b)=>{p.set(++id,[a,b,on]);w.postMessage({id,op,...m})});call.kill=()=>{w.terminate();for(const q of p.values())q[1](Error('stopped'));p.clear()};return call}
let fg,bgw,lab,raw;
const getJSON=async f=>{const r=await fetch(f);if(!r.ok)throw Error(f+' did not load');return r.json()};
// Statistics for commanders you don't own, and rules text, load the first time something needs them.
let moreP;const more=()=>moreP||=getJSON('edhrec2.json').then(a=>{const e=Object.fromEntries(a.map(x=>[x.n,x]));E.more(e);Object.assign(raw.edh,e)}).catch(e=>{moreP=null;throw e});
let stepP;const steps=()=>stepP||=getJSON('combotext.json').then(a=>new Map(a.map(x=>[x.id,x]))).catch(e=>{stepP=null;throw e});
let textP;const texts=()=>textP||=getJSON('texts.json').then(a=>new Map(a.map(x=>[x.n,x.x]))).catch(e=>{textP=null;throw e});
// A third worker for long jobs, so they can be stopped without disturbing the others.
async function heavy(op,m,on){await more();if(!lab){lab=mk();lab.ready=lab('load',raw)}const l=lab;await l.ready;return l(op,m,on)}
const stopLab=()=>{lab?.kill();lab=null};
const sortP=m=>[...m].filter(x=>x[1]>0);
const cache=new Map();
const dk=d=>JSON.stringify([d.cmd,Object.entries(d.cards).sort()]);
// Results belong to one exact list, so any card change plays new games. Testing again plays different shuffles and pools them with the earlier ones.
function pool(a,b){const n=a.n+b.n,w=(x,y)=>x==null?y:y==null?x:Math.round((x*a.n+y*b.n)/n*10)/10,ws=(x,y)=>x.map((v,i)=>w(v,y[i])),mix=(x,y)=>Object.fromEntries([...new Set([...Object.keys(x),...Object.keys(y)])].map(k=>[k,Math.round(((x[k]||0)*a.n+(y[k]||0)*b.n)/n)])),win=ws(a.win,b.win),med=win.findIndex(v=>v>=50);
  return{...a,n,win,ko:ws(a.ko,b.ko),mana:ws(a.mana,b.mana),avg:(a.avg*a.n+b.avg*b.n)/n,med:med<0?null:med,how:mix(a.how,b.how),combo:Object.entries(mix(Object.fromEntries(a.combo),Object.fromEntries(b.combo))).sort((x,y)=>y[1]-x[1]).slice(0,3),...Object.fromEntries(['back','cmdT','mull','short','off','flood'].map(k=>[k,w(a[k],b[k])]))}}
async function simMore(d,hard,n=2000){const k=dk(d)+(hard||false)+1000,a=await sim(d,hard),b=await fg('sim',{deck:{cmd:d.cmd,cards:d.cards},hard:hard||false,n,seed:7+101*a.n}),r=pool(a,b);cache.set(k,Promise.resolve(r));return r}
const sim=(d,hard,n=1000)=>{if(hard===true)hard='typical';hard||=false;const k=dk(d)+hard+n;if(!cache.has(k))cache.set(k,fg('sim',{deck:{cmd:d.cmd,cards:d.cards},hard,n}));return cache.get(k)};

/* ---------- saved state ----------
   state/main {owned?: JSON of everything owned (after an import), adj?: JSON of +/- edits}
   decks/<id> {name, cmd, cards: JSON, status: built|planned|gone, keep: JSON}
   games/<id> {deck, date, win, turn, players, note, at}
   history/<id> {deck, at, cards: JSON, why, hand}  one list per saved change
   state/main.chk: JSON of cards checked by hand, as the number of copies found to be the same card twice
   Nothing is written until the saved copy has been read. */
const LS='decklab1';
async function openStore(){
  let db=null;try{db=await Promise.race([window.claude?.use?.('db')??null,new Promise(r=>setTimeout(r,12000,null))])}catch{}
  if(db){let a,b,h;const ok=()=>{if(a&&b&&h&&!live){live=true;note('')}changed()};
    const fail=()=>note('Your saved decks could not be loaded, so changes are off for now. Reload to try again.');
    store={async put(path,data){const r=db.doc(path);data?await r.set(data):await r.delete()}};
    db.doc('state/main').onSnapshot(s=>{if(!s.exists&&s.metadata?.fromCache)return;a=1;main=s.exists?{...s.data()}:{};ok()},fail);
    db.collection('decks').onSnapshot(s=>{if(!s.docs.length&&s.metadata?.fromCache)return;b=1;docs={};s.docs.forEach(d=>docs[d.id]={...d.data()});ok()},fail);
    db.collection('history').onSnapshot(s=>{if(!s.docs.length&&s.metadata?.fromCache)return;h=1;hist={};s.docs.forEach(d=>hist[d.id]={...d.data()});live?ui.tab==='history'&&route():ok()},()=>{h=1;ok()});
    db.collection('games').onSnapshot(s=>{games={};s.docs.forEach(d=>games[d.id]={...d.data()});if(a&&b&&(VIEW==='decks'||ui.tab==='games'))route()},()=>{});
  }else{try{const j=JSON.parse(localStorage.getItem(LS)||'{}');main=j.main||{};docs=j.docs||{};games=j.games||{};hist=j.hist||{}}catch{}hist||={};
    store={async put(path,data){const[c,id]=path.split('/');if(c==='state')main=data||{};else if(c==='games'||c==='history'){const m=c==='games'?games:hist;if(data)m[id]=data;else delete m[id]}else if(data)docs[id]=data;else delete docs[id];localStorage.setItem(LS,JSON.stringify({main,docs,games,hist}));changed()}};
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
// The history entries one changed deck needs. Hand edits within 15 minutes of each other share an entry.
const histOf=id=>Object.entries(hist||{}).filter(x=>x[1].deck===id).map(([k,h])=>({k,...h})).sort((a,b)=>b.at-a.at);
function record1(d,msg){const p=D.find(x=>x.id===d.id);if(!hist||!p||d.status==='gone'||dk(p)===dk(d))return[];
  const H=histOf(d.id),out=[],now=Date.now(),byHand=/^[^,]* (added|removed)$/.test(msg)||/ (added|removed)$/.test(msg),cards=JSON.stringify(d.cards);
  if(!H.length)out.push([`history/${d.id}-0`,{deck:d.id,at:0,cards:JSON.stringify(p.cards),why:'The list before your first change',hand:false}]);
  const l=H[0],join=byHand&&l?.hand&&now-l.at<9e5,k=join?l.k:`${d.id}-${now.toString(36)}`;
  if(join&&H[1]&&dk({cmd:'',cards:J(H[1].cards,{})})===dk({cmd:'',cards:d.cards}))return[['history/'+k,null]];
  return[...out,['history/'+k,{deck:d.id,at:now,cards,why:byHand?'Edited by hand':msg.replace(/\. .*/,''),hand:byHand}]]}
// Every change goes through here so it can be undone as one step.
async function commit(msg,{decks=[],adj,owned,chk}){
  if(!live){toast('Still loading your saved decks. Try again in a moment.');return false}
  const back=[];const puts=[];
  for(const d of decks){back.push(['decks/'+d.id,docs[d.id]||null]);puts.push(['decks/'+d.id,pack(d)])}
  const log=decks.flatMap(d=>record1(d,msg));
  if(adj||owned||chk){back.push(['state/main',{...main}]);const a=owned?{}:J(main.adj,{});for(const[n,q]of Object.entries(adj||{})){a[n]=(a[n]||0)+q;if(!a[n])delete a[n]}
    const o=owned?JSON.stringify(owned):main.owned;const c=chk?JSON.stringify(chk):main.chk;puts.push(['state/main',{adj:JSON.stringify(a),...(o?{owned:o}:{}),...(c?{chk:c}:{})}])}
  try{for(const[p,v]of puts)await store.put(p,v)}catch(e){toast('That change was not saved: '+(e.message||'storage refused it'));return false}
  try{for(const[p,v]of log){back.push([p,hist[p.slice(8)]||null]);await store.put(p,v)}}catch{msg+='. Its history entry was not saved'}
  toast(msg,async()=>{try{for(const[p,v]of back)await store.put(p,v);toast('Undone')}catch{toast('Could not undo that')}});return true;
}
let tt;function toast(m,undo){const t=$('#toast');t.replaceChildren(document.createTextNode(m));if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{t.hidden=true;undo()};t.append(b)}t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,undo?12000:5000)}
function ask(title,body,ok,read){return new Promise(r=>{let val=true;const d=document.createElement('dialog');d.innerHTML=`<h2>${esc(title)}</h2>${body}<div class="row" style="margin-top:18px"><button class="go" value="y">${esc(ok)}</button><button value="n">Cancel</button></div>`;document.body.append(d);d.onclick=e=>{if(e.target.value&&e.target.tagName==='BUTTON'){if(e.target.value==='y'&&read)val=read();d.close(e.target.value)}};d.onclose=()=>{r(d.returnValue==='y'&&val);d.remove()};d.showModal()})}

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

const gamesOf=id=>Object.entries(games).filter(x=>x[1].deck===id).map(([k,g])=>({k,...g})).sort((a,b)=>(b.at||0)-(a.at||0));
const record=id=>{const g=gamesOf(id);return g.length?`won ${g.filter(x=>x.win).length} of ${pl(g.length,'real game')}`:''};

// Each main page is one title and one strip of choices, the same pattern as a deck's own page.
const PAGES={suggest:['New deck',[['suggest','From my spare cards'],['generator','From a commander'],['start','From a card'],['mycombos','From a combo'],['several','Several at once'],['paste','Paste a list']]],
  shopping:['Shopping',[['shopping','What to buy'],['combos','Nearly finished combos'],['sharing','Cards decks share']]],collection:['Collection',[['collection','My cards'],['check','Check counts'],['import','Update from ManaBox']]]};
const pageOf=v=>Object.keys(PAGES).find(k=>PAGES[k][1].some(x=>x[0]===v));
function frame(v,body){const[t,l]=PAGES[pageOf(v)];M.innerHTML=`<section class="band"><h1>${t}</h1><div class="tabs" role="navigation" aria-label="${t}">${l.map(([k,n])=>`<a href="#${k}" ${k===v?'aria-current="page"':''}>${n}</a>`).join('')}</div></section><div id="tab">${body}</div>`}

/* ---------- decks ---------- */
let VIEW='';
function vDecks(){
  const built=D.filter(d=>d.status==='built'),plan=D.filter(d=>d.status==='planned');
  M.innerHTML=`<section class="band"><div class="head"><div><h1>My decks</h1><p class="soft">Open a deck to improve or test it. The strip shows its chance of having won by each turn, as a percentage, over 1,000 goldfish games.</p></div>
  <label>Against <select id="fo" data-ui="opp">${opts([['','no opposition'],...Object.entries(E.OPP).map(([k,o])=>[k,o.name.toLowerCase()])],ui.opp)}</select></label></div>${ui.opp?`<p>${esc(E.OPP[ui.opp].name)}: ${esc(E.OPP[ui.opp].sub)}.</p>`:''}
  ${turnsHead}<div id="built">${built.map(d=>`<div data-d="${esc(d.id)}"></div>`).join('')||'<p>No built decks yet. Start one from <a href="#suggest">New deck</a>.</p>'}</div>
  ${built.length>1?'<details id="cope"><summary>Which deck copes best with what?</summary><div id="copes"></div></details>':''}
  ${plan.length?`<h2 style="margin-top:32px">Planned</h2><p class="soft">Saved lists. Their cards stay free until you mark the deck built.</p><div>${plan.map(d=>`<div data-d="${esc(d.id)}"></div>`).join('')}</div>`:''}</section>
  <div class="wide"><section class="band"><div class="head"><div><h2>Build next from your spare cards</h2><p class="soft" id="prog"></p></div><a href="#suggest">See all of them</a></div>${turnsHead}<div id="next"></div></section></div>
  <section class="band"><details><summary>How the numbers work</summary><p>The simulator shuffles, mulligans, plays lands, casts spells on curve, sends its attackers at one opponent at a time and tracks 40 life and 21 commander damage for each. It reads each card’s rules text for mana, draw, tokens, drains, tutors, auras and land triggers, and looks for combos listed on Commander Spellbook.</p><p>“No opposition” means no blockers, removal or wipes, so real games run slower. A typical table blocks about half of the attackers without evasion and adds random removal and board wipes from turn 4. The other tables change one thing at a time. Cards with unusual text are simplified, so use the numbers to compare decks and swaps rather than as a prediction of your win rate.</p><p>Brackets follow the published rules on Game Changers, mass land denial, extra turns and two-card infinites, then move up if the deck goldfishes very fast. The app can’t judge intent, so it never gives bracket 1 or 5.</p><p class="soft">Card data from Scryfall, deck statistics from EDHREC and combos from Commander Spellbook, downloaded ${esc(meta.date)}. Prices are Cardmarket trend in euros where available. Unofficial fan content, not endorsed by Wizards of the Coast.</p></details></section>`;
  drawNext();fillRows([...built,...plan]);$('#cope')?.addEventListener('toggle',e=>{ui.cope=e.target.open;if(ui.cope)drawCope(built)});if(ui.cope&&$('#cope'))$('#cope').open=true;
}
async function drawCope(list){const el=$('#copes'),K=['',...Object.keys(E.OPP)];if(!el)return;
  el.innerHTML=`<p class="soft">Percentage of games won by turn 10 against each kind of table. The best deck for each is in bold.</p><div class="scroll"><table class="cope"><thead><tr><th>Opposition</th>${list.map(d=>`<th>${esc(d.name.split(',')[0])}</th>`).join('')}</tr></thead><tbody>${K.map(k=>`<tr data-k="${k}"><td>${k?esc(E.OPP[k].name):'No opposition'}</td>${list.map(()=>'<td>…</td>').join('')}</tr>`).join('')}</tbody></table></div>`;
  try{for(const k of K){const w=(await Promise.all(list.map(d=>sim(d,k)))).map(s=>s.win[10]),tr=el.querySelector(`[data-k="${k}"]`);if(!tr||!el.isConnected)return;[...tr.cells].slice(1).forEach((c,i)=>{c.textContent=w[i]+'%';if(w[i]===Math.max(...w))c.className='top'})}}catch(e){el.append('The comparison failed: '+e.message)}}
async function fillRows(list){const hard=ui.opp;await Promise.all(list.map(async d=>{const put=(s,b)=>{const el=M.querySelector(`[data-d="${CSS.escape(d.id)}"]`);if(!el||hard!==ui.opp)return;const c=E.get(d.cmd);el.innerHTML=rowHTML('#deck-'+d.id,d.name,c?.ci,s?`${med(s)}${record(d.id)?`, ${record(d.id)}`:E.stats(d).n!==100?`, ${E.stats(d).n} cards`:''}`:'simulating…',s?heat(s.win):blankStrip,b)};
  put();try{const p=await sim(d,false),s=hard?await sim(d,hard):p;put(s,E.bracket(d,p).b)}catch(e){note(e.message)}}))}
function drawNext(){const el=$('#next');if(!el)return;const x=[...IDEA.values()].slice(0,5);el.innerHTML=x.map(ideaRow).join('')||'<p>Building the first lists…</p>';$('#prog').textContent=progress()}
const progress=()=>IDEA.size<total?`Goldfished ${IDEA.size} of ${total} possible decks…`:`${total} decks built from cards no other deck is using, each goldfished 200 times.`;

function vPaste(){frame('paste',`<section class="band"><h2>Add a deck you already own</h2><p>Paste a list with the commander first, one card per line, like “1 Sol Ring”. ManaBox, Moxfield and Archidekt text exports all work.</p><textarea id="paste" aria-label="Decklist">${esc(ui.paste)}</textarea>
  <div class="row" style="margin:10px 0"><label><input type="radio" name="src" id="srcb" checked> Cards come from my binder</label><label><input type="radio" name="src" id="srcs"> Cards are extra to my binder</label></div><button class="go" data-act="paste">Add as built</button></section>`)}

/* ---------- suggested ---------- */
function vSuggest(){
  frame('suggest',`<section class="band"><h2>Decks you could build now</h2><p class="soft" id="prog"></p>
  <div class="row" style="margin:16px 0 20px"><label>Aim for <select id="fb" data-ui="bracket"><option value="2">Bracket 2</option><option value="3">Bracket 3</option><option value="4">Bracket 4</option></select></label>
  <label>Sort by <select id="fs" data-ui="sort"><option value="fit">Best match to my cards</option><option value="fast">Fastest win</option><option value="pop">Most popular</option></select></label>
  <label>Colours <select id="fc" data-ui="ci"><option value="">Any</option>${['W','U','B','R','G'].map(c=>`<option value="${c}">Includes ${{W:'white',U:'blue',B:'black',R:'red',G:'green'}[c]}</option>`).join('')}<option value="1">One colour</option><option value="2">Two colours</option><option value="3">Three or more</option></select></label>
  <input id="fq" type="search" placeholder="Find a commander" aria-label="Find a commander" value="${esc(ui.q)}"></div>${turnsHead}<div id="ideas"></div></section>`);
  $('#fb').value=ui.bracket;$('#fs').value=ui.sort;$('#fc').value=ui.ci;drawIdeas();
}
function drawIdeas(){const el=$('#ideas');if(!el)return;$('#prog').textContent=progress();
  let L=[...IDEA.values()].filter(x=>(!ui.q||x.n.toLowerCase().includes(ui.q.toLowerCase()))&&(!ui.ci||(ui.ci==='3'?x.ci.length>2:+ui.ci?x.ci.length===+ui.ci:x.ci.includes(ui.ci))));
  if(ui.sort==='fast')L.sort((a,b)=>(a.sim.med||99)-(b.sim.med||99)||b.sim.win[10]-a.sim.win[10]);if(ui.sort==='pop')L.sort((a,b)=>b.decks-a.decks);
  el.innerHTML=L.slice(0,ui.shown).map(ideaRow).join('')+(L.length>ui.shown?`<p><button data-act="more">Show ${Math.min(25,L.length-ui.shown)} more of ${L.length}</button></p>`:L.length?'':`<p>${IDEA.size<total?'Nothing yet. Lists are still being built.':'No commander matches those filters.'}</p>`)}

/* ---------- one deck ---------- */
let CUR=null,SW=[];
const TABS=[['Overview',[['overview','']]],['Combos',[['combos','']]],['Improve',[['improve','Suggested swaps'],['optimise','Optimiser'],['mana','Lands and ramp'],['report','What each card adds']]],['Test',[['stress','Tougher tables'],['hands','Opening hands'],['play','Play it out']]],['Games and history',[['games','Game log'],['history','Past versions']]],['Ask Claude',[['ask','']]]];
const availOf=d=>n=>(FREE.get(n)||0)+(d.status==='built'?(n===d.cmd?1:d.cards[n]||0):0);
function vDeck(d){
  CUR=d;const idea=d.status==='idea',c=E.get(d.cmd),bad=E.check(d),me=d.status==='built',avail=availOf(d);if(idea&&['games','history'].includes(ui.tab))ui.tab='overview';
  const lack=[[d.cmd,1],...Object.entries(d.cards)].filter(([n,q])=>!E.isBasic(n)&&avail(n)<q),b=E.toBuy(d,FREE);
  M.innerHTML=`<section class="band"><p><a href="#${d.back||(idea?'suggest':'decks')}">${idea?'Back to New deck':'Back to My decks'}</a></p><div class="head"><div><h1>${esc(d.name)}</h1><p>${pips(c?.ci)} ${{built:'Built',planned:'Planned',idea:esc(d.label||'Suggested from your spare cards')}[d.status]}, commander ${link(d.cmd)}</p></div>
  <div class="row">${me?'<button data-act="dismantle">Dismantle</button>':'<button class="go" data-act="build">Mark as built</button>'}${idea?'<button data-act="plan">Save as planned</button>':''}${d.status==='planned'?'<button data-act="drop">Delete plan</button>':''}<button data-act="copy">Copy list</button></div></div>
  ${bad.length?`<p><span class="tag need">Check</span> ${esc(bad.slice(0,6).join('; '))}</p>`:''}
  ${lack.length&&!me?`<p><span class="tag need">${pl(lack.length,'card')} not free</span> ${lack.slice(0,8).map(([n])=>esc(n)+(USE.get(n)?` (in ${esc(USE.get(n).join(', '))})`:'')).join('; ')}${lack.length>8?'…':''}. About ${eur(b.cost)||'€0'} to buy.</p>`:''}
  <div class="tabs" role="group" aria-label="Deck tools">${TABS.filter(t=>!idea||t[1][0][0]!=='games').map(([l,x])=>`<button data-act="tab" data-v="${x[0][0]}" data-g="${x.map(y=>y[0]).join(' ')}" aria-pressed="${x.some(y=>y[0]===ui.tab)}">${l}</button>`).join('')}</div>${(x=>x.length>1?`<div class="subs" role="group" aria-label="${TABS.find(t=>t[1]===x)[0]}">${x.map(([k,l])=>`<button data-act="${k==='play'?'playtest':'tab'}" data-v="${k}" aria-pressed="${ui.tab===k}">${l}</button>`).join('')}</div>`:'')(TABS.find(t=>t[1].some(y=>y[0]===ui.tab))?.[1]||[])}</section><div id="tab"></div>`;
  ({overview:tOverview,combos:tCombos,improve:tImprove,optimise:tOptimise,mana:tMana,report:tReport,stress:tStress,hands:tHands,history:tHistory,games:tGames,ask:tAsk}[ui.tab]||tOverview)(d);
}
async function tOverview(d){const idea=d.status==='idea',st=E.stats(d),avail=availOf(d);
  const G={Creature:[],Planeswalker:[],Artifact:[],Enchantment:[],Instant:[],Sorcery:[],Land:[],Other:[]};
  for(const[n,q]of Object.entries(d.cards)){const k=E.get(n);(G[k?Object.keys(G).find(t=>t==='Land'?/Land/.test(k.t):k.t.includes(t)&&!/Land/.test(k.t))||'Other':'Other']).push([n,q,k])}
  $('#tab').innerHTML=`<section class="band"><div id="tst" class="row tst"></div><div class="nums" id="nums"><div><b>…</b><span>playing 2,000 games with this exact list</span></div></div>
  <div class="cols"><div><h2>Win chance by turn</h2><svg id="chart" role="img" aria-label="Win chance by turn"></svg><div id="how" class="sm soft"></div></div><div id="brk"></div></div></section>
  <div class="wide"><section class="band"><div class="cols"><div><h2>Mana curve</h2><div class="bars" style="margin-top:12px">${st.curve.map((n,i)=>`<span>${i===7?'7+':i}</span><i style="width:${n/Math.max(...st.curve,1)*100}%"></i><span>${n}</span>`).join('')}</div></div>
  <div><h2>What the cards do</h2><div class="bars" style="margin-top:12px">${[['land','Lands',37],['ramp','Ramp',10],['draw','Card draw',10],['removal','Removal',8],['wipe','Board wipes',2],['counter','Counterspells'],['protect','Protection'],['tutor','Tutors'],['recur','Recursion'],['threat','Threats']].map(([k,l,w])=>`<span>${l}</span><i style="width:${Math.min(100,(st.roles[k]||0)/38*100)}%"></i><span>${st.roles[k]||0}${w?` <span class="soft">of ${w}</span>`:''}</span>`).join('')}</div></div></div></section></div>
  <section class="band" style="padding-top:clamp(24px,3.5vw,44px)"><div class="head"><h2>${st.n} cards <span class="soft sm">about ${eur(st.price)||'€0'}</span></h2>${idea?'<span class="soft">Save or build the deck to edit it.</span>':'<form id="addf" class="row"><input id="addc" list="names" placeholder="Add a card" aria-label="Add a card" autocomplete="off"><datalist id="names"></datalist><button>Add</button></form>'}</div><div class="cards">${Object.entries(G).filter(x=>x[1].length).map(([t,l])=>`<section><h3>${t} <span class="soft sm">${l.reduce((a,x)=>a+x[1],0)}</span></h3>${l.sort((a,b)=>(a[2]?.v||0)-(b[2]?.v||0)||a[0].localeCompare(b[0])).map(([n,q,k])=>`<div class="card">${q>1?q+' ':''}${link(n)}${k?.g?'<span class="tag">Game Changer</span>':''}${!E.isBasic(n)&&avail(n)<q?`<span class="tag need">${USE.has(n)?'in use':'buy '+eur(k?.e)}</span>`:''}${idea?'':`<button class="x" data-act="rm" data-n="${esc(n)}" aria-label="Remove ${esc(n)}">×</button>`}</div>`).join('')}</section>`).join('')}</div></section>
  ${idea&&!d.back?'<div class="wide"><section class="band"><h2>Cards that would help most if you bought them</h2><div id="miss"></div></section></div>':''}`;
  if($('#miss'))$('#miss').innerHTML=E.missing(d,FREE).filter(x=>x.e).slice(0,10).map(x=>`<div class="own"><div>${link(x.n)}</div><div class="sm soft">${esc(x.why)}</div><div class="r">${eur(x.e)}</div><span></span></div>`).join('')||'<p>EDHREC has no missing staples with a price.</p>';
  try{const[a,b]=await Promise.all([sim(d,false),sim(d,true)]);if(CUR!==d||!$('#chart'))return;const br=E.bracket(d,a),by=s=>s.win[10]+'%';
    $('#nums').innerHTML=[[a.med?'Turn '+a.med:'15+','typical win, no opposition'],[b.med?'Turn '+b.med:'15+','typical win under pressure'],[by(a),'won by turn 10'],[a.cmdT?'Turn '+a.cmdT:'–','commander cast on average'],[a.mana[5],'mana on turn 5'],[a.mull+'%','hands mulliganed'],...(b.back>=.5?[[b.back,'cards back from the graveyard per game, under pressure']]:[])].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('');
    drawTest(d,a);
    $('#how').innerHTML=`How it wins: ${Object.entries(a.how).sort((x,y)=>y[1]-x[1]).map(([k,v])=>`${esc(k.toLowerCase())} ${v<1?'under 1':v}%`).join(', ')||'it did not win a game'}.`;
    $('#brk').innerHTML=`<h2>Bracket ${br.b}, ${br.name}</h2><ul class="reasons">${br.why.map(x=>`<li>${esc(x[1])}</li>`).join('')}</ul>${br.wins.length||br.combos.length?`<h3 style="margin-top:20px">Combos in this list</h3><ul class="reasons">${[...br.wins,...br.combos.filter(x=>!x.win)].slice(0,4).map(x=>`<li>${x.c.map(esc).join(' + ')}<span class="soft">, ${x.win?'wins the game':esc(x.r.slice(0,2).join(', '))}</span></li>`).join('')}</ul>`:''}<p><button data-act="tab" data-v="combos">See combos and cards that add more</button></p>`;
    chart([[a.win,'var(--hi)','no opposition',0],[b.win,'var(--act)','under pressure','7 5']]);
  }catch(e){if(CUR===d&&$('#nums'))$('#nums').innerHTML=`<p>The simulation failed: ${esc(e.message)}</p>`}
}
function tCombos(d){const o=ui.dc||={have:'',n:12,all:false},{inn,add}=E.near(d),P=E.payoffs(d,inn),b0=E.bracket(d).b,avail=availOf(d),
  w=inn.filter(x=>x.win).length,res=x=>x.r.slice(0,3).map(esc).join(', ')+(x.q?`. Also needs: ${esc(x.q.join(', ').toLowerCase())}`:''),show=o.all?inn:inn.slice(0,8);
  // one list of cards to add, split by where the card would come from. k: '' for missing pieces, 'p' for payoffs
  const part=(k,list,h,sub,says,none)=>{const N={spare:0,used:0,buy:0};for(const g of list)N[g.st=avail(g.n)>0?'spare':OWNED.get(g.n)>0?'used':'buy']++;const have=o[k+'have']||(N.spare?'spare':N.used?'used':'buy'),n=o[k+'n']||12,L=list.filter(g=>g.st===have);
    return`<section class="band" id="add${k}"><div class="head"><div><h2>${h}</h2><p class="soft">${sub}</p></div><div class="seg" role="group" aria-label="Where the card comes from">${[['spare','Spare'],['used','In my other decks'],['buy','To buy']].map(([v,l])=>`<button data-act="dchave" data-v="${k}:${v}" aria-pressed="${v===have}">${l} (${N[v]})</button>`).join('')}</div></div>
  ${L.slice(0,n).map(g=>{const c=E.get(g.n),b=E.bracket({...d,cards:{...d.cards,[g.n]:1}}).b;return`<div class="cbo"><div><b>${link(g.n)}</b> ${c.g?'<span class="tag">Game Changer</span>':''}${g.wins&&!k?`<span class="tag">${g.wins===g.L.length?'Wins':`${g.wins} of ${g.L.length} win`}</span>`:''}<div class="sm">${says(g)}${have==='used'?`. In ${esc((USE.get(g.n)||[]).join(', '))}`:have==='buy'?`. ${eur(c.e)||'No price'}`:''}${b>b0?`. <b>Moves the deck to bracket ${b}</b>`:''}</div>
   <details><summary>See ${g.L.length>1?'the combos':'the combo'}</summary>${g.L.slice(0,8).map(({x})=>`<div class="sm" style="padding:6px 0"><b>${x.c.map(esc).join(' + ')}</b><div class="soft">${res(x)}</div>${stepsBox(x)}</div>`).join('')}${g.L.length>8?`<p class="sm soft">And ${g.L.length-8} more.</p>`:''}</details></div><button data-act="dcadd" data-n="${esc(g.n)}">Add</button></div>`}).join('')||`<p>${{spare:'None of your spare cards',used:'No card in your other decks',buy:'No card to buy'}[have]} ${none}</p>`}${L.length>n?`<p><button data-act="dcmore" data-v="${k}">Show more of ${L.length}</button></p>`:''}</section>`};
  const more1=part('',add,'Add one card for more combos','The rest of each combo is already in the deck.',g=>`Completes ${pl(g.L.length,'combo')}`,'completes a combo here.'),
   pay=P.loops?part('p',P.add,'Turn a loop into a win',P.open?`${P.open===P.loops?(P.loops>1?`${P.loops===2?'Neither':`None`} of the ${P.loops} loops here has a way to win yet.`:'The loop in this deck has no way to win yet.'):`${P.open} of the ${P.loops} loops here ${P.open>1?'have':'has'} no way to win yet.`} Each of these cards gives you one.`:`${P.loops>1?`${P.loops===2?'Both':`All ${P.loops}`} loops here already have`:'The loop here already has'} a way to win. These are backups.`,g=>`Wins with ${pl(g.L.length,'loop')}${g.fresh?`, ${g.fresh===g.L.length?'':g.fresh+' of them '}with no way to win now`:''}`,'turns a loop here into a win.'):'';
  const S=(P.open?[pay,more1]:[more1,pay]).filter(Boolean);
  $('#tab').innerHTML=`<section class="band"><h2>In this deck <span class="soft sm">${inn.length}</span></h2><p class="soft">${inn.length?`${w?`${pl(w,'combo')} can win the game.`:'None of these win the game yet.'}`:'No known combos yet. The cards below would each complete one.'}</p>
  ${show.map(({x,win})=>`<div class="cbo"><div><b>${x.c.map(esc).join(' + ')}</b> ${win?'<span class="tag">Wins</span>':''}<div class="sm soft">${res(x)}</div>${stepsBox(x)}</div></div>`).join('')}${inn.length>show.length?`<p><button data-act="dcall">Show all ${inn.length}</button></p>`:''}</section><div class="wide">${S[0]}</div>${S[1]||''}`}
// The optimiser result survives redraws of the same list.
let OPT={};const optState=()=>OPT.k===dk(CUR)?OPT:{};
function tImprove(d){if(!E.edh(d.cmd)&&!moreP)more().then(()=>CUR===d&&ui.tab==='improve'&&tImprove(d)).catch(()=>{});
  $('#tab').innerHTML=`<section class="band"><div class="head"><div><h2>Upgrades</h2><p class="soft">From EDHREC play rates. Swaps keep the deck’s ramp, draw and removal counts, its own theme and its combos.</p></div><div class="row"><div class="seg" role="group" aria-label="Where upgrades come from"><button data-act="buy" data-v="" aria-pressed="${!ui.buy}">Cards I own</button><button data-act="buy" data-v="1" aria-pressed="${ui.buy}">Cards to buy</button></div>${ui.buy?`<label>Up to <select id="fm" data-ui="max">${[1,2,5,10,25,1000].map(v=>`<option value="${v}">${v===1000?'any price':'€'+v+' each'}</option>`).join('')}</select></label>`:''}</div></div><div id="ups"></div><div id="cmp"></div></section>`;if(ui.buy)$('#fm').value=ui.max;drawUps()}
function tOptimise(d){if(!E.edh(d.cmd)&&!moreP)more().catch(()=>{});
  $('#tab').innerHTML=`<section class="band"><h2>Optimiser</h2><p class="soft">Plays thousands of games with random mixes of this deck’s weakest cards and possible replacements, keeps the trades that helped, then checks them with fresh games. It won’t touch combo pieces, cards most ${esc(d.cmd.split(',')[0])} decks run, or your removal and draw minimums.</p>
  <div class="row" style="margin:14px 0"><label>Goal <select id="og" data-ui="og"><option value="speed">Win sooner</option><option value="steady">Be more consistent</option><option value="cheap">Replace expensive cards</option></select></label><label>Use <select id="os" data-ui="osrc"><option value="own">cards I own</option><option value="2">and buys up to €2</option><option value="5">and buys up to €5</option><option value="15">and buys up to €15</option></select></label><label>Stay in <select id="oc" data-ui="ocap"><option value="2">bracket 2</option><option value="3">bracket 3</option><option value="4">bracket 4</option></select></label><button class="go" id="oprun" data-act="optimise">Optimise</button></div><div id="opt"></div></section>`;
  $('#og').value=ui.og;$('#os').value=ui.osrc;$('#oc').value=String(Math.max(2,+ui.ocap||Math.max(bracketCap(),E.bracket(d).b)));drawOpt()}
function drawOpt(){const el=$('#opt'),o=optState();if(!el)return;$('#oprun').hidden=!!o.run;
  if(o.run){el.innerHTML=`<div class="row"><progress max="100" value="${o.pc||1}"></progress><button data-act="stop">Stop</button></div><p class="soft">${o.games?`${o.games.toLocaleString('en-GB')} games played. `:''}This takes up to half a minute.</p>`;return}
  const x=o.res;if(!x){el.innerHTML=o.err?`<p>The optimiser stopped: ${esc(o.err)}</p>`:OPT.res&&OPT.id===CUR.id&&!o.k?'<p>The deck has changed since the last run. Optimise again for the new list.</p>':'';return}
  if(!x.sw.length){el.innerHTML=`<p>${esc(x.note)} ${x.games?`It played ${x.games.toLocaleString('en-GB')} games.`:''}</p>`;return}
  const df=x.z-x.a,w=o.goal==='cheap'?[`Swaps out ${eur(x.save)} of cards`,Math.abs(df)<1.5?'with no clear change in speed':df>0?'and gets a little faster':'and gets a little slower']:[Math.abs(df)<1?'No clear gain':df>0?'Better':'Worse','in games the search had not seen'];
  const wt=i=>i?x.s1:x.s0;
  el.innerHTML=`<h3 style="margin:18px 0 10px">${w.join(' ')}</h3>${turnsHead}${[0,1].map(i=>`<div class="deck"><b>${i?`With ${pl(x.sw.length,'swap')}`:'Now'}</b><div class="strip">${heat(wt(i).win)}</div><span class="sm">${wt(i).short}% short of mana</span></div>`).join('')}
  <div style="margin-top:14px">${x.sw.map((s,i)=>`<div class="swap"><input type="checkbox" id="op${i}" checked aria-label="Swap in ${esc(s.add)}"><div><b>Add</b> ${link(s.add)} ${s.g?'<span class="tag">Game Changer</span>':''} ${s.e?`<span class="tag">buy ${eur(s.e)}</span>`:''}</div><div><b>Cut</b> ${link(s.cut)}${o.goal==='cheap'?` <span class="tag">saves ${eur(s.save)}</span>`:''}</div>${CUR.status==='idea'?'<span></span>':`<button data-act="keep" data-n="${esc(s.cut)}">Never cut</button>`}</div>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="go" data-act="optapply">${CUR.status==='idea'?'Save as planned with ticked swaps':x.sw.some(s=>s.e)?'Bought them, apply ticked swaps':'Apply ticked swaps'}</button><span class="soft sm">From ${x.games.toLocaleString('en-GB')} games. The simulator can’t value removal, politics or unusual rules text, so read each cut before you make it.</span></div>`}
let TUNE={};
function tMana(d){const t=TUNE.k===dk(d)?TUNE:{},old=!t.k&&TUNE.res&&TUNE.id===d.id;
  $('#tab').innerHTML=`<section class="band"><h2>Lands, ramp and colours</h2><p class="soft">Goldfishes different versions of the deck’s mana, 2,500 games each. Extra lands replace your weakest spells. Cut lands are replaced by your best spare cards.</p>${t.res?'':t.run?`<progress max="100" value="${t.pc||1}" style="margin:16px 0"></progress>`:`${old?'<p>The deck has changed since your last mana test, so those results no longer apply.</p>':''}<p><button class="go" data-act="tune">Test the mana</button></p>`}${t.err?`<p>That test failed: ${esc(t.err)}</p>`:''}<div id="tune"></div></section>`;
  if(!t.res)return;const{rows,best}=t.res,b=rows[0];
  $('#tune').innerHTML=`<h3 style="margin:14px 0">${best?`Best tested: ${esc(rows[best].label)}`:'Your current mana is as good as anything tested'}</h3><table class="mana"><thead><tr><th>Version</th><th>Short of mana</th><th>Wrong colours</th><th>Flooded</th><th>Won by T10</th><th></th></tr></thead><tbody>${rows.map((r,i)=>`<tr class="${i===best?'best':''}"><td>${esc(r.label)}</td><td>${r.short}%</td><td>${r.off}%</td><td>${r.flood}%</td><td>${r.win}%</td><td>${i?`<button data-act="mana" data-v="${i}">${d.status==='idea'?'View':'Use'}</button>`:''}</td></tr>`).join('')}</tbody></table><p class="soft sm">Short of mana: under 4 by the end of turn 4. Wrong colours: a card stuck in hand on turns 3 to 6 for lack of a colour. Flooded: three or more lands still in hand on turn 8. Differences under about 2 points are noise.</p>`}
function tGames(d){const g=gamesOf(d.id),w=g.filter(x=>x.win),exp=g.length?g.reduce((a,x)=>a+1/(x.players||4),0)/g.length*100:25,wt=w.filter(x=>x.turn);
  const t=new Date(),iso=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
  $('#tab').innerHTML=`<section class="band"><div class="nums">${g.length?[[`${w.length} of ${g.length}`,'real games won'],[Math.round(w.length/g.length*100)+'%',`win rate; ${Math.round(exp)}% would be an even share`],[wt.length?'Turn '+(wt.reduce((a,x)=>a+x.turn,0)/wt.length).toFixed(1):'–','average winning turn'],['<span id="gf">…</span>','typical goldfish win, under pressure']].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join(''):''}</div>${g.length&&g.length<10?'<p class="soft">Ten or more games make the win rate meaningful.</p>':''}
  <h2>Log a game</h2><form id="gamef" class="row" style="margin:14px 0 28px"><label>Result <select id="gw"><option value="1">Won</option><option value="">Lost</option></select></label><label>Ended on turn <input id="gt" type="number" min="1" max="60" inputmode="numeric" style="width:84px"></label><label>Players <select id="gp"><option>4</option><option>3</option><option>2</option><option>5</option><option>6</option></select></label><label>Date <input id="gd" type="date" value="${iso}"></label><input id="gn" placeholder="Opponents, what won it" aria-label="Notes" maxlength="300" style="flex:1 1 240px"><button class="go">Log game</button></form>
  ${g.length?g.map(x=>`<div class="own"><div><b>${x.win?'Won':'Lost'}</b>${x.turn?` on turn ${esc(x.turn)}`:''}, ${esc(x.players||4)} players</div><div class="sm soft">${esc(x.note)}</div><div class="r sm">${esc((x.date||'').split('-').reverse().slice(0,2).join('/'))}</div><div class="r"><button class="x" data-act="delgame" data-v="${esc(x.k)}">Delete</button></div></div>`).join(''):'<p class="soft">No games logged yet. Log one after you play to compare this deck with its goldfish numbers.</p>'}</section>`;
  if(g.length)sim(d,true).then(s=>{const e=$('#gf');if(e)e.textContent=s.med?'Turn '+s.med:'15+'}).catch(()=>{})}

/* ---------- card report ---------- */
let REP={};
function tReport(d){const t=REP.k===dk(d)?REP:{},old=!t.k&&REP.res&&REP.id===d.id;
  $('#tab').innerHTML=`<section class="band"><h2>What each card is doing</h2><p class="soft">Replays the same shuffled games with each card swapped for one that does nothing. The gap in wins is what that card adds. Half the games have no opposition and half face a typical table.</p>${t.res?'':t.run?`<div class="row" style="margin:16px 0"><progress max="100" value="${t.pc||1}"></progress><button data-act="repstop">Stop</button></div><p class="soft">This takes up to half a minute.</p>`:`${old?'<p>The deck has changed since your last report, so those results no longer apply.</p>':''}<p><button class="go" data-act="report">Test every card</button></p>`}${t.err?`<p>That test failed: ${esc(t.err)}</p>`:''}<div id="rep"></div></section>`;drawReport()}
function drawReport(){const el=$('#rep'),x=REP.res;if(!el||!x||REP.k!==dk(CUR))return;
  const L=x.rows.filter(r=>!r.held),H=x.rows.filter(r=>r.held),mx=Math.max(...L.filter(r=>!r.cmdr).map(r=>r.d),1);
  L.sort(ui.rs==='stuck'?(a,b)=>(b.stuck||0)-(a.stuck||0):ui.rs==='low'?(a,b)=>a.d-b.d:(a,b)=>b.d-a.d);
  const sure=r=>Math.abs(r.d)>2*r.se,dead=L.filter(r=>!r.cmdr&&!(r.d>0&&sure(r)));
  el.innerHTML=`<p><b>${Math.round(x.base)}%</b> of ${x.n.toLocaleString('en-GB')} games were won by turn ${x.turn}. ${dead.length?`${pl(dead.length,'card')} made no clear difference.`:'Every card measured made a clear difference.'}</p>
  <div class="row" style="margin:12px 0"><label>Show first <select id="rs" data-ui="rs">${opts([['top','cards that add most'],['low','cards that add least'],['stuck','cards stuck in hand most']],ui.rs)}</select></label><button data-act="report">Test again with new games</button></div>
  <table class="rep"><thead><tr><th>Card</th><th>Wins it adds by turn ${x.turn}</th><th>Stuck in hand</th><th>Seen</th></tr></thead><tbody>${L.map(r=>`<tr><td>${link(r.n)}${r.cmdr?' <span class="tag">Commander</span>':''}</td><td>${sure(r)?`<span class="ad"><i style="width:${Math.max(0,Math.min(100,r.d/mx*100))}%"></i></span>${r.d>0?'+':'−'}${Math.abs(r.d).toFixed(1)}`:'<span class="soft">no clear effect</span>'}</td><td>${r.stuck==null?'':Math.round(r.stuck)+'%'}</td><td>${Math.round(r.seen)}%</td></tr>`).join('')}</tbody></table>
  <p class="soft sm">Wins it adds: percentage points, averaged over all games, so a card you rarely draw scores low even if it’s strong. Stuck: of the games where you saw it, how often it spent three or more turns in your hand.</p>
  ${H.length?`<h3 style="margin-top:22px">Not measured</h3><p>${H.map(r=>link(r.n)).join(', ')}. The simulator holds these back for opponents, so it can’t say what they’re worth. Don’t cut them because of this report.</p>`:''}`}

/* ---------- stress test ---------- */
// Whether a change in win rate is more than the luck of the shuffles: twice the standard error of the gap.
const clear=(a,b,t=10)=>{const v=s=>{const p=Math.min(.98,Math.max(.02,s.win[t]/100));return p*(1-p)/s.n};return Math.abs(a.win[t]-b.win[t])>200*Math.sqrt(v(a)+v(b))};
const again=s=>`<button data-act="retest"${RT?' disabled':''}>${RT?'Testing…':'Test again'}</button><span class="soft sm">${s.n.toLocaleString('en-GB')} games ${ui.tab==='stress'?'per table':'with and without opposition'}. Testing again adds 2,000 new ones.</span>`;
let RT=false;
async function drawTest(d,a){const el=$('#tst');if(!el)return;el.innerHTML=again(a)+'<div id="since" class="sm"></div>';
  const p=histOf(d.id).map(h=>({cmd:d.cmd,cards:J(h.cards,{})})).find(x=>dk(x)!==dk(d));if(!p||d.status==='idea')return;
  try{const b=await sim(p,false),o=$('#since');if(CUR!==d||!o)return;const g=Math.round(a.win[10]-b.win[10]);o.innerHTML=`<b>Compared with your previous version:</b> wins by turn 10 went from ${Math.round(b.win[10])}% to ${Math.round(a.win[10])}%. ${clear(a,b)?`That is a clear ${g>0?'improvement':'drop'}.`:'That is too close to tell apart from luck.'}`}catch{}}
async function tStress(d){const K=['',...Object.keys(E.OPP)];
  $('#tab').innerHTML=`<section class="band"><h2>How it copes with a tougher table</h2><p class="soft" id="sv">Playing games against each kind of opposition…</p><div id="tst" class="row tst"></div>${turnsHead}${K.map(k=>`<div class="deck" data-k="${k}"><div><h3>${k?esc(E.OPP[k].name):'No opposition'}</h3><div class="sm soft">${k?esc(E.OPP[k].sub):'nobody interferes'}</div></div><div class="strip">${blankStrip}</div><div class="br"></div></div>`).join('')}<p class="soft sm">Chance of having won by each turn. Every table after “Typical” is the typical one with one thing made harder. Differences under about 4 points are noise.</p></section>`;
  const R={};try{await Promise.all(K.map(async k=>{const s=R[k]=await sim(d,k),el=document.querySelector(`#tab [data-k="${k}"]`);if(CUR!==d||!el)return;el.querySelector('.strip').innerHTML=heat(s.win);el.querySelector('.br').innerHTML=`${Math.round(s.win[10])}%<small>by turn 10</small>`}))}catch(e){if($('#sv'))$('#sv').textContent='The test failed: '+e.message;return}
  if(CUR!==d||!$('#sv'))return;$('#tst').innerHTML=again(R.typical);const b=R.typical.win[10],L=K.filter(k=>k&&k!=='typical').map(k=>[k,Math.round(R[k].win[10]-b)]).sort((x,y)=>x[1]-y[1]),w=L[0],g=L.at(-1);
  $('#sv').textContent=`${Math.round(b)}% won by turn 10 at a typical table. ${w[1]<-4?`${E.OPP[w[0]].name} hurts it most, down ${-w[1]} points. `:'None of these tables slow it much. '}${Math.abs(g[1])<=4?`${E.OPP[g[0]].name} barely matters.`:''}`}

/* ---------- opening hands ---------- */
let H=null;
function deal(d,mull=0){const lib=shuf(Object.entries(d.cards).filter(([n])=>E.get(n)).flatMap(([n,q])=>Array(q).fill(n)));H={k:dk(d),hand:lib.slice(0,7).sort((a,b)=>E.isLand(E.get(b))-E.isLand(E.get(a))||E.get(a).v-E.get(b).v),mull,bot:[]}}
function tHands(d){if(H?.k!==dk(d))deal(d);const nb=Math.max(0,H.mull-1),r=H.res,[ok,all]=ui.tr;if(!TX)texts().then(t=>{TX=t}).catch(()=>{});
  const ln=H.hand.filter(n=>E.isLand(E.get(n))).length;
  $('#tab').innerHTML=`<section class="band"><div class="head"><div><h2>Keep or mulligan?</h2><p class="soft">${H.mull?`Mulligan ${H.mull}. ${nb?`Choose ${pl(nb,'card')} to put on the bottom if you keep.`:'The first one is free, so you keep all seven.'}`:'Decide as you would at the table. The app then plays the hand out 900 times and compares it with a mulligan.'}</p></div>${all?`<p><b>${ok} of ${all}</b> calls right</p>`:''}</div>
  <div class="zone">${H.hand.map((n,i)=>{const k=E.get(n);return`<button class="pc ${H.bot.includes(i)?'sel':''}" data-act="bot" data-v="${i}" ${nb&&!r&&!H.run?'':'tabindex="-1"'} ${nb?`aria-pressed="${H.bot.includes(i)}"`:''}><b>${esc(n)}</b><span>${esc((k.c||'').replace(/[{}]/g,''))} ${esc(k.t.replace(/ - .*/,'').replace('Legendary ',''))}</span>${H.bot.includes(i)?'<em>to the bottom</em>':''}</button>`}).join('')}</div><p class="soft">${pl(ln,'land')}. Commander: ${esc(d.cmd)}, mana value ${E.get(d.cmd)?.v}.</p>
  ${r?verdict(d):H.run?'<p role="status">Playing it out…</p>':`<div class="row"><button class="go" data-act="keephand" ${H.bot.length===nb?'':'disabled'}>Keep</button>${H.mull<3?'<button data-act="mullhand">Mulligan</button>':''}</div>`}${H.err?`<p>${esc(H.err)}</p>`:''}</section>`}
// A free mulligan is so cheap that every below-average hand looks worth returning, so only clear gaps count as mistakes,
// and a hand with sound mana is never called wrong to keep.
function rate(r,h,mull){const df=r.mull?r.mull.avg-r.keep.avg:9,l=h.filter(n=>E.isLand(E.get(n))).length,sound=l>1&&l<6&&r.keep.short<=(r.mull?.short??0)+12;return df>=.5?'keep':df<=(mull?-.5:-.8)?(sound?'slow':'mull'):''}
function verdict(d){const{keep:a,mull:b}=H.res,df=b?b.avg-a.avg:9,g=rate(H.res,H.hand,H.mull),best=g==='slow'?'':g,right=!best||best===H.call;
  const line=(l,x)=>`<div class="deck"><b>${l}</b><div class="strip">${heat(x.win)}</div><span class="sm">average win turn ${x.avg>15.5?'15+':x.avg.toFixed(1)}</span></div>`;
  return`<h3 style="margin:16px 0 10px" role="status">${!b?'After three mulligans you would keep almost anything':g==='slow'?'Safe but slow. Either choice is fine':!best?'Close call. Either choice is fine':best==='keep'?(right?'Right, this hand is a keep':'This one was a keep'):(right?'Right, this hand should go back':'This one should have gone back')}</h3>${b?`<p>${g?`${df>0?'Keeping':'A mulligan'} wins about ${Math.abs(df).toFixed(1)} turns sooner on average. `:''}${g==='slow'?'The mana works, but it has little that wins quickly. ':''}Kept, it’s short of mana on turn 4 in ${Math.round(a.short)}% of games, against ${Math.round(b.short)}% after a mulligan.</p>`:''}${turnsHead}${line('Keep',a)}${b?line('Mulligan',b):''}
  <div class="row" style="margin-top:14px"><button class="go" data-act="newhand">New hand</button>${H.call==='mull'?'<button data-act="nexthand">See my next seven</button>':''}</div><p class="soft sm">Games that aren’t won by turn 15 count as turn 16. It only measures speed, so a hand with good answers to opponents is worth more than this shows.</p>`}
async function judge(call){const d=CUR,me=H;me.call=call;me.run=1;me.err='';tHands(d);const nb=Math.max(0,me.mull-1);
  // Mulliganed without choosing what to bottom: assume the dearest cards go.
  const bot=me.bot.length||!nb?me.bot:me.hand.map((n,i)=>[E.get(n).v,i]).sort((a,b)=>b[0]-a[0]).slice(0,nb).map(x=>x[1]),k=me.hand.filter((_,i)=>!bot.includes(i)),b=me.hand.filter((_,i)=>bot.includes(i));
  try{me.res=await fg('hand',{deck:{cmd:d.cmd,cards:d.cards},opt:{hand:k,bottom:b,mull:me.mull}});const q=me.res;if(q.mull){const g=rate(q,me.hand,me.mull);ui.tr=[ui.tr[0]+(!g||g==='slow'||g===call?1:0),ui.tr[1]+1]}}catch(e){me.err='That test failed: '+e.message}me.run=0;if(CUR===d&&ui.tab==='hands'&&H===me)tHands(d)}

/* ---------- history ---------- */
const diff=(a,b)=>{const o=[];for(const n of new Set([...Object.keys(a),...Object.keys(b)])){const k=(b[n]||0)-(a[n]||0);if(k)o.push([n,k])}return o.sort((x,y)=>x[0].localeCompare(y[0]))};
const listOf=(D,w)=>D.filter(x=>x[1]*w>0).map(([n,k])=>(Math.abs(k)>1?Math.abs(k)+' ':'')+esc(n)).join(', ');
async function tHistory(d){const L=histOf(d.id);ui.hn||=12;
  $('#tab').innerHTML=`<section class="band"><h2>Every version of this deck</h2><p class="soft">${!hist?'History could not be loaded, so changes are not being recorded. Reload to try again.':L.length?'Newest first, each with its win chance by turn against no opposition. Differences under about 4 points are noise.':'No changes yet. When you swap, add or remove cards, each version is kept here with its win chance, and you can go back to any of them.'}</p>${L.length?turnsHead:''}${L.slice(0,ui.hn).map((h,i)=>{const c=J(h.cards,{}),p=L[i+1],f=p?diff(J(p.cards,{}),c):[],now=dk({cmd:d.cmd,cards:c})===dk(d),t=new Date(h.at);return`<div class="ver"><div class="deck" data-h="${i}"><div><h3>${esc(h.why)}</h3><div class="sm soft">${h.at?t.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})+', '+t.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'Starting point'}</div></div><div class="strip">${blankStrip}</div><div>${now?'<span class="tag">Current</span>':`<button data-act="restore" data-v="${esc(h.k)}">Go back</button>`}</div></div>${f.length?`<p class="sm">${listOf(f,1)?`<b>Added</b> ${listOf(f,1)}. `:''}${listOf(f,-1)?`<b>Cut</b> ${listOf(f,-1)}.`:''}</p>`:''}</div>`}).join('')}${L.length>ui.hn?`<p><button data-act="hmore">Show older versions</button></p>`:''}</section>`;
  for(const[i,h]of L.slice(0,ui.hn).entries()){try{const s=await sim({cmd:d.cmd,cards:J(h.cards,{})},false),el=document.querySelector(`#tab [data-h="${i}"] .strip`);if(CUR!==d||!el)return;el.innerHTML=heat(s.win)}catch{return}}}

/* ---------- collection check ---------- */
const chkOf=()=>J(main.chk,{});
function toCheck(){const c=chkOf(),built=D.filter(d=>d.status==='built'),L=[];for(const[n]of USE){if(!E.get(n))continue;const inD=built.filter(d=>d.cmd===n||d.cards[n]),used=inD.reduce((a,d)=>a+(d.cmd===n?1:d.cards[n]),0),own=OWNED.get(n)||0,spare=own-used;
  if(spare>0||used>1||spare<0||n in c)L.push({n,inD,used,own,spare,done:n in c&&spare>=0,e:E.get(n).e||0})}return L.sort((a,b)=>b.e-a.e||a.n.localeCompare(b.n))}
function vCheck(){const L=toCheck(),A1=L.filter(x=>!x.done&&x.spare>0),B1=L.filter(x=>!x.done&&x.spare===0),S=L.filter(x=>x.spare<0),ok=L.filter(x=>x.done);
  const row=(x,b)=>`<div class="own chk"><div>${link(x.n)}<div class="sm soft">${eur(x.e)}</div></div><div class="sm">${esc(x.inD.map(d=>d.name.split(',')[0]).join(', '))}</div><div class="row">${b}</div></div>`,btn=(a,n,l)=>`<button data-act="${a}" data-n="${esc(n)}">${l}</button>`;
  const grp=(t,p,l,f,all)=>l.length?`<section class="band" style="padding-top:28px"><div class="head"><div><h2>${t} <span class="soft sm">${l.length}</span></h2><p class="soft">${p}</p></div>${all?`<button data-act="chkall" data-v="${all}">Mark all ${l.length} as right</button>`:''}</div>${l.map(f).join('')}</section>`:'';
  frame('check',`<section class="band"><h2>Check what you really own</h2><p>The app adds your deck cards to your binder file. It only goes wrong when one real card is counted twice, so those are the ones to check. Grab your decks and work down the list, dearest first.</p><p><b>${ok.length} of ${L.length}</b> checked</p><progress max="${L.length||1}" value="${ok.length}"></progress>${L.length===ok.length?'<p>All done. Your spare counts now match what you own.</p>':''}</section>
  ${grp('Used more than you own','These decks share copies, so they can’t all be complete at once.',S,x=>row(x,`<span class="sm">own ${x.own}, need ${x.used}</span>${btn('inc',x.n,'I own another')}`))}
  ${grp('In a deck and in your binder','Is the binder copy a second card, or the same one listed twice?',A1,x=>row(x,btn('chkok',x.n,x.used+x.spare===2?'I have both':`I have ${x.own}`)+btn('chkdup',x.n,'Same card')),'a')}
  ${grp('In more than one deck','Does each deck have its own copy?',B1,x=>row(x,btn('chkok',x.n,`Yes, I own ${x.own}`)+btn('chkdup',x.n,'One fewer')),'b')}
  ${ok.length?`<section class="band" style="padding-top:28px"><details><summary>Checked cards</summary>${ok.map(x=>row(x,`<span class="sm">own ${x.own}, ${x.spare} spare</span>${btn('chkredo',x.n,'Check again')}`)).join('')}</details></section>`:''}
  <section class="band" style="padding-top:12px"><p class="soft">Cards in one deck only and not in your binder count as one copy. If you own more, change the count under <a href="#collection">My cards</a>.</p></section>`)}

/* ---------- ask Claude ---------- */
let SAMPLE,asking=null;
const ASKS=[['Game plan','Explain this deck’s game plan: what to do early, in the middle and to close out the game, and which cards matter most.'],['Opening hands','Give me a mulligan guide for this deck: what a keepable hand looks like, what to throw back, and three example hands using cards from the list with a verdict on each.'],['Weak spots','What are this deck’s biggest weaknesses, what beats it, and how should I play around that? Suggest fixes from my spare cards where you can.'],['How the combos work','Explain each combo or key synergy in this deck step by step, including what each needs in play and how opponents can stop it.']];
const md=t=>esc(t).split(/\n{2,}/).map(p=>{const l=p.split('\n');if(l.every(x=>/^\s*([-•]|\d+\.)\s/.test(x)))return'<ul>'+l.map(x=>'<li>'+x.replace(/^\s*([-•]|\d+\.)\s/,'')+'</li>').join('')+'</ul>';return l.map(x=>/^#+\s/.test(x)?'<h3>'+x.replace(/^#+\s/,'')+'</h3>':/^\s*[-•]\s/.test(x)?'<p class="li">'+x.replace(/^\s*[-•]\s/,'')+'</p>':'<p>'+x+'</p>').join('')}).join('').replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
function tAsk(d){const k=d.id||slug(d.name),ch=ui.chat[k]||[];
  $('#tab').innerHTML=`<section class="band"><h2>Ask Claude about this deck</h2><p class="soft">Claude sees the list with its rules text, the goldfish results and your best spare cards. Questions use your own Claude allowance.</p><div id="chat">${ch.map(m=>`<div class="msg ${m.role}">${m.role==='user'?`<p>${esc(m.content)}</p>`:md(m.content)}</div>`).join('')}</div><div id="live" class="msg" hidden></div><p id="askerr" role="status"></p>
  <div class="row" id="asks">${ASKS.map((a,i)=>`<button data-act="askq" data-v="${i}">${a[0]}</button>`).join('')}</div><form id="askf" class="row" style="margin-top:12px"><input id="askt" placeholder="Ask anything about this deck" aria-label="Your question" style="flex:1 1 260px" maxlength="2000"><button class="go" id="askb">Ask</button><button type="button" id="asks2" data-act="askstop" hidden>Stop</button></form></section>`;
  Promise.resolve(SAMPLE===undefined?window.claude?.use?.('sample')??null:SAMPLE).then(s=>{SAMPLE=s;if(!s&&$('#askerr')){$('#askerr').textContent='Claude isn’t available in this view. Open the app on claude.ai while signed in to ask questions.';$('#askb').disabled=true;document.querySelectorAll('#asks button').forEach(b=>b.disabled=true)}}).catch(()=>{})}
async function askClaude(q){const d=CUR;if(!SAMPLE||asking||!q.trim())return;const k=d.id||slug(d.name),ch=ui.chat[k]||=[];ch.push({role:'user',content:q.trim()});tAsk(d);const ctl=asking=new AbortController(),live=$('#live'),er=$('#askerr');live.hidden=false;live.textContent='Thinking…';$('#askb').hidden=true;$('#asks2').hidden=false;
  try{const[tx,a,b]=await Promise.all([texts(),sim(d,false),sim(d,true)]),br=E.bracket(d,a);if(!E.edh(d.cmd))await more().catch(()=>{});
    const ctx=`You are helping a Magic: The Gathering Commander player with one of their decks. Use the rules text given here over memory. Be specific to this list, name cards exactly, and say so if you are unsure of an interaction. Write short paragraphs and "- " lists with **bold** only for card names or labels, no tables, under 450 words unless asked for more.

DECK: ${d.name}. Commander: ${d.cmd}. Estimated bracket ${br.b} (${br.why.map(x=>x[1]).join('; ')}).
GOLDFISH SIMULATION (simplified, no real opponents): typical win turn ${a.med||'after 15'}, ${a.win[10]}% won by turn 10; under simulated removal and blocking: turn ${b.med||'after 15'}. Wins by: ${J2(a.how)}. Combos found: ${br.wins.map(x=>x.c.join(' + ')).join('; ')||'none'}.
${record(d.id)?'REAL GAMES: '+record(d.id)+'. Notes: '+gamesOf(d.id).slice(0,8).map(x=>(x.win?'won':'lost')+(x.turn?' T'+x.turn:'')+' '+(x.note||'')).join(' | '):''}
BEST SPARE CARDS THE PLAYER OWNS FOR THIS DECK: ${E.upgrades(d,FREE2(),{limit:20}).map(x=>x.add).join(', ')||'none found'}.

LIST:
${[[d.cmd,1],...Object.entries(d.cards)].map(([n,q])=>{const c=E.get(n);return`${q} ${n}${E.isBasic(n)?'':` [${c?.c||''} ${c?.t||''}${typeof c?.p==='number'?' power '+c.p:''}] ${(tx.get(n)||'').replace(/\n/g,' / ')}`}`}).join('\n')}`;
    const r=await SAMPLE([{role:'user',content:ctx},...ch.slice(-9)],{cache:false,signal:ctl.signal,onText:({text})=>{if(live.isConnected)live.innerHTML=md(text)}});
    ch.push({role:'assistant',content:r.text+(r.truncated?'\n\n(The answer was cut short. Ask for less at a time.)':'')});
  }catch(e){if(e.text&&e.code!=='refused')ch.push({role:'assistant',content:e.text});else ch.pop();asking=null;if(CUR===d&&ui.tab==='ask'){tAsk(d);if(e.code!=='cancelled')$('#askerr').textContent={not_granted:'Claude wasn’t allowed for this page, so the question was not sent.',rate_limited:'You’ve reached a usage limit. Try again later.',refused:'Claude declined that question. Try wording it differently.',session_expired:'Sign in to Claude again, then ask.'}[e.code]||'Claude couldn’t answer just now. Try again.'}return}
  asking=null;if(CUR===d&&ui.tab==='ask')tAsk(d)}
const J2=o=>Object.entries(o).map(([k,v])=>k+' '+v+'%').join(', ');

/* ---------- generator ---------- */
let LEG=null;const legends=()=>LEG||=[...E.all().values()].filter(c=>c.lg&&!c.ban).sort((a,b)=>(a.r||1e9)-(b.r||1e9));
const findLeg=v=>{v=v.trim().toLowerCase();return v&&(legends().find(c=>c.n.toLowerCase()===v)||legends().find(c=>c.n.toLowerCase().startsWith(v)))};
const opts=(a,v)=>a.map(([k,l])=>`<option value="${esc(k)}" ${String(k)===String(v)?'selected':''}>${esc(l)}</option>`).join('');
let GENRUN=null,SPLIT=null;
const BUD=[[0,'only my spare cards'],[10,'and buy up to €10'],[25,'and buy up to €25'],[50,'and buy up to €50'],[100,'and buy up to €100'],[200,'and buy up to €200'],[500,'and buy up to €500']];
const CIOPT=[['','any colours'],['W','with white'],['U','with blue'],['B','with black'],['R','with red'],['G','with green'],['1','one colour'],['2','two colours'],['3','three or more']];
const ciOk=(ci,f)=>!f||(f==='3'?ci.length>2:+f?ci.length===+f:ci.includes(f));
function vGen(){const c=findLeg(ui.gcmd),mine=ui.gsrc==='mine';
  frame('generator',`<section class="band"><div class="head"><div><h2>${mine?'Pick one of your commanders':'Pick any commander'}</h2><p class="soft">You get several lists to compare, each goldfished 500 times.</p></div><div class="seg" role="group" aria-label="Which commanders"><button data-act="gsrc" data-v="mine" aria-pressed="${mine}">Ones I have spare</button><button data-act="gsrc" data-v="any" aria-pressed="${!mine}">Any commander</button></div></div>
  <form id="genf" class="row" style="margin:0 0 18px"><label>Use <select id="gbud" data-ui="gbud">${opts(BUD,ui.gbud)}</select></label><label>Bracket <select id="gb" data-ui="gb">${opts([[2,'2'],[3,'3'],[4,'4']],ui.gb)}</select></label>${mine?'':`<input id="gc" list="legs" placeholder="Commander name" aria-label="Commander" value="${esc(ui.gcmd)}" autocomplete="off" style="flex:1 1 220px"><datalist id="legs"></datalist>`}<label ${mine&&!ui.gen?'hidden':''}>Theme <select id="gth" data-ui="gth"></select></label>${mine?ui.gen?'<button class="go" id="genb">Generate again</button><button type="button" data-act="gback">Choose another commander</button>':'':'<button class="go" id="genb">Generate</button>'}</form>
  <div id="gen"></div>${mine&&!ui.gen?`<div class="row" style="margin-bottom:14px"><input id="gq" type="search" placeholder="Find one of your commanders" aria-label="Find one of your commanders" value="${esc(ui.gq)}" style="flex:1 1 220px"><label>Show <select id="gci" data-ui="gci">${opts(CIOPT,ui.gci)}</select></label></div><div id="mycmd"></div>`:''}</section>`);themeOpts(c);drawGen();drawCmds()}
function drawCmds(){const el=$('#mycmd');if(!el)return;const q=ui.gq.toLowerCase(),L=E.leaders(new Map(sortP(FREE))).filter(x=>x.n.toLowerCase().includes(q)&&ciOk(x.ci,ui.gci)).sort((a,b)=>(b.cov??.05)-(a.cov??.05)||b.decks-a.decks);
  el.innerHTML=`<p class="soft">${pl(L.length,'commander')} you have spare, best match to your cards first.</p><div class="picks">${L.slice(0,ui.gn).map(x=>`<button data-act="gpick" data-n="${esc(x.n)}"><b>${esc(x.n)}</b><span>${pips(x.ci)} ${x.cov==null?'':`own ${Math.round(x.cov*100)}% of the staples`}</span></button>`).join('')}</div>${L.length>ui.gn?`<p><button data-act="gmore">Show more</button></p>`:L.length?'':'<p>None of your spare commanders match.</p>'}`}
function vStart(){frame('start','<section class="band" id="fromsec"></section>');drawFrom()}
function vSeveral(){frame('several',`<section class="band"><h2>Build several decks at once</h2><p class="soft">Choose two to four commanders you own. Each spare card goes to the deck that wants it most, so you can build them all together.</p><div class="row" style="margin:14px 0">${[0,1,2,3].map(i=>`<input class="team" id="tm${i}" list="mine" placeholder="${i>1?'Optional':'Commander'}" aria-label="Commander ${i+1}" value="${esc(ui.team[i]||'')}" autocomplete="off" style="flex:1 1 200px">`).join('')}<datalist id="mine">${E.leaders(FREE).map(l=>`<option value="${esc(l.n)}">`).join('')}</datalist><label>Bracket <select id="tb" data-ui="tb">${opts([[2,'2'],[3,'3'],[4,'4']],ui.tb)}</select></label><button class="go" data-act="split">Split my cards</button></div><div id="split"></div></section>`);drawSplit()}
function themeOpts(c){const s=$('#gth');if(!s)return;s.innerHTML='<option value="">Commander’s usual</option>'+(c?opts(E.themeChoices(c.n).slice(0,12).map(t=>[t,E.LABEL[t]||t]),ui.gth):'');if(c&&!E.edh(c.n)&&!moreP)more().then(()=>themeOpts(c)).catch(()=>{})}
function drawGen(){const el=$('#gen');if(!el)return;const g=ui.gen;if($('#genb'))$('#genb').disabled=!!GENRUN;
  el.innerHTML=(g?.res?.length?`<h2 style="margin:10px 0 14px">${esc(g.cmd)}</h2>${g.stats?'':'<p>EDHREC has too few decks for this commander in the app’s data, so these lists match its rules text and themes instead.</p>'}${turnsHead}${g.res.map((x,i)=>rowHTML('#gen-'+i,x.title,E.get(g.cmd).ci,`${esc(x.sub)}. ${x.buy.n?`Needs ${pl(x.buy.n,'card')} you don’t have spare, about ${eur(x.buy.cost)||'€0'}`:'You have every card spare'}`,heat(x.sim.win),x.b)).join('')}`:'')+(GENRUN?'<div class="row" style="margin-top:16px"><progress></progress><span>Building and goldfishing lists…</span></div>':'')+(g?.err?`<p>${esc(g.err)}</p>`:'')}
async function runGen(){const c=findLeg($('#gc')?.value??ui.gcmd);if(!c){toast('Pick a commander from the list. It needs to be a legendary creature or another legal commander.');return}
  ui.gcmd=c.n;const me=GENRUN={};ui.gen={cmd:c.n,res:[],stats:true};vGen();
  try{await more();const r=await heavy('generate',{cmd:c.n,free:sortP(FREE),opt:{bracket:+ui.gb,budget:+ui.gbud,theme:ui.gth}},p=>{if(GENRUN===me){ui.gen.res=p;drawGen()}});if(GENRUN===me){ui.gen={cmd:c.n,res:r,stats:!!E.edh(c.n)}}}catch(e){if(GENRUN===me)ui.gen.err='That did not finish: '+e.message}
  if(GENRUN===me){GENRUN=null;drawGen()}}
let FROMRUN=null;
const anyCard=v=>{v=v.trim().toLowerCase();return v&&(E.get(v)||[...E.all().values()].find(c=>c.n.toLowerCase()===v)||[...E.all().values()].filter(c=>c.n.toLowerCase().startsWith(v)).sort((a,b)=>(a.r||1e9)-(b.r||1e9))[0])};
// Spare cards that ask for a deck built around them. The offset moves on each time you ask for others.
function ideas(){const L=sortP(FREE).map(x=>E.get(x[0])).filter(c=>c&&!E.isLand(c)&&!c.ban&&c.w?.length&&(c.r||1e9)<9000).sort((a,b)=>(b.e||0)-(a.e||0)||a.n.localeCompare(b.n)),k=(ui.fo||0)%Math.max(1,L.length);return[...L.slice(k),...L.slice(0,k)].slice(0,12)}

/* ---------- my combos ---------- */
// Combos whose every named piece you own (or all but one). spare: no piece is tied up in a built deck.
let CB={};
function myCombos(){if(CB.k===sig)return CB.L;const L=[];
  for(const x of[...E.combos(),...E.loose()]){let miss=null,m=0,busy=[];for(const n of x.c){if(!(OWNED.get(n)>0)){m++;miss=n;if(m>1)break}else if(!(FREE.get(n)>0))busy.push(n)}if(m>1||m&&x.q)continue;
    const ci='WUBRG'.split('').filter(k=>x.c.some(n=>E.get(n).ci.includes(k))).join('');L.push({x,miss,busy,ci,win:x.r.some(r=>E.WINRES.test(r))})}
  CB={k:sig,L};return L}
const KIND=[['','every kind'],['win','that win the game'],['mana','that make infinite mana'],['draw','that draw your deck'],['other','that do something else']];
const kindOf=c=>c.win?'win':c.x.r.some(r=>/infinite.*mana/i.test(r))?'mana':c.x.r.some(r=>/draw/i.test(r))?'draw':'other';
const comboB=x=>x.c.length===2&&!x.q&&x.r.some(r=>/infinite|win the game|lose the game/i.test(r))?E.comboMV(x)<=7?4:3:2;
const stepsBox=x=>x.via?'':`<details data-steps="${esc(x.id)}"><summary>How it works</summary><div class="sm"></div></details>`;
function comboRow(c){const{x,miss,busy}=c,b=comboB(x);return`<div class="cbo"><div><b>${x.c.map(n=>esc(n)).join(' + ')}</b>${x.q?`<span> + ${x.q.map(q=>esc(q.toLowerCase())).join(' + ')}</span>`:''}<div class="sm soft">${pips(c.ci)} ${x.r.slice(0,3).map(esc).join(', ')}${b>2?`. Bracket ${b}`:''}${x.z?`. ${esc(x.z.join(', '))} must be the commander`:''}</div>${miss?`<div class="sm"><span class="tag need">Missing</span> ${link(miss)} ${eur(E.get(miss).e)}</div>`:busy.length?`<div class="sm soft">In use: ${busy.map(n=>`${esc(n)} (${esc((USE.get(n)||[]).map(d=>d.split(',')[0]).join(', '))})`).join(', ')}</div>`:''}${stepsBox(x)}</div><button data-act="cbuild" data-v="${esc(x.id)}">Build around it</button></div>`}
function vCombos(){const o=ui.cb,M0=myCombos(),num=f=>' ('+M0.filter(f).length.toLocaleString('en-GB')+')';frame('mycombos',`<section class="band"><h2>Combos you can build</h2><p class="soft">Matched against every combo on Commander Spellbook. Pick one and the app finds commanders for it.</p>
  <div class="row" style="margin:14px 0"><label>Pieces <select id="cbh">${opts([['spare','all spare'+num(c=>!c.miss&&!c.busy.length)],['own','all owned, including in decks'+num(c=>!c.miss)],['miss','one still to buy'+num(c=>c.miss)]],o.have)}</select></label><label>Combos <select id="cbk">${opts(KIND,o.kind)}</select></label><label>Colours <select id="cbc">${opts(CIOPT,o.ci)}</select></label><input id="cbq" type="search" placeholder="Find a card" aria-label="Find a card in your combos" value="${esc(o.q)}" style="flex:1 1 180px"></div><div id="cbl"></div></section>`);drawCombos()}
function drawCombos(){const el=$('#cbl');if(!el)return;const o=ui.cb,q=o.q.toLowerCase(),all=myCombos(),h=c=>o.have==='miss'?c.miss:o.have==='own'?!c.miss:!c.miss&&!c.busy.length,base=all.filter(h),L=base.filter(c=>(!o.kind||kindOf(c)===o.kind)&&ciOk(c.ci,o.ci)&&(!q||c.x.c.some(n=>n.toLowerCase().includes(q)))).sort((a,b)=>!!a.x.q-!!b.x.q||b.win-a.win);
  el.innerHTML=`<p><b>${L.length.toLocaleString('en-GB')}</b> of ${pl(base.length,'combo')} ${{spare:'with every piece spare',own:'with every piece owned',miss:'with one piece missing'}[o.have]}.</p>${L.slice(0,o.n).map(comboRow).join('')||'<p>Nothing matches those choices. Try every kind, or pieces that are in your decks.</p>'}${L.length>o.n?'<p><button data-act="cbmore">Show more</button></p>':''}`}
function comboIdeas(){const S=ui.fcards;return S.length?myCombos().filter(c=>!c.miss&&S.every(n=>c.x.c.includes(n))&&c.x.c.length>S.length):[]}
function drawFrom(){const el=$('#fromsec');if(!el)return;const f=ui.from,C=comboIdeas();
  el.innerHTML=`<h2>Build around cards you want to play</h2><p class="soft">Choose up to five. The app finds the commanders that suit them best and builds a list for each.</p>
  ${ui.fcards.length?`<div class="row" style="margin-top:12px">${ui.fcards.map(n=>`<span class="chip">${esc(n)}<button class="x" data-act="fdel" data-n="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join('')}</div>`:''}
  <form id="fromf" class="row" style="margin:12px 0"><input id="fcard" list="fcards" placeholder="${ui.fcards.length?'Add another card':'Card name'}" aria-label="Card to build around" autocomplete="off" style="flex:1 1 220px" ${ui.fcards.length>4?'disabled':''}><datalist id="fcards"></datalist><button ${ui.fcards.length>4?'disabled':''}>Add card</button><label>Use <select id="ffbud" data-ui="fbud">${opts(BUD,ui.fbud)}</select></label><label>Bracket <select id="ffb" data-ui="fb">${opts([[2,'2'],[3,'3'],[4,'4']],ui.fb)}</select></label><label><input type="checkbox" id="fmine" ${ui.fmine?'checked':''}> Only commanders I have spare</label><button type="button" class="go" data-act="from" ${ui.fcards.length&&!FROMRUN?'':'disabled'}>Find commanders</button></form>
  ${ui.fcards.length?(C.length?`<h3 style="margin-top:16px">Combos you own with ${ui.fcards.length>1?'these cards':'this card'}</h3>${C.slice(0,6).map(comboRow).join('')}`:''):`<h3 style="margin:16px 0 10px">Ideas from your spare cards</h3><div class="picks">${ideas().map(c=>`<button data-act="fadd" data-n="${esc(c.n)}"><b>${esc(c.n)}</b><span>${pips(c.ci)} ${esc((c.w||[]).slice(0,2).map(t=>E.LABEL[t]||t).join(', '))}</span></button>`).join('')}</div><p><button data-act="fshuf">Show different cards</button></p>`}
  ${f?.res?.length?`<h3 style="margin:22px 0 10px">Commanders for ${f.cards.map(esc).join(' + ')}</h3>${turnsHead}${f.res.map((x,i)=>rowHTML('#from-'+i,x.cmd,E.get(x.cmd).ci,`${esc(x.sub)}. ${x.left.length?`Leaves out ${x.left.map(esc).join(', ')}, which bracket ${f.b} rules out. `:''}${x.buy.n?`Needs ${pl(x.buy.n,'card')} you don’t have spare, about ${eur(x.buy.cost)||'€0'}`:'You have every card spare'}`,heat(x.sim.win),x.b)).join('')}`:''}${FROMRUN?'<div class="row" style="margin-top:16px"><progress></progress><span>Comparing commanders…</span></div>':f?.err?`<p>${esc(f.err)}</p>`:''}`}
function addFrom(v){const c=anyCard(v);if(!c){toast('No card with that name in the card data.');return}if(c.ban){toast(`${c.n} is banned in Commander.`);return}if(E.isBasic(c.n)){toast('Pick something other than a basic land.');return}if(!ui.fcards.includes(c.n)&&ui.fcards.length<5)ui.fcards=[...ui.fcards,c.n];drawFrom();$('#fcard').focus()}
async function runFrom(){const me=FROMRUN={},cards=[...ui.fcards];ui.from={cards,b:ui.fb,res:[]};drawFrom();
  try{const r=await heavy('from',{cards,free:sortP(FREE),opt:{bracket:+ui.fb,budget:+ui.fbud,mine:ui.fmine}},p=>{if(FROMRUN===me){ui.from.res=p;drawFrom()}});if(FROMRUN===me){ui.from.res=r;if(!r.length)ui.from.err=`No ${ui.fmine?'spare commander of yours':'commander within that budget'} covers the colours of ${cards.length>1?'those cards':'that card'}.`}}catch(e){if(FROMRUN===me)ui.from.err='That did not finish: '+e.message}
  if(FROMRUN===me){FROMRUN=null;drawFrom()}}
function drawSplit(){const el=$('#split');if(!el||!SPLIT)return;if(SPLIT.run){el.innerHTML='<progress></progress>';return}if(SPLIT.err){el.innerHTML=`<p>${esc(SPLIT.err)}</p>`;return}
  el.innerHTML=`${turnsHead}${SPLIT.res.decks.map((x,i)=>rowHTML('#split-'+i,x.deck.cmd,E.get(x.deck.cmd).ci,`${med(x.sim)}${x.lost.length?`. Gave up ${x.lost.slice(0,3).map(esc).join(', ')}`:''}`,heat(x.sim.win),x.b)).join('')}<p>${pl(SPLIT.res.fought,'card')} ${SPLIT.res.fought===1?'was':'were'} wanted by more than one deck.</p><div class="row"><button class="go" data-act="splitplan">Save all as planned</button><button data-act="splitbuild">Mark all as built</button></div>`}

/* ---------- shopping ---------- */
let SHOP={};
const liveDecks=()=>D.map(({id,name,cmd,cards,status,keep})=>({id,name,cmd,cards,status,keep}));
function vShop(v){frame(v,{shopping:()=>`<section class="band"><div class="head"><div><h2>What to buy next</h2><p class="soft">Cards that improve your built decks most for the money, plus anything missing from planned decks.</p></div><div class="row"><label>Spend <select id="sb" data-ui="sbud">${opts([10,25,50,100,200].map(v=>[v,'€'+v]),ui.sbud)}</select></label><label>Most per card <select id="sm" data-ui="smax">${opts([2,5,10,25,50].map(v=>[v,'€'+v]),ui.smax)}</select></label></div></div><div id="shop"><p>Comparing every deck…</p></div></section>`,
  sharing:()=>`<section class="band"><h2>Cards two of your decks want</h2><p class="soft">Your only copy is in one deck and another would like it. Moving it refills the first deck from your spare cards.</p><div id="shared"><p>Comparing every deck…</p></div></section>`,
  combos:()=>`<section class="band"><h2>One card away from a combo</h2><p class="soft">You own every other piece. Combos that would finish inside one of your decks come first.</p><div class="row" style="margin:12px 0"><label><input type="checkbox" id="cw" ${ui.cw?'checked':''}> Only combos that win the game</label></div><div id="almost"><p>Looking through the combos…</p></div></section>`}[v]());runShop()}
async function runShop(){const k=sig+JSON.stringify(D.map(dk))+ui.sbud+ui.smax;if(SHOP.k!==k){SHOP={k};const me=SHOP,m={free:sortP(FREE),decks:liveDecks()};
    try{me.shop=await heavy('shop',{...m,opt:{budget:+ui.sbud,max:+ui.smax}});if(SHOP===me)drawShop();me.shared=await heavy('shared',m);if(SHOP===me)drawShop();me.almost=await heavy('almost',{decks:m.decks,owned:sortP(OWNED)})}catch(e){me.err=e.message}if(SHOP!==me)return}
  drawShop()}
function drawShop(){const el=$('#shop')||$('#shared')||$('#almost'),S=SHOP;if(!el)return;if(S.err){el.innerHTML=`<p>The comparison failed: ${esc(S.err)}</p>`;return}
  if(S.shop&&$('#shop'))$('#shop').innerHTML=S.shop.pick.length?`<p><b>${pl(S.shop.pick.length,'card')}, about ${eur(S.shop.spent)}</b></p>${S.shop.pick.map(p=>`<div class="own"><div>${link(p.n)}</div><div class="sm soft">${p.for.map(f=>f.cut?`${esc(f.name)}, for ${esc(f.cut)}`:`needed for ${esc(f.name)}`).join('<br>')}</div><div class="r">${eur(p.e)}</div><div class="r"><button data-act="bought" data-n="${esc(p.n)}">Bought</button></div></div>`).join('')}<div class="row" style="margin-top:14px"><button class="go" data-act="shopcopy">Copy shopping list</button><span class="soft sm">Prices are from ${esc(meta.date)} for one printing. One copy can only be in one deck at a time.</span></div>`:'<p>Nothing at these prices would clearly improve your decks.</p>';
  if(S.shared&&$('#shared'))$('#shared').innerHTML=S.shared.length?S.shared.slice(0,14).map((x,i)=>`<div class="own"><div>${link(x.n)}</div><div class="sm soft">In ${esc(x.fromName)}. ${esc(x.toName)} would play it over ${esc(x.cut)}.</div><div class="r">${eur(x.e2)}</div><div class="r">${x.better>0&&!E.isLand(E.get(x.n))?`<button data-act="move" data-v="${i}">Move</button>`:'<span class="sm soft">buy a second</span>'}</div></div>`).join(''):'<p>No overlaps worth acting on.</p>';
  if(S.almost&&$('#almost')){const L=S.almost.filter(x=>!ui.cw||x.wins);$('#almost').innerHTML=L.slice(0,ui.ashown||15).map(x=>`<div class="own"><div>${link(x.n)}<div class="sm soft">${pips(x.ci)} completes ${pl(x.all,'combo')}</div></div><div class="sm">${x.ex.slice(0,2).map(e=>`${e.c.filter(n=>n!==x.n).map(esc).join(' + ')} <span class="soft">${esc(e.r.filter(z=>!/blink|LTB|untap/i.test(z)).slice(0,1).join('')||e.r[0]||'')}</span>`).join('<br>')}</div><div class="r">${eur(x.e)}</div><div class="sm r">${x.near?'fits '+esc(x.near.name.split(',')[0]):''}</div></div>`).join('')+(L.length>(ui.ashown||15)?`<p><button data-act="amore">Show more of ${L.length}</button></p>`:'')}}

/* ---------- playtest ---------- */
let P=null,SEL=null,TX=null,HIST=[];
const shuf=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
function newGame(d,mull=0){let id=0;const mkc=n=>({id:++id,n});const lib=shuf(Object.entries(d.cards).flatMap(([n,q])=>Array.from({length:q},()=>mkc(n))));
  return{name:d.name,back:d.id?'deck-'+d.id:d.hash||'decks',deck:{name:d.name,cmd:d.cmd,cards:d.cards,id:d.id,hash:d.hash},lib,hand:lib.splice(-7),bf:[],gy:[],ex:[],cz:[{id:0,n:d.cmd,cmd:1}],turn:1,tax:0,mull,life:[40,40,40,40],cd:0,nid:1000,drop:0,log:mull?`Mulligan ${mull}. ${mull>1?`Put ${pl(mull-1,'card')} on the bottom.`:'The first one is free.'}`:'Opening hand. Keep it or mulligan.'}}
const ZN={hand:'hand',bf:'battlefield',gy:'graveyard',ex:'exile',cz:'command zone',lib:'library'};
const find=id=>{for(const z of['hand','bf','gy','ex','cz','lib']){const i=P[z].findIndex(c=>c.id===id);if(i>=0)return[z,i,P[z][i]]}return[]};
const snap=()=>{HIST.push(JSON.stringify(P));if(HIST.length>60)HIST.shift()};
function moveTo(id,to,bottom){const[z,i,c]=find(id);if(!c)return;P[z].splice(i,1);if(z==='bf'){c.tap=0;c.cnt=0}if(c.tok&&to!=='bf')return;if(c.cmd&&to!=='bf'&&to!=='hand')to='cz';if(to==='bf'&&z==='cz')P.tax+=2;if(to==='bf'){const k=E.get(c.n);c.new=P.turn;if(k&&E.isLand(k)){P.drop++;if(k.et===1)c.tap=1}}
  if(to==='bf'&&/Instant|Sorcery/.test(E.get(c.n)?.t||'')&&!/Land|Creature/.test(E.get(c.n).t))to='gy';bottom?P[to].unshift(c):P[to].push(c);P.log=`${c.n} to ${ZN[to]}${bottom?' (bottom)':''}`}
const manaUp=()=>P.bf.reduce((a,c)=>{const k=E.get(c.n);if(c.tap||c.tok||!k?.m||E.isCr(k)&&c.new===P.turn&&!k.k?.includes('h'))return a;const m=k.m[0];return a+(typeof m==='number'?m:1)},0);
function pc(c){const k=E.get(c.n)||{t:c.t||'Token',c:''},pow=c.tok?c.p:k.p;return`<button class="pc ${c.tap?'tapped':''} ${SEL===c.id?'sel':''}" data-act="sel" data-v="${c.id}"><b>${esc(c.n)}</b><span>${esc((k.c||'').replace(/[{}]/g,''))} ${esc(k.t.replace(/ - .*/,'').replace('Legendary ',''))}</span>${pow!=null&&typeof pow==='number'?`<i>${pow+(c.cnt||0)} power</i>`:c.cnt?`<i>${c.cnt} counters</i>`:''}${c.tap?'<em>tapped</em>':''}</button>`}
function vPlay(){if(!P)P=ui.play;if(!P){location.hash='decks';return}ui.play=P;if(!TX)texts().then(t=>{TX=t;if(SEL!=null&&VIEW==='playtest')vPlay()}).catch(()=>{});
  const lands=P.bf.filter(c=>!c.tok&&E.isLand(E.get(c.n)||{t:''})),rest=P.bf.filter(c=>!lands.includes(c)),[z,,c]=SEL!=null?find(SEL):[];const k=c&&E.get(c.n);
  const B=(a,l,go)=>`<button ${go?'class="go"':''} data-act="pt" data-v="${a}">${l}</button>`;
  const acts=!c?'':{hand:B('bf',k&&E.isLand(k)?'Play land':'Cast',1)+B('gy','Discard')+B('bottom','Bottom of library')+B('top','Top of library')+(k?.ml?B('bf','Play as land'):''),bf:B('tap',c.tap?'Untap':'Tap',1)+B('plus','+1 counter')+B('minus','−1 counter')+B('gy',c.cmd?'To command zone':'Graveyard')+B('ex','Exile')+B('hand','To hand'),gy:B('bf','To battlefield',1)+B('hand','To hand')+B('ex','Exile')+B('top','Top of library'),ex:B('bf','To battlefield',1)+B('hand','To hand')+B('gy','Graveyard'),cz:B('bf',`Cast${P.tax?` for ${P.tax} more`:''}`,1),lib:''}[z];
  M.innerHTML=`<section class="band play"><div class="head"><div><p><a href="#${esc(P.back)}">Back to ${esc(P.name)}</a></p><h1>Turn ${P.turn}</h1><p class="soft" role="status">${esc(P.log)}</p></div><div class="row">${B('next','Next turn',1)}${B('draw','Draw')}${B('untap','Untap all')}${P.turn===1&&!P.bf.length?B('mull','Mulligan'):''}${B('search','Search library')}${B('shuffle','Shuffle')}${B('token','Add token')}<button data-act="pt" data-v="undo" ${HIST.length?'':'disabled'}>Undo</button>${B('restart','New game')}</div></div>
  <div class="life">${['You','Opponent 1','Opponent 2','Opponent 3'].map((n,i)=>`<div><span>${n}</span><button data-act="life" data-v="${i},-5" aria-label="${n} minus 5">−5</button><button data-act="life" data-v="${i},-1" aria-label="${n} minus 1">−1</button><b>${P.life[i]}</b><button data-act="life" data-v="${i},1" aria-label="${n} plus 1">+1</button></div>`).join('')}</div>
  <h2>Battlefield <span class="soft sm">${manaUp()} mana untapped${P.drop?`, ${pl(P.drop,'land')} played this turn`:', no land played this turn'}</span></h2><div class="zone">${rest.map(pc).join('')||'<span class="soft">No permanents yet</span>'}</div><div class="zone">${lands.map(pc).join('')||'<span class="soft">No lands yet</span>'}</div>
  <h2>Hand <span class="soft sm">${pl(P.hand.length,'card')}</span></h2><div class="zone">${P.hand.map(pc).join('')||'<span class="soft">Empty</span>'}</div>
  <div class="cols"><div><h3>Command zone</h3><div class="zone">${P.cz.map(pc).join('')||'<span class="soft">Empty</span>'}</div><h3>Exile <span class="soft sm">${P.ex.length}</span></h3><div class="zone">${P.ex.slice(-12).map(pc).join('')}</div></div><div><h3>Graveyard <span class="soft sm">${P.gy.length}, library ${P.lib.length}</span></h3><div class="zone">${P.gy.slice().reverse().slice(0,30).map(pc).join('')}</div></div></div></section>
  ${c?`<div class="sheet" role="region" aria-label="Selected card"><div><b>${esc(c.n)}</b> <span class="soft sm">${esc((k?.c||'').replace(/[{}]/g,''))} ${esc(k?.t||'Token')}</span><p class="sm">${esc(TX?.get(c.n)||(c.tok?'':'Loading rules text…')).replace(/\n/g,'<br>')}</p></div><div class="row">${acts}<button class="x" data-act="sel" data-v="" aria-label="Close">×</button></div></div>`:''}`}
async function ptAct(a){if(a==='undo'){if(HIST.length){P=JSON.parse(HIST.pop());SEL=null;vPlay()}return}
  if(a==='search'){const L=P.lib.map(c=>c).sort((x,y)=>x.n.localeCompare(y.n)),seen=new Set();const ok=await ask('Search your library',`<label style="display:block">Card<br><select id="ls" style="width:100%">${L.filter(c=>!seen.has(c.n)&&seen.add(c.n)).map(c=>`<option value="${c.id}">${esc(c.n)}</option>`).join('')}</select></label><label style="display:block;margin-top:10px">Put it<br><select id="lz"><option value="hand">into your hand</option><option value="bf">onto the battlefield</option><option value="gy">into your graveyard</option><option value="top">on top after shuffling</option></select></label>`,'Take it and shuffle',()=>[$('#ls')?.value,$('#lz')?.value]);if(!ok)return;const[id,z]=ok;snap();const c=find(+id)[2];if(z==='top'){P.lib=shuf(P.lib.filter(x=>x!==c));P.lib.push(c);P.log=c.n+' on top'}else{moveTo(+id,z);shuf(P.lib)}vPlay();return}
  if(a==='token'){const ok=await ask('Add tokens','<div class="row"><label>How many <input id="tn" type="number" value="1" min="1" max="50" style="width:90px"></label><label>Name <input id="tx" value="Soldier" maxlength="40"></label><label>Power <input id="tp" type="number" value="1" min="0" max="99" style="width:90px"></label></div>','Add',()=>[+$('#tn').value,$('#tx').value,+$('#tp').value]);if(!ok)return;snap();for(let i=0;i<Math.min(50,ok[0]||1);i++)P.bf.push({id:P.nid++,n:ok[1]||'Token',tok:1,p:ok[2]||0,t:'Token creature',new:P.turn});P.log=`Added ${ok[0]} ${ok[1]}`;vPlay();return}
  snap();const s=SEL,[, ,c]=s!=null?find(s):[];
  if(a==='next'){P.turn++;P.drop=0;P.bf.forEach(x=>x.tap=0);const t=P.lib.pop();if(t)P.hand.push(t);P.log=t?`Untapped and drew ${t.n}`:'Your library is empty'}
  else if(a==='draw'){const t=P.lib.pop();if(t)P.hand.push(t);P.log=t?'Drew '+t.n:'Your library is empty'}
  else if(a==='untap'){P.bf.forEach(x=>x.tap=0);P.log='Untapped'}
  else if(a==='shuffle'){shuf(P.lib);P.log='Shuffled'}
  else if(a==='mull'){P=newGame(P.deck,P.mull+1)}
  else if(a==='restart'){P=newGame(P.deck)}
  else if(a==='tap'){c.tap=c.tap?0:1;P.log=(c.tap?'Tapped ':'Untapped ')+c.n}
  else if(a==='plus'||a==='minus'){c.cnt=(c.cnt||0)+(a==='plus'?1:-1)}
  else if(a==='top')moveTo(s,'lib');else if(a==='bottom')moveTo(s,'lib',true);else moveTo(s,a);
  if(!['tap','plus','minus'].includes(a))SEL=null;vPlay()}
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
  frame('collection',`<section class="band"><div class="nums">${[[cards.toLocaleString('en-GB'),'cards owned'],[un.toLocaleString('en-GB'),'different cards'],[fr.toLocaleString('en-GB'),'free to build with'],[eur(val),'rough value, one printing per card']].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
  ${(n=>n?`<p style="margin-bottom:20px">${pl(n,'card')} might be counted twice, because ${n===1?'it’s':'they’re'} in a deck and your binder or in several decks. <a href="#check">Check them</a></p>`:'<p style="margin-bottom:20px">Every card that could be counted twice is checked. <a href="#check">Review</a></p>')(toCheck().filter(x=>!x.done).length)}
  <div class="row" style="margin-bottom:16px"><input id="cq" type="search" placeholder="Search name or type" aria-label="Search your collection" value="${esc(ui.cq)}"><label><input type="checkbox" id="cfree" ${ui.cfree?'checked':''}> Free cards only</label></div><div id="list"></div></section>`);drawList()}
function vImport(){frame('import',`<section class="band"><h2>Replace your counts with a new export</h2><p>Choose a new CSV export to replace the card counts. Your decks stay as they are.</p><div class="row" style="margin:10px 0"><label><input type="radio" name="csv" id="csvb" checked> It lists my binder, without cards in built decks</label><label><input type="radio" name="csv" id="csva"> It lists everything I own</label></div><input type="file" id="csv" accept=".csv,text/csv" aria-label="ManaBox CSV file"></section>`)}
function drawList(){const el=$('#list');if(!el)return;const q=ui.cq.toLowerCase();const L=[...OWNED].filter(([n,k])=>k>0&&(!ui.cfree||FREE.get(n)>0)&&(!q||n.toLowerCase().includes(q)||(E.get(n)?.t||'').toLowerCase().includes(q))).sort((a,b)=>(E.get(b[0])?.e||0)-(E.get(a[0])?.e||0)||a[0].localeCompare(b[0]));
  el.innerHTML=`<p class="soft">${pl(L.length,'card')}, dearest first. The count is free copies out of copies owned.</p>`+L.slice(0,ui.cshown).map(([n,k])=>`<div class="own"><div>${link(n)}</div><div class="sm soft">${USE.has(n)?'in '+esc(USE.get(n).join(', ')):''}</div><div class="r">${eur(E.get(n)?.e)}</div><div class="qty"><button class="x" data-act="dec" data-n="${esc(n)}" aria-label="One fewer ${esc(n)}">−</button><span>${Math.max(0,FREE.get(n)||0)} of ${k}</span><button class="x" data-act="inc" data-n="${esc(n)}" aria-label="One more ${esc(n)}">+</button></div></div>`).join('')+(L.length>ui.cshown?'<p><button data-act="cmore">Show 100 more</button></p>':'')}
function parseCSV(t){const R=[];let r=[],f='',q=false;t=t.replace(/^\uFEFF/,'');for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){r.push(f);f=''}else if(c==='\n'){r.push(f.replace(/\r$/,''));R.push(r);r=[];f=''}else f+=c}if(f||r.length){r.push(f);R.push(r)}return R}
const front=n=>n.split(' // ')[0].trim();
async function importCSV(file,all){const[h,...rs]=parseCSV(await file.text()),a=h.indexOf('Name'),b=h.indexOf('Quantity');if(a<0||b<0){toast('That file has no Name and Quantity columns, so nothing changed.');return}
  const o={};for(const r of rs)if(r[a])o[front(r[a])]=(o[front(r[a])]||0)+(+r[b]||0);
  if(!all)for(const d of D)if(d.status==='built')for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])if(!E.isBasic(n))o[n]=(o[n]||0)+q;
  const ch=all?{}:chkOf();for(const n in ch)if(o[n])o[n]=Math.max(0,o[n]-ch[n]);
  const unk=Object.keys(o).filter(n=>!E.get(n)).length,sum=Object.values(o).reduce((x,y)=>x+y,0);
  if(await ask('Replace your card counts?',`<p>The new total is ${sum.toLocaleString('en-GB')} cards${all?'':', including the cards in built decks'}. Counts you changed by hand are replaced.${unk?` ${pl(unk,'name')} ${unk===1?'is':'are'} not in the card data and will not be used in decks.`:''}</p>`,'Replace counts'))commit('Collection updated',{owned:o,chk:ch})}

/* ---------- actions ---------- */
const need=d=>{const a={};for(const[n,q]of[[d.cmd,1],...Object.entries(d.cards)])if(!E.isBasic(n)){const k=q-Math.max(0,FREE.get(n)||0);if(k>0)a[n]=k}return a};
const freshId=n=>{let id=slug(n),i=2;while(docs[id]&&docs[id].status!=='gone'||histOf(id).length||starters.some(s=>s.id===id))id=slug(n)+'-'+i++;return id};
const edit=(msg,cards,more={})=>commit(msg,{decks:[{...CUR,cards,...more.deck}],adj:more.adj});
async function putGame(k,g,msg,prev=null){if(!live){toast('Still loading your saved decks. Try again in a moment.');return}try{await store.put('games/'+k,g);toast(msg,async()=>{try{await store.put('games/'+k,prev);toast('Undone')}catch{toast('Could not undo that')}})}catch(e){toast('That game was not saved: '+(e.message||'storage refused it'))}}
async function saveSplit(status){const used=new Set(),decks=SPLIT.res.decks.map(x=>{let id=freshId(x.deck.cmd);while(used.has(id))id+='-b';used.add(id);return{id,name:x.deck.cmd,cmd:x.deck.cmd,cards:x.deck.cards,status,keep:[]}});
  if(await commit(`${pl(decks.length,'deck')} ${status==='built'?'marked built':'saved as planned'}`,{decks})){SPLIT=null;location.hash='decks'}}
const A={
  buy(v){ui.buy=!!v;tImprove(CUR)},tab(v){ui.tab=v;vDeck(CUR)},
  async optimise(){const d=CUR,k=dk(d),me=OPT={k,id:d.id,run:1,goal:ui.og};drawOpt();try{me.res=await heavy('optimise',{deck:{cmd:d.cmd,cards:d.cards,keep:d.keep},free:sortP(FREE2()),opt:{goal:ui.og,buy:ui.osrc!=='own',max:+ui.osrc||0,cap:+$('#oc').value,built:d.status==='built'}},p=>{me.pc=p.pc;me.games=p.games;if(CUR&&OPT===me)drawOpt()})}catch(e){if(e.message!=='stopped')me.err=e.message}me.run=0;if(CUR&&OPT===me)drawOpt()},
  async retest(){if(RT)return;const d=CUR,tab=ui.tab,K=tab==='stress'?[false,...Object.keys(E.OPP)]:[false,'typical'];RT=true;const b=$('#tst button');if(b){b.disabled=true;b.textContent='Testing…'}
    try{await Promise.all(K.map(k=>simMore(d,k)))}catch(e){toast('The test failed: '+e.message)}RT=false;if(CUR&&CUR.id===d.id&&['overview','stress'].includes(ui.tab)){ui.tab==='stress'?await tStress(CUR):await tOverview(CUR);$('#tst button')?.focus({preventScroll:true})}},
  async report(){const d=CUR,me=REP={k:dk(d),id:d.id,run:1,seed:REP.k===dk(d)&&REP.res?(REP.seed||0)+1:0};tReport(d);const draw=()=>CUR&&ui.tab==='report'&&REP===me&&tReport(CUR);try{me.res=await heavy('report',{deck:{cmd:d.cmd,cards:d.cards},opt:{from:me.seed*200000}},p=>{me.pc=p.pc;draw()})}catch(e){if(e.message!=='stopped')me.err=e.message}me.run=0;draw()},
  repstop(){stopLab()},
  bot(v){const nb=Math.max(0,H.mull-1);v=+v;if(!nb||H.res||H.run)return;H.bot=H.bot.includes(v)?H.bot.filter(x=>x!==v):[...H.bot,v].slice(-nb);tHands(CUR)},
  keephand(){judge('keep')},mullhand(){judge('mull')},newhand(){deal(CUR);tHands(CUR)},nexthand(){deal(CUR,H.mull+1);tHands(CUR)},
  hmore(){ui.hn+=12;tHistory(CUR)},
  async restore(k){const h=hist[k],c=J(h.cards,{}),f=diff(CUR.cards,c),built=CUR.status==='built',adj={};if(built)for(const[n,q]of f)if(q>0&&!E.isBasic(n)){const s=q-Math.max(0,FREE.get(n)||0);if(s>0)adj[n]=s}const sh=Object.keys(adj);
    if(await ask('Go back to this version?',`<p>${listOf(f,1)?`<b>Adds</b> ${listOf(f,1)}. `:''}${listOf(f,-1)?`<b>Cuts</b> ${listOf(f,-1)}.`:''}</p>${sh.length?`<p>You have no spare copy of ${sh.map(n=>esc(n)+(USE.get(n)?` (in ${esc(USE.get(n).join(', '))})`:'')).join(', ')}. Going back counts ${sh.length>1?'them':'it'} as added to your collection.</p>`:''}<p>The current list stays in the history.</p>`,'Go back'))edit('Went back to an earlier version',c,{adj:sh.length?adj:null})},
  chkok(n){commit(`${n} checked`,{chk:{...chkOf(),[n]:chkOf()[n]||0}})},
  chkdup(n){const c=chkOf();commit(`${n}: one fewer copy`,{adj:{[n]:-1},chk:{...c,[n]:(c[n]||0)+1}})},
  chkredo(n){const c=chkOf(),k=c[n];delete c[n];commit(`${n} is back on the list`,{chk:c,adj:k?{[n]:k}:null})},
  chkall(v){const c=chkOf(),l=toCheck().filter(x=>!x.done&&(v==='a'?x.spare>0:x.spare===0));for(const x of l)c[x.n]=c[x.n]||0;commit(`${pl(l.length,'card')} marked as right`,{chk:c})},
  dcall(){ui.dc.all=true;tCombos(CUR)},dchave(v){const[k,h]=v.split(':');ui.dc[k+'have']=h;ui.dc[k+'n']=12;tCombos(CUR)},dcmore(k){ui.dc[k+'n']=(ui.dc[k+'n']||12)+20;tCombos(CUR)},
  async dcadd(n){const d=CUR,full=Object.values(d.cards).reduce((a,b)=>a+b,0)>=99,L=full?E.cuts(d,n):[],idea=d.status==='idea',spare=availOf(d)(n)>0,buy=!spare&&d.status==='built',where=USE.get(n);
    if(full&&!L.length){toast('Every card that could make room is locked or part of a combo. Remove one yourself first.');return}
    const cut=await ask(`Add ${n}?`,`${full?`<label style="display:block">Take out<br><select id="dcc" style="width:100%">${L.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label><p class="soft sm">Weakest fit first. Combo pieces and cards you locked aren’t listed.</p>`:''}${buy?`<p>${where?`Your copy is in ${esc(where.join(', '))}. `:''}This counts a new copy as bought.</p>`:''}`,idea?'Save as planned with it':'Add it',()=>$('#dcc')?.value||true);if(!cut)return;
    const cards=cut===true?{...d.cards,[n]:1}:E.swap(d,[{add:n,cut}]).cards;if(idea){const id=freshId(d.cmd);if(await commit(`${d.name} saved as planned with ${n}`,{decks:[{...d,id,cards,status:'planned'}]}))location.hash='deck-'+id}else edit(cut===true?`${n} added`:`${n} in for ${cut}`,cards,{adj:buy?{[n]:1}:null})},
  gsrc(v){ui.gsrc=v;ui.gen=null;GENRUN=null;vGen()},gback(){ui.gen=null;if(GENRUN)stopLab();GENRUN=null;vGen()},gpick(n){ui.gcmd=n;ui.gth='';runGen();scrollTo(0,0)},gmore(){ui.gn+=48;drawCmds()},
  fadd(n){addFrom(n)},fshuf(){ui.fo=(ui.fo||0)+12;drawFrom()},cbmore(){ui.cb.n+=40;drawCombos()},
  cbuild(id){const x=[...E.combos(),...E.loose()].find(x=>x.id===id);ui.fcards=x.c.slice(0,6);ui.fb=String(Math.max(+ui.fb,comboB(x)));location.hash==='#start'?drawFrom():location.hash='start';runFrom()},
  fdel(n){ui.fcards=ui.fcards.filter(x=>x!==n);drawFrom()},from(){runFrom()},
  stop(){stopLab();GENRUN=null},
  async optapply(){const s=optState().res.sw.filter((_,i)=>$('#op'+i)?.checked);if(!s.length){toast('Tick the swaps you want first.');return}const adj={};for(const x of s)if(x.e)adj[x.add]=1;const cards=E.swap(CUR,s).cards;if(CUR.status==='idea'){const id=freshId(CUR.cmd);if(await commit(`${CUR.name} saved as planned with ${pl(s.length,'swap')}`,{decks:[{...CUR,id,cards,status:'planned'}]}))location.hash='deck-'+id}else edit(`${pl(s.length,'swap')} applied`,cards,{adj:CUR.status==='built'&&Object.keys(adj).length?adj:null})},
  async tune(){const d=CUR,me=TUNE={k:dk(d),id:d.id,run:1};tMana(d);const draw=()=>CUR&&ui.tab==='mana'&&TUNE===me&&tMana(CUR);try{me.res=await heavy('tune',{deck:{cmd:d.cmd,cards:d.cards,keep:d.keep},free:sortP(FREE2())},p=>{me.pc=p.pc;draw()})}catch(e){me.err=e.message}me.run=0;draw()},
  async mana(v){const r=TUNE.res.rows[v],sw=r.sw,sum=new Map();for(const x of sw){sum.set(x.add,(sum.get(x.add)||0)+1);sum.set(x.cut,(sum.get(x.cut)||0)-1)}const show=w=>[...sum].filter(x=>w*x[1]>0).map(([n,q])=>`${Math.abs(q)} ${esc(n)}`).join(', ');const idea=CUR.status==='idea';
    if(await ask(r.label,`<p><b>Add</b> ${show(1)}</p><p><b>Cut</b> ${show(-1)}</p>`,idea?'Save as planned with this':'Make the change')){const cards=E.swap(CUR,sw).cards;if(idea){const id=freshId(CUR.cmd);if(await commit(`${CUR.name} saved as planned`,{decks:[{...CUR,id,cards,status:'planned'}]}))location.hash='deck-'+id}else edit('Mana updated',cards)}},
  delgame(k){const g=games[k];putGame(k,null,'Game deleted',g)},
  askq(v){askClaude(ASKS[v][1])},askstop(){asking?.abort()},
  async split(){const c=[...new Set([0,1,2,3].map(i=>$('#tm'+i).value.trim()).filter(Boolean).map(v=>E.leaders(FREE).find(l=>l.n.toLowerCase()===v.toLowerCase())?.n))];if(c.includes(undefined)||c.length<2){toast('Choose at least two commanders you own that aren’t in a built deck.');return}ui.team=c;SPLIT={run:1};drawSplit();try{SPLIT={res:await heavy('split',{cmds:c,free:sortP(FREE),bracket:+ui.tb})}}catch(e){SPLIT={err:'That did not finish: '+e.message}}drawSplit()},
  splitplan(){saveSplit('planned')},splitbuild(){saveSplit('built')},
  bought(n){commit(`${n} added to your collection`,{adj:{[n]:1}})},
  async shopcopy(){const t=SHOP.shop.pick.map(p=>'1 '+p.n).join('\n');try{await navigator.clipboard.writeText(t);toast('Shopping list copied')}catch{ask('Copy this list',`<textarea readonly>${esc(t)}</textarea>`,'Done')}},
  async move(v){const x=SHOP.shared[v],a=D.find(d=>d.id===x.from),b=D.find(d=>d.id===x.to),pool=new Map(FREE);if(!E.isBasic(x.cut)&&b.status==='built')pool.set(x.cut,(pool.get(x.cut)||0)+1);const fill=E.refill(a,x.n,pool);
    if(await ask(`Move ${x.n}?`,`<p>${esc(b.name)} gains ${esc(x.n)} and loses ${esc(x.cut)}.</p><p>${esc(a.name)} loses ${esc(x.n)} and gains ${esc(fill)}.</p>`,'Move it'))commit(`${x.n} moved to ${b.name}`,{decks:[{...a,cards:E.swap(a,[{cut:x.n,add:fill}]).cards},{...b,cards:E.swap(b,[{cut:x.cut,add:x.n}]).cards}]})},
  amore(){ui.ashown=(ui.ashown||15)+20;drawShop()},
  playtest(){P=newGame({name:CUR.name,cmd:CUR.cmd,cards:CUR.cards,id:CUR.status==='idea'?null:CUR.id,hash:location.hash.slice(1)});HIST=[];SEL=null;ui.play=P;location.hash='playtest'},
  sel(v){SEL=v===''||+v===SEL?null:+v;vPlay()},pt(v){ptAct(v)},life(v){const[i,n]=v.split(',').map(Number);snap();P.life[i]+=n;vPlay()},more(){ui.shown+=25;drawIdeas()},cmore(){ui.cshown+=100;drawList()},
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
M.addEventListener('change',e=>{const t=e.target;if(t.dataset.ui){ui[t.dataset.ui]=t.value;if(t.dataset.ui==='bracket'){suggestAll();drawIdeas()}else if(t.dataset.ui==='max')drawUps();else if(['sbud','smax'].includes(t.dataset.ui))runShop();else if(t.dataset.ui==='opp')vDecks();else if(t.dataset.ui==='rs')drawReport();else if(VIEW==='suggest')drawIdeas()}if({cbh:1,cbk:1,cbc:1}[t.id]){ui.cb[{cbh:'have',cbk:'kind',cbc:'ci'}[t.id]]=t.value;ui.cb.n=20;drawCombos()}if(t.id==='gci'){ui.gn=24;drawCmds()}if(t.id==='fmine')ui.fmine=t.checked;if(t.id==='cw'){ui.cw=t.checked;drawShop()}if(t.id==='gc'){const c=findLeg(t.value);ui.gth='';themeOpts(c)}if(t.id==='cfree'){ui.cfree=t.checked;drawList()}if(t.id==='csv'&&t.files[0]){importCSV(t.files[0],$('#csva').checked);t.value=''}});
M.addEventListener('input',e=>{const t=e.target;if(t.id==='fq'){ui.q=t.value;drawIdeas()}if(t.id==='cq'){ui.cq=t.value;ui.cshown=100;drawList()}if(t.id==='paste')ui.paste=t.value;
  if(t.classList.contains('team'))ui.team[+t.id.slice(2)]=t.value;
  if(t.id==='gq'){ui.gq=t.value;ui.gn=24;drawCmds()}if(t.id==='cbq'){ui.cb.q=t.value;ui.cb.n=20;drawCombos()}
  if(t.id==='fcard'){const q=t.value.toLowerCase();$('#fcards').innerHTML=q.length<2?'':[...E.all().values()].filter(c=>!c.ban&&c.n.toLowerCase().includes(q)).sort((a,b)=>b.n.toLowerCase().startsWith(q)-a.n.toLowerCase().startsWith(q)||(a.r||1e9)-(b.r||1e9)).slice(0,15).map(c=>`<option value="${esc(c.n)}">${OWNED.get(c.n)>0?'you own this':''}</option>`).join('')}
  if(t.id==='gc'){ui.gcmd=t.value;const q=t.value.toLowerCase();$('#legs').innerHTML=q.length<2?'':legends().filter(c=>c.n.toLowerCase().includes(q)).slice(0,20).map(c=>`<option value="${esc(c.n)}">${OWNED.get(c.n)>0?'you own this':''}</option>`).join('')}
  if(t.id==='addc'){const q=t.value.toLowerCase(),ci=E.get(CUR.cmd).ci;if(q.length<2)return;$('#names').innerHTML=[...E.all().values()].filter(c=>c.n.toLowerCase().includes(q)&&[...c.ci].every(x=>ci.includes(x))).sort((a,b)=>(FREE.get(b.n)>0)-(FREE.get(a.n)>0)||(a.r||1e9)-(b.r||1e9)).slice(0,15).map(c=>`<option value="${esc(c.n)}">${FREE.get(c.n)>0?'you own this':'not owned'}</option>`).join('')}});
M.addEventListener('toggle',async e=>{const d=e.target,id=d.dataset?.steps;if(!id||!d.open)return;const o=d.querySelector('div');if(o.textContent)return;o.textContent='Loading…';
  try{const t=(await steps()).get(id);o.innerHTML=t?`${t.n?`<p><b>You need:</b> ${esc(t.n).replace(/\n/g,' ')}</p>`:''}<ol>${t.d.split('\n').filter(Boolean).map(l=>`<li>${esc(l)}</li>`).join('')}</ol>`:'<p>No steps are saved for this one.</p>'}catch(x){o.textContent='The steps did not load. Close and open this to try again.';setTimeout(()=>o.isConnected&&!d.open&&(o.textContent=''),0)}},true);
M.addEventListener('submit',e=>{e.preventDefault();const f=e.target.id;
  if(f==='fromf'){addFrom($('#fcard').value);return}
  if(f==='genf'){runGen();return}if(f==='askf'){const v=$('#askt').value;askClaude(v);return}
  if(f==='gamef'){const at=Date.now(),t=+$('#gt').value;putGame('g'+at.toString(36),{deck:CUR.id,date:$('#gd').value,win:!!$('#gw').value,turn:t>0?t:null,players:+$('#gp').value,note:$('#gn').value.trim(),at},'Game logged');return}
  const v=$('#addc').value.trim(),c=E.get(v)||[...E.all().values()].find(x=>x.n.toLowerCase()===v.toLowerCase());if(!c){toast('No card with that name in the card data.');return}
  const own=(FREE.get(c.n)||0)>0||E.isBasic(c.n);edit(`${c.n} added`,{...CUR.cards,[c.n]:(CUR.cards[c.n]||0)+1},{adj:CUR.status==='built'&&!own?{[c.n]:1}:null})});

function route(){
  const h=location.hash.slice(1)||'decks';const v=h.startsWith('deck-')?'deck':h.startsWith('idea-')?'idea':/^(gen|split|from)-\d+$/.test(h)?'made':['decks','playtest'].includes(h)||pageOf(h)?h:'decks';
  const nav=v==='deck'||v==='playtest'?'decks':v==='idea'||v==='made'?'suggest':pageOf(v)||v;document.querySelectorAll('nav a').forEach(a=>a.hash==='#'+nav?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  const same=route.h===h,y=scrollY;if(route.h&&!same&&route.h!=='playtest'&&['deck','idea','made'].includes(v))ui.tab='overview';route.h=h;VIEW=v;CUR=null;
  if(v==='decks')vDecks();if(v==='suggest')vSuggest();if(v==='collection')vColl();if(v==='generator')vGen();if(pageOf(v)==='shopping')vShop(v);if(v==='start')vStart();if(v==='mycombos')vCombos();if(v==='several')vSeveral();if(v==='paste')vPaste();if(v==='import')vImport();if(v==='playtest')vPlay();if(v==='check')vCheck();
  if(v==='made'){const[k,i]=h.split('-'),x=k==='gen'?ui.gen?.res?.[i]:k==='from'?ui.from?.res?.[i]:SPLIT?.res?.decks[i];x?vDeck({name:x.deck.cmd,cmd:x.deck.cmd,cards:x.deck.cards,status:'idea',keep:[],back:{gen:'generator',from:'start',split:'several'}[k],label:k==='gen'?x.title:k==='from'?'Built around '+ui.from.cards.join(' + '):'Part of a split of your spare cards'}):location.hash={gen:'generator',from:'start',split:'several'}[k]}
  if(v==='deck'){const d=D.find(d=>'deck-'+d.id===h);d?vDeck(d):live?(location.hash='decks'):M.innerHTML='<section class="band"><p>Loading this deck…</p></section>'}
  if(v==='idea'){const s=h.slice(5),x=IDEA.get(s),n=x?.n||[...FREE].find(([n,q])=>q>0&&slug(n)===s&&E.get(n)?.lg)?.[0];
    if(!n)location.hash='suggest';else vDeck({name:n,cmd:n,status:'idea',keep:[],cards:(x?.deck||E.buildDeck(n,new Map([...FREE].filter(z=>z[1]>0)),optOf(ui.bracket))).cards})}
  scrollTo(0,same?y:0);if(!same&&v!=='playtest')SEL=null;
}
addEventListener('hashchange',route);

/* ---------- start ---------- */
(async()=>{try{
  let got=0;const bar=$('#bar'),step=()=>{got++;bar.value=got/7*100};
  const get=async f=>{const r=await fetch(f);if(!r.ok)throw Error(f+' did not load');const j=await r.json();step();return j};
  const[cards,ed,combos,bi,de,me]=await Promise.all(['cards.json','edhrec.json','combos.json','binder.json','decks.json','meta.json'].map(get));
  const edh=Object.fromEntries(ed.map(x=>[x.n,x]));binder=bi;starters=de;meta=me[0];raw={cards,edh,combos};
  fg=mk();bgw=mk();await Promise.all([fg,bgw].map(w=>w('load',{cards,edh,combos})));E.load(cards,edh,combos);
  derive();route();note('Loading your saved changes…');openStore();
}catch(e){M.innerHTML=`<section class="band"><h1>The card data didn’t load</h1><p>${esc(e.message)}. Reload the page to try again.</p></section>`}})();
}
