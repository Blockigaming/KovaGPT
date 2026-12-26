import pw from 'playwright'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {restoreDisplay} from '../scripts/public-qa/display.mjs'
import {appendFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const root='http://127.0.0.1:4189', sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const output=process.env.RAPID_OUT||'audit-output/rapid.jsonl'
function save(r) {appendFileSync(output,JSON.stringify({sha,...r})+'\n'); console.log(r.status,r.engine,r.width,r.theme,r.batch,r.why||""); if(r.status!=='PASS')process.exitCode=1}
const chapter='.public-gallery-chapters button',arrows='.public-gallery-controls button'
const runs=[[1,2,3],[2,3,1],[3,1,0],[2,0,1],['next','prev','next'],[2,3,2],['prev','next','prev']]
const inspect=()=>{let box=document.querySelector('#overview-product-gallery'), b=box.getBoundingClientRect(),cards=[...box.querySelectorAll('.public-product-card')],active=[...document.querySelectorAll('.public-gallery-chapters button')].flatMap((el,i)=>el.getAttribute('aria-pressed')==='true'?[i]:[])
return {active, counter:document.querySelector('.public-gallery-counter').innerText.trim(),rail:box.scrollLeft,visible:cards.map(e=>{let r=e.getBoundingClientRect();return Math.max(0,Math.min(r.right,b.right)-Math.max(r.left,b.left))/Math.min(r.width,b.width)}),pinned:!!box.closest('[data-gallery-scroll=pinned]'),events:window.__rapidHits}}
for(const engine of (process.env.RAPID_ENGINES||'chromium firefox webkit').split(' ')){
const browser=await pw[engine].launch(engine==='firefox'?{firefoxUserPrefs:{'media.gmp-manager.updateEnabled':false,'extensions.systemAddon.update.enabled':false}}:{})
try{
for(const [width,height] of [[390,844],[1440,900]])for(const theme of ['light','dark']){
if(process.env.RAPID_ONLY&&!process.env.RAPID_ONLY.split(",").includes(width+"-"+theme))continue
let page=await browser.newPage({viewport:{width,height},serviceWorkers:'block',colorScheme:theme,reducedMotion:'no-preference'}),meta={engine,width,height,theme}
page.setDefaultTimeout(10000)
try{
await page.route('**/*',r=>new URL(r.request().url()).origin===root&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await page.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
let res=await page.goto(root+'/overview',{waitUntil:'domcontentloaded'})
if(!res.ok())throw Error('HTTP '+res.status())
await restoreDisplay(page,engine,{width,height},theme,'no-preference')
await page.waitForFunction(renderedPageReady,{path:'/overview',theme})
let metrics=await page.evaluate(()=>[innerWidth,innerHeight,matchMedia('(prefers-reduced-motion:reduce)').matches,matchMedia('(prefers-color-scheme:dark)').matches])
if(JSON.stringify(metrics)!==JSON.stringify([width,height,false,theme==='dark']))throw Error('Unexpected screen '+JSON.stringify(metrics))
await page.evaluate(()=>{document.querySelector('.public-gallery-chapters').scrollIntoView({block:'center',behavior:'instant'});window.__rapidHits=[];document.addEventListener('click',e=>{
const bt=e.target.closest('button');if(!bt)return;
const bs=[...document.querySelectorAll('.public-gallery-chapters button')],label=bs.includes(bt)?bs.indexOf(bt):bt.innerText.toLowerCase().slice(0,4)
const before=bs.findIndex(n=>n.getAttribute('aria-pressed')==='true')
window.__rapidHits.push({label,before,trusted:e.isTrusted,time:Math.round(performance.now()),requested:label==='next'?before+1:label==='prev'?before-1:label})
},true)})
await page.waitForTimeout(300)
for(const [batch,actions] of runs.entries()){
await page.evaluate(()=>window.__rapidHits.length=0)
for(let value of actions){
let el=typeof value==='number'?page.locator(chapter).nth(value):page.locator(arrows).nth(value==='next'?1:0)
await el.click({timeout:4000})
}
await page.waitForTimeout(850)
let state=await page.evaluate(inspect)
const expected=state.events.at(-1)?.requested,why=[]
if(state.events.length!==actions.length||state.events.some((e,i)=>!e.trusted||actions[i]!==e.label))why.push('click sequence')
if(state.active.length!==1||state.active[0]!==expected)why.push('active')
if(state.counter!==(expected+1)+' / 4')why.push('counter')
if(!(state.visible[expected]>.95))why.push('visibility')
if(why.length){await page.waitForTimeout(700);state.followup=await page.evaluate(inspect)}
save({...meta,batch,actions,expected,...state,status:why.length?'FAIL':'PASS',why:why.join(', ')})
}
}catch(error){save({...meta,status:'ERROR',why:error.message.slice(0,1600)})}finally{await page.close()}
}
}finally{await browser.close()}
}
