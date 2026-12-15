import sharp from 'sharp'
import { readdirSync } from 'node:fs'
const pngs=readdirSync('media').filter(f=>/^(Special|Numbered)/.test(f)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
const tiles=[]
for (const [i,file] of pngs.entries()) {
  const src='media/'+file
  const input=await sharp(src).resize(70,105,{fit:'contain',background:'#0000'}).png().toBuffer()
  tiles.push({input,left:72*(i%10),top:108*Math.floor(i/10)})
}
console.log(pngs[0],pngs[49],pngs.length)
await sharp({create:{width:720,height:Math.ceil(pngs.length/10)*108,channels:3,background:'#636869'}}).composite(tiles).png().toFile('output/playwright/media.png')
await sharp('media/cloth.jpg').resize(640).webp({quality:82}).toFile('resources/boot/fabric.webp')
const faces = {}
for(const [row,color] of [...'yrbg'].entries()){
  for(let n=0;n<10;n++){
    const offset=row%2===0?(n+9)%10:(10-n)%10
    faces[color+n]='Numbered'+(1059+10*row+offset)
  }
  for(const [i,k] of ['two','reverse','skip'].entries()) faces[color+k]='Special'+(row%2===0?row*7+1+i:row*7+7-i)
}
Object.assign(faces,{xfour:'Special32',xwild:'Special33',xblank:'Special34'})
for(const [key,name] of Object.entries(faces))
  await sharp('media/'+name+'.png').resize(320).webp({quality:91}).toFile('resources/play/'+key+'.webp')
