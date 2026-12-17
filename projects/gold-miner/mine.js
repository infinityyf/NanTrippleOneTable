// Public field descriptions and geometry, shared by the renderer and the server.
export const WIDTH = 1120, HEIGHT = 680, PIVOT = 151, REST = 43, STAGE_MS = 90000
export const WAVES = 3
export const looks = ['老金','小焰','铁岩','阿岚','老钟','星野']
export const fieldWidth = count=>WIDTH+180*Math.max(0,count-3)
export const precious = t=>minerals[t][1]>=500
export const canPass = s=>total(s)>=s.target || s.highLeft===0
export const nextGoal = (s,stage)=>{
  const need=goal(stage,s.crew.length), cash=total(s)
  return Math.max(Math.min(s.target,cash)+need,cash+Math.round(need*.6))
}
export const SELECT_MAX = 9999
export const regions = ['黄沙谷', '赤霞峡', '白石岭', '紫铜山', '暮光镇', '日出岭']
export const types = ['初入矿谷','碎石小径','闪光洞口','邮差的包裹','蓝晶阶梯','驮晶巡游','鼹鼠隧道','断层矿带','火药回廊','藏宝天井']
export const theme = n => Math.floor((n-1)/5) % regions.length
export const kind = n => n < 4 ? n-1 : 3+(n-4)%7
export const goods = {
  bomb: ['雷管','炸掉钩上物，可跨关保留', 85],
  power: ['大力饮','负重收绳速度 ×1.8', 185],
  book: ['岩石图鉴','石块售价 ×3', 48],
  oil: ['钻石油','钻石和驮晶鼹售价 ×1.5', 240],
  luck: ['幸运草','福袋更容易开出大奖', 110]
}
// Glyph -> radius, value, retrieval speed in field pixels / second.
export const minerals = {
  g:[17,65,345], G:[25,250,185], O:[37,500,105],
  r:[19,11,152], R:[33,26,83], d:[18,600,390], b:[22,0,172],
  m:[19,28,270], M:[23,600,255], x:[22,0,750], f:[18,35,255], s:[18,140,300]
}
export function goal(stage, people) {
  const need = [650,950,1250,1450,1750,1850,1350,1900,2050,1950][kind(stage)]
  const depth = Math.min(500, Math.max(0, Math.floor((stage-4)/7))*65)
  // A solo miner handles the full field. Teams share a per-miner quota.
  const factor = people===1 ? 1.55 : people*1.2
  return Math.round((need + depth)*factor/10)*10
}
export function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (Math.imul(a,1664525) + 1013904223) >>> 0
    return a/4294967296
  }
}
// Five strata. Each crew size gets extra ore in unoccupied cells.
const strata = [
  ['..g..G...g..', '.G..r..g..G.', '...O....O...', 'g....b....r.', '..G..O..G..g'],
  ['..g.r..G.g..', '.r...G..r.O.', '..O.r..O....', 'f..G...b..G.', '.G...R...O.g'],
  ['.r..G..r..g.', '...r..g..G..', '.O...d..R..g', '..G.r..b..O.', 'G...O..G.r..'],
  ['.g...b...G..','...R....r..b','b.G...O...G.','.r..G..b.r..','..O..g..O..G'],
  ['..G....g..r.', '....d....d..', '.d..r..G...G','..r..G..r.O.', 'G..O...d....'],
  ['...g..G....g', '.M..r...M...','...G..O...G.', '..M...r..M..','O...b..G...O'],
  ['..g..m...m..','m...G...r..G','..b...m..O..','G...m..G...m','..O..r..b.O.'],
  ['...g..G...g.','.G..r....x..','..R..d.x..G.', 'd..x..r.d..r','.O..G..d..O.'],
  ['..G...r...G.','.d..x...d..x', '...d..x..d..','x..r.d..x..G','.d..x..d..d.'],
  ['..r..G....g.','.G..r..G.g..','...O..R...O.','r.G..O..G...', 'O...G..O.r.O']
]
export function field(stage, count) {
  const baseCount = Math.min(count,3)
  const roll = random(Math.imul(stage,91423)+baseCount*961)
  const rows = strata[kind(stage)]
  const deep = stage>10, grid = rows.map(r=>[...r])
  // A different shaft plan for every pass. Shift whole layers, then mirror.
  if (deep) for (const row of grid) {
    row.push(...row.splice(0,Math.floor(roll()*12)))
    if(roll()<.5) row.reverse()
  }
  const free = grid.flatMap((row,y)=> row.flatMap((t,x)=>t==='.'?[[x,y]]:[]))
  const add = t => {
    const [x,y] = free.splice(Math.floor(roll()*free.length),1)[0]
    grid[y][x]=t
  }
  if (stage>1) for(const t of 'sss') add(t)
  if (stage>3) for(const t of 'rf') add(t)
  if (deep) for(const t of 'xGbG') add(t)
  for (let i=1;i<baseCount;i++) for (const t of (stage<3?'OOGGg':'OdGGg')) add(t)
  // Keep the central approach open. The lower blast pockets still block side prizes.
  if (deep) {
    const holes=free.filter(([x,y])=>y>=2 && (x<4 || x>7))
    for(const [y,row] of grid.entries()) for(const [x,t] of row.entries()) {
      if(t!=='x' || (y>=2 && (x<4 || x>7))) continue
      const hole=holes.pop()
      if(hole) grid[hole[1]][hole[0]]='x'
      row[x]='g'
    }
    for(const x of [3,8]) {
      const y=grid.findIndex(row=>!['s','O','d','M','m'].includes(row[x]))
      if(y>=0) grid[y][x]='d'
    }
  }
  // Extend the shaft on both sides. Each additional miner brings two
  // columns with ore spread across all five depths, including the edges.
  for(let i=3;i<count;i++) {
    const types=[...(stage<3?'OOGGg':'OdGGg')]
    const flip=roll()<.5
    grid.forEach((row,j)=>{
      const t=types.splice(Math.floor(roll()*types.length),1)[0]
      const left=!!(j%2)===flip
      row.unshift(left?t:'.')
      row.push(left?'.':t)
    })
  }
  let objects=[]
  grid.forEach((row,j)=>row.forEach((t,i)=>{
    if(t==='.') return
    const move = t==='M'||t==='m'
    const radius=minerals[t][0]
    // Reserve space for motion within each vein, including the edge of the mine.
    const x = 65+i*90+Math.round((roll()*2-1)*(move?1:43-radius))
    const y = 247+j*94+Math.round((roll()*2-1)*(45-radius))
    objects.push({id:j*row.length+i,t,x,y,dir:move?(roll()<.5?1:-1):0})
  }))
  return objects
}
// Each wave is finite and only built after enough ore has left the board.
// Occupied cells include items being reeled in. No extra per-frame terrain data.
export function pack(stage) { return stage<3?'OGgG':'OGgd' }
const fieldColumns=n=>12+2*Math.max(0,n-3)
function reserveItem(id,t,columns){
  const cell=id%(columns*5)
  return {id,t,x:65+cell%columns*90,y:247+Math.floor(cell/columns)*94,dir:0}
}
// Every snapshot lists all remaining items. Initial positions come from the
// shared stage seed. Refills encode their wave and cell in the item ID.
export const oreList=items=>items.map(o=>o.t+o.id).join(',')
export function fieldReader(){
  let stage,count,initial,original,previous,items
  return (level,n,ore)=>{
    if(level!==stage || n!==count){
      stage=level;count=n
      initial=field(stage,count)
      original=new Map(initial.map(o=>[o.id,o]))
      previous=undefined
      items=undefined
    }
    if(ore===undefined)return initial
    if(ore===previous)return items
    const columns=fieldColumns(n)
    items=ore?ore.split(',').map(token=>{
      const id=Number(token.slice(1))
      return id<columns*5?original.get(id):reserveItem(id,token[0],columns)
    }):[]
    previous=ore
    return items
  }
}
export function refill(s) {
  const n=s.crew.length, columns=fieldColumns(n), cells=columns*5
  const used=new Set(s.objects.map(o=>o.id%cells))
  for(const p of s.crew)if(p.load)used.add(p.load.id%cells)
  const roll=random(s.stage*31013+n*97+s.wave*1301)
  const slots=[]
  for(let x=0;x<columns;x++)for(let y=0;y<5;y++) {
    const id=y*columns+x
    if(!used.has(id))slots.push(id)
  }
  // Split the available cells left-to-right so every part of the field refills.
  const bundle=pack(s.stage)
  for(let i=0;i<n;i++){
    const pool=slots.slice(Math.floor(i*slots.length/n),Math.floor((i+1)*slots.length/n))
    for(const t of bundle) {
      const cell=pool.splice(Math.floor(roll()*pool.length),1)[0]
      s.objects.push(reserveItem(s.wave*cells+cell,t,columns))
    }
  }
}
// Shared distances and speeds, in world units per millisecond. Only the
// rule worker can assign a load, remove an item or credit an income.
export const OUT_RATE=.78
export function reelRate(item,boosts) {
  return item?minerals[item.t][2]*(boosts.includes('power')?1.8:1)*.001:.81
}
export function ropeEnd(x,dx,dy,count) {
  return Math.min((HEIGHT-10-PIVOT)/dy,(dx>0?fieldWidth(count)-10-x:x-10)/Math.abs(dx))
}
export function point(p) {
  return [p.x+Math.sin(p.angle)*p.len,PIVOT+Math.cos(p.angle)*p.len]
}
export const sweep = (phase) => 1.297*Math.sin(phase)
export const speed = stage=>1.45+Math.min(.43,(stage-1)*.018)
export const moving = (item,elapsed)=>item.dir ? item.x+item.dir*19*Math.sin(elapsed*.0036+item.id) : item.x
export function total(s) { return s.crew.reduce((v,p)=>v+p.cash,0) }
export const colors = ['#26e7cc','#ff9b43','#fd76ae','#8bb5ff','#e1f464','#d6a0ff']
