// Cards whose text the tagger cannot read well enough to simulate. Each function edits the compact record.
export default {
  'Rendmaw, Creaking Nest':c=>{c.f=[['E','tok',1,[2,1]],['E','goad',3],['C:multi','tok',1,[2,1]],['C:multi','goad',3]]},
  'The Master of Keys':c=>{c.f=[]}, // X, mill and escape are handled in the engine
  'All That Glitters':c=>{c.ge[0]='#enchantment'},
  'Unfinished Business':c=>{c.f=[['E','rean','creature'],['E','gear',2]]},
  'Mantle of the Ancients':c=>{c.f=[['E','gear',99]];c.ge[0]='#gear'},
  'Thran Power Suit':c=>{c.ge[0]='#gear'},
  "Sage's Reverie":c=>{c.ge[0]='#aura'},
  'Beastmaster Ascension':c=>{c.an=5;c.R=['threat']},
  'Coat of Arms':c=>{c.an=3;c.R=['threat']},
  'Banner of Kinship':c=>{c.an=3;c.R=['threat']},
  'Scute Swarm':c=>{c.f=[['L','tok','#scute',[1,0]]];c.R=['threat']},
  "Druids' Repository":c=>{c.f=[['A','treasure','#creature']];c.R=['ramp']},
  'Call of the Ring':c=>{c.f=[['U','draw',1]];c.R=['draw']},
  'New Frontiers':c=>{c.f=[['E','ramp','X']];c.R=['ramp']},
  'Everflowing Chalice':c=>{c.v=2},
  'Marionette Master':c=>{c.f=[['E','count',3]];c.R=['threat']},
  'Land Tax':c=>{c.f=[['U','loot',1]]},
  'Roil Cartographer':c=>{c.f=[['L','life',1]]},
  "Sphinx's Approach":c=>{c.f=[['E','draw',2]];c.R=['draw']},
  'Lotho, Corrupt Shirriff':c=>{c.f=[['U','treasure',1]];c.R=['ramp']},
  "Light-Paws, Emperor's Voice":c=>{c.f=[['C:aura','tutor','aura','bf','upto']]}, // only for an Aura you cast, and never a dearer one
  'Hulking Metamorph':c=>{c.c='{2}{U}{U}';c.v=4;c.p=3}, // played as its prototype
};
