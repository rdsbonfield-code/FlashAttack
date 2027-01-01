// which cards in each deck finish an endless loop
import{decks}from'./test3.mjs';const E=globalThis.Engine;
for(const d of decks){const{inn}=E.near(d);console.log('>>',d.name,inn.length,'win',inn.filter(x=>x.win).length,'| payoffs',[...new Set(inn.flatMap(x=>x.x.via||[]))].join(', '),'| B'+E.bracket(d).b)}
const s=decks.find(d=>/Sharuum/.test(d.name)),r=E.simulate(s,3000,false,7);console.log('>>',JSON.stringify(r.win))
const P=E.all();console.log('>>',['Marionette Master','Disciple of the Vault','Massacre Wurm','Blood Artist','Rottenmouth Viper','Lead Pipe','Sygg, Wanderwine Wisdom','Impact Tremors','Ultron the Annihilator','Iceberg Cancrix'].map(n=>n+':'+(E.get(n)?.pay||'-')).join(' | '))
