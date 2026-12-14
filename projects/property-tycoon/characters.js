export const roles=[
  {id:'self',name:'我自己',tint:'#c0e5fb'},
  {id:'captain',name:'橘子船长',tint:'#ffe4a2',fur:'#ffac50',coat:'#3884af'},
  {id:'courier',name:'桃桃邮差',tint:'#ffd6d9',fur:'#fff4eb',coat:'#e76153'},
  {id:'chef',name:'团团大厨',tint:'#b6e7da',fur:'#fffcf3',coat:'#fffdf5'},
  {id:'artist',name:'豆豆画家',tint:'#cfebac',fur:'#95d27d',coat:'#faac4a'},
  {id:'pilot',name:'栗子飞行员',tint:'#e3d6fa',fur:'#c38a55',coat:'#8d6350'}
]

export const roleIds=roles.map(r=>r.id)
export function selectedRole(v,p){
  const id=v.data.players.find(row=>row.seat===p.seat)?.role
  return roles.find(r=>r.id===id)??roles[0]
}
export const greetings=['一起去看看城里的新店吧！','全员登船，下一站见！','叮咚，街坊来信啦！','今天想尝尝什么？','把街道画成彩虹吧！','准备好了吗？一起出发！']
export const paints=['#17b9ff','#ff6676','#ffb427','#38d596','#ad88ff','#ff8dc5']
