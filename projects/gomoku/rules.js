import { z } from 'zod'
import { ensure } from './runtime.js'

const axes=[[1,0],[0,1],[1,1],[1,-1]]
const inside=(x,y)=>x>=0&&x<15&&y>=0&&y<15
// Evaluate all five-cell lines through an empty square, including broken runs.
// Distinct winning replies matter: two different continuations cannot both be blocked.
function threat(board,x,y,seat) {
  let value=0
  const wins=new Set()
  for(const [dx,dy] of axes) {
    for(let start=-4;start<=0;start++) {
      if(!inside(x+start*dx,y+start*dy)||!inside(x+(start+4)*dx,y+(start+4)*dy))continue
      let own=1,gap,blocked=false
      for(let k=start;k<start+5;k++){
        if(!k)continue
        const pos=(y+k*dy)*15+x+k*dx
        if(!board[pos])gap=pos
        else if(board[pos]===seat)own++
        else {blocked=true;break}
      }
      if(blocked)continue
      if(own===5)return 10000000
      if(own===4)wins.add(gap)
      value+=[0,1,9,150,600][own]
    }
  }
  return value+(wins.size>=2?200000:wins.size*8000)
}

function bot({board,turn,winner,seats},seat){
  if(turn!==seat||winner!==null)return null
  const foe=seats.find(s=>s!==seat)
  let best=-Infinity,move=null
  for(let pos=0;pos<225;pos++){
    if(board[pos])continue
    const x=pos%15,y=Math.floor(pos/15)
    const attack=threat(board,x,y,seat),defense=threat(board,x,y,foe)
    const score=attack+.91*defense-Math.abs(7-x)-Math.abs(7-y)
    if(score>best){best=score;move={type:'place',x,y}}
  }
  return move
}

const coord=z.int().min(0).max(14)
export default {
  min:2,max:2,bot,
  action:z.strictObject({type:z.literal('place'),x:coord,y:coord}),
  view:z.strictObject({seats:z.array(z.int()).length(2),turn:z.int(),board:z.array(z.int()).length(225),
    last:z.tuple([coord,coord]).nullable(),winner:z.int().nullable()}),
  setup:({seats})=>({seats,turn:seats[0],board:Array(225).fill(0),last:null,winner:null}),
  project:s=>s,
  reduce(s,{seat,action:{x,y}}){
    ensure(s.turn===seat&&s.winner===null,'OUT_OF_TURN','请等待对手落子')
    ensure(!s.board[y*15+x],'OCCUPIED','此处已有棋子')
    s.board[y*15+x]=seat
    s.last=[x,y]
    s.turn=s.seats.find(p=>p!==seat)
    const won=axes.some(([dx,dy])=>{
      let length=1
      for(const sign of [-1,1]){
        for(let k=sign;inside(x+k*dx,y+k*dy)&&s.board[(y+k*dy)*15+x+k*dx]===seat;k+=sign)length++
      }
      return length>=5
    })
    if(!won&&s.board.includes(0))return {}
    s.winner=won?seat:0
    return {scores:s.seats.map(p=>Number(p===s.winner))}
  }
}
