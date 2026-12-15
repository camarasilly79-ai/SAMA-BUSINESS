const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const app=fs.readFileSync('app.js','utf8'),html=fs.readFileSync('index.html','utf8');
const el=()=>({value:'',dataset:{},children:[],classList:{toggle(){},contains(){return false}},setAttribute(){},addEventListener(){},append(n){this.children.push(n)},replaceChildren(){this.children=[]},reset(){for(const e of Object.values(nodes))e.value=''}});
const nodes=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],el()]));
const $=id=>{assert(nodes[id],id);return nodes[id]};
let profile={role:'owner'},calls=[];
const demo={channel:'email',enabled:true,recipient_email:'demo@example.org',reportsReady:true,otpReady:true,history:[{id:'1',channel:'email',source:'daily_reports',state:'failed',at:new Date().toISOString()}]};
const ctx={document:{createElement:el},$,currentBusinessId:'demo',navigator:{onLine:true},setMessage:(id,v)=>$(id).textContent=v,confirm:()=>true,
 SamaStaffSession:{getActiveProfile:()=>profile,getSessionToken:()=>'test'},
 SamaGateway:{call:async(a,b)=>{
 if(a==='get_report_settings')return {...demo};
 if(b.operation==='request_code')return {requested:true};
 if(b.operation==='confirm_code'){demo.verified_phone=b.recipient_phone;return {verified:true}}
 calls.push(b);Object.assign(demo,b);
 }},supabaseClient:{functions:{invoke:async()=>{demo.history[0].state='sent';return {data:{success:true}}}}}};
ctx.window=ctx;vm.createContext(ctx);vm.runInContext(app.slice(app.indexOf('function setupReportSettings()'),app.indexOf('/* SAMA BUSINESS — FRAGMENT 14')),ctx);
(async()=>{
 ctx.setupReportSettings();await ctx.loadReportSettings();
 assert($('reportPhoneGroup').hidden);
 $('rdHistory').children[0].children.at(-1).onclick();await new Promise(setImmediate);assert.equal(demo.history[0].state,'sent');
 $('reportChannel').value='both';ctx.updateReportChannelFields();
 assert(!$('reportPhoneGroup').hidden&&!$('reportEmailGroup').hidden);
 const submit=()=>ctx.saveReportSettings({preventDefault(){}});
 $('reportPhone').value='77 000 00 00';await submit();assert.equal(calls.length,0);
 await ctx.rdVerify(true);assert(!$('rdChallenge').hidden);
 $('rdCode').value='123456';await ctx.rdVerify(false);await submit();
 assert.equal(calls[0].recipient_phone,'+221770000000');assert.equal(calls[0].channel,'both');
 $('reportPhone').value='780000000';await submit();assert.equal(calls.length,1);
 $('reportChannel').value='whatsapp';ctx.updateReportChannelFields();assert($('reportEmailGroup').hidden);
 profile={role:'cashier'};ctx.setReportTabVisibility(false);
 assert.equal($('reportEmail').value,'');assert.equal($('rdHistory').children.length,0);
 await submit();assert.equal(calls.length,1);
 console.log('OK: email retry, dual channel, proof required, phone change, role change');
})().catch(e=>{console.error(e);process.exitCode=1});