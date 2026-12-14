async (page) => {
  const base=new URL(page.url()).origin
  if(base!=='http://127.0.0.1:14310')throw Error('Use isolated test instance')
  const p=await page.context().browser().newPage()
  p.setDefaultTimeout(5000)
  const click=(name)=>p.getByRole('button',{name,exact:true}).click()
  try{
    await p.goto(base)
    await p.getByText('三分计分桌',{exact:true}).click()
    await click('还没有账号？立即注册')
    const id=Date.now().toString(36)
    await p.locator('[name=login]').fill('trial'+id)
    await p.locator('[name=name]').fill('Trial')
    await p.locator('[name=password]').fill('sample-'+id)
    await click('注册并登录')
    await p.locator('dialog').getByRole('button',{name:'创建房间'}).click()
    await click('开始游戏')
    const frame=p.frameLocator('iframe')
    await frame.getByRole('button',{name:'加一分'}).click()
    await frame.getByText('Trial · 1',{exact:true}).waitFor()
    await p.reload()
    await frame.getByText('Trial · 1',{exact:true}).waitFor()
    for(const n of [2,3]){
      await frame.getByRole('button',{name:'加一分'}).click()
      await frame.getByText('Trial · '+n,{exact:true}).waitFor()
    }
    await frame.getByText(/对局结束/).waitFor()
    return {ok:true,frame:p.frames()[1].url()}
  }catch(e){return {error:String(e).slice(0,250),body:(await p.locator('body').innerText()).slice(-280)}}
  finally{await p.context().close()}
}
