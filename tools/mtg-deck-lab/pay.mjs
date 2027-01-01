// Which endless event a card turns into a win, read from its rules text.
// D: a creature of yours dies. AD: an artifact of yours goes to the graveyard. N / AN: a creature / an artifact of yours enters. M: it turns endless mana into damage. 
const HURT=/(each opponent|target opponent|target player|any target|that player|an opponent|its controller)[^.]*\b(loses?|mills?)\b|deals? [^.]*damage (equal [^.]*)?to (any target|each opponent|target (player|opponent)|any other target|that player)|deals? [^.]*damage to [^.]*opponent/i;
// an X spell aimed at players. One that hits everybody equally, or only you, is no win.
const XHURT=/(deals?|loses?) (twice |five times )?X (damage|life)/i,AIM=/(each opponent|target opponent|target player|each other player) loses? X|X damage (divided (evenly, rounded down, among|as you choose among) any number of targets(?! )|to (any target|each opponent|target (player|opponent)|each of up to (X|two|three) targets|each of them))/i;
export default function pay(text,cost=''){const out=new Set();
  if(/\{X\}/.test(cost)&&XHURT.test(text)&&AIM.test(text)||/^Walking Ballista|counter from this creature: It deals 1 damage to any target/m.test(text)&&/\{X\}/.test(cost))out.add('M');
  for(const raw of text.split('\n')){const l=raw.replace(/\([^)]*\)/g,'').replace(/^[^.]{0,40} — /,'');const m=l.match(/^(?:[^:]{0,40}: )?when(?:ever)? (.*?), (.*)$/i);if(!m||!/^(?:[^:]{0,40}: )?whenever/i.test(l))continue;
    // the condition itself can hold commas, so look for the event before the first verb that hurts
    const h=l.search(/,[^,]*\b(loses?|deals?|mills?)\b/i),when=h>0?l.slice(0,h):m[1],then=h>0?l.slice(h+1):m[2];
    if(!HURT.test(then)||/only once each turn|nontoken|for the first time|you may pay|from your graveyard, that|difference between|number of cards in|gains "|enters this turn|unless that player/i.test(l)||/mills? /.test(then)&&!/opponent|player/.test(then)||/combat|first|you pay|face down|nonartifact|equipped|enchanted|snow|warrior|ultron|with (power|toughness|mana)/i.test(when)||/opponents? controls?|your opponents|an opponent|token/i.test(when)||/that player/i.test(then)&&!/target player|each/i.test(then))continue;
    const art=/\bartifacts?\b/i.test(when),cr=/\bcreatures?\b|\bpermanents?\b/i.test(when),typed=/(another|a|an|other) (?!creature|permanent|artifact|nonland)[\w-]+( creature| you control| dies| enters)/i.test(when)&&!/(another|a|other) (creature|permanent)/i.test(when);
    if(typed||/^whenever (this|~)[^,]*$/i.test(when)&&!/ or (another|a) /i.test(when))continue;
    if(/\bdies?\b|put into (a|your) graveyard from the battlefield|put into a graveyard from anywhere/i.test(when)){if(cr)out.add('D');if(art)out.add('AD')}
    if(/\benters?\b/i.test(when)){if(cr)out.add('N');if(art)out.add('AN')}}
  return[...out]}
