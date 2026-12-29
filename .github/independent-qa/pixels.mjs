import {createRequire} from 'node:module'
const {PNG}=createRequire(process.env.KOVA_AXE_PATH)('pngjs')
function luminance(rgb){
 const [r,g,b]=rgb.map(c=>c/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 return r*.2126+g*.7152+b*.0722
}
async function fixedCapture(page,el){
 await el.evaluate(async e=>{
   e.scrollIntoView({block:"center",inline:"center",behavior:"instant"})
   await document.fonts.ready
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
 })
 const b=await el.boundingBox()
 if(!b)throw Error("Missing visible text box")
 const x=Math.max(0,Math.floor(b.x)),y=Math.max(0,Math.floor(b.y))
 const clip={x,y,width:Math.ceil(b.x+b.width)-x,height:Math.ceil(b.y+b.height)-y}
 return async()=>{
   // Capture the native viewport first. A compositor clip can rerasterize
   // large type over gradients differently between mask and restoration.
   const image=async()=>{
     const viewport=page.viewportSize()
     if(!viewport||x+clip.width>viewport.width||y+clip.height>viewport.height)
       return PNG.sync.read(await page.screenshot({clip,scale:'css',timeout:5000}))
     const frame=PNG.sync.read(await page.screenshot({scale:'css',timeout:5000}))
     const crop=new PNG({width:clip.width,height:clip.height})
     PNG.bitblt(frame,crop,x,y,clip.width,clip.height,0,0)
     return crop
   }
   let last=await image()
   for(let i=0;i<4;i++){
     const next=await image()
     if(next.data.equals(last.data))return next
     last=next
   }
   throw Error("No stable contrast frame for "+await el.evaluate(e=>e.tagName))
 }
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
 const capture=await fixedCapture(page,el)
 // Warm up the compositor before taking the reference. The first fill
 // change can move a large gradient-backed glyph to a new raster layer.
 const originalStyle=meta.style
 try{
   await el.evaluate((e,color)=>e.style.setProperty('-webkit-text-fill-color',color,'important'),meta.color)
   await capture()
 }finally{
   await el.evaluate((e,v)=>v===null?e.removeAttribute('style'):e.setAttribute('style',v),originalStyle)
 }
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

// Use black and white glyph masks to isolate text on layered backgrounds.
// Require stable geometry, restored paint and evidence of actual glyphs.
export async function layered(page,selector){
 const el=page.locator(selector)
 if(await el.count()!==1)return null
 await el.evaluate(e=>e.scrollIntoView({block:"center",inline:"center",behavior:"instant"}))
 const meta=await el.evaluate(e=>{
   const placeholder=e.matches(':placeholder-shown')
   const text=placeholder?e.placeholder:e.textContent
   if(!text?.trim()||e.hasAttribute('data-qa-mask'))return null
   const nodes=[e,...e.querySelectorAll('*')]
   const large=nodes.every(n=>{
     const s=getComputedStyle(n,placeholder?'::placeholder':null)
     return parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=56/3&&Number(s.fontWeight)>=700)
   })
   return {threshold:large?3:4.5,text,placeholder}
 })
 if(!meta)return null
 const capture=await fixedCapture(page,el)
 // Prime the same mask/restore cycle before the measured frames.
 await el.evaluate(e=>e.setAttribute('data-qa-mask',''))
 const primer=await page.addStyleTag({content:'[data-qa-mask]{-webkit-text-fill-color:transparent!important}'})
 try{await capture()}finally{
   await primer.evaluate(e=>e.remove())
   await el.evaluate(e=>e.removeAttribute('data-qa-mask'))
 }
 const base=await capture()
 let sheet
 const images=[]
 try{
   await el.evaluate(e=>e.setAttribute('data-qa-mask',''))
   for(const fill of ['transparent','black','white']){
     const rule=meta.placeholder?'[data-qa-mask]::placeholder':'[data-qa-mask],[data-qa-mask] *'
     sheet=await page.addStyleTag({content:rule+'{-webkit-text-fill-color:'+fill+' !important}'})
     images.push(await capture())
     await sheet.evaluate(e=>e.remove())
     sheet=null
   }
 }finally{
   if(sheet)await sheet.evaluate(e=>e.remove())
   await el.evaluate(e=>e.removeAttribute('data-qa-mask'))
 }
 const restored=await capture()
 if([restored,...images].some(i=>i.width!==base.width||i.height!==base.height))return {pass:false,reason:"unstable screenshot"}
 const [bg,black,white]=images
 let samples=0,min=Infinity
 for(let i=0;i<base.data.length;i+=4){
   const delta=[0,1,2].map(c=>white.data[i+c]-black.data[i+c])
   if(Math.min(...delta)<190)continue
   // Compare restored paint at every measured glyph, excluding unrelated
   // pixels in the bounding rectangle of rotated text.
   const painted=[...base.data.subarray(i,i+3)]
   if(painted.some((v,c)=>restored.data[i+c]!==v))return {pass:false,reason:"unstable glyph"}
   const back=[...bg.data.subarray(i,i+3)]
   const a=luminance(painted)+.05,b=luminance(back)+.05
   min=Math.min(min,Math.max(a/b,b/a))
   samples++
 }
 return {samples,min,threshold:meta.threshold,pass:samples>=4&&min>=meta.threshold}
}
