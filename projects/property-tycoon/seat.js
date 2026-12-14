import {activeSeat,canBid,player} from './table.js'

// The player whose decision is due and the page that owns their seat are
// independent. A takeover may change only canAct, without advancing window.
export function needsControl(view){
  const {me,data:s}=view
  if(view.status!=='active'||view.canAct||me.seat==null||s.phase==='finished')return false
  const self=player(s,me.seat)
  return !!self&&!self.out&&(activeSeat(s)===me.seat||canBid(s,me.seat))
}

// A read started before a host push must not restore the old controller flag,
// even when the match and decision window are unchanged.
export function viewStream(accept){
  let revision=0
  const push=view=>{revision++;accept(view)}
  async function refresh(read){
    const request=++revision
    const view=await read()
    if(request===revision)push(view)
  }
  return {push,refresh}
}
