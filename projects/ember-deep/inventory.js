import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import hashes from './artwork.sha256.json' with {type:'json'}
import { cards, art, openings, deck, bullion, points, game, setupFor } from './cards.js'

export function audit() {
  const checksum=b=>createHash('sha256').update(b).digest('hex')
  const totals={}, seen=new Set()
  for(const [n,c] of Object.entries(cards)){
    const bytes=readFileSync('resources/'+art(n))
    assert.equal(checksum(bytes),hashes[c.file],c.file+' 与上传文件不一致')
    assert.equal(bytes.subarray(1,4).toString(),'PNG')
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],game.card_pixel_size)
    assert.equal(c.file,'cards/'+c.id+'.png')
    seen.add(c.code)
    totals[c.category]=(totals[c.category]??0)+c.count
    if(c.meta.openings){
      assert.deepEqual(c.meta.connected_groups.flat().sort(),[...c.meta.openings].sort())
      if(c.meta.openings_180) assert.equal(openings(-n),c.meta.openings_180.reduce((m,d)=>m|(1<<'NESW'.indexOf(d)),0))
    }
  }
  assert.equal(seen.size,36)
  assert.deepEqual(totals,{role:11,board_fixed:4,tunnel_open:31,tunnel_dead:9,action_sabotage:9,
    action_repair_single:6,action_repair_dual:3,action_special:9,gold:28})
  assert.deepEqual([1,2,3,4].map(id=>cards[id].count),[1,1,1,1])
  assert.equal(deck.length,67)
  assert.equal(points(bullion),44)
  for(let n=3;n<=10;n++) {
    const r=setupFor(n)
    assert.equal(r.good_pool+r.bad_pool,n+1)
    assert.equal(r.good_win_gold_cards,Math.min(n,9))
  }
  return {types:seen.size,total:Object.values(totals).reduce((a,b)=>a+b,0),totals}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) console.log(audit())
