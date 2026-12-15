const q=new URLSearchParams(location.search),team=Number(q.get('team')||1),seat=Number(q.get('seat')??1)
// Only the four pre-release local test seats on this preview origin.
for(let n=1;n<=4;n++)localStorage.removeItem('marsh-run.v1.'+n+'.marsh-kit')
const args=(n,s)=>'?team='+n+'&seat='+s+'&key='+crypto.randomUUID()
const query=args(team,seat)
const call=(method,body={},suffix=query)=>fetch('/step'+suffix,{method:'POST',body:JSON.stringify({method,body})}).then(r=>r.json())
if(q.has('lobby')){
  document.body.innerHTML='<main><h1>雾汀行动　/　本机试玩</h1><p>单人可直接进入。合作试玩请在同一台电脑用多个窗口打开同组的不同席位，所有人准备后出发。进度按浏览器和模拟席位保存。重开需要先关闭该组所有窗口或结束对局。</p></main>'
  document.querySelector('main').insertAdjacentHTML('beforeend','<a href="/gallery?fx=1">交战预览 · 原速 / 慢放</a>')
  for(let n=1;n<=4;n++){
    const d=document.createElement('section')
    d.innerHTML='<h3>'+n+' 人队</h3>'+Array.from({length:n},(_,i)=>'<a target="_blank" href="/?team='+n+'&seat='+(i+1)+'">席位 '+(i+1)+'</a>').join('')+' <a target="_blank" href="/?team='+n+'&seat=0">旁观</a> <button>重开本组</button>'
    d.querySelector('button').onclick=async e=>{const r=await call('reset',{},args(n,1));e.target.textContent=r.result?'已重开':'请先关闭窗口'}
    document.querySelector('main').append(d)
  }
}else{
  const iframe=document.createElement('iframe')
  let last,port
  await call('claim')
  window.onmessage=e=>{
    if(port||e.source!==iframe.contentWindow||e.origin!==location.origin||e.data?.type!=='nan.ready')return
    const channel=new MessageChannel()
    port=channel.port1
    port.onmessage=async({data:{id,method,body}})=>{
      const reply=o=>port.postMessage({id,type:'reply',...o})
      try{
        if(method==='back'){location.href='/?lobby';return}
        if(['write','read'].includes(method)){
          if(!seat||method==='write'&&!last?.canAct)throw Error('没有存档权限')
          const name='marsh-run.v2.'+seat+'.'+body.slot
          let current=JSON.parse(localStorage.getItem(name)||'{"data":null,"revision":0}')
          if(method==='write'){
            if(body.revision!==current.revision)return reply({error:{code:'SAVE_CHANGED',message:'存档已变更'}})
            current={data:body.data,revision:current.revision+1,updated:Date.now()}
            localStorage.setItem(name,JSON.stringify(current))
          }
          reply({result:current})
        }else if(['input','act','view','receipt'].includes(method))reply(await call(method,body))
      }catch(err){reply({error:{code:'NETWORK',message:err.message}})}
    }
    iframe.contentWindow.postMessage({type:'nan.connect',sdk:1},location.origin,[channel.port2])
    const events=new EventSource('/watch'+query)
    events.onmessage=ev=>{last=JSON.parse(ev.data);port.postMessage({type:'view',view:last})}
    events.onerror=()=>port.postMessage({type:'status',online:false})
    events.onopen=()=>port.postMessage({type:'status',online:true})
  }
  iframe.src='/index.html';document.body.append(iframe)
}
