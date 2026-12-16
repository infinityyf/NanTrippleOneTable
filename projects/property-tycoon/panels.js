import {poster} from './postcards.js'
import {forecast,supply,premium,winRule,floorValue} from './maps.js'
import {featureText,journey} from './atlas.js'
import {make,button,$,toast} from './ui.js'
import {targets,targetName} from './events.js'
import {limits,ranking,mapOf,maps,roadEvent,roadLabel,roads,buildReason,controls,player,rent,stock,titles,money,railRents,living,settings,transferable,describeCard,decks,passName,utilityRate,canOperate,canOffer} from './table.js'
import {animate} from './motion.js'
import {model} from './buildings.js'
import {icon,symbolFor} from './icons.js'
import {portrait,avatarIndex} from './identity.js'
import {colorOf} from './table.js'
import {roles,selectedRole,greetings,paints} from './characters.js'
const dialog=$('dialog'),sheet=$('#sheet')
const text=words=>make('p','',words)
const sub=words=>make('h3','',words)
const priceRow=(key,value)=>{
  const row=make('div','price')
  row.append(make('span','',key),make('strong','',value))
  return row
}
export const housing=n=>n===5?'酒店':n?'房屋 × '+n:'空地'
function rentText(s,i){
  const {board}=mapOf(s)
  const e=roadEvent(s,i)
  if(e?.kind==='seal')return '路段查封 · 免租'
  if(s.lands[i].owner&&!canOperate(s,s.lands[i].owner))return '业主在押 · 免租'
  if(!s.lands[i].mortgaged&&s.lands[i].owner&&board[i].kind==='utility')return '骰点 × '+utilityRate(s,i)*(e?.kind==='boom'?2:1)
  return money(rent(s,i))
}
const label={build:'建设',sell:'卖出建筑',mortgage:'抵押',redeem:'赎回',clearLot:'整座售回'}
function expandable(items){
  const box=make('details')
  box.append(make('summary','','查看各级租金'),...items)
  return box
}
export function panels(ctx){
  const {act,can,name,get,me}=ctx
  const settingsList=$('#settings'),motion=$('#motion')
  dialog.addEventListener('close',()=>{
    settingsList.hidden=true
    document.body.append(settingsList)
  })
  function options(){
    open('牌桌设置')
    settingsList.hidden=false
    sheet.append(settingsList)
    const label=()=>motion.textContent='减弱动态　'+(ctx.reduce()?'已开启':'已关闭')
    label()
    motion.onclick=()=>{ctx.toggle();label()}
    sheet.append(button('地图玩法',mapGuide),button('查看资产排行',standings))
    sheet.append(text('拖动棋盘可以看远处的街区，点「全图」查看完整路线。点棋子可以看玩家，点地块可以看地契。'))
  }
  function history(){
    open('对局记录')
    for(const row of get().data.log)
      sheet.append(make('div','entry',row.replace(/@(\d+)/g,(_,s)=>name(Number(s)))))
  }
  function close(){dialog.close();$('#tip').hidden=true}
  $('#close').onclick=close
  dialog.onclick=e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
  }
  function open(title){
    const h=make('h2','',title)
    h.id='title'
    $('#tip').hidden=true
    sheet.replaceChildren(h)
    if(!dialog.open)dialog.showModal()
    sheet.scrollTop=0
    animate(sheet,[{opacity:.3,transform:'translateY(5px)'},{opacity:1,transform:'none'}],170)
  }
  function add(label,a,primary=false){
    const el=button(label,()=>act(a),primary?'primary':'')
    sheet.append(el)
    return el
  }
  function deed(i){
    const {board,groups,roadOf,salary,districts}=mapOf(get().data)
    const s=get().data,l=s.lands[i],b=board[i],owner=l.owner
    open(b.price?'地契详情':b.name)
    const visitors=living(s).filter(p=>p.at===i).map(p=>name(p.seat))
    const occupants=visitors.length?text('停留玩家　'+visitors.join('、')):null
    if(!b.price){
      const explain={
        feature:b.kind==='feature'?featureText(mapOf(s),s,i):'',
        start:'向前经过或抵达时领取 '+money(salary)+'。',
        tax:'到达时向银行付款 '+money(b.amount??0)+'。',
        parking:'免费停留，不收款也不发放奖金。',
        jail:'正常落在这里只算探监。在押不能收租、交易或建设，仍可抵押。可付费、用卡或掷双骰出狱。',
        arrest:'直接前往监狱，不领薪资，结束本回合。'
      }
      sheet.append(icon(symbolFor(b)),text(explain[b.kind]??('抵达后翻开一张'+b.name+'，按卡面结算。')))
      if(decks[b.kind])sheet.append(button('查看卡组',()=>news(b.kind)))
      if(occupants)sheet.append(occupants)
      return
    }
    const card=make('article','deed')
    const title=make('h3','',b.name)
    title.style.borderTopColor=districts[b.g][1]
    if(l.level){
      title.className='builtTitle'
      title.prepend(model(b,l.level))
    }else title.prepend(icon(symbolFor(b)))
    const event=roadEvent(s,i)
    card.append(title,priceRow(roads[roadOf[i]]+'区 · '+districts[b.g][0]+'组 · 地价',money(b.price)),
      priceRow('产权',owner?name(owner)+(l.mortgaged?' · 已抵押':b.build?' · '+housing(l.level):''):'银行待售'),
      priceRow('当前租金',owner?rentText(s,i):'—'))
    if(event)card.append(priceRow('路段公告',roadLabel(s,event)))
    if(b.rents){
      const boost=premium(s,roadOf[i])
      if(boost!==1)card.append(priceRow('地图租金倍率','× '+boost+'（下表为原价）'))
      card.append(expandable([priceRow('基础租金',money(b.rents[0])),priceRow('集齐同色空地',money(2*b.rents[0])),
        ...b.rents.slice(1).map((n,j)=>priceRow(housing(j+1),money(n)))]),priceRow('每次建设',money(b.build)))
    }else if(b.kind==='utility'){
      card.append(priceRow('持有一家','另掷两骰 × 4'),priceRow('持有两家','另掷两骰 × 10'))
    }else railRents.forEach((r,j)=>card.append(priceRow('拥有 '+(j+1)+' 站',money(r))))
    card.append(priceRow('抵押 / 赎回',money(b.loan)+' / '+money(b.redeem)))
    sheet.append(card)
    if(occupants)sheet.append(occupants)
    const strip=make('div','strip')
    for(const j of groups[b.g]){
      const item=button(board[j].name+' · '+(s.lands[j].owner?name(s.lands[j].owner):'待售'),()=>deed(j))
      if(j===i)item.disabled=true
      strip.append(item)
    }
    sheet.append(strip)
    if(can()&&owner===me()){
      const moves=controls(s,me(),i)
      const cost={build:b.build,sell:b.build/2,redeem:b.redeem,mortgage:b.loan,
        clearLot:l.level*b.build/2}
      const buttons=make('div','strip')
      for(const type of Object.keys(label))if(moves[type]){
        const title=type==='build'?(l.level===4?'建酒店':'建房屋'):label[type]
        buttons.append(button(title+' '+money(cost[type]),()=>act({type,at:i}),'primary'))
      }
      sheet.append(buttons)
      if(!canOperate(s,me()))sheet.append(text('在押期间不能收租、交易或建设。可以卖房，卖清该地的建筑后可抵押。'))
      else if(b.build&&!moves.build)sheet.append(text(buildReason(s,me(),i)))
      if(moves.clearLot)sheet.append(text('银行不足四栋房屋可供降级，整座售回将把这块地恢复为空地。'))
    }
    if(can()&&s.phase==='purchase'&&s.turn===me()&&player(s,me()).at===i)
      add('购买 '+money(b.price),{type:'buy'},true).disabled=player(s,me()).cash<b.price
  }
  function wardrobe(){
    const v=get(),p=v.players.find(item=>item.id===v.me.id&&item.seat===me())
    if(!p||!can())return
    const selected=selectedRole(v,p)
    open('选择游戏角色')
    const top=make('div','roleOwner '+colorOf(v,p.seat))
    top.append(portrait(p),make('strong','',name(p.seat)),make('small','','第 '+p.seat+' 席'))
    const options=make('div','wardrobe '+colorOf(v,p.seat))
    const greeting=make('p','greeting')
    const preview=make('div','preview'),model=make('canvas','figure')
    model.width=model.height=240
    preview.append(model,greeting)
    let choice=selected
    const paint=paints[v.players.indexOf(p)]
    const confirm=button('',()=>{
      if(!can()||get().me.id!==p.id)return
      if(selectedRole(get(),p).id!==choice.id)act({type:'chooseRole',role:choice.id})
      close()
      $('#role').focus({preventScroll:true})
    },'primary wide')
    function choose(role){
      choice=role
      const index=roles.indexOf(role)
      for(const [k,el]of [...options.children].entries())el.setAttribute('aria-pressed',String(k===index))
      greeting.textContent=greetings[index]
      confirm.textContent=choice===selected?'继续使用'+role.name:'换成'+role.name
      ctx.hello(index)
      ctx.portraits.draw(model,p,choice,paint,false,0,'happy',1)
    }
    for(const role of roles){
      const tile=button('',()=>choose(role),'roleOption')
      tile.style.setProperty('--tint',role.tint)
      tile.setAttribute('aria-label',role.name)
      tile.append(ctx.portraits.figure(p,role,paint),make('span','',role.name))
      options.append(tile)
    }
    choose(selected)
    sheet.append(top,preview,options,make('p','roleNote','全桌和观众都能看见。账号头像和昵称保持不变。'),confirm)
    let last=0
    function update(now){
      if(!dialog.open||!model.isConnected)return
      if(!ctx.reduce()&&now-last>60){
        ctx.portraits.draw(model,p,choice,paint,false,now*.001,'',1)
        last=now
      }
      requestAnimationFrame(update)
    }
    requestAnimationFrame(update)
  }
  function book(seat){
    const {board,districts}=mapOf(get().data)
    const v=get(),s=v.data,p=v.players.find(p=>p.seat===seat)
    open(p?name(seat)+'的地契':'全部地契')
    if(p){
      const header=make('div','profile '+colorOf(v,seat)),identity=make('div')
      identity.append(make('strong','','第 '+seat+' 席 · 头像编号 '+(avatarIndex(p.avatar)??'未知')),
        make('div','playerId','局内 ID '+p.id),make('div','','余额 '+money(player(s,seat).cash)))
      header.append(portrait(p),identity)
      sheet.append(header)
      const stat=player(s,seat)
      if(supply(s))sheet.append(priceRow('持有',stat.cargo+' '+supply(s)))
      if(s.map==='island')sheet.append(priceRow('灯塔 '+stat.floors+' 层',money(stat.floors*floorValue)))
      const role=selectedRole(v,p)
      if(p.seat===me()&&can())sheet.append(button('游戏角色 · '+role.name+'　更换',wardrobe,'wide roleLink'))
      else if(role.id!=='self')sheet.append(text('游戏角色　'+role.name))
    }
    const own=p?titles(s,seat):board.flatMap((b,i)=>b.price?[i]:[])
    const inventory=stock(s)
    sheet.append(text('银行库存　房屋 '+inventory.houses+'　酒店 '+inventory.hotels))
    if(p)for(const i of player(s,seat).passes)sheet.append(make('p','pass',passName(i)))
    if(!own.length)sheet.append(text('还没有地契。停在待售地块时可以购买或参加竞拍。'))
    for(const i of own){
      const b=board[i],l=s.lands[i],r=button('',()=>deed(i),'assetRow')
      r.style.borderLeftColor=districts[b.g][1]
      r.append(make('b','',b.name),make('small','',l.mortgaged?'已抵押':p?b.build?housing(l.level):districts[b.g][0]:l.owner?name(l.owner):'待售'),make('b','',l.owner?rentText(s,i):money(b.price)))
      if(l.level)r.prepend(model(b,l.level))
      sheet.append(r)
    }
    if(p)sheet.append(button('查看全部地契',()=>book(),'wide'))
    if(p&&seat!==me()&&can()&&canOffer(s,me())&&canOperate(s,seat))sheet.append(button('与此玩家交易',()=>trade(seat),'wide'))
  }
  function trade(initial){
    const {board}=mapOf(get().data)
    if(!can())return
    const s=get().data,self=me()
    if(!canOffer(s,self))return
    open('提出交易')
    const options=make('select')
    options.setAttribute('aria-label','交易对象')
    for(const p of living(s))if(p.seat!==self&&canOperate(s,p.seat))options.add(new Option(name(p.seat),p.seat))
    if(initial)options.value=initial
    const area=make('div','offerFields')
    sheet.append(text('选择一位伙伴，勾选双方愿意交换的地契或出狱卡。对方确认后才会成交。'),options,area)
    const refresh=()=>{
      area.replaceChildren()
      const other=Number(options.value)
      const redeem=new Set()
      function checkRow(caption,set,id,cls=''){
        const check=make('input')
        check.type='checkbox'
        check.onchange=()=>check.checked?set.add(id):set.delete(id)
        const line=make('label','check '+cls)
        line.append(check,make('span','',caption))
        area.append(line)
        return {check,line}
      }
      function properties(seat,title){
        area.append(sub(title))
        const selected=new Set(),coupons=new Set()
        const listings=titles(s,seat).filter(i=>transferable(s,i))
        const passes=player(s,seat).passes
        if(!listings.length&&!passes.length)area.append(text('无可交易资产'))
        for(const i of listings){
          const b=board[i],mortgaged=s.lands[i].mortgaged
          const item=checkRow(b.name+(mortgaged?'（承接费 '+money(b.interest)+'）':''),selected,i)
          if(seat!==self&&mortgaged){
            const opt=checkRow('改为立即赎回 '+money(b.redeem),redeem,i,'option')
            opt.line.hidden=true
            item.check.addEventListener('change',()=>{
              opt.line.hidden=!item.check.checked
              if(opt.line.hidden){redeem.delete(i);opt.check.checked=false}
            })
          }
        }
        for(const id of passes)checkRow(passName(id),coupons,id)
        return {lots:selected,coupons}
      }
      const give=properties(self,name(self)+' 交出'),take=properties(other,name(other)+' 交出')
      const dir=make('select'),amount=make('input')
      dir.setAttribute('aria-label','现金方向')
      dir.add(new Option('我支付','pay'));dir.add(new Option('我收取','ask'))
      if(s.debt)dir.value='ask'
      amount.type='number';amount.value=0;amount.min=0;amount.setAttribute('aria-label','交易金额')
      const summary=make('p','offerSummary')
      function quote(){
        const from=give.lots.size+give.coupons.size,to=take.lots.size+take.coupons.size
        const cash=Number(amount.value)
        summary.textContent='你交出 '+from+' 项，收到 '+to+' 项'+(cash?'，另'+(dir.value==='pay'?'支付':'收取')+money(cash):'，不补差价')+'。'
      }
      area.oninput=quote
      area.onchange=quote
      quote()
      area.append(sub('现金差额'),dir,amount,summary,button('发送报价',()=>{
        if(!give.lots.size&&!take.lots.size&&!give.coupons.size&&!take.coupons.size)return toast('请选择地契或出狱卡')
        if(!amount.checkValidity())return toast('金额须为非负整数')
        act({type:'offer',other,give:[...give.lots],take:[...take.lots],giveCards:[...give.coupons],takeCards:[...take.coupons],redeem:[...redeem],pay:0,ask:0,[dir.value]:Number(amount.value)})
      },'primary wide'))
    }
    options.onchange=refresh;refresh()
  }
  function reply(){
    const {board}=mapOf(get().data)
    const t=get().data.trade
    if(!t)return
    open('交易清单')
    const s=get().data,redeem=new Set()
    sheet.append(text(name(t.by)+' 向 '+name(t.other)+' 发起交易。请核对双方交出的内容，接受后立即结算。'))
    for(const [seat,items,passes,cash]of [[t.by,t.give,t.giveCards,t.pay],[t.other,t.take,t.takeCards,t.ask]]){
      sheet.append(sub(name(seat)+' 交出'))
      const names=items.map(i=>{
        if(!s.lands[i].mortgaged)return board[i].name
        const detail=t.redeem?.includes(i)?'赎回 '+money(board[i].redeem):'承接费 '+money(board[i].interest)
        return board[i].name+'（接收方付'+detail+'）'
      })
      names.push(...(passes??[]).map(passName))
      if(cash)names.push(money(cash))
      sheet.append(text(names.join('、')||'无'))
    }
    if(can()&&me()===t.other){
      for(const i of t.give.filter(i=>s.lands[i].mortgaged)){
        const check=make('input'),line=make('label','check')
        check.type='checkbox'
        check.onchange=()=>check.checked?redeem.add(i):redeem.delete(i)
        line.append(check,make('span','','改为立即赎回'+board[i].name+' '+money(board[i].redeem)))
        sheet.append(line)
      }
      sheet.append(button('接受交易',()=>act({type:'accept',redeem:[...redeem]}),'primary'))
      add('拒绝',{type:'decline'})
    }else if(can()&&me()===t.by)add('撤回',{type:'cancel'})
  }
  function usePass(){
    const ids=player(get().data,me()).passes
    if(ids.length===1)return act({type:'useCard',card:ids[0]})
    open('选择出狱卡')
    for(const card of ids)add(passName(card),{type:'useCard',card})
  }
  function mapMenu(){
    const s=get().data
    open('选择地图')
    const shelf=make('div','maps')
    const options=Object.values(maps)
    function choose(map){
      if(s.phase==='mode'&&can()&&s.chooser===me()){
        if(s.map!==map.id)act({type:'selectMap',map:map.id})
        close()
      }
    }
    for(const map of options){
      const tile=button('',()=>choose(map),'mapOption')
      tile.dataset.map=map.id
      tile.setAttribute('aria-pressed',String(s.map===map.id))
      tile.setAttribute('aria-label',map.name)
      tile.append(poster(map),make('strong','',map.name),make('small','',map.board.length+' 格 · '+map.tag))
      shelf.append(tile)
    }
    const random=button('随机换一张',()=>{
      const rest=options.filter(m=>m.id!==s.map)
      choose(rest[Math.floor(Math.random()*rest.length)])
    })
    sheet.append(shelf,make('p','pickHint','点选后全桌预览，开局前可以再换。'),random)
  }
  function mapGuide(){
    const s=get().data,map=mapOf(s)
    open(map.name+' · '+map.tag)
    sheet.append(poster(map),text(map.intro),text(map.guide),priceRow('地图规模',map.board.length+' 格 · '+map.board.filter(b=>b.price).length+' 处地产'),
      priceRow('胜负',winRule(s)),priceRow('起步 / 每圈薪资',money(map.initial)+' / '+money(map.salary)))
    if(forecast(s))sheet.append(priceRow('本轮',forecast(s)))
    if(map.id!=='city'){
      sheet.append(sub('本图专属卡'))
      for(const c of map.cards.slice(maps.city.cards.length))sheet.append(priceRow(c.title,describeCard(c)))
    }
    if(supply(s))for(const p of living(s))sheet.append(priceRow(name(p.seat),p.cargo+' '+supply(s)+(p.floors?' · 灯塔 '+p.floors+' 层':'')))
    if(map.fork){
      sheet.append(sub('当前路线'))
      for(const i of map.gates)sheet.append(text('第 '+(i+1)+' 格 · '+map.fork+'　'+featureText(map,s,i)))
    }
    if(s.phase==='mode'&&s.chooser===me()&&can())sheet.append(button('换地图',mapMenu,'primary wide'))
  }
  function itinerary(steps,via){
    const s=get().data,map=mapOf(s)
    const trip=journey(map,s,player(s,s.turn).at,steps,via)
    const b=map.board[trip.to],l=s.lands[trip.to]
    const fate=!b.price?b.kind==='tax'?'缴税 '+money(b.amount):b.kind==='arrest'?'入狱':'按格结算':
      !l.owner?'待售 '+money(b.price):l.owner===s.turn?'自有地契':'租金 '+rentText(s,trip.to)
    return b.name+' · '+fate+(trip.payroll?' · 领薪 '+money(map.salary):'')
  }
  function ticketMenu(){
    open('定程票 · 选择步数')
    sheet.append(text('使用一张票代替掷骰，按所选步数移动，不会加掷。'))
    for(let steps=1;steps<=6;steps++)add(steps+' 步　'+itinerary(steps,false),{type:'ticket',steps}).classList.add('wide')
  }
  function routeMenu(){
    const s=get().data,map=mapOf(s)
    open(map.fork+' · 剩余 '+s.steps+' 步')
    sheet.append(text(featureText(map,s,player(s,s.turn).at)))
    for(const via of [false,true])add((via?'换线':'直走')+'　'+itinerary(s.steps,via),{type:'route',via},via).classList.add('wide')
  }
  function durationMenu(){
    const s=get().data
    open(mapOf(s).name+' · 限期模式')
    if(s.map==='park')sheet.append(text('选定轮数将替代 12 轮上限，首人破产仍提前结算。'))
    if(s.map==='island')sheet.append(text('灯塔提前封顶时立即比总资产。'))
    sheet.append(text('每位在局玩家行动一次算一轮，双骰加掷仍属本回合。到期按总资产排名，只剩一人则提前获胜。'))
    sheet.append(text('总资产包括现金、地契标价和建筑原价。抵押地按半价，酒店含四栋房屋的成本。同分并列获胜。'))
    for(const limit of limits)add(limit+' 轮 · 开始游戏',{type:'start',limit},limit===40)
    sheet.append(button('返回选择',close))
  }
  function standings(){
    const s=get().data
    open('资产排行')
    sheet.append(text('现金加地契及建筑原价，抵押地契计半价。灯塔每层计 ¥140。'))
    for(const row of ranking(s))sheet.append(priceRow(name(row.seat)+(s.winners.includes(row.seat)?' · 胜出':''),money(row.total)))
    for(const p of s.players)if(p.out)sheet.append(priceRow(name(p.seat),'已破产'))
  }
  function rules(){
    const s=get().data,map=mapOf(s)
    open('街区置业 · 玩法')
    sheet.append(button(map.name+' · '+winRule(s),mapGuide,'wide'),text(map.guide))
    sheet.append(text('2 至 6 人。每人领取 '+money(map.initial)+'，掷点最高者先行，平手者重掷。先行者选择经典或限期模式。若先行者是机器人，由首位真人选择。海湾新城的经典模式只剩一人时获胜。其他地图按各自目标结算。限期可选 20、40、60 轮，只剩一人可提前结束，否则到期按总资产排名，同分并列。'),
      sub('移动与双骰'),text('沿箭头按两骰总点数前进，经过或停在市政厅领取 '+money(map.salary)+'。两骰相同，完成落格结算后必须加掷。连续第三次双骰直接入狱，不走第三次的点数。'),
      sub('监狱与停车场'),text('停在监狱只算探监。被送入狱时不领薪资，并结束回合。下次行动前可付 '+money(settings.bail)+' 或使用出狱卡，也可尝试掷双骰。成功就按点数移动，这次不加掷。第三次失败须付费，再按该次点数移动。在押期间名下街道、车站和水电均免租，不能与玩家交易、建房或升级酒店。仍可卖房、抵押、赎回和参与银行的地契拍卖。出狱立即恢复权限。免费停车不奖不罚。'),
      sub('买地和竞拍'),text('待售地可按标价购买。放弃购买则开拍，原玩家也能参与。起拍 '+money(settings.openBid)+'，每次至少加 1，退出后本次不再出价。自动换座依次提示买家，也可切到其他合资格座位主动加价。'),
      sub('收租与水电'),text('落在他人产权上，业主在押则免租，否则由业主决定是否收租。整组空地租金翻倍，车站按数量计租。水电另掷两骰，拥有一家收总点数的 4 倍，两家收 10 倍。计租不移动、不影响加掷。抵押地本身不收租。'),
      sub('城市快报'),text('只触发事件。移动、出入狱、路段公告、拆建和道具按牌面执行。前进经过市政厅正常领薪，后退不领，停下按落点结算。出狱卡可保留或交易，用后归还快报。'),
      sub('社区基金'),text('只结算款项。包含收支、按建筑维修、多人收付款、查税和教育税。酒店维修不重复计入房屋。'),
      sub('路段公告'),text('以横屏全图为准，上北下南、左西右东，弯道以地契为准。竖屏会旋转全图，地契标明方位。查封停租，涨价双租，均影响整段所有业主，含车站和水电。立即生效，再持续接下来的 3 个玩家回合。双骰加掷不计新回合。相反公告抵消，同类刷新。'),
      sub('建设和出售'),text('走到自己已有的普通地，可加盖一层，集齐同色只影响空地租金。经过、刚买下或刚换来的地不能盖。四栋再升酒店。地块须未抵押，业主不在押，余额和库存充足。免费建设快报可在指定地点施工，不需要站在那里。单独卖楼退一半建造费。'),
      sub('抵押与交易'),text('只能在自己的回合发起交易。对方可接受或拒绝，发起人可在成交前撤回。地块须卖清建筑才能交易或抵押。接收抵押地可立即赎回，或先付 10% 承接费保留抵押，日后赎回再付本息。利息向上取整。'),
      sub('欠款与破产'),text('可卖房或抵押筹款。只有在自己的回合且未在押时，才能发起交易筹款。仍还不起时申报破产。欠玩家则移交资产，欠银行则逐一拍卖地契。抽卡需向多家同时付款时统一筹款。若破产，资产折价平分给债权人，地契由银行拍卖。'),
      sub('玩家与座位'),text('点击棋子或圆形座号可查看脚下地块。点击玩家栏头像可核对局内 ID、地契和持有的出狱卡。旁观者只可查看。'))
  }
  function news(kind){
    const {cards,roadLots}=mapOf(get().data)
    const s=get().data
    open(decks[kind])
    sheet.append(icon(kind))
    if(kind==='news')for(const [r,side] of roads.entries()){
      const e=roadEvent(s,roadLots[r][0])
      if(e)sheet.append(priceRow(side+'区 · 至第 '+e.until+' 回合结束',roadLabel(s,e)))
    }
    if(s.phase==='card'&&cards[s.card].deck===kind){
      const c=cards[s.card]
      sheet.append(sub(c.title),text(describeCard(c)))
      const options=targets(s,c)
      if(can()&&me()===s.turn){
        if(options?.length){
          sheet.append(sub('选择目标后立即生效'))
          for(const target of options)add(targetName(s,c,target,name),{type:'reveal',target},true)
        }else add(options?'没有可用目标，收起卡片':'执行并收起',{type:'reveal'},true)
      }
    }else{
      const count=cards.filter(c=>c.deck===kind).length
      sheet.append(text((kind==='news'?'城市事件':'现金收支')+' · 共 '+count+' 张，顺序已打乱。'))
      for(const c of cards.filter(c=>c.deck===kind))sheet.append(priceRow(c.title,describeCard(c)))
    }
  }
  function bankruptcy(){
    open('确认破产')
    const {to,resume}=get().data.debt
    sheet.append(text(resume==='split'?'剩余资产折价后平分给其他在局玩家，地契交银行拍卖。确认后退出本局。':'剩余资产将交给'+name(to)+'，本局不能恢复入场。'))
    add('确认退出本局',{type:'bankrupt'},true)
    sheet.append(button('返回',close))
  }
  return {mapMenu,mapGuide,routeMenu,ticketMenu,durationMenu,standings,history,options,close,deed,book,trade,reply,rules,news,bankruptcy,usePass,wardrobe}
}
