const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync("app.js","utf8");
const p={id:"p"},button={id:"shopPulse",dataset:{},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}};
let profile=p,online=true,fail=false;
const ctx={window:new EventTarget(),document:{querySelectorAll:()=>[button]},$:()=>null,db:{},currentBusinessId:"a",offlineCopy:x=>x,samaOnline:()=>online,
 all:async()=>{if(fail)throw Error();return [{business_id:"a",status:"pending"},{business_id:"a",status:"blocked"}]},
 getLocalRecord:async(_,k)=>k==="last-upload:a"?{at:Date.parse("2026-12-14T11:30Z")}:null};
ctx.window.SamaStaffSession={getActiveProfile:()=>profile};
vm.runInNewContext(src.slice(src.indexOf("function pulseText"),src.indexOf("async function refreshConnectionStatus")),ctx);
const ui=ctx.window.SamaPulse;
(async()=>{
 const now=Date.parse("2026-12-16T00:01Z");
 const summary=minutes=>ctx.pulseText({known:true,opened:new Date(now-minutes*60000).toISOString(),pending:1,blocked:0},true,true,now,x=>x);
 assert.match(summary(2).full,/Envoi/);
 assert.doesNotMatch(summary(1439).full,/Caisse/);
 assert.match(summary(1440).full,/Caisse 24 h/);
 assert.match(summary(3060).full,/51 h/);
 await ui.refresh();assert.match(button.textContent,/Erreur · 2/);assert.match(button["aria-label"],/11:30/);
 online=false;ui.paint();assert.match(button.textContent,/Hors ligne/);assert.match(button["aria-label"],/Bloquées · 1/);
 ui.cash({business_id:"a",status:"open",opened_at:"2020-01-01"});assert.match(button.textContent,/Caisse/);
 ui.cash({business_id:"a",status:"closed"});assert.doesNotMatch(button.textContent,/Caisse/);
 online=true;ctx.currentBusinessId="b";await ui.refresh();assert.match(button.textContent,/À jour/);assert.doesNotMatch(button["aria-label"],/11:30/);
 fail=true;await ui.refresh();assert.match(button.textContent,/inconnu/);
 profile=null;ui.paint();assert.ok(button.hidden);assert.equal(button.textContent,"");
 console.log("PASS pulse offline, blocked, shop isolation, unknown, midnight, 24h, closure, logout");
})().catch(e=>{console.error(e);process.exitCode=1});
