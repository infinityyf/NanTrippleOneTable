import {initBridge,closeTable,status,display} from './bridge.js'
import {instructions as help} from './play-guide.js'
import lan from './lan.js'
import {ic,avatar,safe} from './shared.js'
const $=s=>document.querySelector(s),desk=$('#desk'),modal=$('#home-dialog')
const base=lan.length&&['127.0.0.1','localhost'].includes(location.hostname)?lan[0]:location.origin
let code=location.hash.slice(1).toUpperCase().replace(/[^A-Z2-9]/g,'').slice(0,6)
let current,auth={},joinMode=!!code,watch=false,epoch=0,offline=false
let face=Number(localStorage.getItem('face')||0)%8, nick=localStorage.getItem('nick')||''
const key=()=> 'bay-seat-'+code
const message=t=>{const el=$('#network');el.textContent=t;el.hidden=!t}
$('#mast').innerHTML=`<b>${ic('steering-wheel')} 南桌游社</b><button class="plain" data-op="help">${ic('book-2')} 规则速查</button>`
function popup(html){
 modal.innerHTML=`<button class="close" data-op="hide" aria-label="关闭">${ic('x')}</button>${html}`
 modal.showModal()
}
function login(){
 desk.innerHTML=`<div class="panel login">
 <div class="tabs"><button class="${!joinMode?'active':''}" data-op="new">好友开桌</button><button class="${joinMode?'active':''}" data-op="joinMode">加入房间</button></div>
 <label for="nick">你的昵称</label>
 <div class="field"><button class="face" data-op="face" title="更换头像" aria-label="更换头像">${avatar(face)}</button><input id="nick" maxlength="12" placeholder="输入昵称" value="${safe(nick)}" autocomplete="nickname"><span>${ic('user')}</span></div>
 ${joinMode?`<label for="code">房间号</label><input class="field code" id="code" maxlength="6" value="${code}" placeholder="输入 6 位房间号" autocomplete="off">`:`<div class="facts"><span>${ic('users')} 3 至 5 人</span><span>${ic('ship')} 航运策略</span></div>`}
 <button class="gold wide" data-op="${joinMode?'join':'create'}">${joinMode?'加入房间':'创建房间'} ${ic('arrow-right')}</button>
 ${joinMode?'<button class="outline wide" data-op="watch">'+ic('eye')+' 旁观房间</button>':'<button class="outline wide" data-op="solo">'+ic('robot')+' 和电脑试玩</button>'}
 ${joinMode&&code&&localStorage.getItem(key())?'<button class="plain wide" data-op="resume">恢复我的座位</button>':''}
 <p class="hint">${joinMode?'使用房主分享的链接可直接填好房间号':'好友可扫码加入，人数不足时可用电脑补位'}</p></div>`
}
function drop(){
 closeTable();epoch++;auth={};current=null;watch=false
}
function landing(){
 sessionStorage.removeItem(key());drop();code='';joinMode=false;history.replaceState(null,'',location.pathname);message('');login()
}
function lobby(){
 const {players,me,owner,controls,view,bots}=current
 const host=owner===me.seat&&controls
 desk.innerHTML=`<div class="panel room">
 <div class="room-title"><div><small>好友房间</small><h2>${code}</h2></div><button class="outline" data-op="invite">${ic('qrcode')} 邀请</button></div>
 <div class="room-info"><span>${view?(view.status==='finished'?'对局结束':'航行中'):watch?'旁观中':'已入座'}</span><b>${players.length} / 5 人</b></div>
 ${host&&!view?'<p class="elder-note">可预选最年长的真人首拍，未选时在开局后确认。</p>':''}
 <div class="people">${players.map(p=>`<div>${avatar(p.avatar)}<div><b>${safe(p.name)}${p.seat===me.seat?' · 我':''}</b><small>${p.seat} 号 · ID ${safe(p.id)}</small></div><small>${bots.includes(p.seat)?'电脑':owner===p.seat?'房主':'已入座'}</small>${!view&&!bots.includes(p.seat)?host?`<button data-op="oldest" data-seat="${p.seat}" class="plain elder" aria-pressed="${p.seat===current.oldest}">${p.seat===current.oldest?'✓ ':''}首拍</button>`:p.seat===current.oldest?'<small>首拍</small>':'':''}${!view&&host&&p.seat!==me.seat?`<button data-op="remove" data-seat="${p.seat}" class="plain" title="移出房间">${ic('x')}</button>`:''}</div>`).join('')}</div>
 ${me.seat&&!controls?'<button class="gold wide" data-op="take">接管我的座位</button>':''}
 ${view?`<button class="gold wide" data-op="enter">${view.status==='finished'?'查看成绩':watch?'进入旁观':'回到游戏'} ${ic('arrow-right')}</button>${host&&view.status==='finished'?'<button class="outline wide" data-op="reset">再来一局</button>':''}`:
 host?`<div class="button-row">${[1,2,3,4,5].filter(i=>!players.some(p=>p.seat===i)).map(i=>`<button class="outline" data-op="bot" data-seat="${i}">${i} 号位添加 AI</button>`).join('')}<button class="gold" data-op="start" ${players.length<3?'disabled':''}>开始游戏</button></div><p class="hint">${players.length<3?'至少需要 3 位玩家，可添加电脑':'船员已到齐，可开航'}</p>`:''}
 <button class="plain wide" data-op="${controls&&!view?'leave':'exit'}">${controls&&!view?'退出房间':'回到首页'}</button>
 </div>`
}
function update(state,force=false){
 if(offline){message('');status(true);offline=false}
 if(state.same||!force&&current&&(state.rev<current.rev||state.rev===current.rev&&state.controls===current.controls))return
 current=state
 if(!display(state))lobby()
}
async function request(op,fields={}){
 const res=await fetch('/room',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(6500),
 body:JSON.stringify({op,code,...auth,rev:current?.rev,controls:current?.controls,...fields})})
 const data=await res.json()
 if(data.error)throw Object.assign(new Error(data.error.message),data.error)
 return data
}
async function refresh(){
 const e=epoch
 try{
  const data=await request('view')
  if(e===epoch)update(data)
 }catch(err){
  if(e!==epoch)return
  if(['AUTH','MISSING'].includes(err.code)){
    sessionStorage.removeItem(key());localStorage.removeItem(key())
    drop();joinMode=true;login();message(err.message);return
  }
  if(!offline){offline=true;status(false);message('连接中断，正在恢复…')}
 }
}
async function tick(){
 if(current||offline&&auth.token)await refresh()
 setTimeout(tick,document.hidden?1200:current?.view?290:570)
}
function remember(d){
 auth={token:d.token||auth.token,control:d.control}
 sessionStorage.setItem(key(),JSON.stringify(auth))
 localStorage.setItem(key(),auth.token)
}
let busy=false
async function handle(op,b){
 if(op==='hide')return modal.close()
 if(op==='help')return popup(help)
 if(op==='invite'){
  const link=base+'/#'+code
  return popup(`<div class="invite"><h2>邀请好友</h2><p>连入同一局域网，用浏览器打开</p><img src="/qr/${code}" alt="房间二维码"><p>房间号 <b>${code}</b></p><input class="field" id="link" readonly value="${link}"><button class="gold wide" data-op="copy">${ic('copy')} 复制邀请链接</button></div>`)
 }
 if(op==='copy'){
  const input=$('#link');input.select()
  try{await navigator.clipboard.writeText(input.value)}catch{if(!document.execCommand('copy')){b.textContent='已选中，请手动复制';return}}
  b.textContent='已复制';return
 }
 message('')
 if(op==='face'){
  face=(face+1)%8;b.innerHTML=avatar(face);return
 }
 if(op==='exit')return landing()
 if(op==='enter')return display(current,true)

 if(op==='new'||op==='joinMode'){joinMode=op==='joinMode';login();return}
 if(['create','join','watch','resume','solo'].includes(op)){

  const solo=op==='solo',name=nick.trim()||(solo?'旅人':'')
  if(joinMode){
   code=$('#code').value.trim().toUpperCase()
   if(!/^[A-Z2-9]{6}$/.test(code))throw Error('请输入正确的 6 位房间号')
  }
  if(!['watch','resume'].includes(op)&&!name){$('#nick').focus();throw Error('请先输入昵称')}
  auth={}
  if(op==='resume')auth.token=localStorage.getItem(key())
  const d=await request(op==='resume'?'take':op==='watch'?'view':solo?'create':op,{name,avatar:face,solo})
  watch=op==='watch';code=d.code||code
  history.replaceState(null,'','#'+code)
  if(!watch)remember(d)
  if(name){localStorage.setItem('nick',name);localStorage.setItem('face',face)}
  update(d,true)
  return
 }
 if(op==='remove'&&!current.bots.includes(+b.dataset.seat)&&!confirm('确定移出这名玩家？'))return
 const d=await request(op,{seat:Number(b.dataset.seat)})
 if(op==='leave'){localStorage.removeItem(key());return landing()}
 if(op==='take'){remember(d);display(d,true)}
 update(d)
}
document.addEventListener('input',e=>{
 if(e.target.id==='nick')nick=e.target.value
 if(e.target.id==='code')e.target.value=e.target.value.toUpperCase()
})
document.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.matches('#nick,#code'))desk.querySelector('.gold')?.click()
})
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-op]')
 if(!b||busy)return
 busy=true
 try{await handle(b.dataset.op,b)}catch(e){message(e.code?e.message:e instanceof TypeError?'连接失败，请重试':e.message)}finally{busy=false}
})
addEventListener('hashchange',()=>location.reload())
login()
initBridge({get:()=>current,apply:update,request,showLobby:lobby})
if(code&&sessionStorage.getItem(key())){
 auth=JSON.parse(sessionStorage.getItem(key()));await refresh()

}
tick()
