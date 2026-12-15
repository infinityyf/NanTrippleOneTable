// Run the existing Playwright CLI scenarios against a fresh preview process.
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {readFileSync,mkdirSync} from 'node:fs'
import {once} from 'node:events'
const port=24392,origin='http://127.0.0.1:'+port
mkdirSync('output/playwright',{recursive:true})
const preview=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,PORT:String(port)}})
let browser
try{
  await Promise.race([once(preview.stdout,'data'),once(preview,'exit').then(()=>{throw Error('Preview did not start')})])
  browser=await chromium.launch({channel:'chrome',headless:true})
  for(const name of ['slide','sdk-fixture','four','duel','mobile','maps','gestures']){
    if(process.argv.length>2&&!process.argv.includes(name))continue
    const ctx=await browser.newContext(),page=await ctx.newPage()
    try{
      await page.goto(origin)
      const scenario=readFileSync('scripts/'+name+'.pw','utf8').replaceAll('http://127.0.0.1:24390',origin)
      const {default:run}=await import('data:text/javascript;base64,'+Buffer.from('export default '+scenario).toString('base64'))
      console.log(name,await run(page))
    }catch(e){
      process.exitCode=1
      console.error(name,e.message.slice(0,600))
    }finally{await ctx.close()}
  }
}finally{
  await browser?.close()
  preview.kill()
}
