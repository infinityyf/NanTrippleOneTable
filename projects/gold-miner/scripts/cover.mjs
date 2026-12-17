import { launch } from './browser.mjs'
import { build } from 'esbuild'
import { mkdirSync,writeFileSync } from 'node:fs'
const { outputFiles }=await build({entryPoints:['scene.js'],globalName:'art',bundle:true,write:false,format:'iife'})
const browser=await launch()
try {
 const page=await browser.newPage()
 await page.addScriptTag({content:outputFiles[0].text})
 const images=await page.evaluate(async()=>{
   const canvas=document.createElement('canvas')
   canvas.width=1280;canvas.height=720
   const c=canvas.getContext('2d')
   c.scale(1280/1120,1280/1120)
   art.poster(c,0)
   const cover=canvas.toDataURL('image/webp',.94)
   const img=new Image()
   img.src=cover;await img.decode()
   return [cover,...[2.06,2.35].map(r=>{
     const preview=document.createElement('canvas')
     preview.width=760;preview.height=Math.round(760/r)
     preview.getContext('2d').drawImage(img,0,(720-1280/r)/2,1280,1280/r,0,0,760,preview.height)
     return preview.toDataURL('image/png')
   })]
 })
 mkdirSync('evidence',{recursive:true})
 const paths=['resources/boot/cover.webp','evidence/desktop.png','evidence/mobile.png']
 images.forEach((data,i)=>writeFileSync(paths[i],Buffer.from(data.split(',')[1],'base64')))
} finally {await browser.close()}
