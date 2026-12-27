function reminderCopy(r,language){
 const t=(fr,en,wo)=>language==="wo"?wo:language==="en"?en:fr;
 const d=new Date(r.at).toLocaleString(language==="en"?"en-GB":"fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Dakar"});
 const plan=t("Voir les forfaits","View plans","Seet abonmaa yi");
 const text={
 account:[t("Termine ton inscription","Finish setting up","Mottalil sa bindu"),t("Indique le nom de ton commerce pour ouvrir ton espace.","Enter your shop name to open your workspace.","Bindal turu sa bitig ngir ubbi sa pàcc."),t("Configurer","Continue","Kontine"),"account"],
 setup:[t("Ton premier produit","Your first product","Sa njay mu jëkk"),t("Choisis un article du catalogue, puis indique ton prix et ta quantité en stock.","Choose a catalogue item and enter your price and stock.","Tànnal benn njay ci katalog bi, bind njëg bi ak lim bi nga am."),t("Ajouter un produit","Add a product","Yokk njay"),"products"],
 catalog:[t("Prêt pour ta première vente ?","Ready for your first sale?","Ndax pare nga ngir jaay ?"),t("Ton catalogue est prêt. Vérifie ta caisse avant de sélectionner le produit vendu et le paiement reçu.","Your catalogue is ready. Check the register before selecting the item sold and payment received.","Sa katalog pare na. Seetal sa kees, tànn li nga jaay ak ni ñu la feye."),t("Vérifier la caisse","Check register","Seet kees bi"),"cash"],
 idle:[t("Reprends ton activité","Welcome back","Dalal ak jàmm"),t("Dernière activité synchronisée le ","Last synced activity on ","Sa liggéey bu mujj bi yegg na ci ")+d+t(". Vérifie tes stocks avant de reprendre.",". Check your stock before resuming.",". Seetal sa stok."),t("Vérifier le stock","Review stock","Seet stok bi"),"products"],
 trial:[t("Fin de l’essai bientôt","Trial ending soon","Sa diiru seetlu jege na jeex"),t("Ton essai gratuit se termine le ","Your free trial ends on ","Sa diiru seetlu dina jeex ")+d+t(" (Dakar). Choisis ton forfait pour continuer à vendre."," (Dakar). Choose a plan to keep selling."," (Ndakaaru). Tànnal sa abonmaa."),plan,"subscription"],
 ended:[t("Essai terminé","Trial ended","Sa diiru seetlu jeex na"),t("Ton essai a pris fin le ","Your trial ended on ","Sa diiru seetlu jeex na ")+d+t(". Découvre les forfaits disponibles.",". Explore available plans.",". Seetal abonmaa yi."),plan,"subscription"],
 expired:[t("Abonnement expiré","Subscription expired","Sa abonmaa jeex na"),t("Ton abonnement a expiré le ","Your subscription expired on ","Sa abonmaa jeex na ")+d+t(". Renouvelle-le pour reprendre tes opérations.",". Renew to resume trading.",". Yeesalal ko ngir kontine."),plan,"subscription"]
 }[r.kind];
 return {title:(r.name?r.name+" · ":"")+text[0],body:text[1],cta:text[2],target:text[3],dismiss:t("Masquer","Dismiss","Nëbb")};
}
(()=>{
"use strict";
const el=id=>document.getElementById(id);
if(!el("appShell"))return;
const card=el("nudge1244"),setup=el("account1244"),prefs=el("prefs1244"),toggle=el("email1244");
const profile=()=>window.SamaStaffSession?.getActiveProfile?.(),token=()=>window.SamaStaffSession?.getSessionToken?.();
const lang=()=>el("language")?.value||"fr",t=(fr,en,wo)=>({en,wo}[lang()]||fr);
const hidden=new Set();
let seq=0,refreshTimer,identity=null,lastId="",currentToken=null,saving=false;
function clear(){
 seq++;card.hidden=setup.hidden=prefs.hidden=true;
 card.replaceChildren();setup.replaceChildren();document.body.classList.remove("nudgeTrial");
 toggle.checked=false;lastId="";
}
function context(){
 if(!currentUser?.id||!supabaseClient)return null;
 if(!currentBusinessId&&el("loginMessage")?.textContent&&el("loginSection").getClientRects().length)return {shop:null,p:null,key:null,user:currentUser.id};
 if(!currentBusinessId||profile()?.role!=="owner"||!token()||el("appShell").hidden||el("appShell").classList.contains("hidden"))return null;
 return {shop:currentBusinessId,p:profile(),key:token(),user:currentUser.id};
}
function same(c){
 const x=context();return x&&x.user===c.user&&x.shop===c.shop&&x.p===c.p&&x.key===c.key;
}
async function rpc(c,op,item=null){
 if(!same(c))return null;
 const {data,error}=await supabaseClient.rpc("sama_reminder_1244",{op,item,shop_id:c.shop,p_session:c.key,language_code:lang()});
 if(error)throw error;return data;
}
const failure=()=>t("Modification non confirmée. Vérifie ta connexion et réessaie.","Change not confirmed. Check your connection and retry.","Wóoregul. Seetal sa jokkoo te jéemaat.");
function paintPref(on){
 toggle.checked=on;prefs.hidden=false;
 el("prefText1244").textContent=t("Je souhaite recevoir par e-mail les rappels personnalisés de cette boutique sur le démarrage, l’activité et les échéances.","Email me personalised reminders about setup, activity and deadlines for this shop.","Bëgg naa jot ay bataaxal ci sama e-mail ngir tàmbali, liggéey ak jeexitalu abonmaa bi.");
 el("prefState1244").textContent=on?t("Activés. Décoche pour te désabonner.","Enabled. Uncheck to unsubscribe.","Dox na. Dindil tànn bi ngir taxawal."):t("Désactivés. Les rappels dans l’application restent disponibles.","Off. In-app reminders remain available.","Doxul. Fàttali yi ci aplikasiyoŋ bi des nañu.");
}
toggle.onchange=async()=>{
 const c=context();if(!c?.shop||saving)return;
 const want=toggle.checked;toggle.disabled=saving=true;seq++;
 try{
  const data=await rpc(c,want?"enable":"disable");
  if(same(c)){if(data?.enabled!==want)throw Error();paintPref(data.enabled)}
 }catch{if(same(c)){toggle.checked=!want;el("prefState1244").textContent=failure()}}
 finally{toggle.disabled=saving=false}
};
async function localMatch(r,c){
 if(!c.shop)return r.kind==="account";
 if(["setup","catalog","idle"].includes(r.kind)){
  const [products,sales,pending]=await Promise.all([all("products"),all("sales"),all("sync_queue")]);
  if(!same(c)||pending.some(o=>o.business_id===c.shop&&o.status==="pending"))return false;
  if(r.kind==="idle")return true;
  if(sales.some(s=>s.sync_status!=="rejected"))return false;
  return products.some(p=>p.is_active!==false&&p.sync_status!=="rejected")===(r.kind==="catalog");
 }
 return true;
}
function mount(r,c){
 const root=c.shop?card:setup;
 const copy=reminderCopy({...r,name:c.shop?currentBusinessName:""},lang());
 const h=document.createElement("strong"),p=document.createElement("p"),go=document.createElement("button"),dismiss=document.createElement("button");
 h.textContent=copy.title;p.textContent=copy.body;go.textContent=copy.cta;dismiss.textContent=copy.dismiss;
 go.type=dismiss.type="button";dismiss.className="secondary-button";
 const act=op=>{
  if(!same(c))return;
  hidden.add(r.id);root.hidden=true;document.body.classList.remove("nudgeTrial");
  void rpc(c,op,r.id).catch(()=>{});
 };
 go.onclick=()=>{
  if(!same(c))return;
  act("opened");
  if(copy.target==="account"){void loadUserBusiness().catch(()=>{});return}
  document.querySelector('[data-view="'+copy.target+'"]')?.click();
 };
 dismiss.onclick=()=>act("dismissed");
 root.replaceChildren(h,p,go,dismiss);root.hidden=false;
 document.body.classList.toggle("nudgeTrial",["trial","ended","expired"].includes(r.kind));
 lastId=r.id;
}
function schedule(){clearTimeout(refreshTimer);refreshTimer=setTimeout(check,350)}
async function check(){
 const c=context();
 if(!c){clear();return}
 if(identity!==c.p||currentToken!==c.key){clear();identity=c.p;currentToken=c.key}
 if(document.hidden||saving||!navigator.onLine){card.hidden=setup.hidden=true;document.body.classList.remove("nudgeTrial");return}
 const id=++seq,ok=()=>id===seq&&same(c);
 try{
  if(c.shop&&(prefs.hidden||el("view-settings")?.classList.contains("active"))){
   const pref=await rpc(c,"prefs");if(!ok())return;if(pref)paintPref(pref.enabled);
  }
  if(c.shop&&(!el("view-dashboard").classList.contains("active")||document.querySelector("dialog[open]")))return;
  const r=await rpc(c,"read");
  if(!ok())return;
  if(!r||hidden.has(r.id)||!(await localMatch(r,c))){
   if(ok()){card.hidden=setup.hidden=true;document.body.classList.remove("nudgeTrial");lastId=""}
   return;
  }
  if(!ok()||document.hidden||document.querySelector("dialog[open]"))return;
  if(lastId!==r.id){
   const confirmed=await rpc(c,"shown",r.id);
   if(!ok()||!confirmed||document.hidden||document.querySelector("dialog[open]"))return;
  }
  mount(r,c);
 }catch{if(ok()){card.hidden=setup.hidden=true;document.body.classList.remove("nudgeTrial")}}
}
window.addEventListener("sama:profile-changed",()=>{clear();schedule()});
window.addEventListener("sama:sale-recorded",()=>{clear();schedule()});
for(const ev of ["online","offline","pageshow"])window.addEventListener(ev,schedule);
document.addEventListener("visibilitychange",schedule);document.addEventListener("close",schedule,true);
el("language")?.addEventListener("change",()=>{clear();schedule()});
for(const n of ["appShell","view-dashboard","view-settings"])new MutationObserver(schedule).observe(el(n),{attributes:true,attributeFilter:["class","hidden"]});
new MutationObserver(schedule).observe(el("loginMessage"),{childList:true,characterData:true,subtree:true});
setInterval(schedule,300000);schedule();
})();