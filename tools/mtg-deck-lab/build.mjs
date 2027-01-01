// node build.mjs <collection.csv> <deck.txt...>
// Downloads card data into data/ (cached) and writes the publishable app to dist/.
import fs from'node:fs';import zlib from'node:zlib';import path from'node:path';import{execFileSync,execFile}from'node:child_process';import{promisify}from'node:util';import{tag,front}from'./tag.mjs';
const here=path.dirname(new URL(import.meta.url).pathname),D=here+'/data/',O=here+'/dist/';fs.mkdirSync(D+'edh',{recursive:true});fs.mkdirSync(O,{recursive:true});
const [csv,...deckFiles]=process.argv.slice(2);
const curl=(u,f)=>{execFileSync('curl',['-sSfL','--retry','3','--compressed','-A','mtg-deck-lab/1.0','-H','Accept: application/json','-o',f+'.part',u],{stdio:'inherit'});fs.renameSync(f+'.part',f)};
const cached=(u,f)=>{if(!fs.existsSync(f))curl(u,f);return JSON.parse(fs.readFileSync(f,'utf8'))};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// --- cards
if(!fs.existsSync(D+'oracle.jsonl.gz')){const b=cached('https://api.scryfall.com/bulk-data',D+'bulk.json');curl(b.data.find(x=>x.type==='oracle_cards').jsonl_download_uri,D+'oracle.jsonl.gz')}
const types=cached('https://api.scryfall.com/catalog/creature-types',D+'types.json').data;
const raw=zlib.gunzipSync(fs.readFileSync(D+'oracle.jsonl.gz')).toString().split('\n').filter(l=>l.length>2).map(l=>JSON.parse(l)).filter(c=>!/token|emblem|art_series|vanguard|scheme|planar/.test(c.layout)&&['legal','banned'].includes(c.legalities.commander));
const rawBy=new Map(raw.map(c=>[front(c.name),c]));
// --- collection and decks
export function parseCSV(t){const rows=[];let r=[],f='',q=false;t=t.replace(/^\uFEFF/,'');for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){r.push(f);f=''}else if(c==='\n'){r.push(f.replace(/\r$/,''));rows.push(r);r=[];f=''}else f+=c}if(f||r.length){r.push(f);rows.push(r)}return rows}
const sets={},rar={},own={},[h,...rs]=parseCSV(fs.readFileSync(csv,'utf8'));for(const r of rs)if(r.length>5){const n=front(r[h.indexOf('Name')]);own[n]=(own[n]||0)+ +r[h.indexOf('Quantity')];(sets[n]||=[]).push(r[h.indexOf('Set name')]);(rar[n]||=new Set()).add(r[h.indexOf('Rarity')][0])}
const decks=deckFiles.map(f=>{let cmd=null;const cards={};for(const l of fs.readFileSync(f,'utf8').split('\n')){const m=l.match(/^(\d+) (.+?) \((\w+)\) /);if(!m)continue;const n=front(m[2]);if(!cmd)cmd=n;else cards[n]=(cards[n]||0)+ +m[1]}
  return{id:cmd.toLowerCase().replace(/[^a-z]+/g,'-').replace(/-$/,''),name:cmd,cmd,cards}});
const names=new Set([...Object.keys(own),...decks.flatMap(d=>[d.cmd,...Object.keys(d.cards)])]);
const unknown=[...names].filter(n=>!rawBy.has(n));console.log('owned or in decks:',names.size,'not commander-legal or unknown:',unknown);
// --- EDHREC
const all=new Map(raw.map(c=>[front(c.name),tag(c,types)]));for(const c of raw)if(c.legalities.commander==='banned')all.get(front(c.name)).ban=1;
const lead=[...names].filter(n=>all.get(n)?.lg);const edh={};console.log('possible commanders:',lead.length);
const slug=n=>n.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’,.!"]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const ef=promisify(execFile);
async function page(n){const f=D+'edh/'+slug(n)+'.json';if(fs.existsSync(f))return;
  try{await ef('curl',['-sSfL','--retry','3','--compressed','-A','mtg-deck-lab/1.0','-o',f+'.part',`https://json.edhrec.com/pages/commanders/${slug(n)}.json`]);fs.renameSync(f+'.part',f)}
  catch(e){if(/ 40[34]/.test(e.stderr||''))fs.writeFileSync(f,'{}');console.log('no EDHREC page:',n)}await sleep(150)}
// the 500 most played commanders of the past two years, so the generator has statistics for commanders you do not own
const pop=[];for(let i=1;i<=4;i++){const u=i===1?'commanders/year':`commanders/year-past2years-${i-1}`;let j;try{j=cached(`https://json.edhrec.com/pages/${u}.json`,D+`pop${i}.json`)}catch{break}
  const L=j.container?j.container.json_dict.cardlists.filter(l=>/2years/.test(l.tag||''))[0].cardviews:j.cardviews;pop.push(...L.map(v=>front(v.name)))}
