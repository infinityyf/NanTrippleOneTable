import {targets,applyEvent} from './events.js'
import {decide} from './bot.js'
import {randomInt} from 'node:crypto'
import {z} from 'zod'
import {ensure} from './runtime.js'
import {board,START,JAIL,settings,cards,decks,rent,player,living,titles,controls,transferable,liquid,path,money,
  describeCard,activeSeat,canOperate,canOffer,canBid,roadEvent,roads,limits,ranking} from './table.js'
import {roleIds} from './characters.js'
const role=z.enum(roleIds)
const seat=z.int().min(1).max(12), index=z.int().min(0).max(board.length-1)
const cash=z.int().min(0).max(999999999), die=z.int().min(1).max(6)
const dice=z.tuple([die,die])
const list=z.array(index).max(board.length)
const cardId=z.int().min(0).max(cards.length-1)
const passes=z.array(cardId).max(2)
const proposal={other:seat,give:list,take:list,pay:cash,ask:cash,giveCards:passes.optional(),takeCards:passes.optional(),redeem:list.optional()}
const opt=(t,fields={})=>z.strictObject({type:z.literal(t),...fields})
const action=z.discriminatedUnion('type',[
  opt('chooseRole',{role}),opt('start',{limit:z.union([0,...limits].map(n=>z.literal(n)))}),
  ...['roll','end','buy','auction','pass','bankrupt','decline','cancel','bail','claim','waive','meter','keep','repay'].map(t=>opt(t)),
  ...['build','sell','mortgage','redeem','clearLot'].map(t=>opt(t,{at:index})),
  opt('useCard',{card:cardId}),opt('bid',{price:cash}),opt('reveal',{target:index.optional()}),opt('offer',proposal),opt('accept',{redeem:list.optional()})
])
const phases=['mode','roll','purchase','end','card','auction','debt','trade','finished','rent','utility','inherit']
const view=z.strictObject({
  players:z.array(z.strictObject({seat,role,at:index,slow:z.int().min(0).max(3),cash,out:z.boolean(),opening:dice,jail:z.int().min(0).max(2).nullable(),passes})).min(2).max(6),
  lands:z.array(z.strictObject({owner:seat.nullable(),level:z.int().min(0).max(5),mortgaged:z.boolean()})).length(board.length),
  chooser:seat.nullable(),round:z.int().positive(),limit:z.int().nonnegative(),winners:z.array(seat).max(6),
  buildAt:index.nullable(),
  streets:z.array(z.strictObject({kind:z.enum(['seal','boom']),until:z.int().positive()}).nullable()).length(roads.length),
  offeredOn:z.int().optional(),
  actor:seat,turn:seat,phase:z.enum(phases),serial:z.int(),turns:z.int(),winner:seat.nullable(),dice:dice.nullable(),
  track:list,card:cardId.nullable(),doubles:z.int().min(0).max(2),meter:dice.nullable(),
  specialRent:index.optional(),
  claim:z.strictObject({owner:seat,amount:cash}).nullable(),
  inherit:z.strictObject({seat,lots:list}).nullable(),
  trade:z.strictObject({...proposal,by:seat,resume:z.enum(phases)}).nullable(),
  debt:z.strictObject({debtor:seat,to:z.int().min(0).max(12),amount:cash,reason:z.string(),resume:z.enum(['leave','inherit','collect','split']).optional()}).nullable(),
  auction:z.strictObject({at:index,price:cash,leader:seat.nullable(),next:seat,passed:z.array(seat),queue:list,resume:z.enum(phases)}).nullable(),
  log:z.array(z.string().max(180)).max(60)
})
const requireThat=(ok,message)=>ensure(ok,'INVALID',message)
function note(s,text){s.log.unshift(text);s.log.length=Math.min(60,s.log.length)}
const throwDice=()=>[randomInt(1,7),randomInt(1,7)]
const total=d=>d[0]+d[1]
function newDeck(kind){
  const deck=cards.flatMap((c,i)=>c.deck===kind?[i]:[])
  for(let i=deck.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[deck[i],deck[j]]=[deck[j],deck[i]]
  }
  return deck
}
function setup({seats,bots=[]}){
  // Use a different city character for each bot. Human seats keep the avatar default.
  const players=seats.map(seat=>{
    const role=roleIds[(bots.indexOf(seat)+1)%roleIds.length]
    return {seat,role,slow:0,cash:settings.initial,at:START,out:false,opening:throwDice(),jail:null,passes:[]}
  })
  let tied=players
  const rounds=[]
  while(tied.length>1){
    const best=Math.max(...tied.map(p=>total(p.opening)))
    rounds.unshift((rounds.length?'平手加掷':'开局掷点')+'　'+tied.map(p=>'@'+p.seat+' '+total(p.opening)+'点').join(' · '))
    tied=tied.filter(p=>total(p.opening)===best)
    if(tied.length>1)for(const p of tied)p.opening=throwDice()
  }
  const turn=tied[0].seat
  rounds[0]+='　@'+turn+' 先行'
  const chooser=bots.includes(turn)?seats.find(id=>!bots.includes(id))??turn:turn
  return {players,turn,chooser,limit:0,round:1,remaining:[...seats],winners:[],buildAt:null,streets:roads.map(()=>null),turns:1,serial:0,phase:'mode',deck:{news:newDeck('news'),fund:newDeck('fund')},
    card:null,dice:null,track:[],winner:null,trade:null,doubles:0,meter:null,claim:null,inherit:null,
    lands:board.map(()=>({owner:null,mortgaged:false,level:0})),debt:null,auction:null,
    log:[...rounds,'每人领取 '+money(settings.initial)].slice(0,60)}
}
function clockwise(s,after){
  const i=s.players.findIndex(p=>p.seat===after)
  return [...s.players.slice(i+1),...s.players.slice(0,i+1)].filter(p=>!p.out)
}
function next(s){
  s.remaining=s.remaining.filter(id=>id!==s.turn&&!player(s,id).out)
  if(!s.remaining.length){
    if(s.limit&&s.round>=s.limit)s.closing=true
    else {s.round++;s.remaining=living(s).map(p=>p.seat)}
  }
  s.turn=clockwise(s,s.turn)[0].seat
  s.buildAt=null
  s.turns++
  for(const [i,event] of s.streets.entries())if(event&&s.turns>event.until){
    s.streets[i]=null
    note(s,roads[i]+'区恢复正常租金')
  }
  s.phase='roll';s.card=null;s.dice=null;s.meter=null;s.doubles=0
}
function splitPayment(s,debtor,amount){
  const seats=clockwise(s,debtor).filter(p=>p.seat!==debtor)
  for(const [i,p] of seats.entries()){
    const share=Math.floor(amount/seats.length)+Number(i<amount%seats.length)
    p.cash+=share
    note(s,'@'+p.seat+' 分得 @'+debtor+' 支付的 '+money(share))
  }
}
// A birthday has independent debtors. Pause on an outstanding bill, including
// mortgage inheritance, and resume with the next seat even after a reconnect.
function collectNext(s){
  const {remaining,amount,reason}=s.collection
  if(!remaining.length){delete s.collection;s.phase='end';return}
  charge(s,amount,s.turn,reason,'collect',remaining.shift())
}
function payEach(s,c){
  const others=clockwise(s,s.turn).filter(p=>p.seat!==s.turn).map(p=>p.seat)
  if(c.each>0){
    s.collection={remaining:others,amount:c.each,reason:c.title}
    collectNext(s)
  }else if(others.length===1)charge(s,-c.each,others[0],c.title)
  else charge(s,-c.each*others.length,0,c.title,'split')
}
function repair(s,c){
  const lots=titles(s,s.turn).map(i=>s.lands[i].level)
  const houses=lots.reduce((sum,n)=>sum+(n===5?0:n),0)
  const hotels=lots.filter(n=>n===5).length
  const amount=houses*c.house+hotels*c.hotel
  note(s,'@'+s.turn+' 共有 '+houses+' 栋房屋、'+hotels+' 座酒店，维修费 '+money(amount))
  if(amount)charge(s,amount,0,c.title)
}
function settle(s){
  if(!s.debt)return
  const {debtor,to,amount,reason,resume}=s.debt,p=player(s,debtor)
  if(p.cash<amount){s.phase='debt';return}
  p.cash-=amount
  if(resume==='split')splitPayment(s,debtor,amount)
  else{
    if(to)player(s,to).cash+=amount
    note(s,'@'+debtor+' 向'+(to?' @'+to:'银行')+' 支付'+reason+' '+money(amount))
  }
  s.debt=null;s.phase='end'
  if(resume==='leave'){p.jail=null;move(s,total(s.dice))}
  if(resume==='inherit')resumeInheritance(s)
  if(resume==='collect')collectNext(s)
}
function charge(s,amount,to,reason,resume,debtor=s.turn){
  const bill={debtor,amount,to,reason,...(resume?{resume}:{})}
  s.debt=bill
  settle(s)
  if(s.debt===bill)note(s,'@'+debtor+' 尚需筹集 '+money(amount-player(s,debtor).cash))
}
function imprison(s){
  const p=player(s,s.turn)
  s.track.push(JAIL)
  p.at=JAIL;p.jail=0
  s.phase='end';s.doubles=0
  note(s,'@'+s.turn+' 直接入狱，本回合结束')
}
function roll(s,d){
  const p=player(s,s.turn),pair=d[0]===d[1]
  s.buildAt=null
  if(p.slow&&p.jail===null){
    p.slow--;s.dice=null;s.meter=null;s.doubles=0
    note(s,'@'+s.turn+' 受乌龟卡影响，只走一格')
    move(s,1)
    return
  }
  s.dice=d;s.meter=null
  note(s,'@'+s.turn+' 掷出 '+d.join(' + ')+' 点')
  if(p.jail!==null){
    if(pair){
      p.jail=null
      note(s,'@'+s.turn+' 掷出双骰出狱，本次不加掷')
      move(s,total(d))
    }else if(p.jail===2){
      charge(s,settings.bail,0,'出狱费','leave')
    }else{
      p.jail++
      s.phase='end'
      note(s,'@'+s.turn+' 第 '+p.jail+' 次尝试未出狱')
    }
    return
  }
  s.doubles=pair?s.doubles+1:0
  if(s.doubles===3){note(s,'连续三次双骰');imprison(s);return}
  if(pair)note(s,'连续 '+s.doubles+' 次双骰，结算后加掷')
  move(s,total(d))
}
function requestRent(s,points){
  const at=player(s,s.turn).at,amount=rent(s,at,points)
  s.claim={owner:s.lands[at].owner,amount}
  s.phase='rent'
  note(s,'等待 @'+s.claim.owner+' 收取'+board[at].name+'租金 '+money(amount))
}
function move(s,n,special=false){
  const p=player(s,s.turn)
  s.buildAt=null
  s.track=path(p.at,n)
  if(n>0&&s.track.includes(START)){
    p.cash+=settings.salary
    note(s,'@'+s.turn+' 在市政厅领取 '+money(settings.salary))
  }
  p.at=s.track.at(-1)??p.at
  const b=board[p.at],l=s.lands[p.at]
  note(s,'@'+s.turn+' 到达'+b.name)
  s.phase='end'
  if(b.price){
    if(!l.owner)s.phase='purchase'
    else if(l.owner===s.turn){
      if(b.kind==='lot'&&s.track.length)s.buildAt=p.at
    }else if(!l.mortgaged){
      if(roadEvent(s,p.at)?.kind==='seal'){note(s,b.name+' 所在路段查封中，免租');return}
      if(!canOperate(s,l.owner)){note(s,'业主 @'+l.owner+' 在押，'+b.name+' 免租');return}
      if(special)s.specialRent=p.at
      if(b.kind==='utility')s.phase='utility'
      else requestRent(s)
    }
  }else if(b.kind==='tax')charge(s,b.amount,0,b.name)
  else if(b.kind==='arrest')imprison(s)
  else if(b.kind==='jail')note(s,'@'+s.turn+' 仅探监，行动不受影响')
  else if(b.kind==='parking')note(s,'免费停车，无需付款')
  else if(decks[b.kind]){
    s.card=s.deck[b.kind].shift()
    s.phase='card'
    note(s,b.name+' · '+cards[s.card].title)
  }
}
function discard(s,i){
  s.deck[cards[i].deck].push(i)
}
function resolve(s,target){
  const choices=targets(s)
  requireThat(choices?.length?choices.includes(target):target===undefined,'请选择当前卡片允许的目标')
  const i=s.card,c=cards[i],p=player(s,s.turn)
  note(s,c.title+' · '+describeCard(c))
  s.phase='end';s.card=null
  if(c.pass){p.passes.push(i);return}
  discard(s,i)
  if(choices&&!choices.length){note(s,'没有符合条件的目标，卡片已归还');return}
  if(c.effect)applyEvent(s,c,target,note)
  else if(c.jail)imprison(s)
  else if(c.cash>0)p.cash+=c.cash
  else if(c.cash<0)charge(s,-c.cash,0,c.title)
  else if(c.house)repair(s,c)
  else if(c.each)payEach(s,c)
  else if(c.nearest){
    const route=path(p.at,board.length)
    const steps=route.findIndex(i=>board[i].kind===c.nearest)+1
    requireThat(steps>0,'找不到对应的车站或公用事业')
    move(s,steps,true)
  }else move(s,c.steps??(c.to-p.at+board.length)%board.length)
}
function acquire(s,seat,at,price){
  requireThat(!s.lands[at].owner&&player(s,seat).cash>=price,'余额不足或地块已售')
  player(s,seat).cash-=price;s.lands[at].owner=seat
  note(s,'@'+seat+' 以 '+money(price)+' 购得'+board[at].name)
}
function auction(s,queue,resume='end'){
  if(!queue.length){s.auction=null;s.phase=resume;return}
  const [at,...rest]=queue
  s.phase='auction'
  s.auction={at,price:0,leader:null,next:s.turn,passed:[],queue:rest,resume}
  note(s,'公开竞拍 · '+board[at].name)
  rotate(s,s.turn)
}
function rotate(s,after){
  const a=s.auction
  const candidate=clockwise(s,after).find(p=>canBid(s,p.seat))
  if(candidate){a.next=candidate.seat;return}
  if(a.leader)acquire(s,a.leader,a.at,a.price)
  else note(s,board[a.at].name+' 无人出价，流拍')
  auction(s,a.queue,a.resume)
}
function bid(s,seat,a){
  const current=s.auction
  requireThat(canBid(s,seat),'当前不能参与出价')
  if(a.type==='pass'){
    current.passed.push(seat);note(s,'@'+seat+' 退出竞拍')
  }else{
    requireThat(a.type==='bid'&&a.price>current.price&&a.price>=settings.openBid&&a.price<=player(s,seat).cash,'报价无效或现金不足')
    current.price=a.price;current.leader=seat
    note(s,'@'+seat+' 出价 '+money(a.price))
  }
  rotate(s,seat)
}
function transferCost(s,lots,redeem=[]){
  requireThat(new Set(redeem).size===redeem.length&&redeem.every(i=>lots.includes(i)&&s.lands[i].mortgaged),'赎回地块不符')
  return lots.reduce((v,i)=>v+(s.lands[i].mortgaged?(redeem.includes(i)?board[i].redeem:board[i].interest):0),0)
}
function checkOffer(s,t,redeem=[]){
  const from=player(s,t.by),to=player(s,t.other)
  requireThat(t.by!==t.other&&canOperate(s,t.by)&&canOperate(s,t.other),'交易双方须在局且未被关押')
  const give=t.giveCards??[],take=t.takeCards??[]
  requireThat((!t.ask||!t.pay)&&t.take.length+t.give.length+give.length+take.length>0,'请选择地契或出狱卡，现金只能单向支付')
  requireThat(new Set([...give,...take]).size===give.length+take.length&&
    give.every(i=>from.passes.includes(i))&&take.every(i=>to.passes.includes(i)),'出狱卡归属有误')
  const target=[...t.give,...t.take]
  requireThat(new Set(target).size===target.length,'不能重复指定地块')
  for(const i of target){
    requireThat(s.lands[i].owner===(t.give.includes(i)?t.by:t.other)&&transferable(s,i),'产权不符，或该地仍有建筑')
  }
  const fromCash=from.cash-t.pay+t.ask-transferCost(s,t.take,t.redeem)
  const toCash=to.cash+t.pay-t.ask-transferCost(s,t.give,redeem)
  requireThat(fromCash>=0&&toCash>=0,'余额不足，须计入抵押地块的承接费用')
  if(t.resume==='debt')requireThat(fromCash>from.cash,'偿债期间交易须增加现金')
  return {fromCash,toCash}
}
function respond(s,seat,a){
  const t=s.trade
  requireThat((seat===t.other&&['accept','decline'].includes(a.type))||(seat===t.by&&a.type==='cancel'),'无权处理这笔交易')
  if(a.type==='accept'){
    const {fromCash,toCash}=checkOffer(s,t,a.redeem)
    const from=player(s,t.by),to=player(s,t.other)
    from.cash=fromCash;to.cash=toCash
    from.passes=from.passes.filter(i=>!t.giveCards?.includes(i)).concat(t.takeCards??[])
    to.passes=to.passes.filter(i=>!t.takeCards?.includes(i)).concat(t.giveCards??[])
    if([...t.give,...t.take].includes(s.buildAt))s.buildAt=null
    t.give.forEach(i=>s.lands[i].owner=t.other)
    t.take.forEach(i=>s.lands[i].owner=t.by)
    for(const i of [...t.redeem??[],...a.redeem??[]])s.lands[i].mortgaged=false
    note(s,'@'+t.by+' 与 @'+t.other+' 完成交易')
  }else note(s,'@'+seat+(a.type==='cancel'?' 撤回交易':' 拒绝交易'))
  s.phase=t.resume;s.trade=null
  if(s.debt)settle(s)
}
function manage(s,seat,a){
  const {at:i,type}=a,p=player(s,seat),l=s.lands[i],b=board[i]
  const control=controls(s,seat,i)
  requireThat(control[type],type==='build'?'须在本次停留的自有普通地块上建设，每次限一层。请检查抵押、余额与库存。':'该地块不符合操作条件')
  let change=0
  if(type==='build'){change=-b.build;l.level++;s.buildAt=null}
  if(type==='sell'){change=b.build/2;l.level--}
  if(type==='mortgage'){change=b.loan;l.mortgaged=true}
  if(type==='redeem'){change=-b.redeem;l.mortgaged=false}
  if(type==='clearLot'){change=l.level*b.build/2;l.level=0}
  p.cash+=change
  note(s,'@'+seat+' '+({build:'建设',sell:'出售建筑 · ',mortgage:'抵押',redeem:'赎回',clearLot:'售回本地全部建筑 · '})[type]+b.name+' '+(change>=0?'+':'−')+money(Math.abs(change)))
  settle(s)
}
function resumeInheritance(s){
  if(s.inherit.lots.length){s.phase='inherit';return}
  s.inherit=null
  if(s.collection)collectNext(s)
  else s.phase='roll'
}
function inherit(s,seat,type){
  requireThat(seat===s.inherit.seat&&['repay','keep'].includes(type),'请由接收人处理抵押地契')
  const p=player(s,seat),at=s.inherit.lots[0],b=board[at]
  if(type==='repay'){
    requireThat(p.cash>=b.redeem,'现金不足以立即赎回')
    p.cash-=b.redeem;s.lands[at].mortgaged=false
    note(s,'@'+seat+' 赎回'+b.name+' '+money(b.redeem))
    s.inherit.lots.shift()
    resumeInheritance(s)
  }else{
    s.inherit.lots.shift()
    charge(s,b.interest,0,b.name+'承接费','inherit',seat)
  }
}
function eliminate(s){
  const {debtor,to,amount,resume}=s.debt
  requireThat(liquid(s,debtor)<amount,'仍有可变现资产，请先筹款')
  const p=player(s,debtor),properties=titles(s,debtor)
  let remainder=p.cash
  for(const i of properties){
    const l=s.lands[i]
    remainder+=l.level*board[i].build/2
    if(resume==='split')remainder+=l.mortgaged?board[i].loan:board[i].price
    l.level=0;l.owner=to||null
    if(!to)l.mortgaged=false
  }
  if(to){
    const creditor=player(s,to)
    creditor.cash+=remainder
    creditor.passes.push(...p.passes)
  }else{
    if(resume==='split')splitPayment(s,debtor,remainder)
    for(const i of p.passes)discard(s,i)
  }
  p.passes=[];p.jail=null;p.cash=0;p.out=true
  note(s,'@'+debtor+(resume==='split'?' 破产，资产折价平分，地契交银行拍卖':' 破产，资产移交'+(to?' @'+to:'银行')))
  s.debt=null;s.inherit=null
  if(debtor===s.turn){delete s.collection;s.doubles=0}
  const survivors=living(s)
  if(survivors.length===1){
    delete s.collection
    s.phase='finished';s.winner=survivors[0].seat;s.winners=[s.winner]
    note(s,'@'+s.winner+' 获胜')
    return
  }
  if(s.turn===debtor)next(s)
  else s.phase='roll'
  if(!to&&properties.length)auction(s,properties,'roll')
  const mortgaged=properties.filter(i=>s.lands[i].mortgaged)
  if(to&&mortgaged.length){
    s.inherit={seat:to,lots:mortgaged}
    s.phase='inherit'
  }else if(s.collection)collectNext(s)
}
function reduce(s,{seat,action:a},toss){
  const p=player(s,seat)
  requireThat(p&&!p.out&&!s.winner,'该席位不能操作')
  // Public cosmetic changes advance the SDK window, never the movement serial.
  if(a.type==='chooseRole'){
    p.role=a.role
    return {}
  }
  s.serial++;s.track=[]
  if(s.phase==='trade'){respond(s,seat,a);return {}}
  if(s.phase==='auction'){bid(s,seat,a);return {}}
  if(s.phase==='inherit'){inherit(s,seat,a.type);return {}}
  if(['mortgage','redeem','sell','build','clearLot'].includes(a.type)){manage(s,seat,a);return {}}
  if(a.type==='offer'&&canOffer(s,seat)){
    const {type,...offer}=a
    const proposal={...offer,by:seat,resume:s.phase}
    checkOffer(s,proposal)
    if(seat===s.turn)s.offeredOn=s.turns
    s.trade=proposal
    s.phase='trade'
    note(s,'@'+seat+' 向 @'+a.other+' 发起交易')
    return {}
  }
  requireThat(activeSeat(s)===seat,'还没轮到你')
  switch(s.phase+'/'+a.type){
    case 'mode/start':
      s.limit=a.limit;s.chooser=null;s.phase='roll'
      note(s,(s.limit?'限期 '+s.limit+' 轮':'经典破产制')+' · @'+s.turn+' 先行')
      break
    case 'roll/roll':roll(s,toss());break
    case 'end/roll':
      requireThat(s.doubles,'本回合没有加掷机会')
      roll(s,toss());break
    case 'roll/bail':
      requireThat(p.jail!==null&&p.cash>=settings.bail,'未被关押或现金不足')
      p.cash-=settings.bail;p.jail=null
      note(s,'@'+seat+' 支付 '+money(settings.bail)+' 出狱');break
    case 'roll/useCard':
      requireThat(p.jail!==null&&p.passes.includes(a.card),'当前无法使用出狱卡')
      p.passes.splice(p.passes.indexOf(a.card),1)
      discard(s,a.card);p.jail=null
      note(s,'@'+seat+' 使用出狱卡');break
    case 'utility/meter':
      s.meter=toss()
      note(s,'计租掷出 '+s.meter.join(' + ')+' 点')
      requestRent(s,total(s.meter));break
    case 'rent/claim':{
      const {owner,amount}=s.claim
      requireThat(canOperate(s,owner),'在押期间不能收租')
      delete s.specialRent
      s.claim=null
      charge(s,amount,owner,'租金');break
    }
    case 'rent/waive':
      note(s,'@'+seat+' 未收取本次租金')
      delete s.specialRent
      s.claim=null;s.phase='end';break
    case 'purchase/buy':
      acquire(s,seat,p.at,board[p.at].price);s.phase='end';break
    case 'purchase/auction':auction(s,[p.at]);break
    case 'card/reveal':resolve(s,a.target);break
    case 'end/end':
      requireThat(!s.doubles,'还有一次双骰加掷')
      next(s);break
    case 'debt/bankrupt':eliminate(s);break
    default:requireThat(false,'当前阶段不能执行此操作')
  }
  return {}
}
// Resolve the last turn's auctions and inheritance before comparing assets.
function finish(s){
  if(s.closing&&s.phase==='roll'&&!s.debt&&!s.auction&&!s.inherit&&!s.collection){
    const order=ranking(s)
    s.winners=order.filter(row=>row.total===order[0].total).map(row=>row.seat)
    s.winner=s.winners[0] // UI cursor only. Every tied player receives the win.
    s.phase='finished'
    note(s,'第 '+s.limit+' 轮结束，'+s.winners.map(id=>'@'+id).join('、')+' 总资产最高 '+money(order[0].total))
  }
  return s.winner?{scores:s.players.map(p=>Number(s.winners.includes(p.seat)))}:{}
}
// The production worker never accepts dice from an action or a projected view.
export function createDriver(toss=throwDice){
  return {bot:decide,min:2,max:6,action,view,setup,reduce(state,cmd){reduce(state,cmd,toss);return finish(state)},
    project({deck,collection,remaining,closing,...s}){return {...s,players:s.players.map(p=>({role:roleIds[0],...p})),actor:activeSeat(s)}}}
}
export default createDriver()
