// Reproducible economy stress test. No claim about measured player win rates.
import {region,randomize,zones} from '../world.js'
import {cacheGoods,spoils} from '../economy.js'
import {emptyKit,items,price,resale,fits,fresh,deliveryPay} from '../kit.js'
const profiles=[
  // Starting inventory purchased again on loss, consumed on a successful trip.
  ['保底',[],[],false],
  ['常规',[1,6,7,8,17],[7],false],
  ['首领',[1,4,5,6,7,8,17],[6,7],true],
  ['物资库',[1,4,5,126,6,6,7,7,8,17],[6,7,8],true]
]
export function simulate(id,route,n=4000){
  const map=region(id),rng=randomize(65691+id*1000+route)
  const [name,gear,used,pack]=profiles[route],shop=fresh()
  const cost=ids=>ids.reduce((s,i)=>s+price(shop,i),0)
  const risk=cost(gear),spent=cost(used)
  const common=map.boxes.map((_,i)=>i).filter(i=>i>=3&&map.risk(...map.boxes[i])<0)
  const hot=map.boxes.map((_,i)=>i).filter(i=>map.risk(...map.boxes[i])===0)
  const draw=pool=>cacheGoods(map,pool[Math.floor(rng()*pool.length)],rng)
  const yields=[]
  for(let j=0;j<n;j++){
    const haul=route===0?[...cacheGoods(map,0,rng),...cacheGoods(map,1,rng)]:
      route===1?[...draw(common),...draw(common),...draw(common),...draw(common)]:
      route===2?[...draw(common),...draw(hot),...draw(hot),...spoils({boss:id*2,crew:id,kind:2},rng)]:
      [...draw(common),...draw(hot),...cacheGoods(map,map.sealed,rng)]
    // Keep remaining provisions. Sell only extracted loot. A greedy pick by
    // value / weight approximates a player who knows the merchant prices.
    const k={...emptyKit(0),pack,bag:gear.filter(i=>[6,7,8,17].includes(i))}
    for(const id of used)k.bag.splice(k.bag.indexOf(id),1)
    const carried=k.bag.length,weightScore=i=>items[i][2]/Math.sqrt(items[i][3])
    for(const i of haul.sort((a,b)=>weightScore(b)-weightScore(a)))if(fits(k,i))k.bag.push(i)
    const sale=k.bag.slice(carried)
    yields.push(resale(sale)+deliveryPay(sale.length)-spent)
  }
  yields.sort((a,b)=>a-b)
  const mean=yields.reduce((a,b)=>a+b)/n
  const even=risk/(risk+mean)
  const net=p=>Math.round(p*mean-(1-p)*risk)
  return {map:zones[id][2],name,risk,spent,mean:Math.round(mean),p10:yields[Math.floor(n*.1)],median:yields[Math.floor(n*.5)],p90:yields[Math.floor(n*.9)],breakEven:Math.round(100*even),net35:net(.35),net55:net(.55),net75:net(.75)}
}
if(import.meta.main)for(const id of zones.keys())for(const route of profiles.keys())console.log(Object.values(simulate(id,route)).join(' '))