const wanted=[...new Set([...lead,...pop.filter(n=>all.get(n)?.lg)])];console.log('EDHREC pages wanted:',wanted.length);
const queue=wanted.slice();await Promise.all([1,2,3].map(async()=>{while(queue.length)await page(queue.shift())}));
const more={};
for(const n of wanted){const f=D+'edh/'+slug(n)+'.json';if(!fs.existsSync(f))continue;
  const j=JSON.parse(fs.readFileSync(f,'utf8')),c={};let d=0;
  for(const l of j.container?.json_dict?.cardlists||[])for(const v of l.cardviews||[]){const k=front(v.name);if(!all.has(k)||!v.potential_decks)continue;d=Math.max(d,v.potential_decks);c[k]=[+(v.num_decks/v.potential_decks).toFixed(3),+(v.synergy||0).toFixed(2)]}
  if(d)(names.has(n)?edh:more)[n]={d,c}}
// --- combos
// combos.mjs downloads them all. Keep the most played ones, plus every one you own all but one piece of.
// q: pieces described only by kind, such as "any sacrifice outlet". Those are listed but never counted as a sure win.
execFileSync('node',[here+'/combos.mjs'],{cwd:here,stdio:'inherit'});
const everyCombo=(await import('./extras.mjs')).default(fs.readdirSync(D+'combos').sort((a,b)=>parseInt(a)-parseInt(b)).flatMap(f=>JSON.parse(fs.readFileSync(D+'combos/'+f,'utf8'))));const seen=new Set();
const combos=everyCombo.filter((x,i)=>{if(seen.has(x.id)||!x.c.every(n=>all.has(n)&&!all.get(n).ban))return false;seen.add(x.id);x.miss=x.c.filter(n=>!names.has(n)).length;const full=!x.q.length&&x.c.length>1;return full&&x.c.length<5&&i<12000||full&&x.c.length<=6&&x.miss<=1||x.q.length&&x.miss===0});
// --- output
const pay=(await import('./pay.mjs')).default,{feelOf,worldsOf}=await import('./feel.mjs');
// show the rarity of the printings you own, which can differ from the one Scryfall lists first
for(const n in rar)if(all.has(n))all.get(n).y=[...'curmsb'].filter(x=>rar[n].has(x)).join('');
const fixes=(await import('./fixes.mjs')).default;for(const[n,f]of Object.entries(fixes))if(all.has(n))f(all.get(n));
const keep=new Set(names);for(const e of Object.values(edh))Object.keys(e.c).forEach(n=>keep.add(n));for(const e of Object.values(more))Object.keys(e.c).forEach(n=>keep.add(n));for(const x of combos)x.c.forEach(n=>keep.add(n));
for(const c of all.values())if((c.r||1e9)<=14000||c.lg)keep.add(c.n);
const lines=a=>'[\n'+a.map(x=>JSON.stringify(x)).join(',\n')+'\n]\n';
const text=c=>(c.oracle_text??(c.card_faces||[]).map(f=>f.name+': '+(f.oracle_text||'')).join('\n//\n'));
for(const n of keep)if(rawBy.has(n)&&all.has(n)){const p=pay(text(rawBy.get(n)),all.get(n).c);if(p.length)all.get(n).pay=p;
  const fe=feelOf(text(rawBy.get(n))),wo=worldsOf([rawBy.get(n).set_name,...(sets[n]||[])]);if(fe.length)all.get(n).s=fe;if(wo.length)all.get(n).o=wo;
  // winning off an empty library, as opposed to other alternative wins such as Approach of the Second Sun
  if(all.get(n).lab&&(/combat damage/i.test(text(rawBy.get(n)))||!/library (has|with) no cards|no cards in (your|it)|number of cards in your library/i.test(text(rawBy.get(n)))))delete all.get(n).lab}
fs.writeFileSync(O+'cards.json',lines([...keep].map(n=>all.get(n)).filter(Boolean)));
fs.writeFileSync(O+'edhrec.json',lines(Object.entries(edh).map(([n,e])=>({n,d:e.d,c:e.c}))));
fs.writeFileSync(O+'edhrec2.json',lines(Object.entries(more).map(([n,e])=>({n,d:e.d,c:e.c}))));
fs.writeFileSync(O+'texts.json',lines([...keep].filter(n=>rawBy.has(n)).map(n=>({n,x:text(rawBy.get(n))}))));
// only a few results are kept, so the ones that win, or that a payoff card can turn into a win, go first
await import('./app/engine.js');const weight=r=>Engine.WINRES.test(r)?2:/death|sacrifice|(creature|artifact) (ETB|LTB)|landfall|mana/i.test(r)?1:0;
fs.writeFileSync(O+'combos.json',lines(combos.map(({c,m,r,id,q,z})=>({c,m,r:r.slice().sort((a,b)=>weight(b)-weight(a)).filter((r,i)=>i<5||i<8&&weight(r)),id,...(q.length?{q}:{}),...(z.length?{z}:{})}))));
fs.writeFileSync(O+'combotext.json',lines(combos.filter(x=>x.miss<=1).map(({id,d,n})=>({id,d,...(n?{n}:{})}))));
fs.writeFileSync(O+'binder.json',lines(Object.entries(own).map(([n,q])=>({n,q}))));
fs.writeFileSync(O+'decks.json',lines(decks));
fs.writeFileSync(O+'meta.json',JSON.stringify([{date:new Date().toISOString().slice(0,10),cards:keep.size,combos:combos.length,leaders:lead.length}]));
for(const f of fs.readdirSync(here+'/app'))fs.copyFileSync(here+'/app/'+f,O+f);
for(const f of fs.readdirSync(O))console.log(f,(fs.statSync(O+f).size/1024|0)+' KB');
