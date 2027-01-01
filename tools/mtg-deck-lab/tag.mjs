// Turns a Scryfall card into the compact record the simulator and deck builder use.
// Effects are [trigger, kind, amount, extra]:
//   trigger  E enters/resolves · U each of your turns · L land enters · C:<filter> you cast · A attacks/connects
//            D creature dies · N:<filter> permanent of yours enters · T:<mana> activated once a turn
//   kind     draw tok drain hit ramp count team treasure tutor rean mill life loot
//   amount   a number, 'X' (spend spare mana) or '#artifact' (count of that permanent type)
const W={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,x:'X',that:'X'};
const num=s=>s==null?1:W[s]??(isNaN(+s)?1:+s);
const N='(a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\\d+)';
const COL='WUBRG';
export const front=n=>n.split(' // ')[0];

let TYPES=null; // creature types, longest first, for triggers that only count one tribe
function filterOf(s){
  const tribe=TYPES&&s.match(TYPES);if(tribe&&!/non-?\w*$/.test(s.slice(0,tribe.index)))return tribe[1];
  if(/two or more card types/.test(s))return'multi';
  if(/instant or sorcery|instant and sorcery/.test(s))return'spell';
  if(/noncreature/.test(s))return'noncreature';
  if(/aura|equipment/.test(s))return'gear';
  for(const t of['artifact','enchantment','creature','land','legendary','historic','planeswalker'])if(s.includes(t))return t;
  return'any';
}
function trigger(l,spell){
  const m=l.match(/^(?:[\w' ]+ — )?((?:when|whenever|at) [^,]*(?:, [^,]*(?:enters|attacks|dies))?),/);
  if(!m){
    const a=l.match(/^([^:"]*):/);
    if(a&&/\{|sacrifice|discard|pay/.test(a[1])){
      if(/pay ([89]|\d\d) life|(sacrifice|tap) (five|six|seven|ten)/.test(a[1])||/activate only if/.test(l))return null;
      let mana=0;for(const x of a[1].matchAll(/\{([^}]+)\}/g))mana+=/^\d+$/.test(x[1])?+x[1]:x[1]==='t'||x[1]==='q'?0:1;
      if(/sacrifice (~|this)/.test(a[1]))return/search your library[^.]*land[^.]*battlefield/.test(l)?(mana?'T:'+mana+':self':'E'):null; // fetch creatures: crack them at once
      if(/sacrifice (a|another) creature/.test(a[1]))return'T:'+(mana||0)+':sac';
      return'T:'+mana;
    }
    return spell?'E':null;
  }
  const t=m[1];
  // thresholds we cannot check: assume they are not met
  if(/\bif [^.,]*(five|six|seven|eight|nine|ten|twenty|thirteen|fifteen|\d\d|no cards|another player)/.test(l))return null;
  if(/attacks? (you|one of your)|opponent controls attack/.test(t))return null;
  if(/equipped creature dies/.test(t))return'T:1:sac';
  if(/cast (a|an|your) [^,]*(from (your|a) graveyard|from exile|from anywhere)|(second|third) (spell|card)/.test(t))return'U';
  if(/opponent/.test(t)&&!/damage|dies|attack/.test(t))return/casts|draws/.test(t)?'U':null;
  if(/^at the beginning/.test(t))return/opponent/.test(t)?null:'U';
  if(/landfall/.test(l)||/\blands? (?:you control )?enters?/.test(t))return'L';
  if(/(~|this [\w ]+?) (?:or another [^,]*)?enters/.test(t))return/or another/.test(t)?'N:'+filterOf(t.replace(/this creature/,'')):'E';
  if(/you (cast|play)/.test(t))return'C:'+filterOf(t);
  if(/enters/.test(t))return'N:'+filterOf(t);
  if(/(another|a|one or more)[^,]*dies|creature.*put into .*graveyard/.test(t))return'D';
  if(/attack|combat damage/.test(t))return'A';
  return null;
}
function amount(l,re){
  const m=l.match(re);if(!m)return null;
  const tail=l.slice(m.index,m.index+m[0].length+90);
  const c=tail.match(/(?:for each|equal to the (?:total )?number of) (?:other |attacking |nontoken )?(artifact|creature|land|enchantment|aura|equipment)s?\b/);
  return c?'#'+c[1]:num(m[1]);
}
function effects(l,t,out){
  const add=(k,n,x)=>{if(n!=null)out.push(x==null?[t,k,n]:[t,k,n,x])};
  const opp=/(each|target) opponent draws|that player draws/.test(l);
  if(!opp){let n=amount(l,new RegExp('(?:you )?(?:may )?draws? '+N+'? ?(?:additional )?cards?'));
    if(n!=null){const d=l.match(new RegExp('discard '+N+' card|put '+N+' cards? from your hand on'));
      if(d&&typeof n==='number')n=Math.max(0,n-num(d[1]||d[2]));add(n?'draw':'loot',n||1)}
    else if(/put (one|two|that card|them|it|all|any number)[^.]* into your hand/.test(l)&&/(reveal|look at|exile|mill)/.test(l)&&!/search/.test(l))add('draw',/put two/.test(l)?2:1);}
  const tk=l.match(new RegExp('creates? '+N+'?[^.]*?(\\d+|x)/(\\d+|x)[^.]*?tokens?'));
  if(tk){const c=l.match(/tokens?[^.]*for each (?:other )?(artifact|creature|land|enchantment)/);add('tok',c?'#'+c[1]:num(tk[1]),[num(tk[2])==='X'?3:num(tk[2]),/flying/.test(l)?1:0])}
  const tr=l.match(new RegExp('creates? '+N+'?[^.]*treasure tokens?'));if(tr)add('treasure',num(tr[1]));
  if(/unless/.test(l)){}
  else if(/each opponent loses|each opponent[^.]*loses|deals? (\d+|x) damage to each (opponent|player)|each player loses/.test(l)){
    const n=amount(l,new RegExp('(?:loses|deals?) '+N));add('drain',n)}
  else if(/(any target|target (player|opponent)|that player)/.test(l)&&/(loses|deals?) (\d+|x)/.test(l))add('hit',amount(l,new RegExp('(?:loses|deals?) '+N)));
  const land=/(land|forest|plains|island|swamp|mountain)/;
  const s=l.match(/search your library for ([^.]*)/);
  if(s){
    if(land.test(s[1])&&/onto the battlefield/.test(l))add('ramp',/up to two|two basic|up to two/.test(s[1])&&!/other into your hand/.test(l)?2:/up to three/.test(s[1])?3:/up to x|x basic|x land/.test(s[1])?'X':1);
    else if(land.test(s[1])&&!/card,|nonland/.test(s[1]))add('loot',1);
    else if(!/opponent/.test(s[1])){const ty=['artifact','enchantment','aura','equipment','instant','creature'].find(x=>s[1].includes(x));
      add('tutor',ty||'any',/into your graveyard/.test(l)?'gy':/onto the battlefield/.test(l)?'bf':/on top/.test(l)?'top':'hand')}
  }
  if(!s&&/put [^.]*lands? cards? [^.]*onto the battlefield|until you reveal a land card[^.]*\.[^.]*onto the battlefield/.test(l))add('ramp',1);
  if(!/\{t\}/.test(l)&&t&&t[0]==='L'&&/\badd /.test(l))add('treasure',1);
  if(/return (?:up to \w+ )?(?:target|a) [^.]*(creature|permanent|artifact|enchantment)[^.]* from (?:your|a) graveyard to the battlefield|put target creature card from a graveyard onto the battlefield/.test(l))add('rean',/artifact (?!creature)/.test(l)&&!/creature/.test(l)?'artifact':/enchantment/.test(l)?'enchantment':/artifact/.test(l)?'artifact':'creature');
  const c=l.match(new RegExp('put '+N+' \\+1/\\+1 counters? on (each|~|it\\b|this|target|another|up to|all)'));
  if(c)add(c[2]==='each'||c[2]==='all'?'team':'count',num(c[1]));
  const ml=l.match(new RegExp('\\bmills? '+N));if(ml&&!/opponent|target player|enchanted player|that player/.test(l))add('mill',num(ml[1]));
  const gl=l.match(new RegExp('you gain '+N+' life'));if(gl)add('life',num(gl[1]));
}
const THEMES={ // theme: [what marks a payoff, what marks an enabler]
  artifacts:[/artifacts? (you control|spell|card)|affinity for artifacts|noncreature artifact/,c=>/Artifact/.test(c.t)],
  enchantments:[/enchantments? (you control|spell|card)|constellation|eerie/,c=>/Enchantment/.test(c.t)],
  auras:[/\baura|enchanted creature you control|modified creature/,c=>/Aura/.test(c.t)],
  equipment:[/equipment|equipped creature you|modified creature/,c=>/Equipment/.test(c.t)],
  landfall:[/landfall|whenever a land|lands? you control enter|additional land|play lands? from/,(c,o)=>c.f.some(e=>e[1]==='ramp')||/additional land|lands? from your graveyard/.test(o)],
  tokens:[/creature tokens?|tokens? you control|populate|creatures you control get/,c=>c.f.some(e=>e[1]==='tok')],
  sacrifice:[/whenever [^.]*(dies|sacrifice)|sacrifice (a|another) (creature|permanent|artifact)/,(c,o)=>/sacrifice (a|another)|when[^.]*~ dies|create/.test(o)],
  graveyard:[/graveyard|escape|flashback|delirium|threshold|undergrowth/,(c,o)=>/\bmill|graveyard|surveil|discard/.test(o)],
  counters:[/\+1\/\+1 counter|proliferate/,(c,o)=>/\+1\/\+1 counter|proliferate/.test(o)],
  lifegain:[/gain(ed|s)? (\w+ )?life|whenever you gain/,(c,o)=>/gain|lifelink/.test(o)],
  spells:[/instant (or|and) sorcery|noncreature spell|magecraft|prowess/,c=>/Instant|Sorcery/.test(c.t)],
  draw:[/whenever you draw|second card|cards? in your hand/,c=>c.f.some(e=>e[1]==='draw')],
  discard:[/discards?/,(c,o)=>/discard/.test(o)],
  mill:[/\bmills?\b/,(c,o)=>/\bmill/.test(o)],
  combat:[/whenever [^.]*attacks?|combat damage|double strike/,(c,o)=>/attack|haste|double strike|unblockable|can't be blocked/.test(o)],
  blink:[/exile [^.]*(you control|another)[^.]*return (it|that card|them)|permanent entering[^.]*triggers|leaves the battlefield/,(c,o)=>/exile [^.]*return (it|that card|them)/.test(o)||/Creature/.test(c.t)&&c.f.some(e=>e[0]==='E')],
  voltron:[/\baura|equipment|commander damage/,c=>!!c.ge||c.R.includes('protect')],
  flying:[/with flying/,(c,o)=>/Creature/.test(c.t)&&/flying/.test(o)],
  legends:[/legendary (creature|permanent|spell)|historic/,c=>/Legendary/.test(c.t)],
};
export const MLD=/destroy all lands|destroy all nonbasic|sacrifices? (three|four|five|six|x|all) lands|each player sacrifices all lands|lands don't untap|players can't untap more than|return all lands|nonbasic lands are mountains/;

export function tag(s,types){
  TYPES||=new RegExp('\\b('+types.map(x=>x.toLowerCase()).filter(x=>x.length>2).sort((a,b)=>b.length-a.length).join('|')+')s?\\b');
  const faces=s.card_faces&&!s.oracle_text?s.card_faces:[s];
  const f0=faces[0],nm=front(s.name),short=nm.split(',')[0];
  const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const clean=x=>(x||'').replace(/\([^)]*\)/g,'').replace(new RegExp([nm,short,...(/Legendary/.test(f0.type_line||s.type_line)?[nm.replace(/^The /,'').split(/,| the | of |'s /)[0]]:[])].filter(x=>x.length>2).map(esc).join('|'),'g'),'~').toLowerCase().replace(/this (creature|artifact|enchantment|land|aura|equipment|vehicle|permanent)/g,'~');
  const o=clean(f0.oracle_text),T=f0.type_line||s.type_line,land=/Land/.test(T),spell=/Instant|Sorcery/.test(T),cr=/Creature/.test(T);
  const c={n:nm,c:f0.mana_cost||'',v:s.cmc||0,t:T.replace('—','-'),ci:(s.color_identity||[]).join(''),f:[]};
  const cl=(f0.colors||s.colors||[]).join('');if(cl)c.cl=cl;c.y=s.rarity[0];
  if(s.edhrec_rank)c.r=s.edhrec_rank;
  const pr=+(s.prices?.eur||s.prices?.eur_foil||0)||+(s.prices?.usd||0);if(pr)c.e=pr;
  if(s.game_changer)c.g=1;
  if(f0.power!=null){c.p=isNaN(+f0.power)?'#'+(o.match(/power[^.]*equal to the number of (?:[\w ]*?)(artifact|creature|land|enchantment)/)?.[1]||'creature'):+f0.power}
  for(const l of o.split('\n')){
    const t=trigger(l,spell);if(!t)continue;
    if(/add (\{|one mana|two mana|three mana|x mana|an amount)/.test(l)&&t[0]==='T')continue;
    const a0=c.f.length;effects(l,t,c.f);
    // "where X is the number of ..." becomes a live count; other X amounts on repeatable effects are kept modest
    const wx=l.match(/x is (?:the )?(?:total )?number of ([^.]*)/),per=wx&&(/opponent|counter|hand|graveyard|turn/.test(wx[1])?null:['artifact','enchantment','land','creature'].find(k=>wx[1].includes(k))||(TYPES.test(wx[1])?'creature':null));
    for(const e of c.f.slice(a0))if(e[2]==='X'){if(per)e[2]='#'+per;else if(t!=='E')e[2]=2;else if(!/\{X\}/.test(f0.mana_cost||''))e[2]=3}
    if(t==='E'&&/^whenever[^,]*enters or attacks/.test(l))for(const e of c.f.slice(a0))c.f.push(['A',...e.slice(1)]);
  }
  // cycling/mana/evergreen keywords
  const kw=s.keywords||[],has=k=>new RegExp('(^|, |\\n)'+k+'(,|$|\\n| )','m').test(o);
  if(cr){let k='';if(has('haste'))k+='h';if(has('double strike'))k+='d';if(/flying|menace|trample|can't be blocked|shadow|fear|intimidate|skulk|horsemanship/.test(o.split('\n').filter(l=>!/:|,.*create|token/.test(l)).join('\n')))k+='e';if(/indestructible|hexproof|shroud|ward/.test(o.split('\n')[0]))k+='p';if(k)c.k=k}
  // mana production
  const mk=x=>{let b=0;for(const m of x.matchAll(/\{([wubrg])\}/g))b|=1<<COL.indexOf(m[1].toUpperCase());if(/any (one )?color|any type|any combination|chosen color/.test(x))b=31;return b};
  const produced=(s.produced_mana||[]).reduce((b,m)=>COL.includes(m)?b|1<<COL.indexOf(m):b,0);
  const ml=o.split('\n').filter(l=>/\badd\b/.test(l)&&/\{t\}[^:]*:/.test(l));
  if(ml.length&&!spell){
    let n=1,b=0;for(const l of ml){const a=l.split(/\badd\b/)[1].split('.')[0];const g=a.split(/ or /)[0].match(/\{[wubrgc]\}/g);const w=a.match(/(two|three|four|five) mana/);
      n=Math.max(n,w?num(w[1]):g&&!/,/.test(a)?g.length:1);b|=mk(a);
      const e=l.match(/for each (?:other )?(artifact|creature|land|enchantment)/);if(e)n='#'+e[1];
      if(/number of enchantments/.test(l))n='#enchantment'}
    const cost=ml[0].match(/^\{(\d)\}, ?\{t\}/);if(cost&&typeof n==='number'){n=Math.max(1,n-cost[1])}
    c.m=[n,b||produced||(land?0:0)];
  }else if(land){c.m=[1,produced]}
  else if(cr&&/\{t\}: untap target (forest|land)/.test(o))c.m=[1,16];
  else if(/enchant land/.test(o)&&/additional/.test(o)||/whenever you tap a land for mana, add/.test(o))c.m=[1,produced||mk(o)];
  else if(spell&&/\badd \{/.test(o)){const g=(o.split(/\badd\b/)[1].split('.')[0].match(/\{[wubrgc]\}/g)||[]).length;if(g>s.cmc)c.ri=g}
  if(land){
    if(/search your library for [^.]*(land|plains|island|swamp|mountain|forest)[^.]*battlefield/.test(o)){c.m=[1,31];c.f=[];if(/tapped/.test(o.split('search')[1]))c.et=1}
    if(/~ enters tapped/.test(o)&&/you may reveal an? (plains|island|swamp|mountain|forest)/.test(o))c.et=.3;else if(/~ enters tapped(?! unless)/.test(o)&&!/you may pay|if [^.]*, ~ enters tapped/.test(o))c.et=1;else if(/if you don't, ~ enters tapped/.test(o)&&!/you may pay/.test(o))c.et=.7;else if(/^if you control[^.]*, ~ enters tapped/m.test(o))c.et=.6;else if(/enters tapped unless/.test(o)&&!/opponents|basic|control (a|an|two or more) /.test(o))c.et=/two or fewer/.test(o)?.4:.8; // fast lands are untapped when it matters
    c.f=c.f.filter(e=>e[0]!=='T:0');
    if(/enters tapped unless/.test(o)&&/control an? (?!plains|island|swamp|mountain|forest|basic)/.test(o))c.et=/control an? (legendary|creature|artifact|commander)/.test(o)?.3:1;
    if(/mana of any color among|any (color|type) that a gate|, pay \{e\}[^:]*: add|activate only if you control an? (?!plains|island|swamp|mountain|forest)/.test(o))c.lim=1;
    if(/destroy target/.test(o)&&/search their library|search your library/.test(o)||/activate only if [^.]*entered this turn/.test(o)&&/any color/.test(o))c.m=[1,produced&&/any color/.test(o)?0:mk(o)],c.et=0;
    // Colours that only pay for certain spells, or that cost a mana to make one, aren't real colour sources
    if(c.m&&/\badd\b/.test(o)&&!/search your library for [^.]*(land|plains|island|swamp|mountain|forest)[^.]*battlefield/.test(o)){const ls=String(f0.oracle_text||'').toLowerCase().split('\n').filter(l=>/\badd\b/.test(l)),poor=l=>/spend this mana only/.test(l)||/\{t\}, (tap|sacrifice|exile|discard|return|put)[^:]*: add/.test(l)||/^(?:[^:]*, )?\{([1-9]|[wubrg])\}[^:]*\{t\}[^:]*: add (one mana|\{[wubrgc]\}( or \{[wubrgc]\}|, [^.]*)?\.)/.test(l);
      if(ls.length&&ls.some(poor)){let b=0;for(const l of ls)if(!poor(l)||/chosen type|creature spell/.test(l)){if(/any (one )?color|any type/.test(l))b=31;for(const k of l.split(/\badd\b/)[1]?.match(/\{[wubrg]\}/g)||[])b|=1<<'wubrg'.indexOf(k[1])}for(const[t,k]of[['plains',0],['island',1],['swamp',2],['mountain',3],['forest',4]])if(new RegExp(t,'i').test(s.type_line))b|=1<<k;if(ls.some(l=>/chosen type|creature spell/.test(l)&&poor(l)))c.lim=1;c.m=[c.m[0],b]}}
  }
  for(const f of faces.slice(1))if(/Land/.test(f.type_line||'')&&!land){c.ml=[/enters tapped/.test(clean(f.oracle_text))?1:0,(s.produced_mana||[]).reduce((b,m)=>COL.includes(m)?b|1<<COL.indexOf(m):b,0)]}
  // static boosts
  const an=o.match(/(?:^|\n)(?:other )?(?:\w+ )?creatures you control (?:get|have) \+(\d+|x)\/\+/);if(an&&!spell)c.an=num(an[1])==='X'?2:num(an[1]);
  const ov=o.match(/creatures you control get \+(\d+|x)\/\+\S+[^.]*until end of turn/);if(ov&&!an?.index)c.ov=num(ov[1])==='X'?'#creature':num(ov[1]);if(c.ov&&spell)delete c.an;
  const ge=/Aura|Equipment/.test(T)&&!/enchant (land|artifact|player|planeswalker)/.test(o)&&!/can't attack|loses all|doesn't untap/.test(o);
  if(ge){const g=o.match(/(?:enchanted|equipped) creature gets \+(\d+|x)\/\+(\d+|x)( for each ([^.]*))?/);let p=g?num(g[1]):0;
    if(g&&g[3]){const q=['artifact','creature','land','aura','enchantment','equipment'].find(x=>g[4].includes(x));p=q?'#'+q:2}else if(g&&p==='X')p=3;
    c.ge=[p,/double strike/.test(o)?1:0,/Equipment/.test(T)?num(o.match(/equip \{(\d+)\}/)?.[1]??'2'):0,/flying|can't be blocked|trample|menace|protection/.test(o)?1:0];if(/whenever (enchanted|equipped) creature (attacks|deals)/.test(o)&&!c.f.some(e=>e[0]==='A'))c.f.push(['A','draw',0])}
  if(/take an extra turn|takes? an extra turn/.test(o))c.xt=1;
  if(/additional combat phase/.test(o))c.xc=1;
  if(/additional lands? on each|an additional land/.test(o)&&!spell)c.el=/two additional/.test(o)?2:1;
  const red=o.match(/(?:^|\n)([\w ]*?)spells you cast (?:of the chosen type )?cost \{(\d)\} less/);if(red){const k=red[1].match(/\b(white|blue|black|red|green)\b/);c.cr=[k?'pip'+{white:0,blue:1,black:2,red:3,green:4}[k[1]]:filterOf(red[1]),+red[2]]}
  if(/you win the game/.test(o)&&/library|no cards/.test(o))c.lab=1;
  // roles
  const R=[];const t0=c.f;
  if(land)R.push('land');
  if(!land&&(c.m||c.ri||c.el||t0.some(e=>e[1]==='ramp'||e[1]==='treasure')||(c.cr&&c.cr[1])))R.push('ramp');
  if(!land&&t0.some(e=>e[1]==='draw'))R.push('draw');
  if(!land&&t0.some(e=>e[1]==='tutor'))R.push('tutor');
  if(/destroy all|exile all|all creatures get -|each player sacrifices (thirteen|all|\w+ creatures)|each creature deals|destroy each|damage to each creature|return all[^.]*to (their|its) owner/.test(o))R.push('wipe');
  else if(!land&&(/(destroy|exile) (up to \w+ )?(another )?target (?!card|player|opponent)[^.]*(creature|permanent|artifact|enchantment|planeswalker)/.test(o)||/target creature gets -\d|damage to (any target|target creature)|fights? |return target [^.]*to (its|their) owner|enchanted (creature|permanent)[^.]*(loses all|can't attack)|target player sacrifices|opponent sacrifices/.test(o))&&!/target [^.]* you control[^.]*return/.test(o))R.push('removal');
  if(/counter target/.test(o))R.push('counter');
  if(!land&&(/(gains?|have|has) [^.]*(hexproof|indestructible|protection from|shroud)|phases? out|prevent all/.test(o)))R.push('protect');
  if(t0.some(e=>e[1]==='rean')||/return [^.]*from your graveyard to (your hand|the battlefield)/.test(o))R.push('recur');
  if(c.an||c.ov||c.xc||t0.some(e=>['drain','hit','team'].includes(e[1]))||typeof c.p==='number'&&c.p>=5||c.lab)R.push('threat');
  c.R=R;
  if(MLD.test(o))c.mld=1;
  // themes: w = wants, h = has
  const w=[],h=[];for(const[k,[a,b]]of Object.entries(THEMES)){if(a.test(o))w.push(k);if(b(c,o))h.push(k)}
  const sub=(T.split('—')[1]||'').trim().split(/\s+/).filter(Boolean);
  const tribes=types.filter(x=>new RegExp('\\b'+x.toLowerCase()+'(s|es)?\\b').test(o.replace(/create[^.]*token[^.]*/g,'')));
  if(tribes.length)c.tr=tribes;if(w.length)c.w=w;if(h.length)c.h=h;
  if(/Legendary/.test(T)&&(cr||/can be your commander/.test(o)||/Background/.test(T)&&0||(/Vehicle|Spacecraft/.test(T)&&f0.power!=null)))c.lg=1;
  if(/partner with|(^|\n)partner|choose a background|friends forever|doctor's companion/.test((f0.oracle_text||'').toLowerCase()))c.pa=1;
  if(/a deck can have any number/.test(o))c.any=1;
  if(!c.f.length)delete c.f;
  return c;
}
