const q=new URLSearchParams(location.search)
const n=Number(q.get('players')||1),seat=Number(q.get('seat')??1)
const bots=Number(q.get('bots')||0)
const key='test-seat-'+n+'-'+bots+'-'+seat
const token=sessionStorage.getItem(key)||crypto.randomUUID()
sessionStorage.setItem(key,token)
const qs='?'+new URLSearchParams({players:n,seat,bots,id:token})
const game=document.querySelector('iframe'),lab=document.querySelector('section')
const origin='http://127.0.0.1:'+(Number(location.port)+1)
let port,last
const rpc=async(method,body={})=>(await fetch('/request'+qs,{method:'POST',body:JSON.stringify({method,body})})).json()
const toggle=show=>{
  game.style.display=show?'none':'block'
  lab.hidden=!show
  if(!show)game.focus()
}
const events=new EventSource('/events'+qs)
events.onmessage=e=>{
  const first=!last
  last=JSON.parse(e.data)
  if(first)for(let i=last.game.minPlayers;i<=last.game.maxPlayers;i++){
    link('rooms',i+' 人桌',i,1,false)
    if(i>1)link('robots','我 + '+(i-1)+' AI',i,1,false,i-1)
  }
  port?.postMessage({type:'view',view:last})
}
events.onerror=()=>port?.postMessage({type:'status',online:false})
events.onopen=()=>port?.postMessage({type:'status',online:true})
window.onmessage=e=>{
  if(e.origin!==origin||e.source!==game.contentWindow||e.data?.type!=='nan.ready')return
  const channel=new MessageChannel()
  port?.close();port=channel.port1
  port.onmessage=async({data:{id,method,body}})=>{
    try{
      let response
      if(method==='back'){toggle(true);response={result:{ok:true}}}
      else if(['view','act','input','receipt'].includes(method))response=await rpc(method,body)
      else response={error:{code:'UNAVAILABLE',message:'本地未提供'}}
      port.postMessage({type:'reply',id,...response})
    }catch{port.postMessage({type:'reply',id,error:{code:'NETWORK',message:'网络中断'}})}
  }
  e.source.postMessage({type:'nan.connect',sdk:1},origin,[channel.port2])
  if(last)port.postMessage({type:'view',view:last})
}
function link(group,title,players,seat,blank,count=0){
  const a=document.createElement('a')
  a.href='/?players='+players+'&seat='+seat+'&bots='+count
  a.textContent=title
  if(blank)a.target='_blank'
  document.getElementById(group).append(a)
}

for(let i=0;i<=n-bots;i++)link('clients',i?'打开 '+i+' 号席':'打开旁观',n,i,true,bots)
document.getElementById('resume').onclick=()=>toggle(false)
document.getElementById('reset').onclick=async()=>{await rpc('reset');toggle(false)}
document.getElementById('claim').onclick=async()=>{await rpc('claim');toggle(false)}
game.src=origin
toggle(q.has('lab'))
