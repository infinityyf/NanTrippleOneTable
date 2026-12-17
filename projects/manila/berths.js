import {positions,moorage,berthFee} from './market.js'

// Presentation only. Costs offered to a player can differ from the printed fee.
export const destinations=[
 {key:'dock',name:'码头',verb:'到港',icon:'anchor'},
 {key:'yard',name:'船坞',verb:'送修',icon:'hammer'}
]
export const thresholds=moorage.map((_,i)=> (i+1===moorage.length?'全部':'至少')+' '+(i+1)+' 艘')
export const berthHelp=`<h2>泊位怎么选</h2>
<p>先选一行。觉得船能到港就选<b>码头</b>，觉得会送修就选<b>船坞</b>。再选这一类船至少会有几艘。</p>
<p>派人时先付钱，结算时达到列出的船数才能领钱。例如有 2 艘到港，「至少 1 艘」和「至少 2 艘」都达标。</p>
<p><b>例如，选「码头 · ${thresholds[1]}」</b></p>
<p>先付 ${berthFee[1]} 金。若有 2 艘或 3 艘到港，领 ${moorage[1]} 金，扣掉费用净赚 ${moorage[1]-berthFee[1]} 金。若只有 0 艘或 1 艘到港，领不到钱，亏 ${berthFee[1]} 金。</p>
<p>每个位置限一名帮手。船到港后，从左到右依次锁定码头位。比如第 2 掷已有两艘到港，最后一圈只能选码头的「全部 3 艘」。先前派去的帮手仍照常领钱。</p>`

export function berthInfo(s,key,offer){
 const j=positions.find(p=>p.key===key)
 const side=destinations.find(d=>key.startsWith(d.key))
 const slot=Number(key.slice(side.key.length))
 const owner=s.jobs[key]
 const fee=offer?.cost??j.cost
 const total=s.boats.filter(b=>b.dest===side.key).length
 const settled=s.phase==='ledger'||s.phase==='end'
 const hit=total>=slot+1
 const condition=thresholds[slot]+side.verb
 const result=hit?'达标':'未达标'
 return {side,owner,fee,amount:j.pay,total,hit,settled,condition,result,
  insured:side.key==='yard'&&!!owner&&owner===s.jobs.insure}
}
export function berthChoice(s,offer,seat){
 const {side,amount,condition,fee}=berthInfo(s,offer.key,offer)
 const verb=side.key==='yard'&&seat===s.jobs.insure?'少赔':'领'
 const loss=fee?'亏 '+fee+' 金':'不亏钱'
 return `<b>${condition}</b>，${verb} ${amount} 金，净赚 ${amount-fee} 金。<span class="berth-loss">未达标${loss}。</span>`
}
