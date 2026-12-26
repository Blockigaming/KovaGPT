import { unresolved } from "./review.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { routes, profiles, themes } from "../scripts/public-qa/matrix.mjs";
import { modelArticles } from "../scripts/public-qa/paths.mjs";
import { createInterface } from "node:readline";

const engine=process.env.ENGINE, shard=Number(process.env.SHARD), mode=process.argv[2];
const allProfiles=Object.keys(profiles), group=allProfiles.slice(shard*6,(shard+1)*6);
assert.equal(routes.length,50);
assert.equal(allProfiles.length,18);
assert.equal(themes.length,2);
for(const dir of ["audit-output","audit-output/axe","audit-output/mobile","audit-output/tablet"]) mkdirSync(dir,{recursive:true});
const all=[];
let failure=false;
const pairs=routes.flatMap((_,i)=>themes.map(t=>[String(i+1),t]));
const expected=(kind,profile)=>({
  wide:pairs.map(x=>["PASS",...x].join(" ")),
  focus:pairs.flatMap(x=>["LAYOUT","PASS"].flatMap(s=>group.map(p=>[s,...x,p].join(" ")))),
  touch:pairs.map(x=>["PASS",...x].join(" ")),
  hi:pairs.map(x=>["PASS",...x].join(" ")),
  named:[...routes.map((_,i)=>String(i+1)),...modelArticles.map(p=>"/modes"+p)].map(p=>"PASS "+p),
  rapid:[390,1440].flatMap(w=>themes.flatMap(t=>Array.from({length:7},(_,i)=>["PASS",engine,w,t,i].join(" ")))),
  axe:[1440,390].flatMap(w=>pairs.map(x=>[String(w),...x].join(" "))),
  density:themes.flatMap(t=>[1,2,3].flatMap(d=>allProfiles.map(p=>["MEASURED",t,d,p].join(" ")))),
})[kind];
async function run(kind,args=[],extra={}){
 const id=[kind,...args].join("-");
 const remaining=new Set(expected(kind,args[1]));
 let errors=0, seen=0, duplicate=0, notes=[];
 assert.equal(remaining.size,expected(kind,args[1]).length,id);
 console.log("START",id,remaining.size,"expected results");
 const child=spawn(process.execPath,[".independent-qa/"+kind+".mjs",...args],{env:{...process.env,...extra},stdio:["ignore","pipe","pipe"]});
 const closed=new Promise((resolve,reject)=>{child.on("error",reject);child.on("close",resolve)});
 child.stderr.pipe(process.stderr);
 const log=[];
 for await(const line of createInterface({input:child.stdout})){
  log.push(line);const x=line.split(" ");
  if(/^FAIL |^ERROR |^LAYOUT_FAIL /.test(line)){errors++;console.log("CASE FAILED",id,line);continue}
  const n=({focus:4,wide:3,touch:3,hi:3,named:2,rapid:5,axe:3,density:4})[kind];
  const key=x.slice(0,n).join(" ");
  if(remaining.delete(key)){seen++;console.log("CASE",id,seen+"/"+(seen+remaining.size),line)}
  else if(/^(PASS|LAYOUT|MEASURED) /.test(line)||kind==="axe"&&/^\d+ \d+ /.test(line)){duplicate++;console.log("UNEXPECTED",id,line)}
  else console.log(line);
  if(kind==="density"&&x[0]==="MEASURED"&&Number(x[4])>0)notes.push(line);
  if(kind==="named"&&x[0]==="GROUPS"&&(Number(x[1])!==JSON.parse(readFileSync(".independent-qa/roles.json","utf8")).length||!line.endsWith("missing []")&&!line.endsWith("missing [ ]")))errors++;
 }
 const code=await closed;
 writeFileSync("audit-output/"+id+".log",log.join("\n")+"\n");
 if(kind==="axe"){
  for(const k of expected(kind)){
   const f=k.replaceAll(" ","-")+".json";
   try{const r=JSON.parse(readFileSync("audit-output/axe/"+f));if(r.violations.length){errors++;notes.push(f+" violations "+r.violations.length)}if(unresolved(r))notes.push(f+" requires review")}
   catch{errors++}
  }
 }
 if(kind==="density"&&notes.length){errors++;console.log("QUALITY BLOCKER",notes.length,"density configurations need review")}
 if(kind==="axe"&&notes.length){errors++;console.log("ACCESSIBILITY REVIEW BLOCKER",notes.length,"observations require review")}
 if(notes.length)console.log("REVIEW",id,JSON.stringify(notes));
 const result={id,seen,missing:[...remaining],errors,duplicate,exit:code,notes};
 all.push(result);failure||=!!(errors||remaining.size||duplicate||code!==0);
 writeFileSync("audit-output/results.json",JSON.stringify(all,null,2));
 console.log("RESULT",JSON.stringify(result));
}
if(mode==="matrix"){
 assert(["chromium","firefox","webkit"].includes(engine));assert([0,1,2].includes(shard));
 await run("focus",[engine],{AUDIT_PROFILES:group.join(",")});
 for(const p of group)await run("wide",[engine,p]);
 if(shard===0){
  await run("named",[engine]);
  await run("rapid",[],{RAPID_ENGINES:engine,RAPID_OUT:"audit-output/rapid.jsonl"});
  for(const [p,w] of [["phone390",390],["tablet820",820]]){
   if(engine!=="firefox")await run("touch",[engine,String(w)]);
   await run("hi",[engine,p]);
  }
 }
}else if(mode==="quality"){
 await run("axe");await run("density");
}else throw Error("Unknown audit mode");
let summary="| Test group | Passed result lines | Missing | Failures | Duplicates | Review notes |\n|---|---:|---:|---:|---:|---:|\n"+all.map(r=>`| ${r.id} | ${r.seen} | ${r.missing.length} | ${r.errors} | ${r.duplicate} | ${r.notes.length} |`).join("\n")+"\n";
if(process.env.GITHUB_STEP_SUMMARY)await import("node:fs").then(fs=>fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary));
process.exitCode=failure?1:0;
