// Sample the same driver events and audio graph used by the live preview.
import {items} from '../kit.js'
import {mixer} from '../sound.js'
import {feedback} from '../feedback.js'
import {randomize} from '../world.js'

export async function renderMix(reset,step){
  const rate=44100,length=rate*15,ac=new OfflineAudioContext(2,length,rate)
  let time=0
  const track=mixer(ac,()=>time,randomize(190781))
  const cues=[]
  const bus=feedback((...args)=>{cues.push([time,args[0]]);track.play(...args)})
  for(const [i,at,duration] of [[0,.1,5600],[1,6,3200],[2,9.5,2900],[3,12.8,1600]]){
    reset(i);bus.clear()
    for(let t=0;t<duration;t+=50){
      time=at+t*.001
      bus.receive(step(),1,t)
    }
  }
  const buffer=await ac.startRendering()
  const data=new ArrayBuffer(44+4*length),view=new DataView(data)
  const word=(pos,s)=>{for(const [j,c] of Array.from(s).entries())view.setUint8(pos+j,c.charCodeAt(0))}
  const num=(pos,n)=>view.setUint32(pos,n,true)
  word(0,'RIFF');num(4,data.byteLength-8);word(8,'WAVEfmt ');num(16,16)
  num(20,1+2*65536);num(24,rate);num(28,4*rate);num(32,4+16*65536);word(36,'data');num(40,4*length)
  let peak=0,square=0,clipped=0
  for(let ch=0;ch<2;ch++){
    const src=buffer.getChannelData(ch)
    for(let i=0;i<length;i++){
      const amp=Math.abs(src[i])
      peak=Math.max(peak,amp);square+=amp*amp
      if(amp>=1)clipped++
      view.setInt16(44+i*4+ch*2,Math.max(-32767,Math.min(32767,Math.round(src[i]*32767))),true)
    }
  }
  const stats={peak,rms:Math.sqrt(square/(length*2)),clipped,cues:cues.length,types:[...new Set(cues.map(c=>c[1]))]}
  const url=URL.createObjectURL(new Blob([data],{type:'audio/wav'}))
  document.body.innerHTML='<main style="color:#f9f5dc;margin:10vw;font:16px system-ui"><h1>雾汀行动 · 交战试听</h1><p>'+[1,2,3,44].map(i=>items[i][0]).join('　／　')+'</p><audio controls></audio><p><a style="color:#ffda88" download="marsh-run.wav">下载 15 秒立体声 WAV</a></p><output></output></main>'
  document.querySelector('output').textContent=JSON.stringify(stats)
  document.querySelector('audio').src=url
  document.querySelector('a').href=url
}
