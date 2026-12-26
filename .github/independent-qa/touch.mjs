import pw from 'playwright'
import {routes} from '../scripts/public-qa/matrix.mjs'
import {exerciseSetting} from '../scripts/public-qa/setting-controls.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {restoreDisplay} from '../scripts/public-qa/display.mjs'
const origin='http://127.0.0.1:4189', engine=process.argv[2],browser=await pw[engine].launch(engine==='firefox'?{firefoxUserPrefs:{'media.gmp-manager.updateEnabled':false,'extensions.systemAddon.update.enabled':false}}:{})
let queue=routes.flatMap((route,i)=>['dark','light'].map(theme=>({route,i,theme})))
await Promise.all(Array.from({length:1},async()=>{
while(queue.length){
let {route,i,theme}=queue.shift(),viewport={width:+process.argv[3],height:+process.argv[3]===390?844:1180},p=await browser.newPage({viewport,hasTouch:true,isMobile:true,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'})
p.setDefaultTimeout(10000)
try{
await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
await p.goto(origin+route,{waitUntil:'domcontentloaded'})
await restoreDisplay(p,engine,viewport,theme,'reduce')
await p.waitForFunction(renderedPageReady,{path:route,theme})
if(i===12){let d=p.locator('details.pricing-detailed-comparison');if(!await d.evaluate(x=>x.open))await d.locator('summary').click();await p.locator('.pricing-detail-feature').first().waitFor()}
if(engine==='chromium')await p.screenshot({path:(viewport.width===390?'audit-output/mobile/':'audit-output/tablet/')+i+theme+'.jpg',quality:85})
let proof=await exerciseSetting(p,route,{methods:['touch','keyboard'],font:await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize)),...viewport,dpr:1,theme,motion:'reduced',mode:'normal'})
console.log('PASS',i+1,theme,proof.inputs.length,proof.choices.length)
}catch(e){console.log('FAIL',i+1,theme,JSON.stringify(e.message.slice(0,260)))}
finally{await p.close()}
}
}))
await browser.close()
