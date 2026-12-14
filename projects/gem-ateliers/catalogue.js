// Stable catalogue, independent of the concealed shuffle. Companion cards share a landscape but have different bonuses and numbers.
// 4xxxxx references a museum record. 91xxxx–93xxxx are local companion artworks.
export const scenes=[
  [
    [910001,'山麓石场'],[436817,'瀑布山谷'],[910002,'溪谷水磨'],[910003,'葡萄梯田'],[436652,'村庄入口'],
    [910004,'岩洞矿口'],[910005,'柠檬果园'],[438640,'山岩小径'],[910006,'白岩盐田'],[910007,'橄榄林'],
    [437941,'内米湖畔'],[910008,'浅滩淘金'],[910009,'赤土窑场'],[435909,'乡间庄园'],[910010,'牧场风车'],
    [910011,'雨后松岭'],[437547,'麦田'],[910012,'峡谷石桥'],[910013,'河湾伐场'],[435973,'意大利山野']
  ],
  [
    [920001,'浅湾扬帆'],[437876,'北海港口'],[920002,'岬角灯塔'],[920003,'双桅远船'],[435842,'静水船队'],
    [920004,'潮口渔网'],[920005,'云隙归航'],[437914,'平静之海'],[920006,'船坞修造'],[920007,'海蚀拱门'],
    [437589,'渡船'],[920008,'港湾引水'],[920009,'孤帆暮色'],[437886,'渔港岩洞'],[920010,'河口浮标'],
    [920011,'海湾货驳'],[459030,'潟湖海关'],[920012,'潮汐沙洲'],[920013,'石堤浪花'],[436596,'圣马可湾']
  ],
  [
    [930001,'水岸商廊'],[459598,'里亚托桥'],[930002,'丝绸市集'],[930003,'运河钟楼'],[436599,'大运河'],
    [930004,'河港吊机'],[930005,'染坊小巷'],[437585,'海边集市'],[930006,'圆顶礼堂'],[930007,'钱庄门廊'],
    [438103,'圣安杰洛'],[930008,'鱼市清晨'],[930009,'仓栈水门'],[436598,'圣母教堂'],[930010,'双拱石桥'],
    [930011,'商会庭院'],[459052,'金匠铺'],[437590,'河畔城镇'],[930012,'香料铺'],[438100,'水城商道']
  ]
]
export const portraits=[
 [435802,'书卷青年'],[437322,'珍珠夫人'],[437241,'锦衣青年'],[436739,'佛罗伦萨夫人'],
 [437610,'黑衣绅士'],[437146,'威尼斯夫人'],[435581,'西西里青年'],[437859,'侧影夫人'],
 [436489,'商会父子'],[436896,'窗前夫人']
]

export const rotate=(a,n)=>a.map((_,i)=>a[(i+5-n)%5])
export const faceUp=4

// A patron has a permanent identity and a fixed commission. The two cycles
// favour colours separated by one step in this table's gem order.
export const patrons=portraits.map(([art,name],i)=>({
  art,name,points:3,need:rotate(i<5?[4,0,4,0,0]:[3,0,3,0,3],i%5)
}))

// Original price curves in this game's colour order. Within each line the
// bonus and the five costs rotate together, keeping demand colour-neutral.
const series=[
 [
  [0,0,2,0,1,0], [0,1,0,1,0,1], [0,0,1,1,0,2], [0,2,0,0,2,0],
  [0,0,2,1,2,0], [0,0,3,0,0,2], [0,1,1,0,2,1], [1,0,0,2,0,2]
 ],
 [
  [1,1,0,3,1,2], [1,0,2,2,0,4], [2,1,0,0,4,0],
  [2,0,4,2,0,1], [2,0,2,3,3,0], [3,0,1,0,0,5]
 ],
 [
  [3,0,3,2,4,2], [4,0,0,5,0,2], [4,3,0,4,5,0], [5,0,2,6,2,4]
 ]
]
export const deckSizes=series.map(lines=>lines.length*5)
export function catalogue(){
  return series.map((patterns,pack)=>patterns.flatMap(([points,...price],tier)=>
    price.map((_,color)=>{
      const number=tier*5+color
      const [art]=scenes[pack][tier<4?number:(tier-4)*5+(color+2)%5]
      const name=['Ⅰ','Ⅱ','Ⅲ'][pack]+' · '+String(number+1).padStart(2,'0')
      return {id:'m'+pack+tier+color,pack,color,points,price:rotate(price,color),art,name}
    })
  ))
}
