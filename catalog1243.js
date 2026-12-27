// V124.3 • Local templates. Only an explicit confirmation creates products.
(()=>{
"use strict";
const sectors=[
 ["Boutique alimentaire","Grocery shop","Bitiku lekk","Riz brisé 1 kg|Riz parfumé 1 kg|Huile 1 L|Sucre en poudre 1 kg|Lait en poudre 400 g|Sel 500 g|Farine 1 kg|Thé vert 25 g|Café 50 g|Tomate concentrée 70 g|Spaghetti 500 g|Cube de bouillon|Eau 1,5 L|Savon de ménage|Œuf à l’unité|Pain"],
 ["Supérette","Mini-market","Siperet","Eau 1,5 L|Eau 50 cl|Jus de bissap 1 L|Jus de bouye 1 L|Lait UHT 1 L|Yaourt nature|Beurre 250 g|Biscuits 100 g|Chocolat 100 g|Céréales 375 g|Riz parfumé 1 kg|Huile 1 L|Lessive 500 g|Liquide vaisselle 500 ml|Papier toilette|Mouchoirs"],
 ["Cosmétiques","Beauty products","Li ñuy taarale","Beurre de karité 100 g|Huile de coco 100 ml|Lait corporel 250 ml|Savon de toilette|Gel douche 250 ml|Shampooing 250 ml|Après-shampooing 250 ml|Crème coiffante|Déodorant|Parfum 50 ml|Baume à lèvres|Coton 100 g"],
 ["Habillement","Clothing","Yére","T-shirt blanc M|T-shirt blanc L|Chemise M|Chemise L|Pantalon jean|Robe|Boubou|Foulard|Casquette|Ceinture|Paire de chaussettes|Sandales"],
 ["Téléphonie et accessoires","Phones and accessories","Telefon ak ay jumtukaayam","Câble USB-C|Câble Lightning|Câble micro-USB|Chargeur 20 W|Chargeur voiture|Écouteurs filaires|Écouteurs Bluetooth|Batterie externe 10 000 mAh|Coque de téléphone|Verre de protection|Carte mémoire 32 Go|Support téléphone"],
 ["Quincaillerie","Hardware","Jumtukaayi tabax","Ciment 50 kg|Clous 1 kg|Vis à l’unité|Marteau|Tournevis plat|Tournevis cruciforme|Pince universelle|Mètre ruban 5 m|Ruban adhésif|Peinture 1 L|Pinceau|Cadenas"],
 ["Restauration","Food service","Togg ak jaay lekk","Ceebu jën|Yassa poulet|Mafé|Dibi portion|Sandwich thon|Sandwich omelette|Fataya|Pastel|Café Touba|Jus de bissap 25 cl|Jus de bouye 25 cl|Eau 50 cl"]
];
const by=id=>document.getElementById(id),lang=()=>by("language")?.value||"fr";
const t=(fr,en,wo)=>({en,wo}[lang()]||fr);
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const group=s=>{
 const n=norm(s);if(!n)return -1;
 const exact=sectors.findIndex(row=>row.slice(0,3).some(title=>norm(title)===n));
 if(exact>=0)return exact;
 return [/boutique|aliment|epicer|grocery|bitiku/,/superette|supermarche|mini market|siperet/,/cosmet|beaut|parfum/,/habill|vetement|pret a porter|clothing|mode|yere/,/telephon|phone|gsm/,/quincaill|hardware/,/restaur|fast food|cafe|traiteur|food service/].findIndex(r=>r.test(n));
};
const items=new Map();
sectors.forEach((s,i)=>s[3].split("|").forEach(name=>{if(!items.has(name))items.set(name,[]);items.get(name).push(i)}));
const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
const button=(txt,fn)=>{const b=node("button",txt);b.type="button";b.onclick=fn;return b};
const actor=()=>window.SamaStaffSession?.getActiveProfile?.();
const permitted=p=>p&&["owner","manager"].includes(p.role)&&subscriptionAllowsNewWrites(currentSubscription);
const dialog=node("dialog");dialog.id="catalog1243";dialog.setAttribute("data-sama-user-text","");dialog.setAttribute("aria-labelledby","catTitle");document.body.append(dialog);
const launcher=by("catOpen"),notice=by("catFeedback");
let ctx=null,busy=false,lastBatch=null;
const valid=c=>!!c&&ctx===c&&currentBusinessId===c.shop&&actor()===c.p&&permitted(c.p)&&dialog.open;
function reset(){lastBatch=null;ctx=null;if(dialog.open)dialog.close();dialog.replaceChildren();notice.textContent="";launcher.hidden=true}
function refresh(){
 launcher.hidden=!currentBusinessId||!permitted(actor());
 launcher.textContent=t("＋ Catalogue intelligent","＋ Smart catalogue","＋ Kàttalogu njay yi");
 if(ctx&&!valid(ctx))reset();
}
window.addEventListener("sama:profile-changed",reset);
by("language")?.addEventListener("change",refresh);
document.querySelectorAll('[data-view="products"]').forEach(b=>b.addEventListener("click",refresh));
dialog.oncancel=e=>{if(busy)e.preventDefault()};
dialog.onclose=()=>{if(!dialog.open){ctx=null;dialog.replaceChildren()}};
function issue(c,msg){c.note.textContent=msg;c.note.focus()}
function renderList(c){
 c.list.replaceChildren();
 const q=norm(c.search.value),k=Number(c.filter.value);
 for(const [name,groups] of items){
  if(k>=0&&!groups.includes(k)||!norm(name).includes(q))continue;
  const exists=c.known.has(norm(name)),picked=c.rows.has(name);
  const b=button((exists?"✓ ":picked?"− ":"＋ ")+name,()=>{
    if(!valid(c)||busy)return;
    if(c.rows.has(name))c.rows.delete(name);
    else c.rows.set(name,{name,price:"",cost:"",stock:""});
    renderList(c);
  });
  b.disabled=exists;b.setAttribute("aria-pressed",String(picked));
  if(exists)b.textContent+=" · "+t("Déjà ajouté","Already added","Denc na");
  c.list.append(b);
 }
 if(!c.list.children.length)c.list.append(node("p",t("Aucun résultat. Essaie un autre mot ou utilise l’ajout manuel.","No match. Try another word or add manually.","Amul. Seetal beneen baat walla nga yokk ko sa bopp.")));
 c.next.disabled=!c.rows.size;
 c.next.textContent=t("Configurer la sélection","Set prices and stock","Dugal njëg ak stok")+" · "+c.rows.size;
}
function pick(c){
 c.note.textContent="";c.body.replaceChildren(c.filter,c.search,c.list);c.footer.replaceChildren(c.next);renderList(c);
 c.title.textContent=t("Catalogue intelligent","Smart catalogue","Kàttalogu njay yi");
 c.guide.textContent=t("Choisis tes produits dans un ou plusieurs secteurs. Les noms sont modifiables.","Pick products from one or more sectors. Names are editable.","Tànnal sa njay yi. Mën nga soppi seeni tur.");
 c.body.scrollTop=0;
}
function edit(c){
 if(!valid(c)||busy)return;
 c.note.textContent="";c.body.replaceChildren();c.body.scrollTop=0;
 c.title.textContent=t("Prix et stock","Prices and stock","Njëg ak stok");
 c.guide.textContent=t("En FCFA, par unité indiquée. Saisis 0 si le stock ou le coût est nul.","In FCFA per listed unit. Enter 0 for no stock or zero cost.","Ci FCFA, ci benn. Bindal 0 su stok bi walla njëgu jënd bi di 0.");
 for(const [key,row] of c.rows){
  const card=node("fieldset"),legend=node("legend",key);
  card.append(legend);
  for(const [field,title] of [["name",t("Nom du produit","Product name","Tur")],["price",t("Vente","Sale","Jaay")],["cost",t("Achat","Cost","Jënd")],["stock",t("Stock","Stock","Stok")]]){
   const l=node("label",title),input=node("input");
   input.value=row[field];input.required=true;
   if(field==="name")input.maxLength=100;
   else{input.type="number";input.inputMode="numeric";input.step="1";input.min=field==="price"?"1":"0"}
   input.oninput=()=>{row[field]=input.value;c.note.textContent=""};
   l.append(input);card.append(l);
  }
  const remove=button(t("Retirer","Remove","Dindi"),()=>{if(!busy){c.rows.delete(key);if(c.rows.size)edit(c);else pick(c)}});
  card.append(remove);c.body.append(card);
 }
 const back=button(t("Retour","Back","Dellu"),()=>{if(!busy)pick(c)});
 const save=button(t("Ajouter au stock","Add to stock","Yokk ci stok bi")+" · "+c.rows.size,()=>saveBatch(c));
 c.footer.replaceChildren(back,save);
}
function validate(rows,known){
 const names=new Set(known);
 for(const r of rows){
  const key=norm(r.name);
  if(!key||r.name.trim().length>100||names.has(key))return t("Nom invalide ou déjà utilisé","Invalid or duplicate name","Tur bi baaxul walla am na")+" · "+r.name;
  names.add(key);
  if(["price","cost","stock"].some(k=>!/^\d+$/.test(r[k])||!Number.isSafeInteger(+r[k]))||+r.price<1)
   return t("Vérifie le prix, le coût et le stock","Check price, cost and stock","Seetal njëg yi ak stok bi")+" · "+r.name;
 }
 return "";
}
async function saveBatch(c){
 if(!valid(c)||busy||!c.rows.size)return;
 const ids=new Set(),rows=Array.from(c.rows.values(),r=>({...r}));
 let error=validate(rows,c.known);if(error)return issue(c,error);
 busy=true;c.body.inert=c.footer.inert=true;c.close.disabled=true;
 try{
  await recoveryTransaction(["products"],tx=>{
   const store=tx.objectStore("products"),read=store.getAll();
   read.onsuccess=()=>{
    try{
     if(!valid(c)){tx.abort();return}
     const known=new Set(read.result.filter(p=>p.business_id===c.shop).map(p=>norm(p.name)));
     error=validate(rows,known);
     if(error){c.known=known;tx.abort();return}
     for(const r of rows){
      const id=uuid(),date=new Date().toISOString(),name=r.name.trim(),price=+r.price,cost=+r.cost,stock=+r.stock;
      ids.add(id);store.add({id,business_id:c.shop,name,price,cost,stock,threshold:5,date});
      savePending(tx,{id:uuid(),business_id:c.shop,entity:"product",action:"create_product",operator_id:c.p.id,
       operator_role:c.p.role,operator_name:c.p.full_name,payload:{product_id:id,name,sale_price:price,purchase_cost:cost,stock_quantity:stock,low_stock_threshold:5},
       status:"pending",attempts:0,lastError:null,nextAttemptAt:null,createdAt:date,updatedAt:date});
     }
    }catch{tx.abort()}
   };
  });
 }catch{
  if(valid(c))issue(c,error||t("Aucun ajout. Vérifie ta session et réessaie.","Nothing added. Check your session and retry.","Yokkuwul dara. Seetal sa jokkoo te jéemaat."));
  return;
 }finally{busy=false;c.body.inert=c.footer.inert=false;c.close.disabled=false}
 if(!valid(c))return;
 lastBatch=ids;c.rows.clear();dialog.close();
 notice.textContent=rows.length+t(" produit(s) enregistré(s) sur cet appareil. Synchronisation en attente."," product(s) saved locally. Sync pending."," njay yi denc nañu leen fii. Yónnee gi des na.");
 try{await render()}catch{}
 if(c.shop===currentBusinessId&&actor()===c.p&&(window.samaOnline?.()??navigator.onLine)){
  try{
   await syncPendingOperations();
   if(c.shop!==currentBusinessId||actor()!==c.p)return;
   const [queue,products]=await Promise.all([all("sync_queue"),all("products")]);
   if(c.shop!==currentBusinessId||actor()!==c.p)return;
   if(lastBatch===ids){
    const pending=queue.filter(op=>op.business_id===c.shop&&ids.has(op.payload?.product_id));
    if(pending.some(op=>op.status==="blocked")||products.filter(p=>ids.has(p.id)&&p.sync_status!=="rejected").length!==ids.size)
     notice.textContent=t("Certains produits sont à vérifier dans le suivi de synchronisation.","Check the sync status of these products.","Seetal yónneeb njay yi.");
    else if(!pending.length)notice.textContent=rows.length+t(" produit(s) synchronisé(s)."," product(s) synced."," njay yi yegg nañu.");
   }
   await render();
  }catch{}
 }
}
async function open(){
 const p=actor(),shop=currentBusinessId;
 const sheet=launcher.closest("dialog#mobileTools[open]");
 if(!shop||!permitted(p)||dialog.open||busy||Array.from(document.querySelectorAll("dialog[open]")).some(n=>n!==sheet))return;
 const c=ctx={p,shop,rows:new Map(),known:new Set(),title:node("h2"),guide:node("p"),body:node("div",null,"catBody"),list:node("div",null,"catList"),filter:node("select"),search:node("input"),footer:node("footer"),note:node("p"),next:button("",()=>edit(c)),close:button(t("Fermer","Close","Tëj"),()=>{if(!busy)dialog.close()})};
 c.title.id="catTitle";c.note.setAttribute("role","status");c.note.tabIndex=-1;
 const head=node("header");head.append(c.title,c.close);
 c.filter.setAttribute("aria-label",t("Secteur","Sector","Liggéey"));c.filter.add(new Option(t("Tous les secteurs","All sectors","Liggéey yépp"),"-1"));
 sectors.forEach((s,i)=>c.filter.add(new Option(t(...s),String(i))));
 let touched=false;
 c.filter.onchange=c.search.oninput=()=>{touched=true;renderList(c)};
 c.search.type="search";c.search.placeholder=t("Rechercher un produit","Find a product","Seet njay");c.search.setAttribute("aria-label",c.search.placeholder);
 dialog.replaceChildren(head,c.guide,c.body,c.note,c.footer);dialog.showModal();
 c.guide.textContent=t("Chargement…","Loading…","Yebbi…");
 try{
  const products=await all("products");if(!valid(c))return;
  c.known=new Set(products.filter(r=>r.business_id===shop).map(r=>norm(r.name)));
  c.filter.value=String(group(window.SamaPilot?.sector?.()||""));pick(c);
  if(p.role==="owner"&&navigator.onLine){
   try{
    const res=await window.SamaStaff.getBusinessProfile();
    if(valid(c)&&!touched&&!c.rows.size&&res?.business?.id===shop){
     c.filter.value=String(group(res.business.business_type));renderList(c);
    }
   }catch{}
  }
 }catch{if(valid(c))issue(c,t("Stock indisponible. Ferme puis réessaie.","Stock unavailable. Close and retry.","Stok bi jotuwul. Tëjal te jéemaat."))}
}
launcher.onclick=open;
window.SamaCatalog1243={refresh};
})();
