import {W,H,next} from './gameplay.js'

// The six rows describe the northwest quarter, including both central axes.
// Mechanism tracks are placed separately and rotated 180° for the other team.
export const beltDir={'^':1,'>':2,'v':3,'<':4}
export const featureOf=c=>beltDir[c]?'belt':c==='A'||c==='B'?'portal':c
export const features={
  belt:['传送带','按住方向可逆行或侧出。松开后随箭头移动，水弹仍自动运送。'],
  portal:['传送门','踏入同色同符号的门会瞬移到另一端。出口有水弹时暂停传送。'],
  i:['冰面','按住方向可转向。松开后沿上次移动方向滑行，直到离开冰面或受阻。'],
  b:['加速板','踩到闪电标记会加速穿过该格，适合快速突围。'],
  m:['泥潭','踩进泥潭会放慢脚步，放水弹前先看好退路。'],
  f:['喷泉','井口每四秒喷水一次。红灯闪烁一秒后喷发，能伤人和引爆水弹。']
}
export const ventPhase=tick=>tick<0?-1:Math.floor(tick)%80
export const ventActive=tick=>ventPhase(tick)>=70
export const ventWarning=tick=>ventPhase(tick)>=50&&!ventActive(tick)
const flip={'>':'<','<':'>','^':'v','v':'^'}
function level(name,style,tip,quadrant,tracks=[],gift='shield'){
  const rows=quadrant.split(' ')
  if(rows.length!==6||rows.some(r=>r.length!==8))throw Error('Invalid map '+name)
  const grid=Array.from({length:W*H},(_,n)=>{
    const x=n%W,y=Math.floor(n/W)
    return rows[Math.min(y,H-1-y)][Math.min(x,W-1-x)]
  })
  const floor=Array(W*H).fill('.'),links={}
  const place=(n,c)=>{
    if(n<0||n>=W*H||floor[n]!=='.')throw Error(name+' track overlap '+n)
    grid[n]='.'
    floor[n]=c
  }
  for(const [x,y,pattern,vertical] of tracks){
    for(let i=0;i<pattern.length;i++){
      const c=pattern[i],n=x+y*W+i*(vertical?W:1),other=W*H-1-n
      place(n,c)
      if(n!==other)place(other,flip[c]??c)
      if(c==='A'||c==='B'){links[n]=other;links[other]=n}
    }
  }
  const pads=[]
  floor.forEach((c,pos)=>{
    if(c==='.')return
    pads.push({pos,c})
    if(beltDir[c]){
      const exit=next(pos,beltDir[c])
      if(exit<0)throw Error('Invalid belt '+name)
      grid[exit]='.'
    }
  })
  const kinds=[...new Set(pads.map(({c})=>featureOf(c)))]
  // Initial rewards never obscure an active tile or get buried under a block.
  const items=[]
  for(const [x,y,kind] of [[7,2,'range'],[7,8,'range'],[4,5,'capacity'],[10,5,'speed'],[6,5,gift]]){
    let pos,nearest=Infinity
    for(let i=0;i<grid.length;i++){
      const dx=i%W,dy=Math.floor(i/W)
      if(grid[i]!=='.'||floor[i]!=='.'||items.some(a=>a.pos===i)||dx<2||dx>12||dy<1||dy>9)continue
      const d=(dx-x)**2+(dy-y)**2
      if(d<nearest){nearest=d;pos=i}
    }
    if(pos!==undefined)items.push({pos,kind})
  }
  return {name,style,tip,grid:grid.join(''),floor:floor.join(''),links,pads,kinds,items}
}
export const maps=[
  level('椰风岛','coast','木箱与灌木交错，绕到青石后躲开水浪。','...x.o.x .#.#x#.# ...ox... x#x#.#x# .o..x.o. x#.#.#.#'),
  level('汽轮码头','dock','两条反向货道横贯码头，送一颗水弹到对岸。','...xo..x .#.#x.x# ...xxx.. x.x##.o. .#.ox.#x o.x...x.',[[2,2,'>>>>>>>>>>']]),
  level('双月星港','space','双月门连接对角，沿外环绕到对手身后。','...x.#ox .#...#.. ..o#.x#. x.#...o. .xx.#x#. #...x..x',[[3,1,'A'],[11,1,'B']]),
  level('极光冰桥','snow','十字冰桥直达中心，先算好停步的位置。','...o..ox .#.#x#.# ...x#..o o#..xox# .x.#.#.. .o.x..x.',[[7,1,'iiii',1],[2,5,'iiiii']]),
  level('蜂蜜花园','grove','花圃中央都是黏泥，两侧的草径比较快。','...ox.o. .#..#.#x ..ox.oo. o..#o#.x x#o...ox ..x.o#..',[[3,2,'mmm'],[9,2,'mmm'],[5,4,'mmmmm']]),
  level('赤陶温泉','lava','井口同一时间喷发，红灯亮时远离十字路口。','...x..o. .#.##x.# ...o..x. x#...#.. ..#x..o. o..o.#..',[[2,2,'f'],[12,2,'f'],[7,3,'f'],[4,5,'f'],[7,5,'f']]),
  level('汽水赛道','city','四角近道加速汇入中线，借速度抢先拿道具。','...x...x .#.xxx.# ...#...o .#x..#x. .#..x..x o..#..#.',[[2,1,'b',1],[12,1,'b',1],[3,3,'bb'],[10,3,'bb'],[7,4,'b']],'speed'),
  level('齿轮车间','factory','内环顺时针运转，离带时向侧面走。','...xx..x .#...#x. ..xoxxo. x..##.ox o.#...#. .x.o.#x.',[[3,2,'>>>>>>>>'],[11,2,'vvvvvv',1],[7,1,'b']]),
  level('琥珀矿井','mine','竖直矿道把水弹运向底层，矿门连通东西两翼。','...o#..x .#.x.x#. ...#o#.. x#.x#..o .o.#.x.# x...#..x',[[4,1,'vvvvvvvv',1],[1,4,'A'],[7,2,'B']]),
  level('薄荷冰糖','candy','冰糖滑道尽头就是星门，滑进去就能换边。','...xo.x. .#..o#x# ...#x..x o.x#.ox. x#..xo#x ..x..#..',[[2,2,'iiiiiA'],[2,4,'B'],[10,2,'iii',1]]),
  level('雾松林地','grove','两扇林间门藏在泥潭旁，草丛后有近路。','...o.o#. .#.oo.#o ..o#..o. o#...oo# ..oo#..o .#.o..#.',[[2,3,'A'],[12,3,'B'],[3,3,'mm'],[10,3,'mm'],[6,4,'mmm']]),
  level('流金沙海','dune','流沙拖慢脚步，中轴闪电板适合穿越沙丘。','...x..#o .#.#..x. ...x#..x x..o..#. .##.x.ox .x..x...',[[2,2,'mmmm'],[9,2,'mmmm'],[3,4,'mmm'],[7,1,'bbbb',1]],'speed'),
  level('脉冲水厂','factory','传送带终点有喷泉，留意亮灯后再上带。','...x#..x .#.#.x#. ...x.oxx x.x..#.. ....#xo. o.#.x..#',[[2,3,'>>>>>f'],[9,1,'vvvf',1],[1,5,'f']]),
  level('莓果回廊','candy','果酱会黏住脚步，饼干带可以绕过中心泥地。','...ox.oo .#..x#.# ..ox..ox .#o#x#.. xo.o..#o ..#x.o..',[[2,1,'>>>>>>'],[12,1,'vvvv',1],[4,4,'mmmmmmm'],[6,5,'m']]),
  level('珊瑚潮眼','reef','从潮眼传送到另一侧，落点两边会定时喷水。','...x.o.x .#o..x.# ....#..o o#..xo#. ..x#...x x...x#..',[[4,2,'fAf'],[8,2,'fBf'],[7,5,'f']]),
  level('雪顶速降','snow','从冰坡滑到加速板，注意下方交叉的冰道。','...o.x.. .#.ox.#o ..x..x#. x..#.o.x .#x.x.#. o..xo...',[[2,1,'iiiib',1],[12,1,'iiii',1],[5,2,'biiib'],[5,5,'ii']]),
  level('熔岩栈道','lava','穿过热泥抢夺中央护盾，喷发前留好退路。','...x.o#. .#..#ox. ...#..x# x.o..#.. .x..ox#. ..#x...x',[[3,1,'mm',1],[11,1,'mm',1],[4,3,'fmfmfmf'],[2,5,'f'],[6,5,'m']]),
  level('霓虹立交','city','闪电直道与对角门相连，侧巷的传送带反向行驶。','...x..xx .#..#..o ...x.#.. .#..xx.# ox#...x. .o..#..x',[[2,2,'bbA'],[10,2,'Bbb'],[3,4,'>>>>>>>>'],[7,2,'b']]),
  level('沉船涡流','reef','两股洋流把你送到冰层，顺势滑入深海门。','...o#.xx .#...ox. ..o.#..x x#x..#.. .o.#..o. #.x..x..',[[2,2,'>>>iiiA'],[10,2,'vviiB',1],[6,5,'i']]),
  level('星环终点','space','外圈轨道通向星门，中央喷泉定时封锁通路。','...x..ox .#.x.#.. ...ox..x x..#.#o. .#xo..x. o..x.#..',[[2,1,'>>>>>>A'],[12,1,'vvvB',1],[4,3,'fibifib'],[3,5,'bif'],[7,5,'f']])
]
export const mapFor=id=>maps[id]??maps[0]
