// Public field descriptions and geometry, shared by the renderer and the server.
export const WIDTH = 1120, HEIGHT = 680, PIVOT = 151, REST = 43, STAGE_MS = 60000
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
  return Math.round((need + depth)*(1 + .49*(people-1))/10)*10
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
  const roll = random(Math.imul(stage,91423)+count*961)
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
  for (let i=1;i<count;i++) for (const t of (stage<3?'OOGGg':'OdGGg')) add(t)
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
  let objects=[]
  grid.forEach((row,j)=>row.forEach((t,i)=>{
    if(t==='.') return
    const move = t==='M'||t==='m'
    const radius=minerals[t][0]
    // Reserve space for motion within each vein, including the edge of the mine.
    const x = 65+i*90+Math.round((roll()*2-1)*(move?1:43-radius))
    const y = 247+j*94+Math.round((roll()*2-1)*(45-radius))
    objects.push({id:j*12+i,t,x,y,dir:move?(roll()<.5?1:-1):0})
  }))
  return objects
}
export function point(p) {
  return [p.x+Math.sin(p.angle)*p.len,PIVOT+Math.cos(p.angle)*p.len]
}
export const sweep = (phase) => 1.297*Math.sin(phase)
export const speed = stage=>1.45+Math.min(.43,(stage-1)*.018)
export const moving = (item,elapsed)=>item.dir ? item.x+item.dir*19*Math.sin(elapsed*.0036+item.id) : item.x
export function total(s) { return s.crew.reduce((v,p)=>v+p.cash,0) }
export const colors = ['#26e7cc','#ff9b43','#fd76ae','#8bb5ff','#e1f464']
