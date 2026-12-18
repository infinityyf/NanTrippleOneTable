import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { maps } from '../maps.js'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 450 } })
  mkdirSync('output/contact', { recursive: true })
  await page.setContent('<body style="margin:0"><canvas width="600" height="450"></canvas></body>')
  for (const m of Object.values(maps)) {
    const img =
      'data:image/png;base64,' + readFileSync('resources/play/scenes/' + m.id + '.png').toString('base64')
    await page.evaluate(
      async ({ m, img }) => {
        const el = new Image()
        el.src = img
        await el.decode()
        const c = document.querySelector('canvas').getContext('2d')
        c.save()
        c.scale(0.5, 0.5)
        c.fillStyle = '#060715'
        c.fillRect(0, 0, 1200, 900)
        c.drawImage(el, ...(m.frame || [0, 0, 1200, 900]))
        const shape = (a, color, close = true, fill = false) => {
          c.beginPath()
          for (const v of a) c.lineTo(...v)
          if (close) c.closePath()
          if (fill) {
            c.fillStyle = color
            c.fill()
          }
          c.strokeStyle = color
          c.lineWidth = 2
          c.stroke()
        }
        for (const { vertices } of m.shapes) shape(vertices, '#65fff6a1')
        for (const v of m.walls) shape(v, '#ff527a', false)
        for (const { vertices } of m.holes) shape(vertices, '#ff527a')
        for (const { vertices } of m.solids || []) shape(vertices, '#f044216f', true, true)
        c.font = 'bold 22px Arial'
        c.lineWidth = 4
        c.textAlign = 'center'
        for (const { i, x, y } of m.nodes) {
          c.strokeStyle = 'black'
          c.strokeText(i, x, y + 7)
          c.fillStyle = '#ffff68'
          c.fillText(i, x, y + 7)
        }
        c.restore()
      },
      { m, img },
    )
    await page.screenshot({ path: 'output/contact/' + m.id + '.png' })
  }
} finally {
  await browser.close()
}
const choices = Object.values(maps)
  .map((m) => '<option value="' + m.id + '">' + (m.id === 13 ? '地下层' : m.id) + '　' + m.name + '</option>')
  .join('')
const captions = Object.values(maps).map((m) => m.nodes.map((n) => n.i + ' ' + n.title).join('　'))
writeFileSync(
  'output/map-review.html',
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>鹅鸭杀地图核对</title>
<style>
body{background:#111520;color:#edf0fd;margin:3vw;font:16px/1.7 system-ui}
header,div{display:flex;flex-wrap:wrap;gap:1em;align-items:center}
header{position:sticky;z-index:1;top:0;background:#111520ec;padding:6px 0}
select{font:inherit;color:inherit;border:1px solid #586575;background:#151d2c;padding:5px}
section{flex:1 1 450px}img{width:100%;object-fit:contain}b{color:#ffdb88}h1{font-size:21px}
a{color:#91ffdf}p{color:#b5bbcf}
</style>
<header><h1>鹅鸭杀地图核对</h1><select>${choices}</select>
<label><input type="checkbox" checked>显示碰撞轮廓</label><a id="asset">打开场景原图</a></header>
<b></b>
<div><section><h2>场景与碰撞</h2><img id="hit"></section><section><h2>局内地图</h2><img id="plan"></section></div>
<p>浅蓝线是房间和通道边界，红线是墙或不可进入区域，红色半透明块是家具。编号标注交互位置，通道衔接处的蓝线允许通行。</p>
<p id="caption"></p><div><section><h2>地图资料</h2><img id="original"></section>
<section><h2>实机画面</h2><img id="screen"></section></div>
<script>
const labels=${JSON.stringify(captions)},sel=document.querySelector('select'),chk=document.querySelector('input')
sel.value='4'
function update(){
 const id=Number(sel.value)
 document.querySelector('b').textContent=id===12?'鸭城商场使用重建布局，资料图为宣传画。':id===4?'庄园实景采用本次提供的原图。':'场景参照所附资料重新绘制。'
 const imagePath='../resources/play/scenes/'+id+'.png'
 document.getElementById('asset').href=imagePath
 document.getElementById('hit').src=chk.checked?'contact/'+id+'.png':imagePath
 document.getElementById('caption').textContent=labels[id-1]
 document.getElementById('plan').src='playwright/plan-'+id+'.png'
 document.getElementById('screen').src='playwright/map-'+id+'.png'
 document.getElementById('original').src='../resources/detail/maps/'+id+(id>=4&&id<=9?'.png':'.webp')
}
sel.onchange=chk.onchange=update;update()
</script></html>`,
)
