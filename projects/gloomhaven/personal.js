import {classes,shop} from './catalog.js'
// Region membership is explicit. Several scenarios on the city inset share a grid coordinate.
const regions=[
 [8,11,12,18,23,26,31,35,36,50,51,52,57,58,60,77,78,83,86,88,89,92],
 [3,28,29,38,43,44,48,55,56,59,81,91],
 [19,32,45,49,61,62,68,79],
 [9,13,63,65,73,76,80,82,85],
 [7,14,15,16,24,25,33,34,39,40,41,42,46,54,66,84],
 [17,30,37,47,64,70,74,93]
]
const awards=['PH','QM','QM',null,'SB','SK','BE','BT','SU','SS','SK','DS','NS','EL','BT','SB',null,'BE','DS','NS','SU','EL','SS','PH']
export function personal(h){
 if(h.quest==null||h.quest<0)return null
 const {wins,hunt}=h
 const id=h.quest+510
 const count=ids=>wins.filter(n=>ids.includes(n)).length
 const slain=kind=>hunt[kind]||0
 const progress=(value,goal,unlock)=>({text:value+' / '+goal+(unlock?' · 后续 #'+unlock+' 待核对':''),open:value>=goal?unlock:null,done:!unlock&&value>=goal})
 switch(id){
  case 510:return progress(count([4,5,6,19,53]),3,52)
  case 511:{
   const types=h.bag.map(n=>shop[n-1].slot)
   const required=[[['Body'],2],[['Head'],2],[['Legs'],2],[['One Hand','Two Hands'],3],[['Small Item'],4]]
   return progress(required.reduce((sum,[slots,max])=>sum+Math.min(max,types.filter(k=>slots.includes(k)).length),0),13)
  }
  case 512:return progress(h.gold,200)
  case 513:return progress(slain('forest-imp'),8,59)
  case 514:return progress(h.witness,15)
  case 515:return progress(slain('bandit-guard')+slain('bandit-archer')+slain('bandit-commander')+slain('cultist'),20)
  case 516:return progress(slain('vermling-scout')+slain('vermling-shaman'),15)
  case 517:return progress(Object.keys(hunt).length,20)
  case 518:return progress(wins.length,15)
  case 519:return progress(h.goalMarks,15)
  case 520:return {text:'特殊武器尚未接入'}
  case 521:return progress(count(regions[1]),3,55)
  case 522:return progress(wins.filter(i=>i>=63).length,6)
  case 523:return progress(['flame','frost','wind','earth','night','sun'].filter(k=>slain(k+'-demon')).length,6)
  case 524:return progress(h.elites,20)
  case 525:return progress(h.given,120)
  case 526:return progress(count(regions[0]),4,57)
  case 527:return progress(h.fatigue,12)
  case 528:return progress(h.bossWins.length,4)
  case 529:return progress(count(regions[2]),2,61)
  case 530:return {text:'强化系统尚未接入'}
  case 531:return progress(regions.filter(a=>count(a)>0).length,6)
  case 532:return progress(h.retiredFriends,2)
  case 533:return progress(['ooze','lurker','spitting-drake'].reduce((n,k)=>n+Math.min(3,slain(k)),0),9)
 }
}
export function recordProgress(s,h,win,marks){
 h.goalMarks+=marks
 h.elites+=h.stats.elites
 h.witness+=s.heroes.filter(v=>v!==h&&v.dead).length
 if(h.dead)h.fatigue++
 if(win&&!h.wins.includes(s.id))h.wins.push(s.id)
 if(win&&s.bossKilled&&!h.bossWins.includes(s.id))h.bossWins.push(s.id)
 const id=personal(h)?.open
 if(id&&!s.unlocked.includes(id))s.unlocked.push(id)
}
export function retire(s,h){
 const award=awards[h.quest]
 const name=classes.find(c=>c.code===award)?.name
 const prize=name?name+'（进阶职业暂不可选）':'对应信封或职业待核对'
 s.notes.push(h.name+' 退休 · '+prize)
 s.legacy[h.id]=(s.legacy[h.id]||0)+1
 s.prosperity++
 s.units=s.units.filter(v=>v!==h)
 for(const ally of s.units){
  ally.retiredFriends++
  ally.ready=false
 }
 s.phase='recruit'
}
