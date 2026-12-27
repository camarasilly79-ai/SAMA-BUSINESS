// Only fixed checkpoint codes. No values, amounts, free text or session tokens in storage.
(()=>{
 "use strict";
 const allowed=new Set(["check","check_error","sector","sector_error","loading","timeout","confirm","confirm_error","d0","d0_add","d0_productName","d0_productPrice","d0_productCost","d0_productStock","d0_save","d0_back","d1","d1_openingAmount","d1_save","d1_back","d2","d2_saleProductSearch","d2_pick","d2_save","d3","d3_profit","d3_expenseName","d3_expenseAmount","d3_save","d3_back","d4","d4_countedAmount","d4_save","d4_back","d5","d5_save","products","catalog","product_form","product_submit","cash","cash_submit","sales","sale_submit","sale_local"]),prefix="sama.path1250.";
 const memory=new Map(),ttl=7*86400000;
 let busy=false,timer,previous="",last=0,completed="";
 function context(){
  const staff=window.SamaStaffSession;
  if(!currentUser?.id||!currentBusinessId||staff?.getActiveProfile?.()?.role!=="owner"||
    !(Date.parse(currentUser.created_at)>=Date.parse("2026-12-27T00:00:00Z")))return;
  return {key:prefix+currentUser.id+"."+currentBusinessId,shop:currentBusinessId,token:staff.getSessionToken?.()};
 }
 function read(key){
  let list=memory.get(key)||[];
  try{const raw=localStorage.getItem(key);if(raw)list=JSON.parse(raw)}catch{}
  return Array.isArray(list)?list.filter(x=>x&&allowed.has(x.k)&&Number.isSafeInteger(x.ms)&&x.ms>Date.now()-ttl).slice(-50):[];
 }
 function write(key,list){
  memory.set(key,list);
  try{if(list.length)localStorage.setItem(key,JSON.stringify(list));else localStorage.removeItem(key)}catch{}
 }
 function schedule(ms=850){clearTimeout(timer);timer=setTimeout(flush,ms)}
 async function flush(){
  if(busy||!navigator.onLine)return;
  try{
   const c=context();if(!c?.token||!supabaseClient)return;
   const packets=read(c.key);if(!packets.length)return;
   busy=true;
   const {data,error}=await supabaseClient.rpc("sama_journey_1250",{shop_id:c.shop,p_session:c.token,packets});
   if(error||data!==true){schedule(60000);return}
   const rest=read(c.key).filter(x=>!packets.some(y=>y.k===x.k&&y.ms===x.ms));
   write(c.key,rest);if(rest.length)schedule();
  }catch{schedule(60000)}finally{busy=false}
 }
 function mark(k){
  try{
   const c=context(),now=Date.now();if(!c||!allowed.has(k)||completed===c.key)return;
   if(previous===c.key+k&&now-last<30000)return;
   previous=c.key+k;last=now;
   write(c.key,[...read(c.key),{k,ms:now}].slice(-50));schedule();
   if(k==="sale_local")completed=c.key;
  }catch{}
 }
 window.SamaJourney1250={mark,flush,stop(){try{const c=context();if(c)completed=c.key}catch{}}};
 document.addEventListener("click",e=>{
  const n=e.target.closest?.("button");if(!n)return;
  if(n.id==="catOpen")mark("catalog");
  else if(n.id==="qsPay")mark("sale_submit");
  else if(["products","cash","sales"].includes(n.dataset.view))mark(n.dataset.view);
 },true);
 document.addEventListener("focusin",e=>{if(e.target.id==="productName")mark("product_form")});
 document.addEventListener("submit",e=>mark(({productForm:"product_submit",openCashForm:"cash_submit",saleForm:"sale_submit",posForm:"sale_submit"})[e.target.id]),true);
 window.addEventListener("sama:sale-recorded",e=>{if(e.detail?.profile===window.SamaStaffSession?.getActiveProfile?.())mark("sale_local")});
 for(const ev of ["online","pageshow","sama:profile-changed"])window.addEventListener(ev,()=>schedule());
 window.addEventListener("pagehide",flush);
 document.addEventListener("visibilitychange",()=>{if(document.hidden)void flush();else schedule()});
 try{for(const k of Object.keys(localStorage))if(k.startsWith(prefix)&&!read(k).length)localStorage.removeItem(k)}catch{}
 schedule();
})();