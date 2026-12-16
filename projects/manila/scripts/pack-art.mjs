// Convert the original paintings for the offline startup pack. Run from the game root.
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
  const page=await browser.newPage()
  mkdirSync('output/playwright',{recursive:true})
  const paintings=['cargo','bay','cover']
  for(const name of paintings.filter(n=>!process.argv[2]||n===process.argv[2])){
    const png=readFileSync('art-sources/'+name+'.png').toString('base64')
    for(const preview of [false,true]){
      const {base64,w,h}=await page.evaluate(async ({png,limit,quality})=>{
        const img=new Image()
        img.src='data:image/png;base64,'+png
        await img.decode()
        const scale=Math.min(1,limit/img.width)
        const c=document.createElement('canvas')
        const w=c.width=Math.round(img.width*scale), h=c.height=Math.round(img.height*scale)
        const ctx=c.getContext('2d')
        ctx.imageSmoothingQuality='high'
        ctx.drawImage(img,0,0,w,h)
        return {base64:c.toDataURL('image/webp',quality).split(',')[1],w,h}
      },{png,limit:preview?630:name==='cargo'?256:2400,quality:name==='cover'?0.88:0.93})
      const bytes=Buffer.from(base64,'base64')
      const dir='resources/boot/'
      mkdirSync(dir,{recursive:true})
      writeFileSync((preview?'output/playwright/art-':dir)+name+'.webp',bytes)
      console.log(name,w,h,bytes.length)
    }
  }
}finally{await browser.close()}
