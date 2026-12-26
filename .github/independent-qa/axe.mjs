import pw from 'playwright'
import {routes} from '../scripts/public-qa/matrix.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import fs from 'node:fs'
const origin='http://127.0.0.1:4189',browser=await pw.chromium.launch()
for(const width of [1440,390])for(const n of [17,10,8,13,1,...routes.map((_,i)=>i+1).filter(x=>![17,10,8,13,1].includes(x))])for(const theme of ['light','dark']){
let route=routes[n-1],p=await browser.newPage({viewport:{width,height:width===1440?900:844},colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'})
p.setDefaultTimeout(12000)
try{
await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
await p.goto(origin+route,{waitUntil:'domcontentloaded'})
await p.waitForFunction(renderedPageReady,{path:route,theme})
if(n===13){let d=p.locator('details.pricing-detailed-comparison');if(!await d.evaluate(x=>x.open))await d.locator('summary').click();await p.locator('.pricing-detail-feature').first().waitFor()}
await p.evaluate(async()=>await document.fonts.ready.then(()=>true))
await p.addScriptTag({path:process.env.KOVA_AXE_PATH})
let result=await p.evaluate(async()=>{
const a=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},elementRef:true})
const unresolved=a.incomplete.find(r=>r.id==='color-contrast')?.nodes??[]
const stillPending=new Map(unresolved.map(x=>[x.element,{target:x.target,text:x.element.textContent}]))
let follow=[]
const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const visible=e=>{
 if(!e.isConnected)return false
 const box=e.getBoundingClientRect(),x=box.left+box.width/2
 return box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth&&e.contains(document.elementFromPoint(x,box.top+box.height/2))
}
while(stillPending.size){
 const [e,desc]=stillPending.entries().next().value
 if(!visible(e)){e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});await frame()}
 if(!visible(e)||e.textContent!==desc.text){follow.push([desc.target,'obscured-or-changed']);stillPending.delete(e);continue}
 let group=[...stillPending.keys()].filter(x=>visible(x)&&x.textContent===stillPending.get(x).text)
 if(!group.includes(e)){stillPending.delete(e);follow.push([desc.target,'unstable']);continue}
 let r=await window.axe.run({include:group},{elementRef:true,runOnly:{type:'rule',values:['color-contrast']}})
 let status=new Map()
 for(let key of ['passes','incomplete','violations'])for(let rule of r[key])for(let x of rule.nodes)status.set(x.element,key)
 for(let node of group){
 const original=stillPending.get(node)
 follow.push([original.target,visible(node)&&original.text===node.textContent?status.get(node)||'unmeasured':'moved'])
 stillPending.delete(node)
 }
}
const issues=rs=>rs.map(rule=>[rule.id,rule.nodes.map(x=>{let e=x.element,s=getComputedStyle(e);return {target:x.target,text:e.innerText?.slice(0,55),reason:x.failureSummary?.slice(0,300),color:s.color,size:s.fontSize,bg:s.backgroundColor,tag:e.tagName,hidden:e.closest('[aria-hidden=true]')?.className?.toString().slice(0,50)}})])
return {follow,version:a.testEngine.version,passes:a.passes.map(r=>[r.id,r.nodes.length]),incomplete:issues(a.incomplete),violations:issues(a.violations)}
})
fs.writeFileSync('audit-output/axe/'+[width,n,theme].join('-')+'.json',JSON.stringify(result))
console.log(width,n,theme,result.passes.length,JSON.stringify(result.violations.map(x=>[x[0],x[1].length])),JSON.stringify(result.incomplete.map(x=>[x[0],x[1].length])))
}catch(e){console.log('ERROR',width,n,theme,e.message.slice(0,210));if(n===17&&theme==='dark')throw e}
finally{await p.close()}
}
await browser.close()
