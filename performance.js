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
function analyseOperations(shop,today,reports,products,sales,expenses){
 const end=Date.parse(today),start=end-28*86400000;
 const own=x=>x.business_id===shop;
 const closed=new Set(reports.filter(own).map(x=>x.business_date)
   .filter(d=>Date.parse(d)>=start&&Date.parse(d)<end));
 const sold=new Map(),groups=new Map(),alerts=[],stock=[];
 for(const s of sales.filter(own)){
   if(s.status!=="completed"||!closed.has(getDakarDateKey(new Date(s.occurred_at))))continue;
   if(!Array.isArray(s.sale_items))throw Error("Lignes manquantes");
   const restored=new Map();
   for(const r of s.sale_returns||[])if(r.restock)
     restored.set(r.sale_item_id,(restored.get(r.sale_item_id)||0)+Number(r.quantity));
   for(const item of s.sale_items){
     const units=Number(item.quantity)-(restored.get(item.id)||0);
     if(!Number.isFinite(units)||units<0)throw Error("Quantité incohérente");
     sold.set(item.product_id,(sold.get(item.product_id)||0)+units);
   }
 }
 for(const p of products.filter(own)){
   if(p.is_active===false||p.stock_quantity==null)continue;
   const left=Number(p.stock_quantity),minimum=Number(p.low_stock_threshold||0);
   if(!Number.isFinite(left)||!Number.isFinite(minimum))continue;
   const units=sold.get(p.id)||0;
   const rate=closed.size>=7&&Date.parse(p.created_at)<=start?units/closed.size:0;
   const days=rate?Math.max(0,left)/rate:null;
   if(left<=Math.max(0,minimum)||(days!==null&&days<=7))
     stock.push({name:p.name,left,days,order:rate?Math.max(0,Math.ceil(Math.max(7*rate,minimum)-left)):null});
 }
 stock.sort((a,b)=>(a.left<=0?0:a.days??Infinity)-(b.left<=0?0:b.days??Infinity));
 for(const x of expenses.filter(own)){
   const t=Date.parse(x.occurred_at),value=Number(x.amount);
   if(!(t>=start&&t<end+86400000&&value>0&&Number.isFinite(value)))continue;
   const name=String(x.category||"Sans catégorie").trim().toLowerCase();
   if(!groups.has(name))groups.set(name,{past:[],recent:[]});
   groups.get(name)[t<end?"past":"recent"].push({value,label:x.name});
 }
 const median=a=>{a.sort((x,y)=>x-y);return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2};
 let skipped=0;
 for(const [category,{past,recent}] of groups){
   if(!recent.length)continue;
   if(past.length<5){skipped++;continue}
   const typical=median(past.map(x=>x.value));
   const mad=median(past.map(x=>Math.abs(x.value-typical)));
   for(const x of recent)if(x.value>=Math.max(2*typical,typical+3*mad))
     alerts.push({...x,category,typical});
 }
 return {stock,alerts:alerts.sort((a,b)=>b.value-a.value),skipped,days:closed.size};
}
 function operationsPanel(box,valid,shop,reports){
   const section=node(box,"div","","kFold");
   node(section,"h3","Stocks et dépenses · 28 derniers jours");
   node(section,"p","Boutique active · données synchronisées uniquement, indépendantes de la période choisie.");
   const button=node(section,"button","Vérifier les alertes");
   button.type="button";
   const output=node(section,"div");output.setAttribute("role","status");
   button.onclick=async()=>{
     if(!valid()||button.disabled)return;
     button.disabled=true;output.textContent="Analyse en cours…";
     try{
       const today=getDakarDateKey(),end=Date.parse(today);
       const from=new Date(end-28*86400000).toISOString();
       const gateway=window.SamaGateway;
       const [products,sales,expenses]=await Promise.all([
         gateway.getProducts(),gateway.getSales({from,to:new Date(end).toISOString()}),
         gateway.getExpenses({from,to:new Date(end+86400000).toISOString()})
       ]);
       if(!valid())return;
       if(today!==getDakarDateKey())throw Error("Jour modifié");
       const data=analyseOperations(shop,today,reports,products,sales,expenses);
       output.replaceChildren();
       node(output,"p",data.days+" jours clôturés sur 28. "+(data.days<7?"Seuils de stock uniquement avant 7 clôtures.":"Couverture en jours d’activité selon les ventes moyennes, hors retours remis en stock. Articles de moins de 28 jours exclus des prévisions."));
       if(products.length>=500)node(output,"p","Catalogue potentiellement incomplet · limite de 500 produits.","kNegative");
       const list=(title,items,render)=>{
         const fold=node(output,"details","","kFold");fold.open=items.length>0;
         node(fold,"summary",title+" ("+items.length+")");
         if(!items.length)node(fold,"p","Aucun signal sur les données analysées.");
         let offset=0;
         function page(){
           for(const item of items.slice(offset,offset+5)){render(node(fold,"div","","kRow"),item);offset++}
           if(offset<items.length){
             const more=node(fold,"button","Voir la suite");more.type="button";
             more.onclick=()=>{more.remove();page()};
           }
         }
         page();
       };
       list("Stock à surveiller",data.stock,(el,x)=>{
         node(el,"b",x.name+" · "+fmt(x.left,2)+" en stock");
         node(el,"strong",x.left<=0?"Rupture":x.days===null?"Seuil atteint":"Couverture estimée à "+fmt(x.days,1)+" j","kNegative");
         node(el,"small",x.order===null?"Vérifiez le stock et les achats en cours.":"Suggestion pour couvrir 7 jours ou atteindre le seuil si supérieur · "+fmt(x.order)+" unité(s), avant déduction des commandes en cours.");
       });
       list("Dépenses atypiques du jour",data.alerts,(el,x)=>{
         node(el,"b",x.label+" · "+x.category);
         node(el,"strong",cash(x.value),"kNegative");
         node(el,"small","Médiane habituelle "+cash(x.typical)+". Vérifiez le justificatif et un éventuel doublon.");
       });
       node(output,"small","Signal à partir du double de la médiane et de 3 écarts absolus médians au-dessus de celle-ci. Catégories du jour sans 5 dépenses antérieures exclues · "+data.skipped+".");
       button.textContent="Actualiser les alertes";
     }catch{if(valid())output.textContent="Analyse indisponible. Actualisez les performances puis réessayez."}
     finally{if(valid())button.disabled=false}
   };
 }
 function normalizeQuery(s){
   return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9ŋ]+/g," ").trim();
 }
 function questionType(raw,last=""){
   const q=normalizeQuery(raw);
   if(/\b(delete|remove|erase|record|register|cancel|refund|transfer|update|change|create|pay|buy|purchase|place|submit|send|month|year|yesterday|last week|next week|quarter)\b/.test(q))return "";
   if(/^(and )?(why|more details|details|explain)$/.test(q))return last;
   if(/^(and )?tomorrow$/.test(q))return ["forecast","tomorrow","sales"].includes(last)?"tomorrow":"";
   if(/\b(priorities|priority|advice|recommendations|what should i do)\b/.test(q)&&!/stock|order|restock/.test(q))return "advice";
   if(/\b(profit|earnings|net income)\b/.test(q))return /tomorrow|forecast|predict/.test(q)?"":"profit";
   if(/\b(stock|restock|inventory|reorder|order)\b/.test(q))return "stock";
   if(/\b(expenses?|spending|costs)\b/.test(q))return /week|tomorrow/.test(q)?"":"expense";
   if(/\b(sales?|revenue|sell|sold|forecast|forecasts|predict|prediction)\b/.test(q)){if(/tomorrow/.test(q))return "tomorrow";if(/forecast|predict|next 7 days/.test(q))return "forecast";if(/today/.test(q))return "sales";}
   if(/mois|annee|hier|dernier|semaine prochaine|trimestre|demb|weer bi|at mi|supprime|efface|enregistre|achete pour moi|passe une commande/.test(q))return "";
   if(/^(et |te )?(pourquoi|plus de details|details|lu tax|explique moi)$/.test(q))return last;
   if(/^(et |te )?(demain|suba)$/.test(q))return ["forecast","tomorrow","sales"].includes(last)?"tomorrow":"";
   if(/priorit|conseil|recommandation|que faire|quoi faire|lan laa war a def|lan moo g[eë]n|ndigal/.test(q)&&!/stock|command|jend/.test(q))return "advice";
   if(/benefice|profit|resultat net|gagne|njarin|yokkute|profii|yool|njeggu ndam/.test(q))return /demain|previ|suba/.test(q)?"":"profit";
   if(/command|reappro|stock|rupture|jend|jeex|manque|ravitail/.test(q))return "stock";
   if(/depens|frais|sorties d argent|fey|fay|genne|gennal|depans|depaas/.test(q))return /semaine|demain|suba/.test(q)?"":"expense";
   if(/previ|prevoir|estimation|vendre|vendu|ventes?|chiffre d affaires|\bca\b|jaay|njaay/.test(q)){
     if(/demain|suba/.test(q))return "tomorrow";
     if(/previ|prevoir|estimation|7 jours|semaine a venir|fan yi/.test(q))return "forecast";
     if(/aujourd hui|du jour|auj|tey/.test(q))return "sales";
   }
   return "";
 }
 async function localAdvice(type,shop,today,gateway,money,wo){
   const en=wo==="en";wo=wo===true||wo==="wo";
   const end=Date.parse(today),to=new Date(end+86400000).toISOString();
   if(type==="sales"){
     const sales=await gateway.getSales({from:new Date(end).toISOString(),to});
     const rows=sales.filter(s=>s.business_id===shop&&s.status==="completed"&&Date.parse(s.occurred_at)>=end&&Date.parse(s.occurred_at)<end+86400000);
     if(rows.some(s=>s.total_amount==null||!Number.isFinite(Number(s.total_amount))))throw Error("Montant absent");
     return (en?"Gross sales synced today, before returns":wo?"Njaay yi tey, bala ñuy wàññi li ñu delloo":"Ventes brutes synchronisées aujourd’hui, avant retours")+" · "+rows.length+" · "+money(rows.reduce((a,s)=>a+Number(s.total_amount),0));
   }
   const from=new Date(end-28*86400000).toISOString();
   const [reports,products,sales,expenses]=await Promise.all([gateway.getDailyReports(),gateway.getProducts(),gateway.getSales({from,to:new Date(end).toISOString()}),gateway.getExpenses({from,to})]);
   const {stock,alerts,skipped,days}=analyseOperations(shop,today,reports,products,sales,expenses);
   if(en){const lines=["Cash closings over 28 days · "+days];for(const x of stock.slice(0,3))lines.push(x.name+" · Stock "+x.left+" · "+(x.order==null?"Check quantity in store":"Suggested purchase for 7 days · "+x.order));if(stock.length)lines.push("Deduct orders already placed before buying.");for(const x of alerts.slice(0,2))lines.push("Check receipt · "+x.label+" · "+money(x.value)+" (median "+money(x.typical)+")");if(!alerts.length&&!stock.length)lines.push("No alerts in the available data.");if(skipped)lines.push("Categories without sufficient history · "+skipped);if(products.length>=500)lines.push("Catalog limited to 500 products.");return lines.join("\n");}
   const lines=[(wo?"Fan yi ñu tëj kès bi":"Clôtures sur 28 jours")+" · "+days];
   for(const x of stock.slice(0,3))lines.push(x.name+" · "+(wo?"Li des ":"Stock ")+x.left+" · "+(x.order==null?(wo?"Seetal li des":"Vérifiez la quantité sur place"):(wo?"Lu ñu la digal nga jënd ":"Achat suggéré pour 7 jours d’activité · ")+x.order));
   if(stock.length)lines.push(wo?"Wàññil li nga komande ba noppi.":"Déduisez les commandes en cours avant tout achat.");
   for(const x of alerts.slice(0,2))lines.push((wo?"Seetal li nga fay":"Vérifiez le justificatif")+" · "+x.label+" · "+money(x.value)+" ("+(wo?"digg bi ":"médiane ")+money(x.typical)+")");
   if(!alerts.length&&!stock.length)lines.push(wo?"Amul lu nu gis ci lim yii.":"Aucune alerte détectée dans les données analysables.");
   if(skipped)lines.push((wo?"Xeet yi amul lim yu doy":"Catégories sans historique suffisant")+" · "+skipped);
   if(products.length>=500)lines.push(wo?"500 rekk lañu seet.":"Catalogue limité à 500 produits.");
   return lines.join("\n");
 }
 let stopVoice=()=>{};
 function voiceControl(area,input,valid,isBusy){
   const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!Engine){node(area,"small","Dictée indisponible ici. Utilisez le clavier ou son micro.");return}
   const lang=node(area,"select");lang.setAttribute("aria-label","Langue de dictée");
   for(const [code,label] of [["fr-FR","Français"],["en-GB","English"],["wo-SN","Wolof · selon appareil"]])node(lang,"option",label).value=code;
   lang.value=({wo:"wo-SN",en:"en-GB"})[document.getElementById("language")?.value]||"fr-FR";
   lang.style.cssText="width:100%;font-size:16px;min-height:44px";
   const mic=node(area,"button","Dicter une question");mic.type="button";
   node(area,"small","Le navigateur peut transmettre l’audio à son service de dictée. Relisez le texte avant de valider.");
   const status=node(area,"p");status.setAttribute("role","status");
   let active=null;
   stopVoice=()=>{
     const old=active;active=null;mic.textContent="Dicter une question";status.textContent="";
     try{old?.abort()}catch{}
   };
   mic.onclick=()=>{
     if(active){stopVoice();return}
     if(!valid()||isBusy())return;
     try{
       const rec=new Engine();active=rec;rec.lang=lang.value;rec.continuous=false;rec.interimResults=false;
       rec.onresult=e=>{
         if(active!==rec||!valid()||isBusy())return;
         const phrase=e.results[0][0].transcript.trim();
         stopVoice();input.value=phrase.slice(0,180);input.focus();status.textContent="Relisez puis appuyez sur Demander.";
       };
       rec.onerror=()=>{if(active===rec){stopVoice();status.textContent="Dictée indisponible. Vérifiez la langue et l’accès au micro ou écrivez votre question."}};
       rec.onend=()=>{if(active===rec){stopVoice();status.textContent="Aucun texte reconnu. Réessayez ou utilisez le clavier."}};
       mic.textContent="Annuler la dictée";status.textContent="Écoute en cours…";rec.start();
     }catch{stopVoice();status.textContent="Dictée indisponible sur cet appareil."}
   };
 }
 function profitAnswer(reports,shop,today,money,wo=false){
   const en=wo==="en";wo=wo===true||wo==="wo";
   const day=86400000,end=Date.parse(today),monday=end-((new Date(end).getUTCDay()+6)%7)*day;
   const map=new Map(),iso=t=>new Date(t).toISOString().slice(0,10);
   const keys=["net_profit","net_sales_total","cost_of_goods","expenses_total"];
   for(const r of reports){
     if(r.business_id!==shop||!(r.business_date>=iso(monday-7*day)&&r.business_date<=today))continue;
     if(map.has(r.business_date))return en?"Two reports share the same date. Check cash closings.":wo?"Ñaari rapoor am nañu benn bés. Seetal tëj kaas yi.":"Deux rapports portent la même date. Vérifiez les clôtures.";
     map.set(r.business_date,r);
   }
   const now=[0,0,0,0],before=[0,0,0,0],dates=[];
   for(let t=monday;t<=end;t+=day){
     const a=map.get(iso(t)),b=map.get(iso(t-7*day));
     if(!a||!b)continue;
     if([a,b].some(r=>keys.some(k=>r[k]==null||r[k]===""||!Number.isFinite(Number(r[k])))))
       return en?"Incomplete reports. Check closing amounts.":wo?"Rapoor yi matuñu. Seetal limu tëj kaas yi.":"Rapports incomplets. Vérifiez les montants des clôtures.";
     dates.push(iso(t).slice(5).split("-").reverse().join("/"));
     keys.forEach((k,i)=>{now[i]+=Number(a[k]);before[i]+=Number(b[k])});
   }
   if(!dates.length&&en)return "No comparable cash closing this week. At least one matching closed day in both weeks is required.";
   if(!dates.length&&wo)return "Amul fan yu ñu mën a méngale ci ñaari ayu-bés yi.";
   if(!dates.length)return "Aucune clôture comparable cette semaine. Il faut au moins un même jour clôturé cette semaine et la semaine passée.";
   const delta=now[0]-before[0],signed=x=>(x>0?"+":"")+money(x);
   const effects=[["Ventes nettes",now[1]-before[1]],["Coût des articles vendus",before[2]-now[2]],["Dépenses",before[3]-now[3]]];
   const residual=delta-effects.reduce((s,x)=>s+x[1],0);
   if(residual)effects.push(["Écart à vérifier dans les rapports",residual]);
   if(en){const names=["Net sales","Cost of goods sold","Expenses","Discrepancy to review"];return "Comparable days only ("+dates.join(", ")+") against the same days last week.\nNet profit "+money(now[0])+" versus "+money(before[0])+" ("+signed(delta)+").\nEffects on profit, largest first\n"+effects.map((x,i)=>[names[i],x[1]]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).map(([k,v])=>k+" · "+signed(v)).join("\n");}
   if(wo)return "Njariñ li ci fan yii ("+dates.join(", ")+") · "+money(now[0])+" · Ayu-bés bi weesu "+money(before[0])+" · Wuute bi "+signed(delta)+"\nNjaay "+signed(effects[0][1])+" · Njëgu ndab yi "+signed(effects[1][1])+" · Depaas "+signed(effects[2][1])+(residual?" · Seetal "+signed(residual):"");
   return "Jours comparables uniquement ("+dates.join(", ")+") face aux mêmes jours de la semaine passée.\nBénéfice net "+money(now[0])+" contre "+money(before[0])+" ("+signed(delta)+").\nEffets sur le bénéfice, du plus important au plus faible\n"+effects.sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).map(([k,v])=>k+" · "+signed(v)).join("\n");
 }
 async function answerQuestion(type,shop,today,gateway,money,wo=false){
   if(type==="sales"||type==="advice")return localAdvice(type,shop,today,gateway,money,wo);
   const en=wo==="en",language=wo;wo=wo===true||wo==="wo";
   if(!["profit","forecast","tomorrow","expense","stock"].includes(type))return "";
   const reports=await gateway.getDailyReports();
   if(type==="profit")return profitAnswer(reports,shop,today,money,language);
   if(type==="forecast"||type==="tomorrow"){
     const forecast=predictWeek(reports,shop,today);
     if(forecast.error)return en?"Insufficient or irregular closing history for a reliable forecast.":wo?"Limu njaay yi doyul ngir xayma li ëllëg.":forecast.error;
     if(type==="tomorrow"){
       const tomorrow=new Date(Date.parse(today)+86400000).toISOString().slice(0,10);
       const item=forecast.days.find(x=>x.date===tomorrow);
       return item?(en?"Estimated net sales tomorrow · ":wo?"Njaay li ñu xayma suba · ":"CA net estimé demain · ")+money(item.value):(en?"Insufficient history for tomorrow.":wo?"Limu njaay yi doyul.":"Historique insuffisant pour demain.");
     }
     return (en?"Estimated net sales for the next 7 days, including today. Days without enough history are excluded.\n":wo?"Xayma njaay yi ci 7 fan, dale ko tey. Fan yi amul lim yu doy bokkuñu.\n":"CA net estimé sur les 7 prochains jours, aujourd’hui inclus. Jours sans historique suffisant exclus.\n")+forecast.days.map(d=>date(d.date)+" · "+money(d.value)).join("\n");
   }
   const end=Date.parse(today),from=new Date(end-28*86400000).toISOString();
   if(type==="expense"){
     const expenses=await gateway.getExpenses({from,to:new Date(end+86400000).toISOString()});
     const {alerts,skipped}=analyseOperations(shop,today,reports,[],[],expenses);
     if(en)return "Unusual expenses today · "+alerts.length+". Categories without enough history · "+skipped+".\n"+alerts.slice(0,5).map(x=>x.label+" · "+money(x.value)+" (median "+money(x.typical)+")").join("\n");
     if(wo)return "Depaas yu yéeme tey · "+alerts.length+" · Xeet yi amul lim yu doy · "+skipped+"\n"+alerts.slice(0,5).map(x=>x.label+" · "+money(x.value)).join("\n");
     return "Dépenses atypiques du jour · "+alerts.length+". Catégories sans historique suffisant · "+skipped+".\n"+alerts.slice(0,5).map(x=>x.label+" · "+money(x.value)+" pour une médiane de "+money(x.typical)).join("\n");
   }
   const [products,sales]=await Promise.all([gateway.getProducts(),gateway.getSales({from,to:new Date(end).toISOString()})]);
   const {stock,days}=analyseOperations(shop,today,reports,products,sales,[]);
   if(en)return "Review before ordering for 7 days · "+days+" closings over 28 days. Deduct orders already placed.\n"+(stock.length?stock.slice(0,5).map(x=>x.name+" · Stock "+x.left+" · "+(x.order==null?"Check quantity; insufficient history":x.order+" suggested units")).join("\n"):"No threshold or risk detected in analyzed products.")+(stock.length>5?"\n5 priorities out of "+stock.length+". See alerts for more.":"")+(products.length>=500?"\nCatalog limited to 500 products.":"");
   if(wo)return "Li nga mën a jënd ngir 7 fan. Wàññil li nga komande ba noppi.\n"+(stock.length?stock.slice(0,5).map(x=>x.name+" · Li des "+x.left+" · "+(x.order==null?"Seetal li des":"Jënd "+x.order)).join("\n"):"Gisunu lenn lu jeex ci li ñu seet.")+(products.length>=500?"\n500 rekk lañu seet.":"");
   return "À vérifier avant de commander pour 7 jours d’activité · "+days+" clôtures sur 28. Déduisez les commandes en cours.\n"+
     (stock.length?stock.slice(0,5).map(x=>x.name+" · stock "+x.left+" · "+(x.order==null?"quantité à vérifier, historique insuffisant":x.order+" unité(s) suggérée(s)")).join("\n"):"Aucun seuil ou risque détecté sur les articles analysés.")+
     (stock.length>5?"\n5 priorités sur "+stock.length+". Consultez les alertes pour la suite.":"")+(products.length>=500?"\nCatalogue limité à 500 produits.":"");
 }
 function assistantPanel(box,valid,shop){
   const area=document.createElement("section");box.prepend(area);
   area.style.cssText="background:#f1f8f4;border-radius:16px;padding:14px;border-top:3px solid #c69c47;overflow-wrap:anywhere";
   node(area,"h3","Assistant local Premium");
   node(area,"small","Boutique active · données synchronisées · questions en français, anglais et wolof · lecture seule · connexion requise");
   const shortcuts=node(area,"div");
   shortcuts.style.cssText="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0";
   const log=node(area,"div");log.setAttribute("role","log");
   log.style.cssText="max-height:310px;overflow:auto;white-space:pre-line";
   const form=node(area,"form"),input=node(form,"input"),send=node(form,"button","Demander");
   input.placeholder="Quels produits commander demain ?";
   input.setAttribute("aria-label","Question sur la boutique");input.maxLength=180;input.required=true;
   input.style.cssText="width:100%;box-sizing:border-box;font-size:16px";
   send.type="submit";
   const reset=node(area,"button","Effacer la discussion");reset.type="button";
   let last="",busy=false;
   voiceControl(area,input,valid,()=>busy);
   reset.onclick=()=>{stopVoice();log.replaceChildren();last="";input.value=""};
   for(const [label,q] of [["Mes priorités","Que faire en priorité ?"],["Ventes du jour","Combien ai-je vendu aujourd’hui ?"],["Bénéfice","Pourquoi mon bénéfice a-t-il baissé cette semaine ?"],["Stock","Quels produits commander demain ?"],["Dépenses","Quelles dépenses sont inhabituelles aujourd’hui ?"],["Prévisions","Quelles sont les prévisions de ventes ?"]]){
     const b=node(shortcuts,"button",label);b.type="button";b.style.cssText="width:auto;min-height:44px";
     b.onclick=()=>{input.value=q;form.requestSubmit()};
   }
   form.onsubmit=async e=>{
     e.preventDefault();
     if(busy||!valid()||!input.value.trim())return;
     stopVoice();
     const q=input.value.trim(),type=questionType(q,last),today=getDakarDateKey();
     input.value="";busy=true;
     area.querySelectorAll("button,input").forEach(b=>b.disabled=true);
     const turn=node(log,"div","","kRow");node(turn,"b",q).setAttribute("data-sama-user-text","");
     const reply=node(turn,"p","Analyse en cours…");
     if(log.childElementCount>6)log.firstElementChild.remove();
     log.scrollTop=log.scrollHeight;
     try{
       if(!type){reply.textContent="Essayez « Mes priorités », « Ventes du jour », « Bénéfice cette semaine », « Dépenses atypiques », « Prévisions » ou « Lan laa war a jënd ? ».";return}
       const gateway=window.SamaGateway;
       const read=key=>async filters=>{
         if(!valid()||!window.SamaStaffSession.getSessionToken())throw Error("Session expirée");
         const data=await gateway[key](filters);
         if(!valid())throw Error("Boutique modifiée");
         return data;
       };
       const result=await answerQuestion(type,shop,today,{
         getDailyReports:read("getDailyReports"),getProducts:read("getProducts"),
         getSales:read("getSales"),getExpenses:read("getExpenses")
       },cash,document.getElementById("language")?.value==="en"?"en":(document.getElementById("language")?.value==="wo"||/\b(tey|suba|lan|lu|jënd|jaay|njarin|depaas|jeex|jend)\b/i.test(normalizeQuery(q))));
       if(!valid()||!window.SamaStaffSession.getSessionToken()){log.replaceChildren();return}
       reply.textContent=today===getDakarDateKey()?result:"La date a changé. Relancez la question.";
       last=type;
     }catch{reply.textContent="Lecture impossible. Vérifiez la connexion et actualisez vos performances."}
     finally{
       busy=false;
       if(valid()){area.querySelectorAll("button,input").forEach(b=>b.disabled=false);log.scrollTop=log.scrollHeight}
       else log.replaceChildren();
     }
   };
 }
 const owner=()=>window.SamaStaffSession?.getActiveProfile?.();
 const allowed=()=>owner()?.role==="owner" && currentBusinessId && getEffectiveSubscriptionPlan()==="premium" && canViewBusinessAnalytics();
 let shownShop=null,shownProfile=null;
 let period="month",request=0,last=0,model=null,saving=false;
 const fmt=(n,d=0)=>Number(n).toLocaleString("fr-FR",{maximumFractionDigits:d});
 const cash=n=>fmt(n)+" "+(model.currency==="XOF"?"FCFA":model.currency||"");
 const date=s=>s.split("-").reverse().join("/");
 const node=(parent,tag,value="",cls="")=>{const e=document.createElement(tag);e.className=cls;e.textContent=value;parent.append(e);return e};
 const controls=()=>panel.querySelectorAll("button,input");
 function clear(){
   shownShop=null;shownProfile=null;stopVoice();get("Insights").replaceChildren();request++;last=0;model=null;saving=false;panel.hidden=true;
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
   const box=get("Insights");box.replaceChildren();assistantPanel(box,valid,shop);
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
     operationsPanel(box,valid,shop,reports);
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
   if(shownShop&&(shownShop!==currentBusinessId||shownProfile!==owner())){
     clear();
     if(target!==null)return;
   }
   if(saving||(!force&&(Date.now()-last<60000||get("Edit").open)))return;
   if(!navigator.onLine){clear();panel.hidden=false;get("Status").textContent="Connexion requise pour consulter les chiffres synchronisés.";return}
   stopVoice();
   const id=++request,profile=owner(),shop=currentBusinessId;
   const valid=()=>id===request&&shop===currentBusinessId&&profile===owner()&&allowed();
   shownShop=shop;shownProfile=profile;
   last=Date.now();saving=target!==null;
   panel.hidden=false;get("Shop").textContent=currentBusinessName;
   get("Status").textContent=saving?"Enregistrement…":"Calcul en cours…";
   if(!saving)get("Body").hidden=true;
   else get("Insights").replaceChildren();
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
     if(!valid())return;
     get("Status").textContent=e.code==="P0001"?e.message:"Données indisponibles. Actualisez pour vérifier.";
     if(saving&&valid()&&model)void insights(valid,shop);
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
 document.addEventListener("visibilitychange",()=>{if(document.hidden)stopVoice()});
 window.addEventListener("pagehide",()=>stopVoice());
 window.addEventListener("sama:profile-changed",clear);
 window.addEventListener("offline",()=>{clear();refresh(true)});
 window.addEventListener("online",()=>refresh(true));
 window.addEventListener("sama:performance",()=>refresh());
})();
