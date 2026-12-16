import game from '../rules.js'
import {bestMove} from '../master.js'
// Frozen opponent: this game's single-move evaluator from 1.1.0.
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


const openings = [[],[112,113,128,96],[112,127,98,82],[96,112,97,126],[112,96,114,110,98,129],[127,111,112,113,97,142],[113,111,98,126,95,114],[97,113,81,65,142,111]]
let wins=0,losses=0,draws=0
const times=[]
for(const opening of openings)for(const master of [1,2]){
 const s=game.setup({seats:[1,2]})
 let i=0
 const moves=[]
 while(s.winner===null) {
  const mover=s.turn
  let pos=opening[i]
  if(pos==null){
   if(mover===master) {
    const stat={}
    pos=bestMove(s.board,mover,stat)
    if(stat.ms>1) times.push(stat.ms)
   }else{
    const {x,y}=bot(s,mover)
    pos=y*15+x
   }
  }
  game.reduce(s,{seat:mover,action:{type:'place',x:pos%15,y:Math.floor(pos/15)}})
  i++
 }
 console.log(master===1?'black':'white',i,s.winner===master?'win':s.winner?'loss':'draw',s.moves.join(','))
 if(s.winner===master)wins++;else if(s.winner)losses++;else draws++
}
console.log({wins,losses,draws,peak:Math.max(...times),mean:times.reduce((a,b)=>a+b)/times.length})
