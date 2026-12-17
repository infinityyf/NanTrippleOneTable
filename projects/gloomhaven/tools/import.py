"""Read an explicitly supplied archive. Never unzip arbitrary member paths."""
from pathlib import Path
import json,sys,zipfile,re
z=zipfile.ZipFile(sys.argv[1])
base='Gloomhaven_Rulebook/'
def read(f):return json.loads(z.read(base+'data/'+f+'.json'))
def emit(f,d):Path('data/'+f+'.json').write_text(json.dumps(d,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
for d in ['output','data','resources/play','resources/detail','resources/boot']: Path(d).mkdir(exist_ok=True,parents=True)
def copy(f,d):
    if not re.fullmatch('[a-z0-9_./-]+',d) or '..' in d:raise ValueError(d)
    p=Path(d)
    p.parent.mkdir(exist_ok=True,parents=True)
    p.write_bytes(z.read(base+f))
ts=read('classes_17_and_cards')['classes']
ms=read('monsters_and_bosses')['monsters']
items=read('items_goals_and_quests')
ss=read('scenarios_95_complete')['scenarios']
emit('classes',[dict(code=a['code'],name=a['name_cn'],hp=a['hp_by_level_1_to_9'],hand=a['hand_size'],x=[i for i,c in enumerate([q for q in a.get('starter_level1_x_cards',[]) if q['level']!='back']) if c['level']=='X']) for a in ts])
emit('monsters',{a['slug']:dict(name=a['name_cn'],boss=a['is_boss'],levels=list(a['stats_by_level'].values())) for a in ms})
emit('scenarios',[dict(id=a['id'],name=a['name_cn'],area=a['world_map_grid'],tiles=a['map_tiles'],monsters=a['monsters'],unlocks=a['unlocks'],links=a['linked_to'],prereq=a['required_by'],chests=a['treasures'],rewards=a['rewards']) for a in ss])
emit('items',[{k:a.get(k) for k in ['id','cost','count','slot','spent','consumed','minusOne']} for a in items['items']])
emit('config',{k:v for k,v in read('game_rules_config').items() if k in ['campaign_systems','leveling_and_creation','scenario_level_formula']})
for a in ts:copy(a['portrait_asset'],'resources/play/hero/'+a['code'].lower()+'.png')
for a in ms:
    if base+a['portrait_asset'] in z.namelist():copy(a['portrait_asset'],'resources/play/foe/'+a['slug']+'.png')
    else:print('portrait missing',a['slug'])
for n in z.namelist():
    if not n.startswith(base+'assets/') or not n.endswith('.png'):continue
    f=n[len(base):]
    sub=f[7:]
    if sub.startswith(('icons/','map_tiles/','overlays/','cards/attack_modifiers/')):copy(f,'resources/play/'+sub)
    if sub.startswith('scenario_maps/'):copy(f,'resources/detail/'+sub)
    if sub.startswith(('characters/starter_abilities/','monsters/ability_cards/','cards/','characters/perks/')):copy(f,'output/'+sub.lower())
print('archive data copied')
