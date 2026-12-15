// Only the host supplies identities. The rules and the action payloads know seats.
export function bindPlayers(v,game){
  if(v.gameId!==game.id||v.game?.id!==game.id||v.version!==game.version||v.game.version!==game.version)return null
  const seats=v.data?.players?.map(p=>p.seat)
  if(!seats||!Array.isArray(v.players)||v.players.length!==seats.length||!v.me)return null
  const bySeat=new Map(v.players.map(p=>[p.seat,p]))
  if(new Set(seats).size!==seats.length||new Set(v.players.map(p=>p.id)).size!==seats.length)return null
  if(!seats.every(s=>Number.isInteger(s)&&s>0&&bySeat.has(s)))return null
  if(v.me.seat!==null){
    if(!bySeat.has(v.me.seat)||bySeat.get(v.me.seat).id!==v.me.id)return null
    bySeat.set(v.me.seat,v.me)
  }
  return {...v,players:seats.map(s=>bySeat.get(s)),canAct:v.me.seat!==null&&v.canAct&&v.status==='active'}
}
// Public profile indices. The game bundles its own pinned Phosphor icons.
export const portraits=['planet','sun','club','diamond','lightning','spade','leaf','heart']
export function portraitIndex(n){
  return Number.isInteger(n)&&n>=0&&n<portraits.length?n:null
}
