// Read the same face-up offers and balances that a player can see.
export async function playTurn(page){
  const f=page.frameLocator('iframe')
  const op=s=>f.locator('[data-op="'+s+'"]').first().click()
  if(await f.locator('[data-op=choose]').count()){
    if(!await f.locator('dialog[open]').count())await op('choose')
    await f.locator('dialog [data-op^="claim:"]').first().click()
    return 'visit'
  }
  const offers=await f.locator('.market .painting').evaluateAll(cards=>cards.map(c=>({
      op:c.dataset.op,afford:c.classList.contains('afford'),points:Number(c.querySelector('.painting-text span').innerText),
      price:[...c.querySelectorAll('.cost .quantity')].map(n=>[Number(n.firstElementChild.classList[1].slice(1)),Number(n.innerText)])
    })))
  const best=offers.filter(x=>x.afford).sort((a,b)=>b.points-a.points)[0]
  if(best){
    await op(best.op)
    await f.locator('dialog [data-op^="pay:"]:enabled').click()
    return 'purchase'
  }
  const balance=await f.locator('.self .balance').evaluateAll(cells=>cells.map(n=>[
    Number(n.firstElementChild.innerText),Number(n.querySelector('.gain')?.innerText.slice(1)||0)
  ]))
  const bank=(await f.locator('.token .stack>b').allTextContents()).map(Number)
  const choices=offers.map(o=>({...o,need:o.price.flatMap(([i,n])=>Array(Math.max(0,n-balance[i][0]-balance[i][1])).fill(i))})).sort((a,b)=>a.need.length-b.need.length||b.points-a.points)
  const options=[...new Set(choices.flatMap(c=>c.need).concat([0,1,2,3,4]))].filter(i=>bank[i])
  const priority=choices[0].need
  const take=priority[0]===priority[1]&&bank[priority[0]]>=4?[priority[0],priority[0]]:options.slice(0,3)
  if(!take.length)throw Error('No bank tokens available')
  for(const i of take)await op('token:'+i)
  await op('take')
  const excess=balance.reduce((n,x)=>n+x[0],0)+take.length-10
  if(excess>0){
    const free=balance.map(([n],i)=>n+take.filter(t=>t===i).length-priority.filter(t=>t===i).length)
    for(let j=0;j<excess;j++){
      const i=free.indexOf(Math.max(...free.slice(0,5)))
      await op('give:'+i)
      free[i]--
    }
    await op('commit')
  }
  return 'collect'
}
