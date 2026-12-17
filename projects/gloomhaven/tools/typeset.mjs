// One-time Chinese typesetting. Generated WebP files are inputs to offline builds.
import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas'
import {readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {cards,halfText} from '../cards.js'
import {classes,goals,quests,shop,slots,ai,groupNames,aiText} from '../catalog.js'
GlobalFonts.registerFromPath('C:/Windows/Fonts/msyhbd.ttc','Hei')
GlobalFonts.registerFromPath('C:/Windows/Fonts/simkai.ttf','Kai')
const frame=await loadImage('tools/frame.webp')
const canvas=createCanvas(540,755),p=canvas.getContext('2d')
function line(t,y,sz=30,color='#fff6da',font='Hei',w=428){
 p.fillStyle=color;p.font=sz+'px '+font;p.textAlign='center';p.textBaseline='middle'
 p.fillText(String(t),270,y,w)
}
function words(t,cy,max=4,size=31){
 const split=()=>{
  const lines=[]
  let row=''
  for(const c of t){
   if(p.measureText(row+c).width>417&&!('。，、·'.includes(c))){lines.push(row);row=''}
   row+=c
  }
  lines.push(row)
  return lines
 }
 let lines
 do{p.font=size+'px Hei';lines=split();if(lines.length<=max)break;size--}while(size>19)
 lines.forEach((l,i)=>line(l,cy+(i-(lines.length-1)/2)*size*1.37,size))
}
function start(title,id,foot){
 p.shadowBlur=0;p.drawImage(frame,0,0,540,755);p.shadowColor='#050e18';p.shadowBlur=5
 line(title,35,41,'#ffdfa0','Kai',368)
 line(id,403,37,'#fff2c8','Hei',68)
 line(foot,716,21,'#efe1bf','Hei',70)
}
function save(key){
 mkdirSync('resources/play/cn',{recursive:true})
 writeFileSync('resources/play/cn/'+key.toLowerCase()+'.webp',canvas.toBuffer('image/webp',87))
}
for(const c of Object.values(cards)){
 const ch=classes.find(a=>c.id.startsWith(a.code))
 start(c.name,String(c.init).padStart(2,'0'),ch.name)
 line(ch.x.includes(+c.id.slice(2))?'X':'1',80,21)
 for(let j=0;j<2;j++) {
  const h=c.halves[j]
  words(halfText(h),j?555:233,5,30)
  line(j?'基础移动 2':'基础攻击 2',j?445:364,20,'#d6f4fa')
 }
 save(c.id)
}
for(const [i,g] of goals.entries()){
 start(g.name,'勾','目标');line('战 斗 目 标',178,28,'#edd296');words(g.text,270)
 line('✓ '.repeat(g.marks).trim(),516,61,'#ffd988');line('胜利时结算',602,26);save('goal'+i)
}
for(const [i,t] of quests.entries()){
 start('个人任务',i+510,'任务');line('退 休 条 件',239,38,'#edcf98');words(t,551,5);save('quest'+i)
}
for(const item of shop){
 const dir='output/cards/items_prosperity1/'
 const original=await loadImage(dir+readdirSync(dir).find(f=>f.startsWith('gh-'+String(item.id).padStart(3,'0')+'-')))
 start(item.name,item.cost,'金币')
 p.save();p.beginPath();p.roundRect(93,117,354,230,16);p.clip()
 p.drawImage(original,20,79,350,200,93,117,354,230);p.restore()
 line(slots[item.slot]+' · '+(item.consumed?'消耗':item.spent?'横置':'常驻'),480,29,'#f4ce94')
 words(item.desc,585);save('item'+item.id)
}
for(const [key,group] of Object.entries(ai))for(const [i,a] of group.entries()){
 start(groupNames[key],a[0],'行动');line('怪 物 行 动',225,37,'#ffddaa')
 words(aiText(a),553,5);save(key+i)
}
