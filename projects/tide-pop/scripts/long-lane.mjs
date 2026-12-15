// Local operator fixture only. Keep the distributable archive unchanged.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
packet.worker+=`
if(globalThis.nanInput.op==='stream'){
  const apply=globalThis.nanFrame
  globalThis.nanFrame=input=>{
    const s=input.state
    if(s.phase==='running'&&!s.rangeReady){
      s.rangeReady=true
      s.map.fill('.')
      s.items=[]
      s.hidden={}
      s.actors.forEach((p,i)=>{p.pos=[0,164,44,120][i]})
    }
    return apply(input)
  }
}
`
mkdirSync('output/playwright',{recursive:true})
writeFileSync('output/playwright/long-lane.json',JSON.stringify(packet))
