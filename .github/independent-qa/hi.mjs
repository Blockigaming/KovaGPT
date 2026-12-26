import pw from 'playwright'
import {routes,configuration} from '../scripts/public-qa/matrix.mjs'
import {exerciseSetting} from '../scripts/public-qa/setting-controls.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {restoreDisplay} from '../scripts/public-qa/display.mjs'
import assert from 'node:assert/strict'
const origin='http://127.0.0.1:4189', engine=process.argv[2],browser=await pw[engine].launch(engine==='firefox'?{firefoxUserPrefs:{'media.gmp-manager.updateEnabled':false,'extensions.systemAddon.update.enabled':false}}:{})
let passed=0
const {width,height,dpr,iphone} = configuration(engine+'_reduced',process.argv[3]+'-100',100)
const viewport={width,height}
for(let i of [9,12,0,7,16,23,...routes.map((_,j)=>j).filter(j=>![9,12,0,7,16,23].includes(j))]){
 for(const theme of ['dark','light']){
  const route=routes[i]
  const p=await browser.newPage({...(iphone?pw.devices['iPhone 13']:{}),viewport,screen:viewport,hasTouch:true,...(engine==='firefox'?{}:{isMobile:true}),deviceScaleFactor:dpr,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  try{
   await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
   await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
   const res=await p.goto(origin+route,{waitUntil:'domcontentloaded'})
   assert.equal(res.status(),200)
   await restoreDisplay(p,engine,viewport,theme,'reduce')
   await p.waitForFunction(renderedPageReady,{path:route,theme})
   if(i===12){let d=p.locator('details.pricing-detailed-comparison');if(!await d.evaluate(x=>x.open))await d.locator('summary').tap();await p.locator('.pricing-detail-feature').first().waitFor()}
   await p.emulateMedia({contrast:'more'})
   const proof=await exerciseSetting(p,route,{methods:['touch'],font:await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize)),width,height,dpr,theme,motion:'reduced',mode:'more'})
   assert.deepEqual(errors,[])
   console.log('PASS',i+1,theme,dpr,proof.choices.length)
   passed++
  }catch(e){console.log('FAIL',i+1,theme,JSON.stringify(e.message.slice(0,360)))}
  finally{await p.close()}
 }
}
await browser.close()
assert.equal(passed,routes.length*2)
