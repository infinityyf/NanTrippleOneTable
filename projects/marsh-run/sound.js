// Attack band, low transient, tail scale, mechanical accent. Tuned per inventory ID.
const voice={
  0:[4160,228,.81,2890],1:[3210,183,.87,1820],2:[1580,132,1.31,1180],3:[2540,115,1.68,1760],
  42:[2170,161,1.04,1430],43:[4450,209,.69,2260],44:[1290,126,1.47,810],
  45:[1930,98,1.86,1330],46:[2820,156,1.09,2460],47:[2410,152,1.15,940]
}
export function soundscape(){
  let ac,mix,muted=false
  function unlock(){
    if(!ac&&window.AudioContext){
      ac=new AudioContext({latencyHint:'interactive'})
      mix=mixer(ac)
      if(muted)mix.volume(0)
    }
    if(ac?.state==='suspended')void ac.resume()
  }
  function mute(){
    muted=!muted;mix?.volume(muted?0:1)
    return muted
  }
  return {play:(...args)=>{if(!muted&&ac?.state==='running')mix.play(...args)},unlock,mute}
}

// One bus for live sound and the local OfflineAudioContext audit.
export function mixer(ac,clock=()=>ac.currentTime,random=Math.random){
  const bus=ac.createGain(),limiter=ac.createDynamicsCompressor()
  limiter.threshold.value=-12;limiter.knee.value=9;limiter.ratio.value=9
  limiter.attack.value=.002;limiter.release.value=.11
  const volume=value=>bus.gain.setTargetAtTime(value*.78,ac.currentTime,.012)
  bus.gain.value=.78;bus.connect(limiter).connect(ac.destination)
  const noise=ac.createBuffer(1,Math.ceil(ac.sampleRate*1.3),ac.sampleRate)
  const wave=noise.getChannelData(0)
  for(let i=0;i<wave.length;i++)wave[i]=random()*2-1
  let ends=[]
  const last=new Map()
  function play(kind,tool=0,dx=0,dz=0,own=true,indoor=false){
    const t=clock(),key=kind+(own?'self':dx<0?'left':'right')
    ends=ends.filter(end=>end>t)
    if(ends.length>=(own?68:48)||(last.get(key)??-1)>t)return
    last.set(key,t+(kind==='fire'?.035:kind==='hit'?.049:.08))
    const pan=ac.createStereoPanner()
    pan.pan.value=Math.max(-.86,Math.min(.86,dx/8))
    pan.connect(bus)
    const distance=own?0:Math.hypot(dx,dz)
    const level=own?1:.72/(1+distance*.112)
    const pitch=.95+random()*.1
    function part(shape,start,end,amp,span,offset=0,q=.8,attack=.0014){
      if(ends.length>=76)return
      const from=t+offset,until=from+span,g=ac.createGain()
      let src,tune
      if(shape==='noise'){
        src=ac.createBufferSource();src.buffer=noise
        const f=ac.createBiquadFilter()
        f.type='bandpass';f.Q.value=q;tune=f.frequency
        src.connect(f).connect(g)
      }else{
        src=ac.createOscillator();src.type=shape;tune=src.frequency
        src.connect(g)
      }
      tune.setValueAtTime(start*pitch,from)
      tune.exponentialRampToValueAtTime(end*pitch,until)
      g.gain.setValueAtTime(.0001,from)
      g.gain.linearRampToValueAtTime(amp*level,from+attack)
      // Keep the early body audible before the final decay to silence.
      if(span>.09)g.gain.exponentialRampToValueAtTime(amp*level*.18,from+span*.37)
      g.gain.exponentialRampToValueAtTime(.0001,until)
      g.connect(pan);ends.push(until)
      src.start(from,shape==='noise'?random()*.45:0);src.stop(until+.005)
    }
    const tick=(delay=0,hz=1870,amp=.31)=>part('noise',hz,670,amp,.074,delay,3.6)
    const note=(hz,delay=0,vol=.105)=>part('sine',hz,hz*.95,vol,.16,delay)
    const rustle=(delay=0,amp=.18)=>part('noise',2080,540,amp,.228,delay,.57,.026)
    if(kind==='fire'){
      const [high,low,depth,accent]=voice[tool]||voice[0]
      const cutoff=high/(1+distance*.065)
      part('noise',cutoff,830,.94,.086*depth,0,.54)
      part('triangle',low,46,.335,.161*depth)
      part('noise',low*4.1,162,1.07,.245*depth,.004,.44)
      if(tool===2||tool===44||tool===47){
        part('noise',3260,530,.53,.18,.014,.39)
        tick(.163,896);tick(.227,1720)
      }else if(depth>1.5){
        part('sine',111,39,.32,.269,.008)
        part('noise',1850,318,.43,.34,.021,.76)
      }
      // Short early reflection in rooms. Outdoor decay is wider and quieter.
      part('noise',indoor?1790:1260,315,indoor?.37:.25,indoor?.249:.41*depth,indoor?.023:.053,.57,.006)
      part('noise',715,236,.205,indoor?.313:.406*depth,indoor?.055:.093,.43,.018)
      tick(.038*depth,accent)
      if(own&&depth>=.86)part('noise',4200,3080,.097,.073,.295+random()*.056,7)
    }else if(kind==='hit'||kind==='guard'||kind==='finish'){
      part('noise',1810,228,.47,.103,0,.92)
      part('triangle',247,91,.145,.079)
      if(own){
        part('triangle',kind==='guard'?2120:1250,747,.126,.076)
        if(kind==='guard'){note(1660,.018,.074);note(2270,.005,.066)}
        if(kind==='finish'){note(742,.025,.112);note(1113,.088,.087)}
      }
    }else if(kind==='ouch'||kind==='lost'||kind==='shock'){
      part('noise',460,120,.92,.31);part('sine',129,43,.49,.25)
      if(kind==='ouch')rustle(.016,.21)
    }else if(kind==='metal'){
      tick(0,3220);note(2251,.014,.059);note(3250,.006,.053)
    }else if(kind==='stone'){
      part('noise',2550,290,.39,.152,0,1);tick(.041,3850,.16);tick(.078,1420,.15)
    }else if(kind==='wood'){
      part('noise',860,280,.46,.16,0,.67);part('triangle',370,216,.137,.115);tick(.026,1170)
    }else if(kind==='refill'||kind==='swap'||kind==='ready'){
      tick(0,940);tick(.066,kind==='ready'?2800:1480)
      if(kind==='refill'){rustle(.102,.15);tick(.315,1290,.31)}
      else part('triangle',364,127,.119,.084,.049)
    }else if(kind==='dry')tick(0,3300)
    else if(kind==='dash'||kind==='step'||kind==='walk'){
      const wood=tool===1,grit=tool===2
      const vol=kind==='dash'?.44:kind==='step'?.33:.149
      part('noise',grit?1970:719,170,vol,kind==='dash'?.29:.139)
      part('sine',wood?234:129,62,vol*.55,.089,.005)
      if(wood)tick(.022,740,.123)
      else if(grit)rustle(.016,.077)
    }else if(kind==='ui')part('triangle',513,329,.055,.066)
    else if(kind==='pickup'||kind==='supply'||kind==='drop'||kind==='search'){
      rustle();tick(.053,920)
      if(kind==='search')rustle(.141,.16)
      if(kind==='pickup')note(1130,.03,.057)
    }else if(kind==='heal'||kind==='gel'){
      rustle(0,.27);note(kind==='gel'?660:523,.063,.063);note(kind==='gel'?990:784,.15,.042)
    }else if(kind==='find'||kind==='escape'||kind==='radio'){
      tick();note(587);note(880,.074);if(kind!=='find')note(1174,.152)
    }
  }
  return {play,volume}
}
