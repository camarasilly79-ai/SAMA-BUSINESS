// Run from the repo root with node tests/network-recovery.cjs.
const assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync('app.js','utf8');
const part=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const window=new EventTarget(),navigator={onLine:true},badge={dataset:{}},retry={};
let mode="failed",reconnects=0,unlockCount=0,onlineAttempts=0,finish;
const ctx={navigator,window,document:new EventTarget(),AbortController,setTimeout,clearTimeout,Event,setInterval(){},
 db:null,refreshTradeStatus:async()=>{},$:id=>id==="samaConnectionStatus"?badge:id==="retryConnection"?retry:null,
 SUPABASE_URL:"https://fixture.invalid",resumeProfileSync(){reconnects++},
 fetch:async(url,options)=>{
  assert.notEqual(options.redirect,"error");
  if(mode==="failed")throw Error("network");
  if(mode==="slow")await new Promise(resolve=>finish=resolve);
  return {};
 }};
vm.runInNewContext(part('let serviceUnavailable','async function showOfflineReadiness')+
 part('async function refreshConnectionStatus','let syncRetryRunning')+
 part('async function enterProfile','async function authenticateSelectedProfile'),ctx);
(async()=>{
 const manager={role:"manager",id:"m"},owner={role:"owner",id:"o"};
 const session={
  loginOwner:async()=>{onlineAttempts++;ctx.recordReachability(true)},
  loginStaff:async(id)=>{assert.equal(id,"m");onlineAttempts++;ctx.recordReachability(true)},
  unlock:async()=>{unlockCount++}
 };
 assert.equal(await ctx.verifyConnection(),false);
 assert.equal(badge.dataset.state,"offline");assert.match(badge.textContent,/Serveur/);
 window.samaSelectedProfile=manager;
 await ctx.enterProfile(session,manager,"0000");
 assert.equal(onlineAttempts,1);assert.equal(unlockCount,0);assert.equal(reconnects,1);
 assert.equal(badge.textContent,"En ligne");assert(retry.hidden);
 mode="slow";const pending=ctx.verifyConnection();
 window.samaSelectedProfile=owner;await ctx.enterProfile(session,owner,"0000");finish();
 await pending;assert(ctx.samaOnline());assert.equal(onlineAttempts,2);
 session.loginOwner=async()=>{throw Object.assign(Error("PIN refused"),{status:403})};
 await assert.rejects(ctx.enterProfile(session,owner,"0000"),/PIN refused/);
 assert.equal(unlockCount,0);
 session.loginOwner=async()=>{throw Object.assign(Error("fetch"),{transportFailure:true})};
 await ctx.enterProfile(session,owner,"0000");assert.equal(unlockCount,1);
 assert.equal(retry.hidden,false);mode="ok";await retry.onclick();
 assert.equal(badge.textContent,"En ligne");assert.equal(reconnects,2);
 navigator.onLine=false;window.dispatchEvent(new Event("offline"));
 assert.match(badge.textContent,/Hors connexion/);
 await ctx.enterProfile(session,owner,"0000");assert.equal(unlockCount,2);
 navigator.onLine=true;window.dispatchEvent(new Event("online"));await ctx.verifyConnection();
 assert.equal(badge.textContent,"En ligne");assert.equal(reconnects,3);
 console.log("PASS profile retry, owner indicator, server denial, offline PIN, recovery");
})().catch(e=>{console.error(e);process.exitCode=1});
