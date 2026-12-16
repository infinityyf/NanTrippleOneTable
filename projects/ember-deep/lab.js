const $=id=>document.getElementById(id)
const frame=$('game'), origin=new URL(frame.dataset.src).origin
let channel,last,timer,online=true,control=true,busy=0
const token=sessionStorage.emberTable??=crypto.randomUUID()
for(let n=3;n<=10;n++)$('size').add(new Option(n+' 人',n))
$('size').value='4'
const speed=$('speed')
function buttons(){
  const observer=last?.me.seat===null
  $('observe').textContent=observer?'返回我席':'旁观'
  $('claim').textContent=control?'释放控制':'接管席位'
  $('network').textContent=online?'模拟断线':'恢复连接'
  $('size').disabled=!online || frame.hidden
  $('observe').disabled=!online || !channel || !last
  $('claim').disabled=observer || !last || !online || !channel
  $('new').disabled=!online || frame.hidden
  $('desc').textContent=observer?'全员托管':last?(last.players.length-1)+' 位机器人':'本地试玩'
}
function schedule(){
  clearTimeout(timer)
  if(!last || busy || !online || frame.hidden || last.status!=='active'||!channel||!Number(speed.value))return
  if(last.me.seat===last.data.turn)return
  timer=setTimeout(()=>request('tick',{window:last.window}),Number(speed.value))
}
async function request(method,body={},id) {
  const ch=channel
  const matchId=last?.matchId
  clearTimeout(timer)
  busy++
  try{
    if(!online)throw Error('已断线')
    const response=await fetch('/step',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({method,body,matchId,token})})
    if(!response.ok)throw Error('联调请求失败')
    const {error,view,result,control:can}=await response.json()
    if(ch!==channel || !online)return
    if(error){
      if(id)ch.postMessage({type:'reply',id,error})
      else $('desc').textContent=error.message
      return
    }
    if(method==='new' || !last || (last.matchId===view.matchId && view.window>=last.window)){
      if(!last || method==='new')$('size').value=String(view.players.length)
      last=view
      control=can
      buttons()
      ch.postMessage({type:'view',view})
    }
    if(id)ch.postMessage({type:'reply',id,result:result??view})
  }catch(err){
    if(id)ch?.postMessage({type:'reply',id,error:{code:'NETWORK',message:err.message}})
    $('desc').textContent=err.message
  }finally{busy--;schedule()}
}
addEventListener('message',e=>{
  if(e.origin!==origin || e.source!==frame.contentWindow || frame.hidden || e.data?.type!=='nan.ready'||e.data.sdk!==1)return
  channel?.close()
  const bus=new MessageChannel()
  channel=bus.port1
  channel.onmessage=({data:{method,id,body}})=>{
    if(method==='back'){
      channel.postMessage({type:'reply',id,result:{ok:true}})
      clearTimeout(timer)
      channel.close()
      channel=null
      frame.hidden=true
      frame.removeAttribute('src')
      $('enter').hidden=false
      buttons()
      return
    }
    if(['view','act','receipt'].includes(method))request(method,body,id)
  }
  e.source.postMessage({type:'nan.connect',sdk:1},origin,[bus.port2])
  channel.postMessage({type:'status',online})
  request('view')
})
$('new').onclick=()=>{
  if(frame.hidden)return $('enter').click()
  if(last?.status==='active' && !confirm('结束本地这一局，按所选人数重新发牌？'))return
  request('new',{count:Number($('size').value)})
}
$('observe').onclick=()=>{if(channel)request('mode',{observer:last?.me.seat!==null,control:true})}
$('claim').onclick=()=>{if(channel)request('mode',{observer:false,control:!control})}
$('network').onclick=()=>{
  online=!online
  channel?.postMessage({type:'status',online})
  buttons()
  if(online&&channel)request('view')
  schedule()
}
speed.onchange=schedule
$('enter').onclick=()=>{
  online=true
  frame.hidden=false
  $('enter').hidden=true
  frame.src=frame.dataset.src
  buttons()
}
$('enter').click()
