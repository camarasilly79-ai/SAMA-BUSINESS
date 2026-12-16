// From the repository root: node tests/offline-restart.cjs
const {readFileSync:read}=require("node:fs"),assert=require("node:assert/strict"),vm=require("node:vm");
const html=read("index.html","utf8"),base="https://fixture.invalid/sama/";
const listeners={},assets=new Map();
let badAsset=false,network=true,activated=false;
const cache={
 match:async url=>assets.get(url)?.clone(),
 put:async (url,res)=>assets.set(url,res),
 add:async url=>assets.set(url,new Response("optional"))
};
const fetch=async req=>{
 if(!network)throw Error("disconnected");
 if(badAsset&&req.url.includes("/app.js?"))return new Response("<html>Error</html>",{headers:{"Content-Type":"text/html"}});
 return new Response(req.url===base+"index.html"?html:"fixture");
};
const self={registration:{scope:base},addEventListener:(n,fn)=>listeners[n]=fn,
 skipWaiting:async()=>activated=true,clients:{claim:async()=>{}}};
const context={self,fetch,caches:{open:async()=>cache,keys:async()=>[],match:cache.match},URL,Request,Response};
vm.runInNewContext(read("sw.js","utf8"),context);
function run(name,extra={}){
 let result;
 listeners[name]({...extra,waitUntil:p=>result=p,respondWith:p=>result=p});
 return result;
}
(async()=>{
 await run("install");assert(activated);await run("activate");
 network=false;
 for(const url of [base,base+"index.html",base+"?standalone=1"]){
  const r=await run("fetch",{request:{method:"GET",url,mode:"navigate"}});
  assert.equal(await r.text(),html);
 }
 for(const [,ref] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?v=[^"]*)?)"/g)){
  assert(assets.has(new URL(ref,base).href),ref);
 }
 assert.equal(run("fetch",{request:{method:"GET",url:"https://api.invalid/private"}}),undefined);
 let ready;
 const status=()=>run("message",{data:"check-113.3.1",ports:[{postMessage:v=>ready=v}]});
 await status();assert.equal(ready,"ready-113.3.1");
 const app=read("app.js","utf8"),note={},profile={};
 const session={getActiveProfile:()=>profile,hasGrant:()=>true,grantStored:()=>true,localDeadline:()=>"DEADLINE"};
 const active={postMessage:(data,ports)=>run("message",{data,ports})};
 const ui={navigator:{serviceWorker:{ready:Promise.resolve({active})}},MessageChannel,setTimeout,clearTimeout,samaOnline:()=>false,$:()=>note};
 vm.runInNewContext(app.slice(app.indexOf("const offlineCopy="),app.indexOf("if(navigator.serviceWorker)navigator.serviceWorker.addEventListener")),ui);
 await ui.showOfflineReadiness(session);assert.match(note.textContent,/DEADLINE/);
 assets.delete(base+"index.html");
 await ui.showOfflineReadiness(session);assert.match(note.textContent,/à vérifier/);await status();assert.equal(ready,"missing");
 activated=false;await assert.rejects(run("install"));assert(!activated);
 assets.clear();network=true;badAsset=true;
 await assert.rejects(run("install"),/Unexpected HTML/);assert(!activated);
 console.log("PASS: offline shell, launch URLs, SDK, versioned dependencies, incomplete installation");
})().catch(e=>{console.error(e);process.exitCode=1});
