// node tests/airplane-owner.cjs (Node 22+). Only a disposable test signing key.
const vm=require("node:vm"),assert=require("node:assert/strict");
const src=require("node:fs").readFileSync("app.js","utf8");
const code=src.slice(src.indexOf("function decodeOfflineBase64"),src.indexOf("})();",src.indexOf("window.SamaStaffSession = (function"))+5);
(async()=>{
 const keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const pub=await crypto.subtle.exportKey("jwk",keys.publicKey);
 const device=crypto.randomUUID(),owner={role:"owner",id:"fixture"},db=new Map();
 let now=Date.now(),fail=false;
 const issued=now+3000,expires=issued+3600000;
 const payload=Buffer.from(JSON.stringify({version:2,role:"owner",user_id:owner.id,staff_id:owner.id,business_id:"store",device_id:device,sid:"session",plan:"starter",issued,expires})).toString("base64url");
 const signature=Buffer.from(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},keys.privateKey,new TextEncoder().encode(payload))).toString("base64url");
 function launch(onLine){
  const window=new EventTarget(),navigator={onLine};
  const ctx={window,navigator,document:new EventTarget(),crypto,atob,TextEncoder,TextDecoder,CustomEvent,console,
   Date:class extends Date{static now(){return now}},setInterval(){},SAMA_OFFLINE_PUBLIC_KEY:pub,
   currentUser:owner,currentBusinessId:"store",currentSubscription:{},subscriptionAllowsNewWrites:()=>true,
   getEffectiveSubscriptionPlan:()=>"starter",storedAccount:()=>({sid:"session"}),localStorage:{getItem:()=>device},
   supabaseClient:{functions:{invoke:async()=>({data:{profile:owner,success:true,session_token:"test",expires_at:new Date(now+500).toISOString(),offline_authorization:{payload,signature}}})}},
   saveCachedAccountContext:async()=>{},getLocalRecord:async(_,id)=>structuredClone(db.get(id)),deleteLocal:async(_,id)=>db.delete(id),
   put:async(_,row)=>{if(fail)throw Error("quota");db.set(row.id,structuredClone(row))},
   recordReachability(){},samaOnline:()=>navigator.onLine,offlineCopy:fr=>fr,$:()=>null,
   showProfileSelection:async()=>{},setMessage(){}};
  vm.runInNewContext(code,ctx);window.samaSelectedProfile=owner;
  return {session:window.SamaStaffSession,flight(){navigator.onLine=false;window.dispatchEvent(new Event("offline"))}};
 }
 let app=launch(true);await app.session.loginOwner("1234");assert(app.session.grantStored());
 app.flight();assert.equal(app.session.getActiveProfile()?.id,owner.id);
 now+=6000;app=launch(false);await assert.rejects(app.session.unlock(owner,"0000"),/incorrect/);
 await app.session.unlock(owner,"1234");assert.equal(app.session.getActiveProfile()?.id,owner.id);
 assert(!app.session.getSessionToken());
 const savedTime=now;now=expires-3000;assert.equal(app.session.getActiveProfile(),null);now=savedTime;
 fail=true;app=launch(true);await app.session.loginOwner("1234");app.flight();
 assert(!app.session.grantStored());assert.equal(app.session.getActiveProfile()?.id,owner.id);
 now=expires;assert.equal(app.session.getActiveProfile(),null);
 console.log("PASS: signed PIN, airplane mode, restart, storage failure and expiry");
})().catch(e=>{console.error(e);process.exitCode=1});
