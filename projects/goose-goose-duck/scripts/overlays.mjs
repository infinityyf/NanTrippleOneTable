import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tracks } from '../hazards.js'
import { maps, area, floor } from '../maps.js'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 600, height: 450 } })
  mkdirSync('output/contact', { recursive: true })
  await page.setContent('<body style="margin:0"><canvas width="600" height="450"></canvas></body>')
  for (const m of Object.values(maps)) {
    const img =
      'data:image/png;base64,' + readFileSync('resources/play/scenes/' + m.id + '.png').toString('base64')
    const doors = (m.id === 10 ? [1, 2, 3, 4, 5, 6, 7, 8] : m.hazards.锁门 !== undefined ? [0] : []).flatMap(
      (node) => area({ map: m.id, event: { name: m.id === 10 ? '随机锁门' : '锁门', node } }).doors,
    )
    const track = Object.keys(m.hazards)
      .map((k) => tracks[k])
      .find(Boolean)
    const pixels = Buffer.alloc(600 * 450)
    for (let i = 0; i < pixels.length; i++) {
      const q = { x: (i % 600) * 2 + 1, y: Math.floor(i / 600) * 2 + 1 }
      pixels[i] = floor(m, q, 6) ? 1 : floor(m, q) ? 2 : 0
    }
    await page.evaluate(
      async ({ m, img, doors, track, mask }) => {
        const el = new Image()
        el.src = img
        await el.decode()
        const c = document.querySelector('canvas').getContext('2d')
        c.save()
        c.scale(0.5, 0.5)
        c.fillStyle = '#060715'
        c.fillRect(0, 0, 1200, 900)
        c.drawImage(el, ...(m.frame || [0, 0, 1200, 900]))
        const body = atob(mask),
          layer = c.getImageData(0, 0, 600, 450)
        for (let i = 0; i < body.length; i++) {
          const k = body.charCodeAt(i)
          if (!k) continue
          const a = k === 1 ? 0.16 : 0.38
          const color = k === 1 ? [0, 248, 174] : [198, 119, 255]
          for (let j = 0; j < 3; j++) layer.data[i * 4 + j] = layer.data[i * 4 + j] * (1 - a) + color[j] * a
        }
        c.putImageData(layer, 0, 0)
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
        if (track) {
          c.lineJoin = c.lineCap = 'round'
          c.beginPath()
          for (const p of track.path) c.lineTo(p.x, p.y)
          c.strokeStyle = '#ff65295c'
          c.lineWidth = track.radius * 2
          c.stroke()
          shape(
            track.path.map((q) => [q.x, q.y]),
            '#ff874c',
            false,
          )
        }
        for (const [a, b] of doors) {
          c.beginPath()
          c.moveTo(...a)
          c.lineTo(...b)
          c.lineWidth = 7
          c.strokeStyle = '#ffd14e'
          c.stroke()
        }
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
      { m, img, doors, track, mask: pixels.toString('base64') },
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
<label><input type="checkbox" checked>显示碰撞轮廓</label><a id="asset">打开场景原图</a><a href="mechanisms/index.html">查看机关与预警</a></header>
<b></b>
<div><section><h2>场景与碰撞</h2><img id="hit"></section><section><h2>局内地图</h2><img id="plan"></section></div>
<p>绿色是角色脚底可达的地面，紫边是预留的碰撞间距。红线是墙或坑，红色块是家具，金色短线是可锁的门，橙色带标出移动机关轨迹。浅蓝线标出区域边界，编号对应交互位置。</p>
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
