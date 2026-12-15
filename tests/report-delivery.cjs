const { chromium } = require("playwright");
const fs = require("node:fs"), assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:["--no-sandbox"]});
 try{
 const page=await browser.newPage({viewport:{width:320,height:740}});
 const app=fs.readFileSync("app.js","utf8"),html=fs.readFileSync("index.html","utf8");
 const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.setContent('<style>*{box-sizing:border-box}.hidden,[hidden]{display:none!important}</style>'+html.slice(html.indexOf("<style>\n#view-settings"),html.indexOf("</style>",html.indexOf("<style>\n#view-settings"))+8)+'<section id="view-settings"><button id="reportSettingsTab"></button>'+html.split('data-settings-content="reports" hidden>')[1].split('</section>')[0]+'</section>');
 await page.addScriptTag({content:`
 let currentBusinessId="demo",isBusinessOwner=true;
 const $=id=>document.getElementById(id),setMessage=(id,v)=>$(id).textContent=v;
 window.profile={role:"owner"};
 window.SamaStaffSession={getActiveProfile:()=>profile,getSessionToken:()=>"test"};
 window.demo={channel:"email",enabled:true,recipient_email:"demo@example.org",reportsReady:true,otpReady:true,history:[{id:"demo",channel:"email",source:"daily_reports",state:"failed",at:new Date().toISOString()}]};
 window.calls=[];
 window.SamaGateway={call:async(action,b)=>{
   if(action==="get_report_settings")return {...demo};
   if(b.operation==="request_code")return {requested:true};
   if(b.operation==="confirm_code"){demo.verified_phone=b.recipient_phone;return {verified:true}}
   calls.push(b);Object.assign(demo,b);
 }};
 window.supabaseClient={functions:{invoke:async()=>{demo.history[0].state="sent";return {data:{success:true}}}}};
 `+app.slice(app.indexOf("function setupReportSettings()"),app.indexOf("/* SAMA BUSINESS — FRAGMENT 14"))+";setupReportSettings();loadReportSettings();"});
 const visible=s=>page.locator(s).isVisible();
 assert.equal(await visible("#reportPhone"),false);
 page.on("dialog",d=>d.accept());
 await page.click("#rdHistory button");await page.waitForSelector("#rdHistory [data-tone=ok]");
 await page.selectOption("#reportChannel","both");
 assert(await visible("#reportPhone")&&await visible("#reportEmail"));
 await page.fill("#reportPhone","77 000 00 00");await page.click("#saveReportSettings");
 assert.equal(await page.evaluate(()=>calls.length),0);
 await page.click("#rdRequest");await page.fill("#rdCode","123456");await page.click("#rdConfirm");
 await page.click("#saveReportSettings");
 assert.equal(await page.evaluate(()=>calls[0].recipient_phone),"+221770000000");
 assert.equal(await page.evaluate(()=>calls[0].channel),"both");
 await page.fill("#reportPhone","780000000");await page.click("#saveReportSettings");
 assert.equal(await page.evaluate(()=>calls.length),1);
 await page.selectOption("#reportChannel","whatsapp");assert.equal(await visible("#reportEmail"),false);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=320));
 await page.evaluate(()=>{profile={role:"cashier"};setReportTabVisibility(false)});
 assert.equal(await page.inputValue("#reportEmail"),"");assert.equal(await page.innerText("#rdHistory"),"");
 assert.deepEqual(errs,[]);console.log("OK: mobile, channels, OTP gate, email retry, reset");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});