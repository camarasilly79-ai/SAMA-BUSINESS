(()=>{
"use strict";
const el=id=>document.getElementById(id),home=el("return1248"),settings=el("rating1248"),shell=el("appShell"),nudge=el("nudge1244");
if(!home||!settings||!shell)return;
let seq=0,cache=null,timer,saving=false;
const t=(fr,en,wo)=>({en,wo}[el("language")?.value]||fr);
function context(){
 const staff=window.SamaStaffSession;
 if(!navigator.onLine||shell.hidden||shell.classList.contains("hidden")||staff?.getActiveProfile?.()?.role!=="owner")return;
 const token=staff.getSessionToken?.();
 if(token&&currentBusinessId&&supabaseClient)return {token,shop:currentBusinessId};
}
function same(a,b){return a&&b&&a.shop===b.shop&&a.token===b.token}
function hide(){for(const box of [home,settings]){box.hidden=true;box.replaceChildren()}}
function reset(){seq++;saving=false;cache=null;hide();schedule()}
function add(box,tag,title,fn){
 const n=document.createElement(tag);n.textContent=title;
 if(fn){n.type="button";n.onclick=fn}
 box.append(n);return n;
}
function draw(){
 hide();
 if(!cache||!same(cache,context()))return;
 const {data:r}=cache;
 for(const box of [home,settings]){
 const dashboard=box===home;
 if(dashboard&&(!nudge.hidden||(!r.ask&&!cache.thanks)))continue;
 box.hidden=false;
 const help=()=>{if(same(cache,context()))el("samaSupportOpen")?.click()};
 if(r.back||r.score&&r.score<=2){
 add(box,"strong",t("Besoin d’aide pour continuer ?","Need help getting started again?","Soxla nga ndimbal ngir kontine ?"));
 add(box,"button",t("Ouvrir l’assistance","Open support","Ubbi ndimbal"),help);
 add(box,"p","");
 }
 if(dashboard&&cache.thanks){
 add(box,"p",t("Merci pour ta note !","Thanks for your rating!","Jërëjëf ci sa xalaat !"));
 add(box,"button",t("Fermer","Close","Tëj"),()=>{cache.thanks=false;draw()});continue;
 }
 add(box,"strong",t("Comment trouves-tu SAMA BUSINESS ce mois-ci ?","How is SAMA BUSINESS this month?","Noo gise SAMA BUSINESS ci weer wii ?"));
 add(box,"p",t("1 = très déçu · 5 = très satisfait. Le fondateur verra la note de ta boutique.","1 = very unhappy · 5 = very happy. The founder sees your shop’s rating.","1 = neexuma · 5 = neex na ma lool. Boroom SAMA dina gis sa notu bitig."));
 const group=add(box,"div","");group.className="stars1248";
 for(let i=1;i<=5;i++){
 const b=add(group,"button",i+" ★",()=>request(i,box));
 b.setAttribute("aria-pressed",String(r.score===i));if(r.score!==i)b.className="secondary-button";
 }
 if(dashboard)add(box,"button",t("Passer ce mois","Skip this month","Bàyyi weer wii"),()=>request(0,box)).className="secondary-button";
 else if(r.score)add(box,"small",t("Note enregistrée","Rating saved","Not bi dugg na")+" · "+r.score+"/5");
 }
}
async function request(choice=null,box){
 if(saving)return;
 const c=context();if(!c||choice!==null&&!same(cache,c)){hide();return}
 const id=++seq;saving=choice!==null;
 if(box)box.querySelectorAll("button").forEach(b=>b.disabled=true);
 try{
 const {data,error}=await supabaseClient.rpc("sama_feedback_1248",{shop_id:c.shop,p_session:c.token,choice});
 if(id!==seq||!same(c,context()))return;
 if(error||!data)throw Error();
 cache={...c,data,thanks:box===home&&choice>0,time:Date.now()};draw();
 }catch{
 if(id===seq&&same(c,context())&&box){draw();add(box,"p",t("Enregistrement impossible. Réessaie.","Could not save. Try again.","Jéemaatal."))}
 }finally{if(id===seq)saving=false}
}
function schedule(){
 clearTimeout(timer);
 timer=setTimeout(()=>{
 if(saving||document.hidden)return;
 const c=context();if(!c){cache=null;hide();return}
 if(same(cache,c)&&Date.now()-cache.time<300000){draw();return}
 hide();void request();
 },450);
}
for(const ev of ["sama:profile-changed","offline","pagehide"])window.addEventListener(ev,reset);
for(const ev of ["online","pageshow"])window.addEventListener(ev,schedule);
document.addEventListener("visibilitychange",schedule);el("language")?.addEventListener("change",schedule);
new MutationObserver(reset).observe(shell,{attributes:true,attributeFilter:["hidden","class"]});
new MutationObserver(()=>{if(!nudge.hidden)home.hidden=true;schedule()}).observe(nudge,{attributes:true,attributeFilter:["hidden"]});
for(const v of ["view-dashboard","view-settings"])new MutationObserver(schedule).observe(el(v),{attributes:true,attributeFilter:["class"]});
schedule();
})();