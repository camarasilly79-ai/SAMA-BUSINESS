const vm=require("node:vm"),assert=require("node:assert/strict"),fs=require("node:fs");
const source=fs.readFileSync("app.js","utf8");
const start=source.indexOf("function decodeOfflineBase64");
const code=source.slice(start,source.indexOf("})();",source.indexOf("window.SamaStaffSession = (function"))+5);
const window=new EventTarget(),document=new EventTarget(),navigator={onLine:true};
const owner={role:"owner",id:"owner"},cashier={role:"cashier",id:"staff"};
let reply,resolveLogin,expired=false,requests=[],saved=new Map(),now=Date.now();
const wait=()=>new Promise(resolve=>setTimeout(resolve,10));
const ctx={window,document,navigator,crypto,atob,TextEncoder,TextDecoder,CustomEvent,console,
 Date:class extends Date{static now(){return now}},setInterval(){},currentUser:owner,currentBusinessId:"A",
 storedAccount:()=>({sid:"sid"}),localStorage:{getItem:()=>"device"},getEffectiveSubscriptionPlan:()=>"business",
 supabaseClient:{functions:{invoke:async()=>reply},rpc:async(name,params)=>{requests.push({name,params});return {error:null}}},
 getLocalRecord:async(_,id)=>saved.get(id),deleteLocal:async(_,id)=>saved.delete(id),put:async(_,v)=>saved.set(v.id,v),
 recordReachability(){},samaOnline:()=>navigator.onLine,offlineCopy:fr=>fr,$:()=>null,
 showProfileSelection:async()=>{expired=true},setMessage(){}};
vm.runInNewContext(code,ctx);
const session=window.SamaStaffSession;
const response=(profile,token)=>({data:{success:true,profile,session_token:token,expires_at:new Date(now+60000).toISOString()}});
(async()=>{
 window.samaSelectedProfile=cashier;
 reply=response(owner,"invalid-role");
 await assert.rejects(session.loginStaff("staff","1234"),/Profil modifié/);
 assert.equal(session.getActiveProfile(),null);
 reply=new Promise(r=>resolveLogin=r);
 const login=session.loginStaff("staff","1234");
 session.logoutProfile();
 resolveLogin(response(cashier,"late"));
 await assert.rejects(login,/Profil modifié/);
 assert.equal(session.getSessionToken(),null);
 reply=response(cashier,"sample");
 await session.loginStaff("staff","1234");
 assert.equal(session.getActiveProfile().role,"cashier");
 session.logoutProfile();assert.equal(session.getActiveProfile(),null);
 await wait();
 const digest=require("node:crypto").createHash("sha256").update("sample").digest("hex");
 assert(requests.some(r=>r.name==="end_sama_profile"&&r.params.p_business==="A"&&r.params.p_digest===digest));
 assert(!JSON.stringify(requests).includes("sample"));
 reply=response(cashier,"expiring");await session.loginStaff("staff","1234");
 now+=61000;document.dispatchEvent(new Event("visibilitychange"));
 assert(expired);assert.equal(session.getActiveProfile(),null);
 reply=response(cashier,"test-offline-secret");await session.loginStaff("staff","1234");
 navigator.onLine=false;session.logoutProfile();await wait();
 assert([...saved.values()].some(v=>v.id.startsWith("retire:")));
 assert(!JSON.stringify([...saved.values()]).includes("test-offline-secret"));
 const ui=source.slice(source.indexOf("function clearProfileViews"),source.indexOf('window.addEventListener("sama:profile-changed",clearProfileViews)'));
 const fields={staffPin:{value:"1234"},securityNewPin:{value:"4321"},posLines:{replaceChildren(){this.empty=true}}};
 const state={posCart:new Map([["p",2]]),posTicket:{id:"x"},posCatalog:[1],editingProductId:1,editingProductRevision:3,$:key=>fields[key]};
 vm.runInNewContext(ui+";clearProfileViews()",state);
 assert.equal(state.posCart.size,0);assert.equal(state.posTicket,null);assert.equal(state.posCatalog.length,0);
 assert.equal(fields.staffPin.value,"");assert.equal(fields.securityNewPin.value,"");assert(fields.posLines.empty);
 console.log("PASS profile identity, late reply, expiry, logout digest, offline revocation and view cleanup");
})().catch(e=>{console.error(e);process.exitCode=1});
