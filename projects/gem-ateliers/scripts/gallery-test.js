import {chromium} from 'playwright'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {catalogue,portraits} from '../catalogue.js'
const host='http://127.0.0.1:'+Number(process.env.PORT||JSON.parse(readFileSync('preview.json','utf8')).port)
const browser=await chromium.launch({channel:'chrome',headless:true})
const dir='output/playwright'
mkdirSync(dir,{recursive:true})
const entries=JSON.parse(readFileSync('dist/release.json','utf8')).resources.entries
const urlFor=path=>'/assets/v1/gem-ateliers/'+entries.find(e=>e.path===path).sha256+'.'+path.split('.').at(-1)
const expected=[...catalogue(),portraits.map(([art,name])=>({art,name}))]
const p=await browser.newPage({viewport:{width:1320,height:960}})
p.setDefaultTimeout(10000)
const failures=[],checked=[],seen=new Set()
const record=label=>{checked.push(label);console.log(label)}
p.on('pageerror',e=>failures.push(e.message))
p.on('response',res=>{if(res.status()>=400)failures.push(res.status()+' '+res.url())})
p.on('request',req=>{if(!req.url().startsWith(host+'/')||req.url().endsWith('/step'))failures.push(req.url())})
const shot=async(name,fullPage=true)=>p.screenshot({path:dir+'/gallery-'+name+'.png',fullPage,animations:'disabled'})
async function inspect(){
  return p.locator('.frame').evaluateAll(async frames=>Promise.all(frames.map(async button=>{
    const img=button.querySelector('.scene')
    img.loading='eager'
    await img.decode()
    const title=button.querySelector('.caption b')
    const cost=button.querySelector('.cost')
    return {src:img.getAttribute('src'),w:img.naturalWidth,h:img.naturalHeight,title:title.textContent,
      clips:cost.scrollWidth>cost.clientWidth+2||title.scrollWidth>title.clientWidth+1,
      bonus:button.querySelector('.badge .stone')?.classList[1]}
  })))
}
async function fit(){
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
}
try{
  await p.goto(host+'/gallery')
  await p.locator('.frame').first().waitFor()
  for(let k=0;k<4;k++){
    await p.click('[data-tab="'+k+'"]')
    const cards=await inspect()
    assert.equal(cards.length,expected[k].length)
    for(const [i,c] of cards.entries()){
      const spec=expected[k][i]
      const fresh=spec.art>=910001
      assert.equal(c.title,spec.name)
      assert.ok(!c.clips,JSON.stringify(c))
      assert.equal(c.src,urlFor('play/'+spec.art+'.webp'))
      assert.ok(!seen.has(c.src)||i>=20)
      seen.add(c.src)
      if(k<3)assert.equal(c.bonus,'c'+spec.color)
      if(fresh)assert.deepEqual([c.w,c.h],[384,576])
      else assert.ok(c.w>0&&c.h>0)
    }
    await fit()
    await shot(k)
    await p.locator('.frame').first().click()
    await p.locator('dialog .canvas img').evaluate(img=>img.decode())
    const detail=p.locator('dialog .canvas img')
    const first=expected[k][0].art
    assert.equal(await detail.getAttribute('src'),urlFor('detail/'+first+(first>900000?'.webp':'.jpg')))
    if(k<3)assert.deepEqual(await detail.evaluate(el=>[el.naturalWidth,el.naturalHeight]),[768,1152])
    assert.equal(await p.locator('dialog h2').innerText(),cards[0].title)
    if(k===0)await shot('inspect',false)
    await p.keyboard.press('ArrowLeft')
    assert.equal(await p.locator('dialog h2').innerText(),cards.at(-1).title)
    await p.click('[data-skip="1"]')
    await detail.evaluate(img=>img.decode())
    assert.equal(await p.locator('dialog h2').innerText(),cards[0].title)
    await p.keyboard.press('Escape')
    if(k<3)for(let i=0;i<5;i++){
      await p.click('[data-color="'+i+'"]')
      const matching=await inspect()
      assert.equal(matching.length,[8,6,4][k])
      assert.ok(matching.every(c=>c.bonus==='c'+i))
    }
    record('group '+k+' verified '+cards.length+' images, detail view and pagination')
  }
  assert.equal(seen.size,70)
  for(const w of [320,390,768,1024]){
    await p.setViewportSize({width:w,height:844})
    await p.click('[data-tab="1"]')
    await fit()
    const images=await inspect()
    assert.ok(images.every(c=>!c.clips))
    if(w===390)await shot('mobile',false)
    await p.locator('.frame').first().click()
    await p.locator('dialog .canvas img').evaluate(img=>img.decode())
    assert.ok(await p.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
    await p.click('[data-close]')
    record('layout '+w)
  }
  assert.deepEqual(failures,[])
  record('70 distinct files decoded, no errors, no room or remote requests')
  writeFileSync(dir+'/gallery.json',JSON.stringify({checked,failures},null,2))
}catch(e){await shot('failure',false);throw e}
finally{await browser.close()}
