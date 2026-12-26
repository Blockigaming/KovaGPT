import pw from 'playwright'
import {expect} from '@playwright/test'
import {routes} from '../scripts/public-qa/matrix.mjs'
import {modelArticles} from '../scripts/public-qa/paths.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {restoreDisplay} from '../scripts/public-qa/display.mjs'
import fs from 'node:fs'
let labels=JSON.parse(fs.readFileSync('.independent-qa/roles.json','utf8'))
const origin='http://127.0.0.1:4189',engine=process.argv[2],browser=await pw[engine].launch(engine==='firefox'?{firefoxUserPrefs:{'media.gmp-manager.updateEnabled':false,'extensions.systemAddon.update.enabled':false}}:{})
const dims={chromium:[1440,900],firefox:[820,1180],webkit:[390,844]},[width,height]=dims[engine],viewport={width,height},theme=engine==='chromium'?'light':'dark'
let p=await browser.newPage({viewport,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'})
p.setDefaultTimeout(12000)
await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
let all=new Set()
for(let n of [8,10,22,24,...modelArticles.map(x=>'/modes'+x),...routes.map((_,i)=>i+1).filter(i=>![8,10,22,24].includes(i))]){
try{
let route=typeof n==='number'?routes[n-1]:n,path=route.split('#')[0]
if(typeof n==='string'||n===13)await p.goto('about:blank')
let res=await p.goto(origin+route,{waitUntil:'domcontentloaded'})
if(res?.status()!==200)throw Error('status '+res?.status())
await restoreDisplay(p,engine,viewport,theme,'reduce')
await p.waitForFunction(renderedPageReady,{path,theme})
if(typeof n==='string')await p.locator('.models-effort-labels').waitFor()
if(n===13){let d=p.locator('details.pricing-detailed-comparison');if(!await d.evaluate(x=>x.open))await d.locator('summary').click();await p.locator('.pricing-detail-feature').first().waitFor()}
await expect(p.locator("main :is(div, span)[aria-label]:not([role]):visible")).toHaveCount(0)
let found=await p.evaluate(labels=>labels.filter(([cls])=>document.querySelector('.'+cls)),labels)
let count=0
for(let [cls,role,name] of found){
 let l=p.locator('.'+cls)
 for(let e of await l.all()){
 let expected=name||await e.getAttribute('aria-label')
 await expect(e).toHaveRole(role)
 await expect(e).toHaveAccessibleName(expected)
 let snapshot=await e.ariaSnapshot()
 if(!snapshot.includes(role+' "'+expected+'"'))throw Error('Not exposed: '+cls+' '+snapshot.slice(0,130))
 count++
 all.add(cls)
 }}
console.log('PASS',n,count)
}catch(e){console.log('FAIL',n,JSON.stringify(e.message.slice(0,380)))}
}
console.log('GROUPS',all.size,'missing',labels.map(x=>x[0]).filter(x=>!all.has(x)))
await browser.close()
