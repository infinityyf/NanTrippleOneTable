// The worker owns a fresh JSON input on each invocation. Only plain, unchanged
// containers are tuples. Keep the exact randomized contents, including order.
// Partially searched, dropped and modified containers remain full objects.
const plainFields=11 // x, z, loot, tier, salvage, idx, rev, open, revealed, progress, by
export function unpack(state){
  for(let i=0;i<state.crates.length;i++){
    const row=state.crates[i]
    if(!Array.isArray(row))continue
    const [x,z,tier,loot]=row
    state.crates[i]={x,z,loot,tier,salvage:true,idx:i,rev:0,open:false,revealed:0,progress:0,by:0}
  }
  return state
}
export function pack(state){
  for(let i=0;i<state.crates.length;i++){
    const b=state.crates[i]
    if(b.idx===i&&b.salvage===true&&b.open===false&&b.rev===0&&b.revealed===0&&
      b.progress===0&&b.by===0&&Object.keys(b).length===plainFields)
      state.crates[i]=[b.x,b.z,b.tier,b.loot]
  }
  return state
}
