import {rollFind} from './kit.js'
import {crews} from './crews.js'
const choose=(list,rng)=>list[Math.floor(rng()*list.length)]
// Playable price bands, not four independent draws from the full catalogue.
// One nearby resupply, one local good, one utility slot and a variable find.
export function cacheGoods(map,index,rng=Math.random){
  const {id,boxes,risk,sealed}=map
  const [x,z]=boxes[index],hot=risk(x,z),local=54+id*12
  const special=()=>local+choose([6,7,7,8,8,9,9,10,11],rng)
  if(index===sealed)return [special(),special(),42+id,129,local+11,142+id]
  const supply=choose([6,7,8,17],rng)
  if(index<3)return [index===0?6:supply,choose([9,16,11],rng),local+Math.floor(rng()*3),choose([7,8,17,16],rng)]
  const parts=choose(crews[id].goods,rng)
  if(hot>=0)return [supply,parts,rollFind(id,rng),special(),rng()<.085?42+id:local+2+Math.floor(rng()*5)]
  const ordinary=()=>local+choose([0,0,1,1,2,2,3,4],rng)
  return [supply,ordinary(),rng()<.52?parts:ordinary(),rng()<.3?rollFind(id,rng):choose([9,10,11,16],rng),local+choose([1,2,3,4,5,6,7],rng)]
}
export function spoils(e,rng=Math.random){
  const {crew,kind,boss}=e,c=crews[crew]
  if(boss>=0)return [130+boss,142+crew,54+crew*12+9+(boss%2),choose(c.goods,rng),rng()<.3?42+crew:6,7]
  const loot=[choose(c.goods,rng),choose([6,7,8,17],rng)]
  if(kind===2||rng()<[.14,.29][kind])loot.push(142+crew)
  if(kind===2)loot.push(rollFind(crew,rng))
  return loot
}
