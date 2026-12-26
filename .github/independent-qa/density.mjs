import pw from 'playwright'
import {profiles,themes} from '../scripts/public-qa/matrix.mjs'
import {renderedPageReady} from '../scripts/public-qa/native-browser.mjs'
import {inspectArtwork} from '../scripts/public-qa/artwork.mjs'
import {artworkSummary} from '../scripts/public-qa/coverage.mjs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root='audit-output/',origin='http://127.0.0.1:4189',path='/overview',asset='images/overview/editorial-watercolors.avif'
const detail=JSON.parse(fs.readFileSync(root+'image-detail.json'))
assert.equal(detail.sha,process.env.KOVA_BUILD_SHA)
const hash=(b)=>createHash('sha256').update(b).digest('hex')
const fileHash=hash(fs.readFileSync('dist/client/'+asset))
assert.equal(fileHash,detail.rows[asset].fileHash)
const source={candidate:detail.sha,head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),indexDigest:hash(execFileSync('git',['ls-files','-s'],{maxBuffer:16000000})),fileHash,preview:'packaged'}
const browser=await pw.chromium.launch()
const data=[],errors=[],version=browser.version()
try{
for(const theme of themes)for(const dpr of [1,2,3]){
const p=await browser.newPage({viewport:{width:320,height:700},colorScheme:theme,deviceScaleFactor:dpr,reducedMotion:'reduce',serviceWorkers:'block'})
p.setDefaultTimeout(12000)
try{
await p.route('**/*',r=>new URL(r.request().url()).origin===origin&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort())
await p.addInitScript(t=>localStorage.setItem('kova-theme-mode',t),theme)
let res=await p.goto(origin+path,{waitUntil:'domcontentloaded'})
assert.equal(res?.status(),200)
await p.waitForFunction(renderedPageReady,{path,theme})
for(const [profile,[width,height]] of Object.entries(profiles)){
try{
await p.setViewportSize({width,height})
await p.waitForFunction(renderedPageReady,{path,theme})
const state=await p.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));return [innerWidth,innerHeight,devicePixelRatio,visualViewport.scale,getComputedStyle(document.documentElement).colorScheme,matchMedia('(prefers-reduced-motion: reduce)').matches]})
assert.deepEqual(state,[width,height,dpr,1,theme,true])
const images=await p.evaluate(inspectArtwork)
const summary=artworkSummary(images,path)
const panels=images.filter(row=>!!row.subject)
assert.equal(panels.length,8)
const maxWidth=Math.max(...panels.map(r=>r.requiredWidth)),maxHeight=Math.max(...panels.map(r=>r.requiredHeight))
const flags=panels.filter(r=>r.densityShortfall).map(r=>r.subject)
data.push({profile,theme,dpr,width,height,maxWidth,maxHeight,flags,summary,panels})
console.log('MEASURED',theme,dpr,profile,flags.length,maxWidth,maxHeight)
}catch(e){errors.push({profile,theme,dpr,error:e.message});console.log('FAIL',theme,dpr,profile,e.message.slice(0,200))}
}
}finally{await p.close()}
}
}finally{
await browser.close()
const byDpr=[1,2,3].map(dpr=>{let rows=data.filter(r=>r.dpr===dpr);return {dpr,n:rows.length,flagged:rows.filter(r=>r.flags.length).length,panelWarnings:rows.reduce((n,r)=>n+r.flags.length,0),maxWidth:Math.max(...rows.map(r=>r.maxWidth)),maxHeight:Math.max(...rows.map(r=>r.maxHeight))}})
fs.writeFileSync(root+'overview-density.json',JSON.stringify({source,version,errors,byDpr,data})+'\n')
console.log(JSON.stringify({source,version,errors:errors.length,byDpr}))
if(errors.length||data.length!==108)process.exitCode=1
}
