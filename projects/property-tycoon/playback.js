// The SDK keeps the live control window. This queue owns only the displayed
// view. A later purchase, card or turn must not replace a pawn in flight.
const sameViewer=(a,b)=>a?.matchId===b.matchId&&a.me.id===b.me.id&&a.me.seat===b.me.seat
export function playback(display){
  const pending=[]
  let latest,shown,playing=false
  function seek(view=latest){
    pending.length=0
    latest=shown=view
    playing=false
    if(view)display(view,null)
  }
  function drain(){
    while(!playing&&pending.length){
      const previous=shown
      shown=pending.shift()
      playing=!!display(shown,previous)
    }
  }
  function push(view,reset=false){
    if(!latest||view.matchId!==latest.matchId)return seek(view)
    if(view.window<latest.window)return
    if(reset||view.status==='aborted')return seek(view)
    if(sameViewer(latest,view)&&latest.window===view.window&&latest.canAct===view.canAct&&
       latest.status===view.status&&JSON.stringify(latest.players)===JSON.stringify(view.players))return
    latest=view
    pending.push(view)
    drain()
  }
  return {push,seek,finish(){playing=false;drain()},
    backlog:()=>pending.reduce((n,v)=>n+Number(!!v.data.track.length),0)}
}

// The snapshot already has the destination. Inspect the last tile shown during a hop.
export const pawnTile=(piece,trip)=>trip?.seat===piece.seat?(trip.current??trip.steps[Math.max(0,trip.last)]):piece.at

export const hopTime=375
// Cap the amount of motion consumed by one rendered frame. A slow frame
// must not swallow whole tiles. Only accelerate if more trips are queued.
export function advanceHop(progress,dt,backlog,quiet){
  const ms=quiet?190:Math.max(180,hopTime-65*backlog)
  return progress+Math.min(80,Math.max(0,dt))/ms
}
