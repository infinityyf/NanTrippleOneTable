import {money,player,settings} from './table.js'

// Each bidder owns a local draft. Price, leader, next seat and SDK window
// all change during a single auction and must not reset its input.
export function auctionKey(v){
  const s=v.data,seat=v.me.seat
  if(s.phase!=='auction'||v.status!=='active'||!v.canAct||seat==null||
    player(s,seat)?.out||s.auction.passed.includes(seat))return null
  return JSON.stringify([v.matchId,v.me.id,seat,s.map,s.turns,s.auction.at])
}

export function quote(value,min,cash){
  const price=/^[0-9]+$/.test(value)?Number(value):NaN
  if(!Number.isSafeInteger(price))return {label:'输入整数'}
  if(price<min)return {label:'最低 '+money(min)}
  if(price>cash)return {label:'现金不足'}
  return {price,label:'出价 '+money(price)}
}

export function bidEditor(key,initial,{make,button,act,can}){
  const root=make('div','bidEditor'),row=make('div','bidRow'),steps=make('div','bidSteps')
  const input=make('input')
  input.inputMode='numeric'
  input.autocomplete='off'
  input.setAttribute('aria-label','竞拍金额')
  input.setAttribute('aria-describedby','message')
  const seat=initial.me.seat
  let min,cash
  function block(control,blocked){
    if(blocked)control.dataset.blocked='1'
    else delete control.dataset.blocked
    control.disabled=blocked||!can()
  }
  const submit=button('出价',()=>{
    const {price}=quote(input.value,min,cash)
    if(price!==undefined&&root.isConnected)act({type:'bid',price})
  },'primary')
  row.append(input,submit,button('退出',()=>act({type:'pass'})))
  function fill(price){
    input.value=String(price)
    validate()
  }
  const amounts=[1,10,50]
  const add=amounts.map(n=>button('+'+n,()=>fill(Number(input.value)+n)))
  steps.append(button('最低价',()=>fill(min)),...add)
  root.append(row,steps)
  function validate(){
    const {price,label}=quote(input.value,min,cash)
    input.setAttribute('aria-invalid',String(price===undefined))
    submit.textContent=label
    block(submit,price===undefined)
    add.forEach((btn,i)=>block(btn,!/^[0-9]+$/.test(input.value)||Number(input.value)+amounts[i]>cash))
  }
  input.oninput=validate
  function update(s){
    min=Math.max(settings.openBid,s.auction.price+1)
    cash=player(s,seat).cash
    validate()
  }
  input.value=String(Math.max(settings.openBid,initial.data.auction.price+1))
  return {key,root,update}
}
