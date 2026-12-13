// V97 · Performances de la boutique active
(()=>{
 const get=id=>document.getElementById("k"+id), panel=document.getElementById("performance97");
 if(!panel)return;
 const owner=()=>window.SamaStaffSession?.getActiveProfile?.();
 const allowed=()=>owner()?.role==="owner" && currentBusinessId && getEffectiveSubscriptionPlan()==="premium" && canViewBusinessAnalytics();
 let period="month",request=0,last=0,model=null,saving=false;
 const fmt=(n,d=0)=>Number(n).toLocaleString("fr-FR",{maximumFractionDigits:d});
 const cash=n=>fmt(n)+" "+(model.currency==="XOF"?"FCFA":model.currency||"");
 const date=s=>s.split("-").reverse().join("/");
 const node=(parent,tag,value="",cls="")=>{const e=document.createElement(tag);e.className=cls;e.textContent=value;parent.append(e);return e};
 const controls=()=>panel.querySelectorAll("button,input");
 function clear(){
   request++;last=0;model=null;saving=false;panel.hidden=true;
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
     model=data;draw();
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