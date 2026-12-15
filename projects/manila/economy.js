// 千帆港。修改后重新构建，规则程序、桌面、电脑和玩法页共用同一份数据。
export const opening={cash:30,sharesPerCargo:5,dealPoolPerCargo:3,handSize:2}
export const prices=[0,5,10,20,30]
export const minimumPrice=5, advance=12, repay=15
// fees 中每个数字对应一个船位，按登船顺序收费。purse 是整船货款。
export const goods=[
 {name:'朱漆',reference:'人参',icon:'ripple',purse:18,fees:[1,2,3]},
 {name:'白瓷',reference:'丝绸',icon:'box',purse:30,fees:[3,4,5]},
 {name:'靛蓝',reference:'玉石',icon:'diamond',purse:36,fees:[3,4,5,5]},
 {name:'金茶',reference:'肉豆蔻',icon:'plant-2',purse:24,fees:[2,3,4]}
]
export const berthFee=[4,3,2],moorage=[6,8,15]
export const costs={pirate:5,pilot1:2,pilot2:5,insuranceIncome:10}
export const payouts=moorage.reduce((sum,x)=>[...sum,sum.at(-1)+x],[0])

const positive=n=>Number.isSafeInteger(n)&&n>0
const rising=series=>series.every((n,i)=>i===0||n>series[i-1])
if(![...Object.values(opening),minimumPrice,advance,repay,...berthFee,...moorage,...Object.values(costs)].every(positive)
   ||opening.dealPoolPerCargo>opening.sharesPerCargo||opening.handSize*5>goods.length*opening.dealPoolPerCargo
   ||prices.length<2||prices[0]!==0||!prices.every(Number.isSafeInteger)||!rising(prices)
   ||goods.length!==4||berthFee.length!==3||moorage.length!==3||advance>repay)
 throw Error('开局、股票或泊位参数无效，请检查 economy.js')
for(const {name,purse,fees} of goods){
 if(!positive(purse)||!fees.length||!fees.every((n,i)=>positive(n)&&(!i||n>=fees[i-1])&&purse%(i+1)===0)||purse%2)
   throw Error(name+'的席位费应依次递增或持平，货款须可按任意登船人数或海盗人数平分')
}
