// V97 · Performances de la boutique active
(()=>{
 const get=id=>document.getElementById("k"+id), panel=document.getElementById("performance97");
 if(!panel)return;
// Régression par voisins proches sur dates et jours de semaine.
function predictWeek(reports,shop,today){
 const day=86400000, end=Date.parse(today);
 const rows=new Map();
 for(const r of reports){
   if(r.business_id!==shop)continue;
   const t=Date.parse(r.business_date);
   if(!Number.isFinite(t)||t>=end||t<end-84*day)continue;
   const net=r.net_sales_total??(r.returns_total!=null&&r.sales_total!=null?Number(r.sales_total)-Number(r.returns_total):null);
   if(rows.has(t)||net==null||!Number.isFinite(Number(net)))return {error:"Rapports incomplets ou en double. Vérifiez les clôtures."};
   rows.set(t,Number(net));
 }
 const history=[...rows].sort((a,b)=>a[0]-b[0]);
 if(history.length<28||history.at(-1)[0]<end-3*day)
   return {error:"Prévision disponible avec 28 clôtures sur 84 jours, dont une dans les 3 derniers jours. Actuellement "+history.length+"."};
 function estimate(data,t){
   const near=data.filter(([x])=>(t-x)%(7*day)===0).slice(-5);
   if(near.length<3)return null;
   const weights=near.map(([x])=>day/(t-x));
   return near.reduce((sum,[,v],i)=>sum+v*weights[i],0)/weights.reduce((a,b)=>a+b);
 }
 let count=0,loss=0,scale=0;
 for(let i=history.length-7;i<history.length;i++){
   const [t,y]=history[i],v=estimate(history.slice(0,i),t);
   if(v==null)continue;
   count++;loss+=Math.abs(y-v);scale+=Math.abs(y);
 }
 if(count<5||!scale||loss/scale>0.4)return {error:"Historique trop irrégulier pour une estimation fiable cette semaine."};
 const days=[];
 for(let i=0;i<7;i++){
   const t=end+i*day,v=estimate(history,t);
   if(v!=null)days.push({date:new Date(t).toISOString().slice(0,10),value:Math.round(v)});
 }
 return {days,errorRate:loss/scale,count};
}
 const owner=()=>window.SamaStaffSession?.getActiveProfile?.();
 const allowed=()=>owner()?.role==="owner" && currentBusinessId && getEffectiveSubscriptionPlan()==="premium" && canViewBusinessAnalytics();
 let period="month",request=0,last=0,model=null,saving=false;
 const fmt=(n,d=0)=>Number(n).toLocaleString("fr-FR",{maximumFractionDigits:d});
 const cash=n=>fmt(n)+" "+(model.currency==="XOF"?"FCFA":model.currency||"");
 const date=s=>s.split("-").reverse().join("/");
 const node=(parent,tag,value="",cls="")=>{const e=document.createElement(tag);e.className=cls;e.textContent=value;parent.append(e);return e};
 const controls=()=>panel.querySelectorAll("button,input");
 function clear(){
   get("Insights").replaceChildren();request++;last=0;model=null;saving=false;panel.hidden=true;
   get("Body").hidden=true;get("Edit").open=false;get("Amount").value="";
   get("Rankings").replaceChildren();get("Graph").replaceChildren();
   for(const id of ["Status","Shop","Revenue","Basket","Margin","Markup","Rate","Month","GoalText","Gap","Growth"])get(id).textContent="";
   controls().forEach(b=>b.disabled=false);
 }
 function chart(c,p){
   const box=get("Graph");box.replaceChildren();
   const max=Math.max(1,Math.abs(c),Math.abs(p));
   for(const [label,value] of [["Période choisie",c],["Période précédente",p]]){
     const row=node(box,"div","","kCompare");
     node(row,"span",label);node(row,"b",cash(value));
     const track=node(box,"div","","kTrack");
     node(track,"i").style.width=(100*Math.abs(value)/max)+"%";
     if(value<0)track.classList.add("kLoss");
   }
 }
 function ranking(title,items,render,expanded=false){
   const box=node(get("Rankings"),"details","","kFold");box.open=expanded;
   node(box,"summary",title);
   if(!items.length){node(box,"p","Aucune donnée sur la période.");return}
   let offset=0;
   function more(){
     for(const item of items.slice(offset,offset+5)){
       const row=node(box,"div","","kRow");
       render(row,item,++offset);
     }
     if(offset<items.length){
       const next=node(box,"button","Voir la suite ("+(items.length-offset)+")");
       next.type="button";next.onclick=()=>{next.remove();more()};
     }
   }
   more();
 }
 function rankings(){
   const box=get("Rankings");box.replaceChildren();
   ranking("Rentabilité et rotation",model.products,(row,x,i)=>{
     node(row,"b",i+". "+x.name);
     node(row,"strong",cash(x.margin)+" de marge",x.margin<0?"kNegative":"");
     node(row,"small","CA net "+cash(x.net)+" · "+fmt(x.qty,2)+" unités nettes");
     node(row,"small","Rotation estimée · "+(x.turns==null?"—":fmt(x.turns,3)+" ×"));
   });
   const named=model.sellers.filter(s=>s.assigned);
   ranking("Vendeurs · CA net",named,(row,x,i)=>{
     node(row,"b",i+". "+x.name);node(row,"strong",cash(x.net));node(row,"small",fmt(x.sales)+" ventes");
   });
   const other=model.sellers.find(s=>!s.assigned);
   if(other)node(box.lastElementChild,"p","Hors classement · "+other.name+" · "+cash(other.net));
   if(model.ranking){
     ranking("Boutiques · CA net",model.ranking,(row,x,i)=>{
       node(row,"b",(x.excluded?"":i+". ")+x.name);
       node(row,"strong",x.excluded||cash(x.net));
     });
   }
 }
 async function insights(valid,shop){
   const box=get("Insights");box.replaceChildren();
   const row=(title,value,note,warn=false)=>{
     const el=node(box,"div","","kRow");
     node(el,"b",title);node(el,"strong",value,warn?"kNegative":"");node(el,"small",note);
   };
   const c=model.metrics.current,p=model.metrics.previous;
   node(box,"h3","Analyse Premium · période choisie");
   if(c.sales_count&&p.sales_count){
     const volume=(c.sales_count-p.sales_count)*p.net/p.sales_count;
     const basket=c.net-p.net-volume;
     row("Variation du CA net",cash(c.net-p.net),"Effet du nombre de ventes "+cash(volume)+" · Effet du panier moyen "+cash(basket)+". Retours inclus.");
   }
   if(c.net>0&&p.net>0){
     const points=100*(p.cost/p.net-c.cost/c.net);
     row("Évolution du taux de marge",fmt(points,1)+" points",points<=-5?"Baisse de 5 points ou plus. Vérifiez les coûts d’achat et les remises.":"Comparaison avec la période précédente.",points<=-5);
   }
   const losses=model.products.filter(x=>x.margin<0).sort((a,b)=>a.margin-b.margin);
   if(losses.length)row("Marge négative · "+losses.length+" produit(s)",losses[0].name+" · "+cash(losses[0].margin),"Contrôlez d’abord les retours, le prix et le coût de cet article.",true);
   node(box,"h3","Prévisions IA · dès aujourd’hui");
   const hint=node(box,"p","Lecture des clôtures synchronisées…");
   try{
     const reports=await window.SamaGateway.getDailyReports();
     if(!valid())return;
     const result=predictWeek(reports,shop,getDakarDateKey());
     if(result.error){hint.textContent=result.error;return}
     const {days,errorRate,count}=result;
     hint.textContent="CA net estimé sur "+days.length+"/7 jours. Jours sans historique suffisant exclus. Erreur absolue cumulée rapportée au CA absolu sur "+count+" clôtures récentes : "+fmt(errorRate*100,1)+" %.";
     const peak=days.reduce((a,b)=>a.value>=b.value?a:b);
     const total=days.reduce((s,x)=>s+x.value,0);
     row("Total des jours estimés",cash(total),"Modèle local · 3 à 5 clôtures du même jour de semaine, pondérées par récence. Estimations indicatives.");
     if(peak.value>0&&peak.value>1.2*total/days.length)
       row("Pic prévu le "+date(peak.date),cash(peak.value),"Plus de 20 % au-dessus de la moyenne prévue. Vérifiez les stocks des meilleures ventes et les effectifs avant cette date.",true);
     else row("Conseil","Pas de pic positif marqué","Gardez le rythme habituel et vérifiez les clôtures manquantes.");
     const detail=node(box,"details","","kFold");node(detail,"summary","Détail par jour");
     for(const d of days)node(detail,"p",date(d.date)+" · "+cash(d.value));
   }catch{if(valid())hint.textContent="Prévisions indisponibles. Actualisez les rapports."}
 }
 function draw(){
   const c=model.metrics.current,p=model.metrics.previous;
   get("Body").hidden=false;
   get("Revenue").textContent=cash(c.net);
   const change=p.net>0?(c.net-p.net)/p.net*100:null;
   get("Growth").textContent=change===null?"Pas de base de comparaison positive":(change>0?"+":"")+fmt(change,1)+" % sur la période précédente";
   chart(c.net,p.net);
   get("Basket").textContent=c.sales_count?cash(c.net/c.sales_count):"—";
   get("Margin").textContent=cash(c.net-c.cost);
   get("Markup").textContent=c.cost>0?fmt((c.net-c.cost)*100/c.cost,1)+" %":"—";
   get("Rate").textContent=c.net>0?fmt((c.net-c.cost)*100/c.net,1)+" %":"—";
   get("Month").textContent="Objectif · "+new Date(model.month+"T12:00:00Z").toLocaleDateString("fr-FR",{month:"long",year:"numeric",timeZone:"Africa/Dakar"});
   const target=model.target,sales=model.monthNet,progress=target?100*sales/target:0;
   get("GoalText").textContent=cash(sales)+(target?" sur "+cash(target):" de CA net ce mois-ci");
   get("Bar").hidden=!target;get("Bar").value=Math.min(100,Math.max(0,progress));
   get("Gap").textContent=target?fmt(progress,1)+" % · "+(sales<target?"Reste "+cash(target-sales):"Objectif atteint"):"";
   get("EditLabel").textContent=target?"Modifier l’objectif":"Fixer un objectif";
   get("Label").textContent="Objectif mensuel en "+(model.currency==="XOF"?"FCFA":model.currency);
   get("Amount").value=target||"";get("Edit").open=false;
   rankings();
 }
 async function refresh(force=false,target=null){
   if(!allowed()){clear();return}
   if(saving||(!force&&(Date.now()-last<60000||get("Edit").open)))return;
   if(!navigator.onLine){clear();panel.hidden=false;get("Status").textContent="Connexion requise pour consulter les chiffres synchronisés.";return}
   const id=++request,profile=owner(),shop=currentBusinessId;
   const valid=()=>id===request&&shop===currentBusinessId&&profile===owner()&&allowed();
   last=Date.now();saving=target!==null;
   panel.hidden=false;get("Shop").textContent=currentBusinessName;
   get("Status").textContent=saving?"Enregistrement…":"Calcul en cours…";
   if(!saving)get("Body").hidden=true;
   if(saving)controls().forEach(b=>b.disabled=true);
   try{
     const args={p_business:shop,p_token:checkoutOwnerSession(),p_period:period};
     if(saving){args.p_month=model.month;args.p_target=target}
     const {data,error}=await supabaseClient.rpc("sama_performance_v97",args);
     if(!valid())return;
     if(error)throw error;
     model=data;draw();void insights(valid,shop);
     get("Status").textContent=(saving?"Objectif enregistré · ":"")+date(data.start)+" – "+date(data.end);
   }catch(e){
     if(id!==request)return;
     get("Status").textContent=e.code==="P0001"?e.message:"Données indisponibles. Actualisez pour vérifier.";
     if(saving)get("Status").scrollIntoView({block:"nearest"});
   }finally{
     if(id===request){saving=false;controls().forEach(b=>b.disabled=false)}
   }
 }
 panel.querySelectorAll("[data-window]").forEach(b=>b.onclick=()=>{
   if(saving)return;
   period=b.dataset.window;
   panel.querySelectorAll("[data-window]").forEach(n=>n.setAttribute("aria-pressed",String(n===b)));
   refresh(true);
 });
 get("Form").onsubmit=e=>{
   e.preventDefault();if(!model||saving)return;
   const input=get("Amount"),raw=input.value.replace(/\s/g,"");
   if(!/^\d{1,12}$/.test(raw)||Number(raw)<1){input.setCustomValidity("Entrez un montant entier positif de 12 chiffres au maximum.");input.reportValidity();return}
   refresh(true,Number(raw));
 };
 get("Amount").oninput=e=>e.target.setCustomValidity("");
 get("Refresh").onclick=()=>refresh(true);
 window.addEventListener("sama:profile-changed",clear);
 window.addEventListener("offline",()=>{clear();refresh(true)});
 window.addEventListener("online",()=>refresh(true));
 window.addEventListener("sama:performance",()=>refresh());
})();