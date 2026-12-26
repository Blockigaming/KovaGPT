import {createRequire} from 'node:module'
const {PNG}=createRequire(process.env.KOVA_AXE_PATH)('pngjs')
function luminance(rgb){
 const [r,g,b]=rgb.map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 return r*.2126+g*.7152+b*.0722
}
export async function measure(page, selector){
 const el=page.locator(selector)
 if(await el.count()!==1)return null
 const meta=await el.evaluate(e=>{
   const s=getComputedStyle(e),size=parseFloat(s.fontSize)
   if(e.children.length||!e.textContent.trim()||s.webkitTextFillColor!==s.color)return null
   for(let a=e;a;a=a.parentElement){
     const style=getComputedStyle(a)
     if(style.opacity!=='1'||style.filter!=='none'||style.mixBlendMode!=='normal')return null
   }
   return {style:e.getAttribute('style'),color:s.color,text:e.textContent,threshold:size>=24||(size>=56/3&&Number(s.fontWeight)>=700)?3:4.5}
 })
 if(!meta||!/^rgb\(\d+, \d+, \d+\)$/.test(meta.color))return null
 const fg=meta.color.match(/\d+/g).map(Number)
 const capture=async()=>PNG.sync.read(await el.screenshot({scale:'css',timeout:5000}))
 const original=await capture()
 let bg
 try{
   await el.evaluate(e=>e.style.setProperty('-webkit-text-fill-color','transparent','important'))
   bg=await capture()
 }finally{
   await el.evaluate((e,v)=>v===null?e.removeAttribute('style'):e.setAttribute('style',v),meta.style)
 }
 const restored=await capture()
 if(!original.data.equals(restored.data)||original.width!==bg.width||original.height!==bg.height||await el.textContent()!==meta.text)return null
 let samples=0,min=Infinity,peak=0
 for(let i=0;i<bg.data.length;i+=4){
   const back=[...bg.data.subarray(i,i+3)],paint=[...original.data.subarray(i,i+3)]
   if(back.every((v,c)=>v===paint[c]))continue
   if(back.some((v,c)=>paint[c]<Math.min(v,fg[c])-2||paint[c]>Math.max(v,fg[c])+2))return null
   const a=luminance(fg)+.05,b=luminance(back)+.05
   min=Math.min(min,Math.max(a/b,b/a))
   peak=Math.max(peak,...back.map((v,c)=>Math.abs(v-fg[c])>40?(paint[c]-v)/(fg[c]-v):0))
   samples++
 }
 return {samples,min,peak,threshold:meta.threshold,pass:samples>=4&&peak>=.75&&min>=meta.threshold}
}
