// Drives the built app in Chromium and checks the main flows.
import{createRequire}from'node:module';import http from'node:http';import fs from'node:fs';const{chromium}=createRequire(import.meta.url)('playwright');
const out=process.argv[2],srv=http.createServer((q,r)=>{const f='dist/'+(q.url.split('?')[0].slice(1)||'index.html');if(!fs.existsSync(f)){r.writeHead(404).end();return}r.writeHead(200,{'content-type':f.endsWith('html')?'text/html':f.endsWith('js')?'text/javascript':f.endsWith('css')?'text/css':'application/json'});fs.createReadStream(f).pipe(r)}).listen(0);
const U='http://localhost:'+srv.address().port+'/',b=await chromium.launch(),ck=(n,v)=>console.log(v?'ok  ':'FAIL',n,v===true?'':v);
if(process.argv[3]==='mobile'){const m=await b.newPage({viewport:{width:375,height:800},colorScheme:'dark'});await m.goto(U);await m.waitForFunction(()=>document.querySelectorAll('#built .strip span[title]').length===44,null,{timeout:60000});await m.screenshot({path:out+'/m1.png'});
for(const h of['decks','suggest','collection','deck-tatyova-benthic-druid']){await m.evaluate(h=>location.hash=h,h);await m.waitForTimeout(1500);ck('no overflow '+h,await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
await m.screenshot({path:out+'/m2.png'});await b.close();srv.close();process.exit()}
if(process.argv[3]==='db'){ // stand-in for shared storage: frozen snapshots, late answer
const d=await b.newPage();d.on('pageerror',e=>console.log('PAGEERROR',e.message));
await d.addInitScript(()=>{const S=JSON.parse(sessionStorage.S||'{}'),L=[];const snap=k=>({id:k.split('/').pop(),exists:k in S,metadata:{fromCache:false},data:()=>Object.freeze({...S[k]})});const all=c=>({metadata:{fromCache:false},docs:Object.keys(S).filter(k=>k.startsWith(c+'/')).map(snap)});const emit=()=>{sessionStorage.S=JSON.stringify(S);L.forEach(f=>f())};
const db={doc:k=>({set:async v=>{S[k]=v;emit()},delete:async()=>{delete S[k];emit()},onSnapshot:f=>{const g=()=>f(snap(k));L.push(g);setTimeout(g,300)}}),collection:c=>({onSnapshot:f=>{const g=()=>f(all(c));L.push(g);setTimeout(g,500)}})};window.claude={use:async n=>n==='db'?db:null}});
await d.goto(U+'#idea-brago-king-eternal');await d.waitForSelector('#brk h2');await d.waitForTimeout(900);ck('db note clear',await d.locator('#note').isHidden());await d.click('[data-act=build]');await d.waitForFunction(()=>location.hash.startsWith('#deck-'));
await d.reload();await d.waitForTimeout(3500);ck('db deck survives reload',await d.textContent('h1'));await d.evaluate(()=>location.hash='decks');await d.waitForTimeout(600);ck('db 5 decks',await d.locator('#built a').count()===5);
await d.click('summary');await d.fill('#paste','1 Krenko, Mob Boss (X) 1\n1 Sol Ring\n98 Mountain');await d.check('#srcs');await d.click('[data-act=paste]');await d.waitForTimeout(900);ck('pasted deck',await d.textContent('h1'));
await d.fill('#addc','Lightning Bolt');await d.click('#addf button');await d.waitForTimeout(500);ck('add card + size warning',(await d.textContent('main')).includes('101 cards instead of 100'));
await b.close();srv.close();process.exit()}
const p=await b.newPage({viewport:{width:1200,height:900}});p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.on('console',m=>m.type()==='error'&&!/ERR_|Failed to load/.test(m.text())&&console.log('console',m.text()));
await p.goto(U);await p.waitForFunction(()=>document.querySelectorAll('#built .strip span[title]').length===44,null,{timeout:60000});await p.waitForFunction(()=>document.querySelector('#next a'));await p.screenshot({path:out+'/home.png',fullPage:true});
const nums=()=>p.evaluate(()=>[...document.querySelectorAll('#nums b,.nums b')].map(x=>x.textContent));
const go=async h=>{await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(250)};
await go('collection');const c0=await nums();await p.screenshot({path:out+'/coll.png'});
await go('suggest');const t=Date.now();await p.waitForFunction(()=>/each goldfished/.test(document.querySelector('#prog')?.textContent),null,{timeout:120000});console.log('all ideas in',Date.now()-t,'ms more');await p.screenshot({path:out+'/suggest.png'});
await p.click('#ideas a');await p.waitForSelector('#brk h2');await p.screenshot({path:out+'/idea.png',fullPage:true});
await p.click('[data-act=build]');await p.waitForFunction(()=>location.hash.startsWith('#deck-'));ck('built',await p.textContent('#toast'));
await go('collection');const c1=await nums();ck('free fell by deck size',c0[0]===c1[0]&&+c0[2].replace(',','')-+c1[2].replace(',',''));
await go('suggest');await p.waitForTimeout(1500);ck('built commander no longer suggested',!(await p.textContent('#ideas')).includes('Auntie Ool'));
await go('decks');await p.waitForTimeout(800);ck('5 decks',await p.locator('#built a').count()===5);
await go('deck-sharuum-the-hegemon');await p.waitForSelector('#brk h2');await p.check('#sw0');await p.check('#sw1');await p.click('[data-act=test]');await p.waitForSelector('#cmp h3');ck('compare',await p.textContent('#cmp h3'));await p.screenshot({path:out+'/deck.png',fullPage:true});
const add=await p.evaluate(()=>document.querySelector('#ups .swap a').textContent);await p.click('[data-act=apply]');await p.waitForTimeout(500);ck('swap applied',(await p.textContent('.cards')).includes(add));ck('still 100',(await p.textContent('.cards')).length>0&&(await p.evaluate(()=>[...document.querySelectorAll('h2')].some(h=>h.textContent.startsWith('100 cards')))));
await p.click('#toast button');await p.waitForTimeout(500);ck('undo',!(await p.evaluate(a=>[...document.querySelectorAll('.card a')].some(x=>x.textContent===a),add)));
await p.click('[data-act=buy][data-v="1"]');await p.waitForTimeout(300);ck('buy list',await p.locator('.swap').count());
await p.reload();await p.waitForSelector('#brk h2');await go('decks');ck('persisted',await p.locator('#built a').count()===5);
await go('deck-auntie-ool-cursewretch');await p.click('[data-act=dismantle]');await p.click('dialog .go');await p.waitForTimeout(400);await go('collection');ck('dismantle restores',JSON.stringify(await nums())===JSON.stringify(c0));
if(process.argv[3]){await p.setInputFiles('#csv',process.argv[3]);await p.click('dialog .go');await p.waitForTimeout(600);ck('re-import same CSV is a no-op',JSON.stringify(await nums())+JSON.stringify(c0))}
await b.close();srv.close();
