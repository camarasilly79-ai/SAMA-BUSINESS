// Run from the repository root with Playwright. No network calls or payments.
const fs=require("node:fs"),read=p=>fs.readFileSync(p,"utf8");
const html=read("index.html"),app=read("app.js");
const fn=name=>{
 const at=app.indexOf("function "+name+"(");
 if(at<0)throw Error(name);
 return app.slice(at,app.indexOf("\n}",at)+2);
};
const sizes=[[320,568,"starter"],[375,667,"business"],[390,844,"premium"],[768,1024,"premium"],[1200,800,"business"]];
const fixture=`<!doctype html><html lang="fr"><meta charset="utf-8"><style>
${read("styles.css")}
${Array.from(html.matchAll(/<style>([\s\S]*?)<\/style>/g),m=>m[1]).join("\n")}
${read("compact-nav.css")}
</style><body><div id="appShell"><select id="language"><option>fr</option><option>en</option><option>wo</option></select>
<button data-view="dashboard"></button><button data-view="settings"></button><button data-view="subscription" id="subscriptionTab"></button>
${html.slice(html.indexOf('<section id="view-subscription"'),html.indexOf('<section id="view-sales"'))}
${html.slice(html.indexOf('<section id="view-settings"'),html.indexOf('</main>',html.indexOf('<section id="view-settings"')))}
</div>
<script>
const $=id=>document.getElementById(id),q=s=>document.querySelector(s),qa=s=>Array.from(document.querySelectorAll(s));
const currentSubscription={plan:location.hash.slice(1)},user={role:"owner"};
window.SamaStaffSession={getActiveProfile:()=>user};
function checkShopBackup(){}function loadBusinessSettings(){}function loadStaffSettings(){}function loadSecuritySettings(){}function loadReportSettings(){}
${["getEffectiveSubscriptionPlan","setupSettingsNavigation","updateSubscriptionPricing"].map(fn).join("\n")}
setupSettingsNavigation();
$("subscriptionPlans").hidden=false;
$("subscriptionBillingPeriod").onchange=updateSubscriptionPricing;
$("language").onchange=()=>document.documentElement.lang=$("language").value;
for(const n of qa("[data-view]"))n.onclick=()=>qa(".view").forEach(v=>{
 v.hidden=v.id!=="view-"+n.dataset.view;
 v.classList.toggle("active",!v.hidden);v.classList.toggle("hidden",v.hidden);
});
</script><script>${read("compact-nav.js")}</script>
<script>
(async()=>{
 const assert=(ok,k)=>{if(!ok)throw Error(k)};
 const visible=n=>n.getClientRects().length>0;
 const fit=s=>{const n=q(s);assert(n.scrollWidth<=n.clientWidth+1,s+" overflow "+n.scrollWidth+"/"+n.clientWidth)};
 const click=s=>q(s).click();
 const tick=async()=>{await Promise.resolve();await Promise.resolve()};
 click('[data-view=dashboard]');
 assert(qa(".cn-home button").filter(visible).length===3,"role access");
 $("alerts").innerHTML='<div class="warning">A</div>';
 $("groupReport").hidden=false;await tick();
 assert(qa(".cn-home button").filter(visible).length===4&&q(".cn-home small").textContent==="1","dynamic tiles");
 fit(".cn-home");fit(".dashboard-grid");
 click(".cn-home button:first-child");assert(visible($("alerts"))&&!visible(q(".dashboard-grid")),"open stock");
 click(".cn-dashboard .cn-back");
 user.role="cashier";window.dispatchEvent(new Event("sama:profile-changed"));
 assert(!visible(q(".cn-home button:nth-child(2)")),"cashier");
 user.role="owner";click('[data-view=settings]');fit(".settings-menu");
 assert(qa(".settings-menu-item").filter(visible).length===7,"settings");
 for(const b of qa(".settings-menu-item")){
   b.click();
   assert(visible(q('[data-settings-content="'+b.dataset.settingsPanel+'"]'))&&!visible(q(".settings-menu")),"section "+b.dataset.settingsPanel);
   if(b.dataset.settingsPanel==="security")assert(qa(".security-settings-card").every(n=>!visible(n)),"security");
   if(b.dataset.settingsPanel==="preferences"){click(".cn-lang [lang=wo]");await tick();assert(q(".settings-content .cn-back").textContent.includes("Tëralin"),"wolof")}
   click(".settings-content .cn-back");
 }
 click("#subscriptionTab");
 const shown=()=>qa(".subscription-plan-card").filter(visible);
 assert(shown().length===1&&shown()[0].querySelector("button").dataset.unitechPlan===currentSubscription.plan,"initial plan");
 for(const [period,prices] of [["monthly",[3000,5000,10000]],["quarterly",[8550,14250,28500]],["yearly",[32400,54000,108000]]]){
   $("subscriptionBillingPeriod").value=period;updateSubscriptionPricing();await tick();
   for(const [i,button] of qa(".cn-plans button").entries()){
     button.click();
     assert(shown().length===1&&Number(button.querySelector("span").textContent.replace(/\\D/g,""))===prices[i],"rate "+period);
     fit(".cn-plans");fit("#subscriptionPlans");
     const benefits=shown()[0].querySelector(".cn-benefits");benefits.open=true;
     assert(visible(benefits.querySelector("li")),"benefits");
   }
 }
 console.error("PASS",innerWidth,currentSubscription.plan);document.title="PASS";
})().catch(e=>{console.error("FAIL",innerWidth,e.message);document.title="FAIL"});
</script></body></html>`;
if(require.main!==module)module.exports={fixture,sizes};
else (async()=>{
 const browser=await require("playwright").chromium.launch();
 try{for(const [width,height,plan] of sizes){
   const page=await browser.newPage({viewport:{width,height}});
   await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:fixture}));
   page.on("console",m=>console.log(m.text()));
   await page.goto("https://test.invalid/#"+plan);
   await page.waitForFunction(()=>["PASS","FAIL"].includes(document.title));
   if(await page.title()!=="PASS")throw Error(plan);
   await page.close();
 }}finally{await browser.close()}
})();
