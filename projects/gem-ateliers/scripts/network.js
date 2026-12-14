import {chromium} from 'playwright'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
const log=[]
const pack=JSON.parse(readFileSync('dist/release.json','utf8')).resources
const tags=new Map(pack.entries.map(e=>[e.sha256,e.path]))
const kind=r=>tags.get(r.path.split('/').at(-1).split('.')[0])??''
const browser=await chromium.launch({channel:'chrome',headless:true})
const host='http://127.0.0.1:'+Number(process.env.PORT||JSON.parse(readFileSync('preview.json')).port)
async function sample(i,album=false){
 const ctx=await browser.newContext({viewport:{width:1440,height:900}})
 const p=await ctx.newPage()
 p.setDefaultTimeout(8000)
 const url=host+(album?'/gallery':'/')
 const traffic=new Map(), failures=[]
 const cd=await ctx.newCDPSession(p)
 await cd.send("Network.enable")
 cd.on("Network.requestWillBeSent", v=>{
   if(!v.request.url.startsWith(host+'/'))return
   const path=new URL(v.request.url).pathname
   let method=''
   if(path==='/step'&&v.request.postData)method=JSON.parse(v.request.postData).method
   traffic.set(v.requestId,{path,method,n:0,cached:false,done:false})
 })
 cd.on("Network.requestServedFromCache",v=>{const rec=traffic.get(v.requestId);if(rec)rec.cached=true})
 cd.on("Network.responseReceived",v=>{const rec=traffic.get(v.requestId);if(!rec)return;if(v.response.fromDiskCache)rec.cached=true;if(v.response.status>=400)failures.push(rec.path)})
 cd.on("Network.loadingFinished",v=>{const rec=traffic.get(v.requestId);if(rec){rec.n=v.encodedDataLength;rec.done=true}})
 const frame=p.frameLocator("iframe")
 async function measure(tag){
   if(album){
     await p.locator('.frame').first().waitFor()
     await p.locator('.scene').evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode()})))
   }else {
     await frame.locator('.market .painting').first().waitFor()
     await frame.locator('body').evaluate(b=>Promise.all([...b.querySelectorAll('img')].map(img=>img.decode())))
   }
   await p.waitForTimeout(180)
   const current=[...traffic.values()].filter(a=>a.done)
   const transferred=current.filter(r=>!r.cached&&r.n>0)
   const files=transferred.filter(r=>r.path.startsWith('/assets/v1/'))
   const sum=rs=>rs.reduce((n,r)=>n+r.n,0)
   const result={sample:i,tag,total:sum(transferred),media:sum(files),play:sum(files.filter(r=>kind(r).startsWith('play/'))),wood:sum(files.filter(r=>kind(r)==='boot/wood.webp')),requests:transferred.length,cachedOrSkipped:current.length-transferred.length,view:transferred.filter(r=>r.method==='view').map(r=>r.n)}
   assert.ok(!transferred.some(r=>r.path.startsWith('/media/')))
   assert.ok(files.every(r=>kind(r)&&!kind(r).startsWith('detail/')))
   if (tag==='cold')assert.ok(result.media>0&&result.total<2000000)
   if (tag==='overview'||tag==='warm')assert.equal(result.media,0)
   log.push(result)
   traffic.clear()
 }
 await p.goto(url)
 await measure(album?'gallery0':'cold')
 if(album){
   for(let k=1;k<4;k++){await p.click('[data-tab="'+k+'"]');await measure('gallery'+k)}
 }else if(i===1){
   await frame.locator('[data-op=overview]').click()
   await measure('overview')
   await p.reload();await measure('warm')
   traffic.clear()
   await p.waitForTimeout(7100)
   await measure('idle7.28s')
 }
 if(failures.length)throw Error(JSON.stringify(failures))
 await ctx.close()
}
try{
 for(let k=1;k<=5;k++)await sample(k)
 await sample(6,true)
 const mean=log.filter(x=>x.tag==='cold').reduce((s,x)=>s+x.total,0)/5
 const gallery=log.filter(x=>x.tag.startsWith('gallery')).reduce((s,x)=>s+x.total,0)
 console.log({mean,gallery,warm:log.find(x=>x.tag==='warm'),idle:log.find(x=>x.tag.startsWith('idle'))})
 mkdirSync('output/playwright',{recursive:true})
 writeFileSync('output/playwright/network.json',JSON.stringify({mean,gallery,log},null,2))
}finally{await browser.close()}
