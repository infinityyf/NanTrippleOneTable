import {cityInfo,themes,trace,drift,crossing,stopInfo,supply} from './maps.js'

// Reserve the theme stops first, then distribute common services around the
// remaining space. All group, road, deed and card indices are board-local.
export function catalog(base,priceLot){
  const maps={city:{...base,...cityInfo,gates:[]}}
  for(const theme of themes){
    const positions=trace(theme.bends),n=positions.length
    const board=Array(n).fill(null),gates=[]
    for(const [at,name] of Object.entries(theme.features)){
      board[at]={kind:'feature',name,icon:'bell'}
      if(name===theme.fork)gates.push(Number(at))
    }
    const stops=theme.stops.split(' ')
    const services=[5,2,7,4,10,12,15,18,17,21,25,27,30,29]
    for(const [k,src] of services.entries()){
      let i=Math.round(k*n/services.length)
      while(board[i])i=(i+1)%n
      const b=base.board[src]
      board[i]=b.kind==='rail'?{...b,name:stops.shift()}:b
    }
    const names=theme.names.split(' '),count=board.filter(x=>!x).length
    const numGroups=Math.min(7,Math.floor(count/2))
    const groups=base.groups.map(()=>[])
    let j=0
    board.forEach((b,i)=>{
      if(!b){
        const g=Math.floor(j*numGroups/count)
        b=board[i]=priceLot(names[j++],g,groups[g].length*20)
      }
      if(b.price)groups[b.g].push(i)
    })
    const START=0,JAIL=board.findIndex(b=>b.kind==='jail')
    const initial=theme.initial??base.initial,salary=theme.salary??base.salary
    const first=groups[0][0],middle=groups[2][0],last=groups[numGroups-1].at(-1)
    const destinations=[last,START,first,middle,groups[7][0]]
    const cards=base.cards.map((c,i)=>{
      if(c.to==null)return c
      const to=destinations.shift()
      if(to===START)return {...c,to,text:'回到市政厅，领取 ¥'+salary}
      return {...c,to,title:['地标巡礼','','街坊聚会','午后散步'][i]??'始发站集合',text:'前往'+board[to].name+'，途经市政厅领薪'}
    })
    cards.push(...localCards(theme.id,board,base.cards))
    const w=Math.max(...positions.map(([x])=>Math.abs(x)))
    const h=Math.max(...positions.map(([,z])=>Math.abs(z)))
    const roadOf=positions.map(([x,z])=>Math.abs(z)*w>=Math.abs(x)*h?(z<0?0:2):(x>0?1:3))
    const roadLots=base.roadLots.map((_,r)=>board.flatMap((b,i)=>b.price&&roadOf[i]===r?[i]:[]))
    const districts=base.districts.map(([name,...rest],g)=>[g>=7||!groups[g].length?name:board[groups[g][0]].name.slice(0,2),...rest])
    maps[theme.id]={...theme,districts,initial,salary,board,positions,gates,groups,START,JAIL,cards,roadOf,roadLots}
  }
  return maps
}
export function walk(map,at,steps){
  const n=map.board.length
  return Array.from({length:Math.abs(steps)},(_,i)=>(at+(i+1)*Math.sign(steps)+n)%n)
}
// An optional edge spends no pips and skips payroll. The unused pips and
// any forced drift on the final tile still count as ordinary walking.
export function journey(map,s,at,steps,via=false){
  const jump=via?crossing(map,s,at):null
  const track=walk(map,jump?.to??at,steps)
  let payroll=steps>0&&track.includes(map.START)
  if(jump)track.unshift(jump.to)
  const stop=track.at(-1)??at
  const slide=drift(s,map.board[stop])
  if(slide){
    const extra=walk(map,stop,slide)
    if(slide>0&&extra.includes(map.START))payroll=true
    track.push(...extra)
  }
  return {track,to:track.at(-1)??at,stop,slide,payroll,cost:jump?.cost??0}
}
export function featureText(map,s,i){
  const b=map.board[i],gate=crossing(map,s,i),slide=drift(s,b)
  if(gate)return '经过可'+(gate.cost?'花 ¥'+gate.cost:'免费')+'直达'+map.board[gate.to].name+'，再走剩余步数。跳跃不领薪，每次掷骰只选一次路线。'
  if(slide)return '落在这里'+(slide>0?'向前':'向后')+'滑行 '+Math.abs(slide)+' 格，抵达'+map.board[walk(map,i,slide).at(-1)].name+'再结算。'
  const {auction,cargo,cash}=stopInfo(s,b)
  if(auction)return '公开竞拍前方第一处待售地产。全部售出则不拍卖。'
  if(cargo)return '落在这里获得 '+cargo+' '+supply(s)+'，不超过持有上限。'
  if(cash)return '落在这里'+(cash>0?'领取':'支付')+' ¥'+Math.abs(cash)+'。'
  return '索道夜间停运，白天重新开放。'
}

// Two travel / encounter cards and two local bills per new map. Ordinary
// destination cards always use a map-local index, never a translated name.
const localStories={
  farm:['农场开放日','麦场','邻里帮工','worker','农协返利',80,'修补篱笆',35],
  tech:['电池回收','充电舱','带宽扩容','boom','算力分红',130,'机房检修',65],
  snow:['雪后休整','温泉','大雪封路','slow','滑雪杯奖金',120,'铲雪费',45],
  island:['退潮拾贝','礁滩','码头扩建','worker','海洋展分红',90,'珊瑚养护',40],
  dunes:['商队补水','绿洲','沙丘迁移','remove','香料贸易',155,'清理积沙',80],
  lantern:['沿河赏灯','灯市','庙会开张','boom','花灯评选',110,'灯油采购',45],
  park:['甜蜜时刻','糖果铺','乐园巡演','巡游','套票分红',60,'安全巡检',50],
  metro:['快线补票','票亭','地块路演','拍卖会','快车分红',130,'轨道保养',75]
}
export function localCards(id,board,base){
  const [title,where,second,target,income,gain,bill,cost]=localStories[id]
  const travel=(title,name)=>({deck:'news',title,to:board.findIndex(b=>b.name===name),text:'前往首个'+name+'，途经市政厅领薪，按落点结算'})
  const event=base.find(c=>c.effect===target)
  return [travel(title,where),event?{...event,title:second}:travel(second,target),
    {deck:'fund',title:income,text:'领取款项',cash:gain},
    {deck:'fund',title:bill,text:'支付费用',cash:-cost}]
}
