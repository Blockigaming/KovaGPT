import pw from 'playwright'
import {routes,profiles} from '../scripts/public-qa/matrix.mjs'
import {exerciseSetting} from '../scripts/public-qa/setting-controls.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {restoreDisplay} from '../scripts/public-qa/display.mjs'
const origin='http://127.0.0.1:4189', engine=process.argv[2],browser=await pw[engine].launch(engine==='firefox'?{firefoxUserPrefs:{'media.gmp-manager.updateEnabled':false,'extensions.systemAddon.update.enabled':false}}:{})
let queue=routes.flatMap((route,i)=>['dark','light'].map(theme=>({route,i,theme})))
await Promise.all(Array.from({length:1},async()=>{
while(queue.length){
let {route,i,theme}=queue.shift(),viewport={width:1440,height:900},p=await browser.newPage({viewport,colorScheme:theme,reducedMotion:'no-preference',serviceWorkers:'block'})
p.setDefaultTimeout(10000)
try{
await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
await p.goto(origin+route,{waitUntil:'domcontentloaded'})
await restoreDisplay(p,engine,viewport,theme,'no-preference')
await p.waitForFunction(renderedPageReady,{path:route,theme})
if(i===12){let d=p.locator('details.pricing-detailed-comparison');if(!await d.evaluate(x=>x.open))await d.locator('summary').click();await p.locator('.pricing-detail-feature').first().waitFor()}
for(let [profile,[width,height]] of Object.entries(profiles).filter(([profile])=>!process.env.AUDIT_PROFILES||process.env.AUDIT_PROFILES.split(',').includes(profile))){
await p.setViewportSize({width,height})
let state=await p.evaluate(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));let el=document.documentElement;return [innerWidth,innerHeight,el.scrollWidth-el.clientWidth,getComputedStyle(el).colorScheme,!!document.querySelector('main h1')?.getClientRects().length,!!document.querySelector('details.pricing-detailed-comparison[open]')]})
console.log(state[0]===width&&state[1]===height&&state[2]<=1&&state[3]===theme&&state[4]&&(i!==12||state[5])?'LAYOUT':'LAYOUT_FAIL',i+1,theme,profile,state.join(','))
await p.evaluate(()=>{document.activeElement?.blur();window.scrollTo({top:0,behavior:'instant'})})
const link=p.locator('a.sr-only[href="#main-content"]').first()
await link.focus()
let ok=await link.evaluate(n=>{let b=n.getBoundingClientRect();return document.activeElement===n&&b.width>0&&b.height>0&&n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))})
await p.keyboard.press('Enter')
let main=await p.evaluate(()=>document.activeElement?.id==='main-content'||location.hash==='#main-content')
console.log(ok&&main?'PASS':'FAIL',i+1,theme,profile,ok,main)
}
}catch(e){console.log('ERROR',i+1,theme,JSON.stringify(e.message.slice(0,160)))}
finally{await p.close()}
}
}))
await browser.close()
