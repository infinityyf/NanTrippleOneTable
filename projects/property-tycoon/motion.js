import {drawPair} from './dice.js'
import {make,$} from './ui.js'
const system=matchMedia('(prefers-reduced-motion: reduce)')
let quiet=system.matches
export const reduce=()=>quiet
export function reduceMotion(next){
  quiet=next
  document.body.classList.toggle('quiet',quiet)
  document.querySelector('#motion').setAttribute('aria-pressed',String(quiet))
  document.querySelector('#motion').title=quiet?'恢复动态':'减弱动态'
  if(quiet)document.getAnimations().forEach(a=>a.cancel())
}
system.onchange=e=>reduceMotion(e.matches)
export const curve='cubic-bezier(.18,.78,.2,1)'
export function animate(el,frames,ms=500,delay=0){
  if(reduce()||!el)return
  return el.animate(frames,{duration:ms,easing:curve,delay})
}
let audio,master,noise,muted=true
export function audioSwitch(welcome=true){
  if(!window.AudioContext)return true
  if(!audio){
    audio=new AudioContext()
    master=audio.createGain()
    master.connect(audio.destination)
    noise=audio.createBuffer(1,audio.sampleRate*.38,audio.sampleRate)
    const values=noise.getChannelData(0)
    for(let i=0;i<values.length;i++)values[i]=Math.random()*2-1
  }
  muted=!muted
  master.gain.setValueAtTime(muted?0:.64,audio.currentTime)
  if(!muted){audio.resume().catch(()=>{});if(welcome)cue('welcome')}
  return muted
}
function tone(f,end,duration,delay,level=.105,wave='sine'){
  if(!audio||muted||document.hidden)return
  const at=audio.currentTime+delay,vol=audio.createGain()
  const src=wave==='noise'?audio.createBufferSource():audio.createOscillator()
  if(wave==='noise'){
    src.buffer=noise
    const filter=audio.createBiquadFilter()
    filter.type='bandpass';filter.Q.value=1.9
    filter.frequency.setValueAtTime(f,at)
    filter.frequency.exponentialRampToValueAtTime(end,at+duration)
    src.connect(filter).connect(vol)
  }else{
    src.type=wave
    src.frequency.setValueAtTime(f,at)
    src.frequency.exponentialRampToValueAtTime(end,at+duration)
    src.connect(vol)
  }
  vol.gain.setValueAtTime(.0001,at)
  vol.gain.exponentialRampToValueAtTime(level,at+.007)
  vol.gain.exponentialRampToValueAtTime(.0001,at+duration)
  vol.connect(master)
  src.start(at);src.stop(at+duration+.01)
}
const chords={welcome:[523,659,784,1047],land:[660,988,1318],buy:[880,1175,1760],build:[523,784,1046,1568],
  turn:[523,784],card:[587,880,1318],sad:[392,330,261],win:[523,659,784,1047,1318,1568],trade:[740,988,1175],gain:[1175,1568]}
export function cue(kind,k=0){
  if(muted)return
  if(kind==='throw'){
    tone(410,3700,.32,0,.24,'noise')
    tone(510,1070,.24,.03,.08,'triangle')
    tone(1070,280,.38,.24,.06)
  }
  if(kind==='tomato'){
    tone(1700,230,.29,0,.42,'noise')
    tone(390,78,.17,0,.25,'triangle')
    for(let i=0;i<5;i++)tone(280+i*73,730+i*90,.11,.045+i*.042,.09)
  }
  if(kind==='grenade'){
    tone(4600,340,.27,0,.46,'noise')
    tone(178,38,.58,0,.32,'triangle')
    tone(280,75,.35,.095,.47,'noise')
    for(let i=0;i<4;i++)tone(950+i*312,780+i*238,.32,.21+i*.074,.08)
  }
  if(kind==='poop'){
    tone(220,54,.22,0,.23,'triangle')
    for(let i=0;i<9;i++)tone(134-i*6,80-i*4,.11,i*.042,.16,'sawtooth')
    tone(290,510,.12,.43,.085)
  }
  if(kind==='siren'){
    for(const f of [1,2]){
      tone(620*f,970*f,.29,0,.115/f)
      tone(970*f,620*f,.29,.25,.115/f)
    }
  }
  if(kind==='engine'){
    tone(68,158,.82,0,.125,'triangle')
    tone(270,880,.36,0,.18,'noise')
  }
  if(kind==='door'){
    tone(1900,430,.09,0,.25,'noise')
    tone(175,56,.21,.15,.25,'triangle')
    tone(660,140,.18,.15,.31,'noise')
  }
  if(kind==='tap')tone(540,895,.084,0,.06)
  if(kind==='hop'){
    const f=[392,440,523,587,659,784][k%6]
    tone(f*.72,f*1.45,.17,0)
    tone(178,75,.084,0,.12,'triangle')
  }
  if(kind==='step'||kind==='land'){
    tone(230,61,.21,0,.18,'triangle')
    tone(830,195,kind==='land'?.23:.098,0,.18,'noise')
  }
  if(kind==='card'||kind==='trade')tone(480,3700,.32,0,.17,'noise')
  if(kind==='dice')for(const [i,d]of [0,.075,.148,.235,.36,.47].entries()){
    tone(730+i*40,242,.08,d,.16,'triangle')
    tone(3900,1100,.068,d,.19,'noise')
  }
  if(kind==='hello')for(let i=0;i<3;i++)tone(465+k*43,890+k*23,.16,i*.095)
  chords[kind]?.forEach((f,i)=>{
    const d=i*(kind==='win'?.131:.081)
    tone(f,f*.996,.52,d,.118)
    tone(f*2,f*2.02,.22,d,.037)
  })
}
export function showDice(values,roll){
  drawPair($('.dice'),values,roll&&!reduce())
  if(roll)cue('dice')
}
export function fly(el,from,to){
  if(!from||!to||reduce())return
  const p=from.getBoundingClientRect(),q=to.getBoundingClientRect()
  const x=p.x+p.width/2,y=p.y+p.height/2,dx=q.x+q.width/2-x,dy=q.y+q.height/2-y
  el.classList.add('flying')
  el.style.left=x+'px';el.style.top=y+'px'
  document.body.append(el)
  const effect=animate(el,[
    {transform:'translate(-50%,-50%) scale(.75)',opacity:0},
    {transform:'translate(calc(-50% + '+dx*.45+'px), calc(-50% + '+(dy*.45-46)+'px)) scale(1.1)',opacity:1,offset:.53},
    {transform:'translate(calc(-50% + '+dx+'px),calc(-50% + '+dy+'px)) scale(.67)',opacity:0}
  ],440)
  if(effect)effect.onfinish=()=>el.remove()
  else el.remove()

}
