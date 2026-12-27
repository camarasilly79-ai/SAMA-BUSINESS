// V124.5 — attribution indicative, jamais utilisée pour les droits ou la facturation.
(()=>{
 const key="sb_origin_1245", ttl=86400000;
 const sources={tiktok:"tiktok",tt:"tiktok",facebook:"facebook",fb:"facebook",instagram:"instagram",ig:"instagram",whatsapp:"whatsapp",wa:"whatsapp"};
 const hosts={"facebook.com":"facebook","fb.com":"facebook","instagram.com":"instagram","tiktok.com":"tiktok","wa.me":"whatsapp","whatsapp.com":"whatsapp"};
 let origin;
 function clear(){origin=null;try{sessionStorage.removeItem(key)}catch{}}
 function current(){return origin && origin.at<=Date.now() && Date.now()-origin.at<ttl ? origin.data : null}
 window.SamaAcquisition1245={clear,metadata(){const data=current();return data?{[key]:data}:{}}};
 try{
 const u=new URL(location.href),get=k=>(u.searchParams.get(k)||"").trim().toLowerCase();
 const raw=get("utm_source"),source=Object.hasOwn(sources,raw)?sources[raw]:null;
 const campaign=get("utm_campaign"),medium=get("utm_medium");
 let host="";
 try{host=new URL(document.referrer).hostname}catch{}
 const ref=Object.keys(hosts).find(d=>host===d||host.endsWith("."+d));
 try{origin=JSON.parse(sessionStorage.getItem(key))}catch{}
 if(raw||ref){
 clear();
 if(source)origin={at:Date.now(),data:{source,method:"utm",
 campaign:/^[a-z][a-z0-9_-]{0,39}$/.test(campaign)&&!/[0-9]{6}/.test(campaign)?campaign:"",
 medium:["social","paid_social","cpc","message","organic","paid","referral","broadcast"].includes(medium)?medium:""}};
 else if(!raw&&ref)origin={at:Date.now(),data:{source:hosts[ref],method:"referrer"}};
 if(origin)try{sessionStorage.setItem(key,JSON.stringify(origin))}catch{}
 }
 const data=current();
 if(u.pathname.endsWith("/vitrine.html")){
 if(data?.method==="utm")for(const a of document.querySelectorAll('a[href^="index.html"]')){
 const dest=new URL(a.href);
 if(dest.origin!==u.origin||dest.searchParams.has("utm_source"))continue;
 for(const k of ["source","campaign","medium"])if(data[k])dest.searchParams.set("utm_"+k,data[k]);
 a.href=dest.href;
 }
 }else if(raw){
 for(const k of ["utm_source","utm_medium","utm_campaign"])u.searchParams.delete(k);
 history.replaceState(history.state,"",u.href);
 }
 }catch{}
})();