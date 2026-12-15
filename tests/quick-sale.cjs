// From the repository root, run node tests/quick-sale.cjs with Playwright installed.
const fs=require('node:fs'),read=path=>fs.readFileSync(path,'utf8');
const app=read("app.js"),html=read("index.html");
const fn=name=>{
 const start=app.indexOf("function "+name+"(");
 if(start<0)throw Error(name);
 if(name==="openDB")return app.slice(start,app.indexOf("function belongsToCurrentBusiness",start));
 return app.slice(start,app.indexOf("\n}",start)+2);
};
const logic=["guardRegisterAction","posPaymentState","changePos","canOperateRegister","setMessage","openDB","all","belongsToCurrentBusiness","uuid","getEffectiveSubscriptionPlan","subscriptionAllowsNewWrites","requireCurrentSubscriptionWrite"].map(fn).join("\n")+
 "\nasync "+fn("addSale")+"\n"+app.slice(app.indexOf("async function submitPos("),app.indexOf("async function printLastPosTicket("))+
 "\n"+app.slice(app.indexOf("function posAllowed()"),app.indexOf("function posPaymentState("));
const sizes=[[375,650,'business'],[320,568,'starter'],[390,844,'premium'],[375,310,'business'],[740,360,'starter'],[360,540,'premium']];
const fixture=`<!doctype html><meta charset="utf-8"><style>${read('styles.css')}\n${read("quick-sale.css")}
${read("mobile-tools.css")}</style>
<main id="appShell"><section id="view-sales" class="active">
${html.slice(html.indexOf('<section id="posHub"'),html.indexOf('<div class="panel" id="posHistoryPanel"'))}
</section>
${html.slice(html.indexOf('<section id="view-products"'),html.indexOf('<section id="view-settings"'))}
</main><script>
const $=id=>document.getElementById(id),currentBusinessId="test",currentBusinessName="Boutique Test",user={role:"owner",id:"x",full_name:"Test"},posCart=new Map();
let plan=location.hash.slice(1)||"business",posBusy=false,registerBusy=false,opened=false,db,posTicket;
const currentSubscription={plan,status:"active",current_period_end:"2099-01-01"},DB_VERSION=1,DB_NAME="quick-test-"+Math.random();
const posCatalog=Array.from({length:40},(_,i)=>({business_id:"test",id:String(i),price:500,stock:5,name:i===0?"Café moulu 100 g":"Riz parfumé "+i}));
const drawPos=()=>{},posChange=()=>{},render=async()=>{},refreshCashInterface=async()=>{};
window.SamaStaffSession={getActiveProfile:()=>user,getSessionToken:()=>"fake"};
window.SamaFeatures={getTodayRegister:async()=>({status:opened?"open":"closed",business_date:"day"}),businessDate:()=>"day"};
window.SamaGateway={};
Object.defineProperty(navigator,"onLine",{value:false});
${logic}
</script><script>${read('quick-sale.js')}</script>
<script>${read('sale-receipt.js')}</script>
<script>${read('mobile-tools.js')}</script>
<script>
(async()=>{
 function expect(b,msg){if(!b)throw Error(msg)}
 await openDB();
 const tx=db.transaction(["products"],"readwrite");
 for(const p of posCatalog)tx.objectStore("products").put(p);
 const click=s=>document.querySelector(s).click();
 click(".qs-launch");
 const dialog=$("quickSale");
 expect(dialog.open,"open");
 const check=()=>{for(const selector of ["#qsQuery","#qsPay","#qsGrid button","#qsMethod","#qsQty"]){
 const r=document.querySelector(selector).getBoundingClientRect();
 expect(r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1,selector+JSON.stringify(r));
 }};
 check();
 click("#qsNext");expect($("qsGrid").firstChild.dataset.id!=="0","next page");
 $("qsQuery").value="cafe";$("qsQuery").oninput();
 expect($("qsGrid").childElementCount===1,"search");
 click("#qsGrid button");click("#qsPlus");
 expect($("qsQty").value==="2","qty");
 click("#qsGrid button:nth-child(2)");
 check();
 expect($("qsPay").textContent.replace(/\\D/g,'')===(plan==="starter"?"500":"1500"),"total");
 if(plan!=="starter"){
   $("qsReceived").value="100";$("qsReceived").oninput();
   expect($("qsPay").disabled,"shortfall");
   $("qsReceived").value="2000";$("qsReceived").oninput();
   expect($("qsChange").textContent.includes("500"),"change");
   click("#qsCart");click("#qsGrid button");expect($("qsQty").value==="2","review");
   click("#qsCart");
 }
 $("qsMethod").value="wave";$("qsMethod").onchange();
 expect($("qsCash").hidden,"non-cash");
 const pay=()=>$("qsPay").onclick(new Event("click"));
 await pay();expect(!(await all("sales")).length&&$("qsMessage").textContent.includes("caisse"),"register guard");
 expect(!$("saleReceipt").open,"no receipt on failure");
 opened=true;
 await Promise.all([pay(),pay()]);
 const saved=await all("sales");
 expect(saved.length===1&&saved[0].payment==="wave"&&saved[0].total===(plan==="starter"?500:1500)&&$("qsPay").disabled&&$("qsQty").value==="0","reset and double tap "+$("qsMessage").textContent);
 expect((await all("sync_queue")).length===1,"queue");
 expect((await all("products")).find(p=>p.id==="1").stock===4,"stock");
 expect(dialog.scrollHeight<=dialog.clientHeight+1,"scroll");

 const ticket=$("saleReceipt");
 expect(ticket.open&&ticket.textContent.includes("Provisoire")&&ticket.textContent.includes(saved[0].id)&&ticket.textContent.includes("Wave"),"ticket");
 let printed=false,shared="";
 window.print=()=>printed=true;
 Object.defineProperty(navigator,"share",{value:async args=>{shared=args.text}});
 click("#saleReceipt footer button");
 click("#saleReceipt footer button:nth-child(2)");
 expect(printed&&shared.includes(saved[0].id)&&shared.includes("Riz parfumé")&&!shared.includes("undefined"),"share and print");
 const notify=state=>window.dispatchEvent(new CustomEvent("sama:receipt-state",{detail:{id:saved[0].id,business:"test",state}}));
 notify("synced");
 expect(ticket.textContent.includes("confirmée"),"ack");
 expect(ticket.textContent.includes("Boutique Test")&&!ticket.textContent.includes("Provisoire"),"shop and synced");
 notify("blocked");
 expect(ticket.querySelectorAll("button").length===1,"conflict");
 click("#saleReceipt footer button");
 expect(!ticket.open,"dismiss");
 window.dispatchEvent(new Event("sama:profile-changed"));
 expect(!dialog.open,"profile changed");
 user.role="viewer";click(".qs-launch");expect(!dialog.open,"viewer");
 user.role="owner";
 for(const kind of ["expenses","products","cash"]){
   const view=$("view-"+kind);
   view.classList.remove("hidden");view.classList.add("active");
   $("closeCashForm").hidden=true;
   if(kind!=="cash"){
     const list=$(kind==="products"?"productsList":"expensesList");
     list.innerHTML='<div class="record">Test</div>'.repeat(16);
   }
   click("#view-"+kind+" .mt-launch");
   const sheet=$("mobileTools");
   expect(sheet?.open,"open "+kind);
   if(kind!=="cash"){
     if(kind==="expenses")click("#mobileTools nav button:nth-child(2)");
     click("#mobileTools footer button:last-child");
     expect(sheet.querySelector("footer b").textContent.startsWith("2 /"),"list pages");
     click(kind==="products"?"#mobileTools nav button:nth-child(2)":"#mobileTools nav button");
   }
   const form=$(kind==="cash"?"openCashForm":kind==="products"?"productForm":"expenseForm");
   const rect=form.querySelector("button[type=submit]").getBoundingClientRect();
   if(innerHeight>=500)expect(rect.height>=42&&rect.bottom<=innerHeight,kind+" submit "+JSON.stringify(rect));
   if(kind==="cash"){
     $("openCashForm").hidden=true;$("closeCashForm").hidden=false;
     await Promise.resolve();
     expect($("closeCashForm").getClientRects().length,"closing");
   }
   click("#mobileTools header button");
   expect(!sheet.open&&view.contains(form),"restore "+kind);
   view.classList.add("hidden");view.classList.remove("active");
 }
 user.role="viewer";
 const products=$("view-products");
 products.classList.remove("hidden");products.classList.add("active");
 click("#view-products .mt-launch");
 expect(!$("mobileTools").contains($("productForm")),"read only");
 click("#mobileTools header button");
 expect(document.querySelectorAll("[data-report-archive]").length===4&&!$("compactFilters").open,"archives");
 console.error("PASS",plan,innerWidth,innerHeight);document.title="PASS";
 db.close();indexedDB.deleteDatabase(DB_NAME);
})().catch(e=>{console.error("FAIL",innerWidth,innerHeight,e.message,e.stack);document.title="FAIL"});
</script>`;
if(require.main!==module)module.exports={fixture,sizes};
else (async()=>{
 const browser=await require('playwright').chromium.launch();
 try{
 for(const [width,height,plan] of sizes){
 const page=await browser.newPage({viewport:{width,height}});
 await page.route('**/*',r=>r.fulfill({contentType:"text/html",body:fixture}));
 page.on("console",m=>console.log(m.text()));
 await page.goto("https://test.invalid/#"+plan);
 await page.waitForFunction(()=>document.title==="PASS"||document.title==="FAIL");
 if(await page.title()!=="PASS")throw Error(plan);
 await page.close();
 }
 }finally{await browser.close()}
})();
