async page=>{
 const base='http://127.0.0.1:14310'
 if(new URL(page.url()).origin!==base)throw Error('Only isolated preview')
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 page.setDefaultTimeout(6000)
 await page.goto(base)
 await page.getByText('骰子工坊',{exact:true}).click()
 await click('还没有账号？立即注册')
 const id=Date.now().toString(36)
 await page.locator('[name=login]').fill('hot'+id)
 await page.locator('[name=name]').fill('Update')
 await page.locator('[name=password]').fill('testOnly-'+id)
 await click('注册并登录')
 await page.locator('dialog').getByRole('button',{name:'创建房间'}).click()
 const room=await page.getByRole('heading',{name:/房间 \d+/}).innerText()
 await click('开始游戏')
 await page.frameLocator('iframe').getByRole('button',{name:'D20',exact:true}).click()
 await page.frameLocator('iframe').getByText(/投出了/).waitFor()
 return {room,inGame:page.url().includes('/play/')}
}
