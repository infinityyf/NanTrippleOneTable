import spec from './cards_manifest.json' with {type:'json'}

export const game = spec.game
export const setupFor = n => spec.setup_by_players.find(r=>r.players===n)
export const rewards = spec.saboteur_win_reward_nuggets
export const tools = {lantern:'灯', pickaxe:'镐子', cart:'矿车'}
export const cards = Object.fromEntries(spec.cards.map(c=>[Number(c.id.slice(0,2)),c]))
export const card = id => cards[Math.abs(id)]
export const art = id => 'play/'+String(Math.abs(id)).padStart(2,'0')+'.png'
export const thumbnail = id => 'play/thumbs/'+String(Math.abs(id)).padStart(2,'0')+'.webp'
export const copies = id => Array(card(id).count).fill(id)
export const deck = Object.keys(cards).map(Number).filter(n=>n>=7 && n<=33).flatMap(copies)
export const bullion = [34,35,36].flatMap(copies)
export const points = ids => ids.reduce((sum,id)=>sum+card(id).meta.nuggets,0)
export const isRoad = id => Math.abs(id)>=7 && Math.abs(id)<=22
export const dead = id => !!card(id)?.meta.dead_end
export const shortName = id => card(id).name_zh.split('（')[0].replace('：','').replace('坏掉的','破坏').replace(' T 字','T').replace('金矿卡','金矿')
export const coord = pos => String.fromCharCode(65+pos%9)+(Math.floor(pos/9)+1)
const index = ([x,y]) => (y-1)*game.board_cols+x-1
export const start = index(game.start_pos_1based)
export const goals = game.goal_positions_1based.map(index)
export const size = game.board_cols * game.board_rows
export const hidden = 99
export function initialBoard() {
  const board = Array(size).fill(0)
  board[start]=1
  for(const pos of goals) board[pos]=hidden
  return board
}

// A signed tile ID encodes the original image (+) or its half-turn (-).
// Each internally connected group is a bit set of N,E,S,W ports.
const mask = faces => faces.reduce((m,f)=>m | (1<<'NESW'.indexOf(f)),0)
const half = m => ((m<<2)|(m>>2))&15
const exits = {}, groups = {}
for (const [id,c] of Object.entries(cards)) {
  if (!c.meta.openings) continue
  exits[id] = mask(c.meta.openings)
  groups[id] = c.meta.connected_groups.map(mask)
  exits[-id] = half(exits[id])
  groups[-id] = groups[id].map(half)
}
export const openings = id => exits[id] ?? 0
export const neighbors = Array.from({length:size},(_,i)=>[
  [i-9,1,4], [i%9===8?-1:i+1,2,8], [i+9,4,1], [i%9?i-1:-1,8,2],
].filter(([p])=>p>=0 && p<size))

// Flood ports, not cards. Entering a dead end lights only its incoming arm.
export function reach(board) {
  const live=Array(size).fill(0)
  live[start]=openings(board[start])
  const queue=[start]
  for (let k=0;k<queue.length;k++) {
    const p=queue[k]
    for(const [q,out,into] of neighbors[p]) {
      if (!(live[p]&out) || (live[q]&into) || !(openings(board[q])&into)) continue
      live[q] |= groups[board[q]].find(g=>g&into)
      queue.push(q)
    }
  }
  return live
}
export function legal(board,p,tile,live=reach(board)) {
  if(!Number.isInteger(p) || board[p]!==0 || !isRoad(tile)) return false
  let connected=false
  for (const [q,out,into] of neighbors[p]) {
    if (!board[q] || board[q]===hidden) continue
    const open=!!(openings(tile)&out)
    if(open!==!!(openings(board[q])&into)) return false
    if(open && (live[q]&into)) connected=true
  }
  return connected
}
export function placements(board,tile,live=reach(board)) {
  return board.flatMap((v,p)=>legal(board,p,tile,live)?[p]:[])
}
export function toolOptions(id,broken) {
  const meta=card(id).meta
  return (meta.tools??[]).filter(t=>broken.includes(t)===(meta.action==='fix_tool'))
}
export function goalContacts(board,live,p,trigger) {
  const hits=neighbors[p].filter(([q,,into])=>live[q]&into)
  return hits.sort(([q],[r])=>Number(r===trigger)-Number(q===trigger))
}
export function orient(board,pos,id,edge) {
  // When alignment is impossible, preserve the edge that revealed the stone.
  const choices=[id,-id].filter(t=>openings(t)&edge)
  const conflicts=t=>neighbors[pos].filter(([q,o,i])=>board[q] && board[q]!==hidden &&
    !!(openings(t)&o)!==!!(openings(board[q])&i)).length
  return choices.sort((a,b)=>conflicts(a)-conflicts(b))[0]
}
