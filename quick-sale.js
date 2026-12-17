"use strict";
(() => {
  const sales = $("view-sales");
  if (!sales || !window.HTMLDialogElement?.prototype.showModal) return;
  const lang = () => $("language")?.value || "fr";
  const t = (fr,en,wo) => ({en,wo}[lang()] || fr);
  const active = () => window.SamaStaffSession?.getActiveProfile?.();
  const label = () => t("Vente rapide","Quick sale","Jaay léegi");
  const money = n => Number(n).toLocaleString("fr-FR") + " F";
  const norm = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const art = [
    [/\briz\b|ceeb|rice/,"🍚"], [/pain|mburu|bread/,"🥖"], [/huile|\boil\b/,"🫗"],
    [/lait|milk|meew/,"🥛"], [/\beau\b|ndox|water/,"💧"], [/sucre|sugar|sukar/,"🧊"],
    [/oeuf|œuf|egg|nen /,"🥚"], [/oignon|onion/,"🧅"], [/tomat/,"🍅"], [/banan/,"🍌"],
    [/poulet|chicken|ginaar/,"🍗"], [/poisson|fish|jen/,"🐟"], [/cafe|coffee|kafe/,"☕"],
    [/jus|juice|bissap/,"🧃"], [/biscuit|cookie/,"🍪"], [/savon|soap/,"🧼"],
    [/telephone|phone/,"📱"], [/chaussure|shoe/,"👟"], [/pantalon|jean/,"👖"], [/shirt|chemise/,"👕"]
  ];
  const picture = name => art.find(([test])=>test.test(norm(name)))?.[1] || "📦";
  const launcher = document.createElement("button");
  launcher.type="button";
  launcher.className="qs-launch";
  launcher.textContent="🛒 "+label();
  sales.prepend(launcher);
  const dlg=document.createElement("dialog");
  dlg.id="quickSale";
  document.body.append(dlg);
  const el=id=>dlg.querySelector("#qs"+id);
  const icon=value=>'<span aria-hidden="true">'+value+'</span>';
  let business,person,plan,multi,selected,page,review,busy=false,session=0,voice=false;
  let initialPrice=null,originalProduct=null;
  const permitted=()=>currentBusinessId && canOperateRegister(active()?.role) &&
    subscriptionAllowsNewWrites(currentSubscription) && sales.classList.contains("active") &&
    sales.getClientRects().length>0 && !$("appShell").classList.contains("hidden");
  const same=()=>dlg.open && permitted() && business===currentBusinessId && person===active() &&
    plan===getEffectiveSubscriptionPlan() && multi===posAllowed();
  const catalog=()=>posCatalog.filter(p=>(!p.business_id||p.business_id===business)&&Number(p.stock)>0);
  const find=id=>catalog().find(p=>p.id===id);
  const cart=()=>multi?[...posCart.values()]:(originalProduct?[originalProduct]:[]);
  const total=()=>multi?posTotal():(originalProduct?.quantity||0)*(initialPrice||0);
  const payment=()=>$(multi?"posPayment":"salePayment");
  const status=()=>multi?"posStatus":"saleMessage";
  let favorites=new Set(),panel=null;
  const favoriteKey=()=> "qs-favorites:"+JSON.stringify([business,person?.id]);
  function readFavorites(){
    try{
      const ids=JSON.parse(localStorage.getItem(favoriteKey())||"[]");
      return new Set(Array.isArray(ids)?ids.filter(id=>typeof id==="string"):[]);
    }catch{return new Set()}
  }
  function ranked(list,ids){
    return [...list.filter(p=>ids.has(p.id)),...list.filter(p=>!ids.has(p.id))];
  }
  function sheet(title,check=same){
    const d=document.createElement("dialog");
    panel=d;d.className="qs-options";d.setAttribute("data-sama-user-text","");d.setAttribute("aria-label",title);
    const add=(tag,text,parent=d)=>{
      const node=document.createElement(tag);node.textContent=text;parent.append(node);
      if(tag==="button")node.type="button";
      return node;
    };
    add("strong",title);
    const close=add("button",t("✓ Terminé","✓ Done","✓ Jeex na"));
    close.onclick=()=>d.close();
    const version=session;
    const live=()=>version===session&&panel===d&&d.open&&check();
    d.onclose=()=>{if(panel===d)panel=null;d.remove()};
    document.body.append(d);d.showModal();
    return {d,add,live};
  }
  function chooseFavorites(){
    if(!same()||busy||panel)return;
    const {add,live}=sheet(t("⭐ Favoris","⭐ Favorites","⭐ Yi ma gën a bëgg"));
    add("p",t("Touche une étoile pour afficher le produit en premier sur cet appareil.","Star a product to show it first on this device.","Bësal biddiiw bi ngir mbir mi jiitu ci telefon bii."));
    const input=add("input","");input.type="search";input.placeholder=t("Chercher","Search","Seet");
    input.setAttribute("aria-label",input.placeholder);
    const list=add("div","");
    const products=ranked(catalog(),favorites);
    const draw=()=>{
      list.replaceChildren();
      for(const p of products.filter(p=>norm(p.name).includes(norm(input.value)))){
        const b=add("button","",list);
        const mark=()=>{
          b.textContent=(favorites.has(p.id)?"★ ":"☆ ")+p.name+" · "+money(p.price);
          b.setAttribute("aria-pressed",String(favorites.has(p.id)));
        };
        mark();
        b.onclick=()=>{
          if(!live())return;
          const next=new Set(favorites);
          if(next.has(p.id))next.delete(p.id);else next.add(p.id);
          try{localStorage.setItem(favoriteKey(),JSON.stringify([...next]))}
          catch{alert(t("Enregistrement impossible","Cannot save","Denc gi antuwul"));return}
          favorites=next;mark();page=0;grid();
        };
      }
      if(!list.childElementCount)add("p",t("Aucun produit","No products","Amul mbir"),list);
    };
    input.oninput=draw;draw();
  }
  function localVoice(){
    return window.speechSynthesis?.getVoices().find(v=>v.localService&&v.lang.toLowerCase().split(/[-_]/)[0]===lang());
  }
  function guide(){
    return t("Choisis un produit. Vérifie le panier et le mode de paiement, puis appuie sur Encaisser.",
      "Choose an item. Check the cart and payment method, then tap Charge.",
      "Tànnal li ngay jaay. Seetal li nekk ci pañe bi ak ni ñuy feye. Su baaxee, bësal Fey.");
  }
  async function voiceHelp(){
    if(panel||busy||!same())return;
    const {d,add,live}=sheet(t("🔊 Aide vocale","🔊 Voice help","🔊 Ndimbal ci baat"));
    add("p",guide());
    add("p",t("Aucune voix locale. Le propriétaire peut importer un guide audio sur cet appareil.","No local voice. The owner can import an audio guide on this device.","Amul baat ci làkk wii. Boroom bitig bi mën na yokk baatu ndimbal ci telefon bii."));
    const key="qs-guide:"+JSON.stringify([business,lang()]);
    const player=add("audio","");player.controls=true;player.hidden=true;
    let url;
    const show=blob=>{
      player.pause();if(url)URL.revokeObjectURL(url);
      player.hidden=!blob;
      if(blob){url=URL.createObjectURL(blob);player.src=url}else player.removeAttribute("src");
    };
    d.addEventListener("close",()=>show(null));
    const err=()=>{if(live())add("p",t("Audio indisponible","Audio unavailable","Baat bi doxul"))};
    player.onerror=err;
    try{
      const saved=await getLocalRecord("app_context",key);
      if(!live())return;
      if(saved?.audio)show(saved.audio);
      if(person.role!=="owner")return;
      const label=add("label",t("Guide audio · 2 Mo max","Audio guide · 2 MB max","Baatu ndimbal · 2 Mo"));
      const file=add("input","",label);file.type="file";file.accept="audio/*";
      const remove=add("button",t("Retirer le guide","Remove guide","Dindi baat bi"));
      remove.hidden=player.hidden;
      const save=async blob=>{
        if(!live()||person.role!=="owner"||file.disabled)return;
        if(blob&&(!blob.type.startsWith("audio/")||blob.size>2097152||!blob.size))return err();
        file.disabled=remove.disabled=true;
        try{
          await put("app_context",{id:key,audio:blob});
          if(live()){show(blob);remove.hidden=!blob}
        }catch{err()}finally{file.disabled=remove.disabled=false;file.value=""}
      };
      file.onchange=()=>{if(file.files[0])save(file.files[0])};
      remove.onclick=()=>save(null);
    }catch{err()}
  }
  // Premium voice commands can prepare the cart but never submit a sale.
  function micAllowed(){
    return same()&&plan==="premium"&&["owner","manager","cashier"].includes(person?.role)&&!busy&&!registerBusy&&!posBusy;
  }
  // Normalize only the quantity position. Product and customer names stay intact.
  const wolofNumbers=new Map();
  const forms=[[],["benn","ben"],["naar","naari","nyar","nyaar"],["nett","netti"],["nent","nenti","neent","neenti"],["juroom","jurom","juroomi","juromi"]];
  for(const [value,words] of forms.entries()){
    for(const word of words){
      wolofNumbers.set(word,value);
      if(value<5)for(const five of ["juroom","jurom"])wolofNumbers.set(five+" "+word,5+value);
    }
  }
  for(const [word,n] of [...wolofNumbers])wolofNumbers.set("fukk ak "+word,10+n);
  wolofNumbers.set("fukk",10);wolofNumbers.set("fukki",10);
  const quantityWords=[...wolofNumbers.keys()].sort((a,b)=>b.length-a.length).join("|").replaceAll(" ","[ -]");
  const quantityPattern=new RegExp("(^| (?:ak|et|and) )((?:jaayal|jaay|jayal|jay|vend|vends|vendre|vente|sell|yokk|yokkal|ajoute|ajouter|add) )?("+quantityWords+")(?= )","g");
  function wolofAmounts(text){
    return norm(text).replace(/\s+/g," ").replace(quantityPattern,(whole,sep,verb,word)=>
      !verb&&!sep?whole:sep+(verb||"")+wolofNumbers.get(word.replaceAll("-"," ")));
  }
  function voiceOnline(){return window.samaOnline?.()??navigator.onLine}
  function speechMode(Engine){
    if(!Engine)return "keyboard";
    if(voiceOnline())return "browser";
    return Engine.prototype&&"processLocally" in Engine.prototype?"local":"keyboard";
  }
  function financeVoice(raw){
    const s=norm(raw).replace(/[.!?]+$/,"").replace(/\s+/g," ").trim();
    const spend=s.match(/^(?:(?:enregistre |ajoute )?(?:une )?depense(?: de)?|(?:record )?(?:an )?expense(?: of)?|genne|genneel|gennal) ([1-9]\d*(?: \d{3})*)(?: francs?| fcfa| faran| faraŋ)? (?:pour|for|ci) (.+)$/);
    const credit=s.match(/^(?:donne|vends?|give|sell|jaayal|jaay|jayal|jay) (.+?) (?:a credit a|on credit to|ci bor (?:ci|ngir)) (.+)$/);
    const paid=s.match(/^(.+?) (?:vient de rembourser|a rembourse|rembourse|paid|repaid|fey na|fay na) ([1-9]\d*(?: \d{3})*)(?: francs?| fcfa| faran| faraŋ)?$/);
    if(!spend&&!credit&&!paid)return null;
    const amount=Number((spend?.[1]||paid?.[2]||"0").replaceAll(" ",""));
    const normalized=spend?.[2]||credit?.[2]||paid?.[1];
    const original=raw.trim().replace(/[.!?]+$/,"").replace(/\s+/g," ").trim();
    const name=paid?original.slice(0,normalized.length):original.slice(-normalized.length);
    if(name.length>90||(!credit&&amount>999999999999)||(!spend&&!/^[\p{L}][\p{L}\d ’'.+-]*$/u.test(name)))return {error:t("Vérifie le nom et le montant.","Check name and amount.","Seetal tur bi ak xaalis bi.")};
    if(spend)return {kind:"expense",name,amount};
    if(paid)return {kind:"payment",name,amount};
    return {kind:"credit",name,basket:"vends "+credit[1]};
  }
  function financeDraft(cmd){
    if(!micAllowed()||!["owner","manager"].includes(active()?.role))return {error:t("Propriétaire ou gestionnaire uniquement.","Owner or manager only.","Boroom bitig bi ak kiy saytu rekk.")};
    if(cmd.error)return cmd;
    if(cart().length)return {error:t("Termine le panier en cours.","Finish the current cart.","Jeexalal pañe bi.")};
    if(cmd.kind==="expense"){
      if($("expenseName").value.trim()||$("expenseAmount").value)return {error:t("Une dépense est en cours.","Expense in progress.","Génne am na.")};
      return {summary:t("Dépense","Expense","Génne")+" · "+cmd.name+" · "+money(cmd.amount)};
    }
    if(cmd.kind==="payment")return {summary:t("Remboursement en espèces","Cash repayment","Fey ci xaalis")+" · "+cmd.name+" · "+money(cmd.amount)};
    const order=voiceBasket(cmd.basket);
    return order.error?order:{summary:t("À crédit","On credit","Ci bor")+" · "+cmd.name+" · "+order.message,items:JSON.stringify([...order.draft])};
  }
  function parseVoice(raw){
    const s=(/njegug |prix d|cost |achat /.test(norm(raw))?norm(raw):wolofAmounts(raw)).replace(/[’']/g," ").replace(/[.!?]+$/,"").replace(/[,;:]+(?=\s|$)/g," ").replace(/\s+/g," ").trim();
    const numbers={un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10,one:1,two:2,three:3,four:4,five:5,seven:7,eight:8,nine:9,ten:10,benn:1,naar:2,"ñaar":2,nett:3};
    const sale=s.match(/^(?:vend|vends|vendre|vente|sell|jaay|jaayal|jay|jayal) (\S+) (.+)$/);
    if(sale){
      const qty=/^[1-9]\d{0,5}$/.test(sale[1])?Number(sale[1]):Object.hasOwn(numbers,sale[1])?numbers[sale[1]]:0;
      if(!qty||/\b(et|and|ak)\b/.test(sale[2]))return null;
      return {kind:"sale",qty,name:sale[2]};
    }
    const restock=s.match(/^(?:ajoute|ajouter|yokk|yokkal|add) (\S+) (.+?) (?:au stock|to stock|ci stoc?k(?: bi)?)(?: (?:a |achat |cost |a l unite )?(\d+)(?: francs| fcfa)?)?$/)||s.match(/^(?:reapprovisionne|reapprovisionner|restock) (\S+) (.+?)(?: (?:a|achat|cost) (\d+))?$/);
    if(restock){
      const qty=/^[1-9]\d{0,5}$/.test(restock[1])?Number(restock[1]):Object.hasOwn(numbers,restock[1])?numbers[restock[1]]:0;
      if(!qty)return null;
      return {kind:"restock",name:restock[2],qty,cost:restock[3]===undefined?null:Number(restock[3])};
    }
    const product=s.match(/^(?:ajoute|ajouter|cree|creer|add|yokk|yokkal) (?:un |une |a )?(?:(?:nouveau |new )?(?:produit|product|mbir) )?(.+?) (?:prix d achat|achat|cost|njegug jend) (\d+(?: \d{3})*)(?: fcfa| francs)? (?:prix de vente|vente|price|njegug jaay) (\d+(?: \d{3})*)(?: fcfa| francs)?(?: stoc?k (\d+))?$/);
    if(!product)return null;
    const [,name,a,b,c]=product,cost=Number(a.replaceAll(" ","")),price=Number(b.replaceAll(" ","")),stock=c===undefined?null:Number(c);
    if(!price||price>1e9||cost>1e9||stock>1e6)return null;
    const original=raw.trim().replace(/\s+/g," ").replace(/^(?:ajoute|ajouter|crée|créer|cree|creer|add|yokk|yokkal)\s+(?:un |une |a )?(?:(?:nouveau |new )?(?:produit|product|mbir) )?/iu,"").split(/[,;:]?\s+(?:prix d[’' ]achat|achat|cost|njëgug jënd)\s/i)[0];
    return {kind:"product",name:norm(original).replace(/[’']/g," ")===name?original:name,cost,price,stock};
  }
  function voicePreview(raw){
    if(!micAllowed())return "";
    const cmd=parseVoice(raw);
    if(!cmd){const order=voiceBasket(raw);return order.error||order.message}
    if(cmd.kind==="product"){
      if(person.role==="cashier")return t("Création réservée au propriétaire et au gestionnaire.","Owner or manager only.","Boroom bitig bi ak kiy saytu rekk.");
      return [t("Nouveau produit","New product","Mbir mu bees")+" · "+cmd.name,t("Achat","Cost","Jënd")+" · "+money(cmd.cost),t("Vente","Price","Jaay")+" · "+money(cmd.price),t("Stock","Stock","Stok")+" · "+(cmd.stock??"—")].join("\n");
    }
    const draft=voiceBasket(raw);
    return draft.error||draft.message;
  }
  // A leading number can belong to the SKU, as in "3x GM".
  function spokenName(value){
    return norm(value).replace(/[.!?,;:]+$/g,"").replace(/[’']/g," ")
      .replace(/\bgrand(?:e)?s? (?:modeles?|models?)\b|\bg[ .-]*m\b|\bg[eé] emme?\b/g,"gm")
      .replace(/\b(trois|[0-9]+)\s*(?:fois|x|×|iks|ix)(?=\s|gm\b|$)/g,
        (_,n)=>(n==="trois"?"3":n)+"x ")
      .replace(/\s+/g," ").trim();
  }
  function saleSuggestion(raw){
    if(!micAllowed()||raw.length>240)return null;
    const match=norm(raw).match(/^(vends?|vendre|vente|vingt|20|vent|van)[,.:]?\s+(.+)$/);
    if(!match||/\b(?:et|and|ak|credit)\b/.test(match[2]))return null;
    const body=match[2],cmd=parseVoice("vends "+body);
    const products=(typeof posCatalog==="undefined"?catalog():posCatalog)
      .filter(p=>p.business_id===business&&p.is_active!==false);
    const full=spokenName(body),item=cmd?.kind==="sale"?spokenName(cmd.name):null;
    const choices=[];
    for(const p of products){
      const name=spokenName(p.name);
      if(!name)continue;
      if(name===full)choices.push({p,qty:1});
      if(name===item)choices.push({p,qty:cmd.qty});
    }
    if(!choices.length)return null;
    const exact=choices.filter(({p,qty})=>norm(p.name)===body||
      (cmd?.qty===qty&&norm(p.name)===cmd.name));
    const hits=exact.length?exact:choices;
    if(hits.length!==1)return {error:t("Plusieurs produits possibles. Précise le nom et la quantité.","Several matches. Specify the name and quantity.","Am na ay mbir yu niroo. Waxal tur bi ak lim bi.")};
    const {p,qty}=hits[0];
    if(/^(vend|vends|vendre|vente)$/.test(match[1])&&cmd?.kind==="sale"&&norm(p.name)===cmd.name)return null;
    const text="Vends "+qty+" "+p.name;
    const order=voiceBasket(text);
    if(order.error||order.id!==p.id)return {error:order.error||t("Vérifie le produit.","Check product.","Seetal mbir mi.")};
    return {text,id:p.id,qty,message:order.message};
  }
  // Build all lines before changing the live cart, including repeated items.
  function voiceBasket(raw){
    const error=t("Vérifie le stock et le prix.","Check stock and price.","Seetal stok bi ak njëg bi.");
    const invalid=t("Précise chaque quantité et produit.","Specify each quantity and item.","Waxal lim bi ak turu mbir mi.");
    if(!micAllowed()||!raw||raw.length>240)return {error:invalid};
    const lines=wolofAmounts(raw).split(/\s+(?:et|and|ak)\s+/i);
    const draft=new Map(posCart),added=[],products=catalog().filter(p=>p.business_id===business&&p.is_active!==false);
    for(const [i,line] of lines.entries()){
      const cmd=parseVoice(i?'vends '+line:line);
      if(cmd?.kind!=="sale")return {error:invalid};
      const key=s=>norm(s).replace(/[’']/g," ").replace(/\s+/g," ").trim();
      const matches=products.filter(p=>[key(p.name),key(p.name)+"s"].includes(cmd.name));
      if(matches.length!==1)return {error:matches.length?t("Plusieurs résultats. Précise le nom.","Multiple matches. Specify the name.","Am na ay tur yu niroo."):t("Produit absent ou épuisé.","Missing or out of stock.","Amul ci stok bi.")};
      const p=matches[0],prior=draft.get(p.id),price=Number(p.price),quantity=(prior?.quantity??0)+cmd.qty;
      if(!p.id||!Number.isSafeInteger(price)||price<=0||!Number.isSafeInteger(quantity)||quantity>1e6||
         !Number.isFinite(Number(p.stock))||quantity>Number(p.stock)||(prior&&prior.price!==price))return {error};
      draft.set(p.id,{id:p.id,name:p.name,quantity,price});
      added.push({id:p.id,label:cmd.qty+" × "+p.name});
    }
    const sum=[...draft.values()].reduce((n,p)=>n+p.quantity*p.price,0);
    if(draft.size>100||!Number.isSafeInteger(sum)||sum<=0||sum>999999999999)return {error};
    return {draft,id:added.at(-1).id,message:added.map(a=>a.label).join(" + ")+" · "+t("Total","Total","Mboolem")+" "+money(sum)};
  }
  function applyVoice(raw){
    const order=voiceBasket(raw);
    if(order.error||!micAllowed())return order;
    for(const [id,row] of order.draft)posCart.set(id,row);
    selected=order.id;review=true;revealVoice=true;page=0;
    el("Query").value="";
    notice();setMessage("posStatus","");
    drawPos();render();
    if(!el("Message").textContent)notice("✓ "+order.message);
    return order;
  }
  function stockCommand(cmd){
    if(!["owner","manager"].includes(active()?.role)||getEffectiveSubscriptionPlan()!=="premium"||!purchaseAllowed())return {error:t("Accès refusé","Access denied","Amul ndigal")};
    const key=name=>norm(name).replace(/[’']/g," ").replace(/\s+/g," ").trim();
    const items=purchaseCatalog.filter(p=>p.business_id===currentBusinessId&&p.is_active!==false&&p.sync_status!=="rejected");
    const matches=items.filter(p=>key(p.name)===key(cmd.name)||cmd.kind==="restock"&&key(p.name)+"s"===key(cmd.name));
    const draft=t("Termine le formulaire en cours avant de continuer.","Finish the open form first.","Jeexalal kayit bi ubbeeku.");
    if(cmd.kind==="product"){
      if(matches.length)return {error:t("Ce produit existe déjà. Utilise le réapprovisionnement.","Already exists. Restock it instead.","Mbir mi am na. Yokk ci stok bi.")};
      if(editingProductId||productSaving||["productName","productCost","productPrice","productStock","productBarcode"].some(id=>$(id)?.value.trim()))return {error:draft};
      return {cmd,summary:[cmd.name,t("Achat","Cost","Jënd")+" · "+money(cmd.cost),t("Vente","Price","Jaay")+" · "+money(cmd.price),t("Stock","Stock","Stok")+" · "+(cmd.stock??"—")].join("\n")};
    }
    if(matches.length!==1)return {error:t("Produit introuvable ou ambigu. Précise son nom.","Missing or ambiguous item.","Leeralal turu mbir mi.")};
    if(purchaseBusy||!$("purchasePanel").hidden)return {error:draft};
    const p=matches[0],cost=cmd.cost??Number(p.cost);
    if(!p.id||!Number.isSafeInteger(cost)||cost<0||cost>1e9||!Number.isSafeInteger(cost*cmd.qty))return {error:t("Vérifie le prix d’achat.","Check unit cost.","Seetal njëgug jënd.")};
    return {cmd,id:p.id,cost,summary:p.name+" · +"+cmd.qty+" × "+money(cost)+" = "+money(cost*cmd.qty)};
  }
  function fillStock(order,fromProducts,exit){
    const create=order.cmd.kind==="product";
    const nav=document.querySelector('[data-view="products"]');
    if(!fromProducts&&(!nav||nav.disabled||nav.hidden))return;
    exit();
    if(!fromProducts){
      dlg.close();
      nav.dataset.voiceDraft=create?"create":"purchase";
      try{nav.click()}finally{delete nav.dataset.voiceDraft}
    }
    if(!$("view-products").classList.contains("active"))return;
    if(create){
      const {name,price,cost,stock}=order.cmd;
      $("productName").value=name;
      $("productPrice").value=String(price);
      $("productCost").value=String(cost);
      $("productStock").value=stock==null?"":String(stock);
      setMessage("productMessage",t("Vérifie puis enregistre le produit.","Review and save the product.","Seetal te denc mbir mi."));
      window.dispatchEvent(new Event("sama:edit-product"));
      $("productForm").scrollIntoView({block:"start"});
    }else{
      window.dispatchEvent(new Event("sama:voice-purchase"));
      openPurchase(order.id,false,{quantity:order.cmd.qty,cost:order.cost});
    }
  }
  // Read only existing reports. Never send a report request to the cart parser.
  function reportKind(raw){
    const q=norm(raw);
    if(!/\b(rapport[s]?|reports?|rapooru?|raporu?|bilan)\b/.test(q))return null;
    for(const [kind,re] of [
      ["semiannual",/semestr|semi.?annual|half.year|juro?om.benn[i]? weer/],
      ["quarterly",/trimestr|quarter|netti? weer/],["annual",/annuel|annual|year|at mi/],
      ["monthly",/mensuel|mois|month|weer/],["weekly",/hebdo|semaine|week|ayu.?bes/],
      ["yesterday",/hier|yesterday|demb/],["today",/aujourd|today|tey/],
      ["daily",/journalier|jour|daily|bes/]
    ])if(re.test(q))return kind;
    return "ask";
  }
  async function reportSummary(kind,operator,shop){
    const daily=["today","yesterday","daily"].includes(kind);
    if(kind==="ask")return t("Précise la période, par exemple « dernier rapport mensuel ».","Specify a period, e.g. latest monthly report.","Waxal weer wi walla bés bi.");
    if(operator.role==="cashier"&&!daily)return t("Seuls les rapports journaliers sont accessibles.","Daily reports only.","Rapooru bés bi rekk.");
    const api=window.SamaFeatures;
    const rows=await (daily?api.getDailyReports():kind==="weekly"?api.getWeeklyReports():api.getPeriodicReports());
    const end=r=>daily?r.business_date:kind==="weekly"?r.week_end:r.period_end;
    const target=["today","yesterday"].includes(kind)?new Date(Date.now()-(kind==="today"?0:86400000)).toISOString().slice(0,10):null;
    const r=rows.filter(x=>x.business_id===shop&&end(x)&&(!target||end(x)===target)&&
      (daily||kind==="weekly"||x.report_type===kind)).sort((a,b)=>String(end(b)).localeCompare(String(end(a))))[0];
    if(!r)return t("Aucun rapport disponible pour cette période.","No report available for this period.","Amul rapoor ci diir bi.");
    const snap=r.snapshot?.snapshot||r.snapshot||{};
    const data={...snap,...r,...(r.snapshot?.totals||snap.totals||{})};
    const start=r.period_start||r.week_start||end(r);
    const lines=[start===end(r)?start:start+" → "+end(r)];
    if(r.net_recalculated)lines.push(t("Archive · ventes nettes recalculées","Archive · recalculated net sales","Dencukaay · waññaat nañu njaay yi"));
    if(r.local_pending)lines.push(t("Provisoire","Provisional","Bii du bu mujj bi"));
    if(r.status==="incomplete")lines.push(t("Incomplet","Incomplete","Matul"));
    const line=(label,v)=>{if(v!=null&&v!==""&&Number.isFinite(Number(v)))lines.push(label+" · "+money(v))};
    line(t("Ventes","Sales","Jaay"),data.sales_total??data.total_sales);
    line(t("Ventes nettes","Net sales","Jaay yi des"),data.net_sales_total);
    if(operator.role!=="cashier"){
      line(t("Dépenses","Expenses","Génne"),data.expenses_total);
      line(t("Bénéfice net","Net profit","Ndam li des"),data.net_profit);
    }
    if(!lines.some(x=>x.includes(" · ")))lines.push(t("Montants indisponibles","Amounts unavailable","Xaalis bi feeñul"));
    return lines.join("\n");
  }
  function microphone(fromProducts=false){
    const operator=active(),shop=currentBusinessId;
    const check=()=>fromProducts?operator===active()&&shop===currentBusinessId&&["owner","manager"].includes(operator?.role)&&getEffectiveSubscriptionPlan()==="premium"&&purchaseAllowed()&&$("view-products").classList.contains("active")&&!$("appShell").classList.contains("hidden"):micAllowed();
    if(panel||!check())return;
    const {d,add,live}=sheet("🎙️ SAMA · Premium",check);
    const valid=()=>live()&&check()&&!document.hidden;
    if(!fromProducts)add("p",t("Vérifie le panier avant d’encaisser.","Check the cart before charging.","Seetal pañe bi bala ngay fey."));
    const example=t("Vends deux croissants et un lait","Sell two croissants and one milk","Jaayal ñaar croissant ak benn meew");
    const product=t("Ajoute un produit fromage, achat 100, vente 150, stock 10","Add product cheese cost 100 price 150 stock 10","Yokkal mbir fromage njëgug jënd 100 njëgug jaay 150 stock 10");
    const restock=t("Ajoute 20 croissants au stock","Add 20 croissants to stock","Yokkal 20 croissant ci stok bi");
    const examples=add("details","");
    add("summary",t("Exemples de commandes","Command examples","Misaali ndigal yi"),examples);
    add("p",[...(!fromProducts?[example]:[]),...(operator.role==="cashier"?[]:[product,restock])].map(x=>"« "+x+" »").join("\n"),examples);
    if(!fromProducts&&operator.role!=="cashier")add("small",t("Dépense de 2 000 pour le transport · Donne trois croissants à crédit à Moussa · Moussa a remboursé 5 000","Expense of 2000 for transport · Give three croissants on credit to Moussa · Moussa repaid 5000","Génne 2000 ci transport · Jaayal nett croissant ci bor ngir Moussa · Moussa fey na 5000"),examples);
    if(!fromProducts)add("small",operator.role==="cashier"?t("📊 Rapport du jour","📊 Today’s report","📊 Rapooru tey"):t("📊 Rapport du jour · Dernier rapport mensuel","📊 Today’s report · Latest monthly report","📊 Rapooru tey · Rapooru weer wi"),examples);
    const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;
    const fallback=t("Tape la commande au clavier.","Type the command.","Bindal ndigal bi ci klawiye bi.");
    const connection=add("small","");
    connection.setAttribute("role","status");
    connection.className="qs-network";
    const start=add("button",""),field=add("textarea",""),read=add("button",t("Ajouter au panier ou voir la fiche","Add to cart or preview product","Yokk ci pañe bi walla seet mbir mi")),result=add("output","");
    if(fromProducts||operator.role!=="cashier")read.textContent=t("Vérifier","Review","Seetal");
    const prepare=add("button",t("Ouvrir le formulaire","Open form","Ubbi kayit bi"));
    prepare.hidden=true;
    const shortcuts=add("div","");shortcuts.className="qs-shortcuts";
    d.insertBefore(shortcuts,field);
    function shortcut(label,prefix){
      const button=add("button",label,shortcuts);
      button.onclick=()=>{
        if(!valid()||engine)return;
        if(field.value.trim()&&!confirm(t("Remplacer la commande en cours ?","Replace this command?","Soppi ndigal bi?")))return;
        field.value=prefix;
        field.oninput();
        field.focus();
        field.setSelectionRange(prefix.length,prefix.length);
      };
    }
    if(fromProducts){
      shortcut(t("Produit","Product","Mbir"),t("Ajoute un produit ","Add product ","Yokkal mbir "));
      shortcut(t("Stock","Stock","Stok"),t("Ajoute ","Add ","Yokkal "));
    }else{
      shortcut(t("Vente","Sale","Jaay"),t("Vends ","Sell ","Jaayal "));
      shortcut(t("Rapport","Report","Rapoor"),t("Rapport du jour","Today’s report","Rapooru tey"));
      if(operator.role!=="cashier")shortcut(t("Dépense","Expense","Génne"),t("Dépense de ","Expense of ","Génne "));
    }
    field.rows=2;field.maxLength=240;field.placeholder=fromProducts?restock:example;field.setAttribute("aria-label",t("Commande","Command","Ndigal"));
    result.setAttribute("role","status");d.classList.add("qs-mic");
    const listen=add("button",t("🔊 Écouter le rapport","🔊 Listen to report","🔊 Déglu rapoor bi"));
    listen.hidden=true;
    let revision=0;
    function clearReport(){
      revision++;
      if(!listen.hidden)window.speechSynthesis?.cancel();
      listen.hidden=true;
    }
    listen.onclick=()=>{
      if(!valid()||listen.hidden)return;
      const u=new SpeechSynthesisUtterance(result.textContent);
      u.voice=localVoice();if(!u.voice)return;
      u.lang=u.voice.lang;window.speechSynthesis.cancel();window.speechSynthesis.speak(u);
    };
    d.addEventListener("close",clearReport);
    let engine=null,timer;
    function updateNetwork(){
      const mode=speechMode(Engine);
      if(engine&&mode!=="browser"&&!engine.processLocally){reset();result.textContent=fallback}
      start.hidden=mode==="keyboard";
      connection.dataset.offline=String(!voiceOnline());
      connection.textContent=mode==="browser"?t("Le navigateur peut envoyer la voix à son service de dictée.","Your browser may send audio to its speech service.","Navigatër bi mën na yónnee sa baat."):
        mode==="local"?t("Hors ligne · Micro local si la langue est installée.","Offline · Local speech if the language is installed.","Internet amul · Mikro bi mën na dox su làkk wi nekk ci telefon bi."):
        (voiceOnline()?"":t("Hors ligne · ","Offline · ","Internet amul · "))+fallback;
    }
    const networkEvents=["online","offline","sama:reconnected","sama:disconnected"];
    networkEvents.forEach(name=>window.addEventListener(name,updateNetwork));
    d.addEventListener("close",()=>networkEvents.forEach(name=>window.removeEventListener(name,updateNetwork)));
    updateNetwork();
    function reset(){
      const old=engine;engine=null;clearTimeout(timer);
      try{old?.abort()}catch{}
      field.disabled=read.disabled=false;
      start.textContent=t("🎙️ Parler","🎙️ Speak","🎙️ Wax");
    }
    function exit(){reset();if(d.open)d.close()}
    const hide=()=>{if(document.hidden)exit()};
    document.addEventListener("visibilitychange",hide);
    window.addEventListener("pagehide",exit);
    d.addEventListener("close",()=>{reset();document.removeEventListener("visibilitychange",hide);window.removeEventListener("pagehide",exit)});
    reset();
    const normalLabel=read.textContent;
    let proposed=null;
    function clearSuggestion(){proposed=null;read.textContent=normalLabel}
    function suggest(choice){
      prepare.hidden=true;
      if(choice.error){result.textContent=choice.error;return}
      proposed=choice;
      field.value=choice.text;
      read.textContent=t("Confirmer l’ajout","Confirm addition","Dëggal yokk bi");
      result.textContent=t("Vérifie avant d’ajouter","Check before adding","Seetal bala ngay yokk")+" · "+choice.message;
      result.scrollIntoView?.({block:"nearest"});
    }
    field.oninput=()=>{clearSuggestion();clearReport();prepare.hidden=true;result.textContent=""};
    read.onclick=()=>{
      if(!valid())return exit();
      if(engine||read.disabled)return;
      clearReport();
      const raw=field.value.trim();
      const kind=!fromProducts&&reportKind(raw);
      if(kind){
        prepare.hidden=true;
        const request=revision;
        result.textContent=t("Recherche…","Loading…","Xaaral…");
        reportSummary(kind,operator,shop).then(text=>{
          if(request!==revision||!valid()||operator!==active()||shop!==currentBusinessId)return;
          result.textContent=(voiceOnline()?"":t("Copie locale","Local copy","Denc ci telefon bi")+"\n")+text;
          listen.hidden=!localVoice();
          result.scrollIntoView?.({block:"nearest"});
        }).catch(()=>{if(request===revision&&valid())result.textContent=voiceOnline()?t("Rapport indisponible.","Report unavailable.","Rapoor bi feeñul."):t("Rapport absent de cet appareil. Reconnecte-toi pour le charger.","Report not saved here. Reconnect to load it.","Rapoor bi nekkul fii. Jokkal ci internet.")});
        return;
      }
      prepare.hidden=true;
      const cmd=parseVoice(raw);
      if(["product","restock"].includes(cmd?.kind)){
        const order=stockCommand(cmd);
        result.textContent=order.error||order.summary;
        if(order.error)return;
        prepare.hidden=false;
        prepare.onclick=()=>{
          if(!valid())return exit();
          if(engine||prepare.hidden||field.value.trim()!==raw)return;
          const fresh=stockCommand(cmd);
          if(fresh.error||fresh.id!==order.id||fresh.summary!==order.summary){read.onclick();return}
          fillStock(fresh,fromProducts,exit);
        };
        prepare.scrollIntoView?.({block:"nearest"});
        return;
      }
      if(fromProducts){result.textContent=t("Précise le produit et les quantités.","Specify the product and quantities.","Leeralal mbir mi ak lim bi.");return}
      const action=financeVoice(raw);
      if(action){
        const draft=financeDraft(action);
        result.textContent=draft.error||draft.summary;
        if(draft.error)return;
        prepare.hidden=false;
        prepare.onclick=()=>{
          if(!valid()||engine||prepare.hidden||raw!==field.value.trim())return;
          const fresh=financeDraft(action);
          if(fresh.error||fresh.summary!==draft.summary||fresh.items!==draft.items)return read.onclick();
          prepare.hidden=true;
          if(action.kind==="expense"){
            const nav=document.querySelector('[data-view="expenses"]');
            if(!nav||nav.disabled||nav.hidden)return;
            exit();dlg.close();nav.click();
            if(!$("view-expenses").classList.contains("active")||shop!==currentBusinessId||operator!==active())return;
            $("expenseName").value=action.name;
            $("expenseAmount").value=String(action.amount);
            $("expenseForm").scrollIntoView({block:"start"});
          }else if(action.kind==="credit"){
            if(!multi||!el("Credit"))return;
            const order=applyVoice(action.basket);
            if(order.error){result.textContent=order.error;return}
            exit();el("Credit").onclick(null,action.name);
          }else{
            exit();window.SamaOpenCredits(null,{...action,check:()=>micAllowed()&&operator===active()&&shop===currentBusinessId});
          }
        };
        prepare.scrollIntoView?.({block:"nearest"});
        return;
      }
      if(proposed&&proposed.text===raw){
        const current=voiceBasket(raw);
        if(current.error||current.id!==proposed.id||current.message!==proposed.message){
          clearSuggestion();
          result.textContent=current.error||t("Le panier a changé. Vérifie la commande.","Cart changed. Check the command.","Seetal pañe bi.");
          return;
        }
      }else{
        const choice=saleSuggestion(raw);
        if(choice)return suggest(choice);
      }
      const order=applyVoice(raw);
      if(order.error){result.textContent=order.error;return}
      read.disabled=true;
      exit();
    };
    start.onclick=()=>{
      if(!valid())return exit();
      prepare.hidden=true;
      clearReport();
      clearSuggestion();
      if(engine){reset();result.textContent="";return}
      const fail=()=>{reset();result.textContent=t("Micro ou langue indisponible. ","Microphone or language unavailable. ","Mikro walla làkk bi doxul. ")+fallback};
      try{
        window.speechSynthesis?.cancel();
        updateNetwork();
        const mode=speechMode(Engine);
        if(mode==="keyboard"){field.focus();return}
        const r=engine=new Engine();
        if(mode==="local"){
          r.processLocally=true;
          if(r.processLocally!==true)return fail();
        }
        r.lang=({fr:"fr-FR",en:"en-US",wo:"wo-SN"})[lang()]||"fr-FR";
        r.continuous=false;r.interimResults=false;r.maxAlternatives=4;
        field.disabled=read.disabled=true;
        start.textContent=t("⏹ Arrêter","⏹ Stop","⏹ Taxawal");
        result.textContent=t("Je t’écoute…","Listening…","Maa ngi lay déglu…");
        r.onresult=e=>{
          if(engine!==r)return;
          if(!voiceOnline()&&!r.processLocally)return fail();
          if(!valid())return exit();
          const line=e.results?.[e.resultIndex||0];
          if(!line?.isFinal)return;
          const text=line[0]?.transcript?.trim();
          if(!text||text.length>240)return fail();
          reset();field.value=text;
          if(!fromProducts&&!financeVoice(text)&&!reportKind(text)){
            const primary=saleSuggestion(text);
            if(primary)return suggest(primary);
            if(/^(?:20|vingt|vent|van|vends?|vendre|vente)\b/i.test(text)&&voiceBasket(text).error){
              for(let i=1;i<Math.min(4,line.length);i++){
                const alternative=line[i]?.transcript?.trim();
                if(!alternative||alternative.length>240)continue;
                const choice=saleSuggestion(alternative);
                if(choice?.text)return suggest(choice);
              }
            }
          }
          read.onclick();
        };
        r.onerror=r.onend=()=>{if(engine===r)fail()};
        timer=setTimeout(()=>{if(engine===r)fail()},15000);
        r.start();
      }catch{fail()}
    };
  }
  function announce(message){
    if(!voice)return;
    const speech=window.speechSynthesis;
    const local=localVoice();
    if(!local)return;
    speech.cancel();
    const u=new SpeechSynthesisUtterance(message);
    u.voice=local;u.lang=local.lang;speech.speak(u);
  }
  function notice(text="",error=false){
    el("Message").textContent=text;
    el("Message").classList.toggle("warn",error);
    if(text)announce(text);
  }
  function layout(){
    if(!dlg.open)return;
    const v=window.visualViewport;
    const h=Math.floor(v?.height||innerHeight);
    dlg.style.setProperty("--height",h+"px");
    dlg.style.setProperty("--top",(v?.offsetTop||0)+"px");
    dlg.classList.toggle("compact",h<520);
    dlg.classList.toggle("tiny",h<346);
    grid();
  }
  let revealVoice=false;
  function grid(){
    const box=el("Grid");
    const query=norm(el("Query").value);
    const items=review?cart():ranked(catalog(),favorites).filter(p=>norm(p.name).includes(query));
    const cols=box.clientWidth>=530?3:box.clientWidth<260?1:2;
    const rows=Math.max(1,Math.floor((box.clientHeight+8)/(dlg.classList.contains("compact")?63:95)));
    const size=rows*cols;
    if(revealVoice&&review){page=Math.floor(items.findIndex(p=>p.id===selected)/size);revealVoice=false}
    const pages=Math.max(1,Math.ceil(items.length/size));
    page=Math.max(0,Math.min(page,pages-1));
    box.style.gridTemplateColumns="repeat("+cols+",minmax(0,1fr))";
    box.style.gridTemplateRows="repeat("+rows+",minmax(0,1fr))";
    box.textContent="";
    const quantities=new Map(cart().map(r=>[r.id,r.quantity]));
    for(const item of items.slice(page*size,(page+1)*size)){
      const b=document.createElement("button");
      b.type="button";b.dataset.id=item.id;
      const qty=quantities.get(item.id)||0;
      b.setAttribute("aria-pressed",String(selected===item.id));
      b.disabled=busy;
      b.innerHTML=icon(picture(item.name))+"<b></b><strong></strong><small></small>";
      b.querySelector("b").textContent=(!review&&favorites.has(item.id)?"⭐ ":"")+item.name;
      b.querySelector("strong").textContent=money(item.price*(review?qty:1));
      b.querySelector("small").textContent=qty?"×"+qty: "＋";
      b.setAttribute("aria-label",(favorites.has(item.id)?t("Favori, ","Favorite, ","Li ma gën a bëgg, "):"")+item.name+", "+money(item.price)+", ×"+qty);
      box.append(b);
    }
    if(!items.length)box.textContent=review?t("Panier vide","Empty cart","Panier bi dafa féex"):
      t("Aucun produit en stock","No products in stock","Amul ci stok bi");
    el("Prev").disabled=busy||!page;
    el("Next").disabled=busy||page+1>=pages;
    el("Page").textContent=(page+1)+" / "+pages;
  }
  function render(){
    if(!same()){dlg.close();return}
    const lines=cart(),line=lines.find(r=>r.id===selected)||lines[lines.length-1];
    selected=line?.id;
    const sum=total();
    const cash=posPaymentState(sum,el("Method").value,multi?el("Received").value:"");
    const invalid=lines.some(r=>{
      const p=find(r.id);
      return !Number.isSafeInteger(r.quantity)||r.quantity<=0||!p||Number(p.price)!==r.price||r.quantity>Number(p.stock);
    });
    el("Cart").textContent=review?"📦 "+t("Produits","Products","Mbir yi"):"🛒 "+lines.length;
    el("Cart").setAttribute("aria-pressed",String(review));
    el("Title").textContent=line?line.name:t("Choisir un produit","Pick an item","Tànnal benn mbir");
    el("Qty").value=line?.quantity||0;
    el("Qty").disabled=el("Minus").disabled=busy||!line;
    el("Plus").disabled=busy||!line||line.quantity>=Number(find(selected)?.stock);
    if(el("Credit")){
      el("Credit").disabled=busy||invalid||sum>999999999999;
      el("Credit").textContent="📒 "+(lines.length?t("À crédit","On credit","Ci bor"):t("Crédits","Credit","Bor"));
      el("Credit").style.background="#ffe5a1";
    }
    if(el("Mic"))el("Mic").disabled=busy;
    el("Favorite").disabled=el("Voice").disabled=busy;
    if(el("Scan"))el("Scan").disabled=busy;
    el("Pay").disabled=busy||!lines.length||!cash.valid||invalid;
    el("Pay").querySelector("b").textContent=busy?"…":t("Encaisser","Charge","Fey");
    el("Pay").querySelector("strong").textContent=money(sum);
    el("Pay").setAttribute("aria-label",el("Pay").querySelector("b").textContent+" "+sum+" FCFA");
    el("Page").setAttribute("aria-live","polite");
    el("Cash").hidden=!multi||el("Method").value!=="cash";
    el("Change").textContent=cash.valid?"↩ "+money(cash.change):"—";
    el("Exit").disabled=el("Back").disabled=el("Query").disabled=el("Cart").disabled=el("Method").disabled=el("Received").disabled=busy;
    if(invalid&&!busy)notice(t("Prix ou stock modifié. Retirez le produit.","Price or stock changed. Remove item.","Dindi mbir mi, njëg walla stok soppeeku na."),true);
    grid();
  }
  function change(id,n){
    if(!same()||busy||registerBusy||posBusy)return;
    const p=find(id);
    if(!Number.isSafeInteger(n)||n<0||n>1000000||(n&&(!p||n>Number(p.stock)||!Number.isSafeInteger(Number(p.price))||Number(p.price)<=0))){
      render();notice(t("Vérifiez le stock et la quantité","Check stock and quantity","Seetal stok bi ak lim bi"),true);return;
    }
    notice();
    if(multi){
      setMessage("posStatus","");
      changePos(id,n);
      if($("posStatus").textContent)notice($("posStatus").textContent,true);
    }else{
      originalProduct=n?{id,name:p.name,price:Number(p.price),quantity:n}:null;
      initialPrice=originalProduct?.price;
      $("saleProduct").value=originalProduct?.id||"";
      $("saleProductSearch").value=originalProduct?.name||"";
      $("saleQty").value=n||1;
    }
    selected=id;
    if(!cart().length)review=false;
    render();
    if(!el("Message").textContent)announce((p?.name||"")+", "+n+t(", total ",", total ",", mboolem ")+total()+t(" francs"," francs"," faraŋ"));
  }
  // Reuse the existing cart controls and status area without changing layout.
  window.SamaQuickScan=(id,error)=>{
    if(!same()||!multi||busy||posBusy||registerBusy)return;
    if(error)return notice(error,true);
    const p=find(id);
    if(!p)return notice(t("Produit indisponible.","Product unavailable.","Produi bi amul."),true);
    review=false;page=0;el("Query").value="";
    change(id,(posCart.get(id)?.quantity||0)+1);
    if(!el("Message").textContent)notice("✓ "+p.name+" × "+posCart.get(id)?.quantity+" · "+t("Ajouté au panier","Added to cart","Yokk na ci pañe bi"));
  };
  async function charge(event){
    if(!same()||busy||registerBusy||posBusy)return;
    if(document.activeElement===el("Qty"))el("Qty").blur();
    render();
    if(el("Pay").disabled)return;
    const version=session, destination=status(),amount=total(),items=JSON.stringify(cart());
    payment().value=el("Method").value;
    if(multi){$("posReceived").value=el("Received").value;posChange()}
    else{
      $("saleProduct").value=originalProduct.id;
      $("saleQty").value=originalProduct.quantity;
    }
    let reset=false;
    const markReset=()=>{reset=true};
    $("saleForm").addEventListener("reset",markReset);
    busy=true;notice();setMessage(destination,"");render();
    try{
      await guardRegisterAction(async e=>{
        if(version!==session||!same()||amount!==total()||items!==JSON.stringify(cart())||
           cart().some(r=>Number(find(r.id)?.price)!==r.price||r.quantity>Number(find(r.id)?.stock)))
          throw Error(t("Vérifiez le panier","Check cart","Seetal panier bi"));
        await (multi?submitPos:addSale)(e);
      },destination,true)(event);
    }finally{
      $("saleForm").removeEventListener("reset",markReset);
      busy=false;
      if(version===session&&same()){
        const message=$(destination).textContent;
        const cleared=multi?!posCart.size:reset;
        if(cleared){
          if(!multi){$("saleProduct").value="";$("saleProductSearch").value="";}
          selected=initialPrice=originalProduct=null;page=0;review=false;
          el("Query").value="";el("Received").value="";el("Method").value=payment().value;
        }
        const error=!cleared||$(destination).style.color==="rgb(180, 35, 24)";
        notice((error?"⚠ ":"✓ "+money(amount)+" · ")+message,error);
        render();
      }else if(dlg.open)dlg.close();
    }
  }
  function open(){
    if(dlg.open||busy||!permitted())return;
    session++;person=active();business=currentBusinessId;plan=getEffectiveSubscriptionPlan();
    favorites=readFavorites();multi=posAllowed();page=0;review=false;voice=false;selected=initialPrice=originalProduct=null;
    const previous=find($("saleProduct").value);
    if(!multi&&previous&&$("saleProductSearch").value===previous.name){
      initialPrice=Number(previous.price);
      originalProduct={id:previous.id,name:previous.name,price:initialPrice,quantity:Number($("saleQty").value)};
    }
    dlg.setAttribute("aria-label",label());
    dlg.innerHTML=`
      <header>
        <button type="button" id="qsExit" autofocus>‹ ${t("Menu","Menu","Menu")}</button>
        ${window.SamaOpenCredits&&["owner","manager"].includes(person?.role)?'<button type="button" id="qsCredit">📒 '+t("Crédits","Credit","Bor")+'</button>':'<b>'+label()+'</b>'}
        <button type="button" id="qsFavorite" aria-label="${t("Favoris","Favorites","Yi ma gën a bëgg")}">⭐</button>
        <button type="button" id="qsVoice" aria-pressed="false" aria-label="${t("Écouter","Listen","Déglu")}">🔊</button>
      </header>
      <div class="qs-row">
        <button id="qsBack" type="button" aria-label="Menu">‹</button>
        <input type="search" id="qsQuery" autocomplete="off" enterkeyhint="search"
          aria-label="${t("Chercher un produit","Find product","Seet mbir")}" placeholder="🔍  ${t("Chercher","Search","Seet")}">
        <button type="button" id="qsScan" aria-label="${t("Scanner un code-barres","Scan a barcode","Jël kood bi")}"><span aria-hidden="true">📷</span> ${t("Scan","Scan","Skan")}</button>
        <button type="button" id="qsCart" aria-label="${t("Panier ou produits","Cart or products","Panier walla mbir yi")}"></button>
      </div>
      <div id="qsGrid"></div>
      <div class="qs-row qs-pages">
        <button type="button" id="qsPrev" aria-label="${t("Précédent","Previous","Bi jiitu")}">‹</button>
        ${plan==="premium"?'<button type="button" id="qsMic" aria-label="'+t("Commande vocale Premium","Premium voice command","Wax ndigal Premium")+'">🎙️</button>':""}
        <div><b id="qsPage"></b><button type="button" data-sb-pulse data-sama-user-text hidden></button></div>
        <button type="button" id="qsNext" aria-label="${t("Suivant","Next","Bi ci topp")}">›</button>
      </div>
      <div class="qs-row qs-line">
        <b id="qsTitle"></b>
        <button type="button" id="qsMinus" aria-label="${t("Retirer un","Remove one","Wàññi")}">−</button>
        <input id="qsQty" inputmode="numeric" type="number" min="0" max="1000000" aria-label="${t("Quantité","Quantity","Lim")}">
        <button type="button" id="qsPlus" aria-label="${t("Ajouter un","Add one","Yokk")}">+</button>
      </div>
      <div class="qs-row qs-payment">
        <select id="qsMethod" aria-label="${t("Paiement","Payment","Fey")}">
          <option value="cash">💵 ${t("Espèces","Cash","Xaalis")}</option>
          <option value="wave">🔵 Wave</option><option value="orange_money">🟠 Orange Money</option>
          <option value="other">${t("Autre","Other","Yeneen")}</option>
        </select>
        <div id="qsCash">
          <input id="qsReceived" type="number" min="0" inputmode="numeric" placeholder="${t("Reçu","Paid","Jot")}" aria-label="${t("Reçu, vide si exact","Cash, blank if exact","Xaalis bi nga jot")}">
          <output id="qsChange" aria-label="${t("Monnaie","Change","Weccit")}"></output>
        </div>
      </div>
      <button type="button" id="qsMessage" role="status" aria-live="polite"></button>
      <button type="button" id="qsPay"><b></b><strong></strong></button>`;
    el("Method").value=payment().value;
    el("Received").value=multi?$("posReceived").value:"";
    if(el("Credit"))el("Credit").onclick=(_event,voiceName="")=>{
      if(busy||!same()||registerBusy||posBusy)return;
      if(!cart().length)return window.SamaOpenCredits();
      const lines=cart().map(r=>({...r})),version=session;
      const check=()=>same()&&version===session&&!busy&&!registerBusy&&!posBusy&&
        JSON.stringify(cart())===JSON.stringify(lines)&&lines.every(r=>Number(find(r.id)?.price)===r.price&&Number(find(r.id)?.stock)>=r.quantity);
      window.SamaOpenCredits({lines,check,voiceName,saved(client){
        if(!check())return;
        const amount=total();
        for(const line of lines){const p=find(line.id);if(p)p.stock=Number(p.stock)-line.quantity}
        if(multi){posCart.clear();$("posReceived").value="";drawPos()}
        else{$("saleProduct").value="";$("saleProductSearch").value="";$("saleQty").value=1}
        selected=initialPrice=originalProduct=null;page=0;review=false;
        el("Query").value=el("Received").value="";
        render();notice("✓ "+t("Crédit","Credit","Bor")+" · "+client+" · "+money(amount));
      }});
    };
    el("Back").onclick=el("Exit").onclick=()=>{if(!busy)dlg.close()};
    el("Message").onclick=()=>{if(el("Message").textContent)alert(el("Message").textContent)};
    if(el("Mic"))el("Mic").onclick=()=>microphone();
    el("Favorite").onclick=chooseFavorites;
    const updateVoice=()=>{
      if(dlg.open&&!localVoice()){voice=false;el("Voice").setAttribute("aria-pressed","false")}
    };
    el("Voice").onclick=()=>{
      if(!same()||busy)return;
      if(!localVoice())return voiceHelp();
      voice=!voice;el("Voice").setAttribute("aria-pressed",String(voice));
      if(voice)announce(guide()+" "+cart().map(r=>r.name+" × "+r.quantity).join(", ")+" "+t("Total","Total","Mboolem")+" "+total()+t(" francs"," francs"," faraŋ"));
      else window.speechSynthesis?.cancel();
    };
    el("Scan").onclick=()=>{
      if(busy||!same()||posBusy||registerBusy)return notice(t("Caisse occupée. Réessayez.","Register busy. Try again.","Xaaral tuuti te jéemaat."),true);
      if(!multi)return notice(t("Scan inclus avec Business et Premium","Scan with Business or Premium","Skan ci Business ak Premium"),true);
      if(typeof window.SamaScanPhone!=="function")return notice(t("Scanner indisponible. Rouvrez l’appli.","Scanner unavailable. Reopen the app.","Tëjal te ubbiwaat aplikasiyoŋ bi."),true);
      window.SamaScanPhone().catch(()=>{if(same())notice(t("Caméra indisponible","Camera unavailable","Kamera bi doxul"),true)});
    };
    el("Query").oninput=()=>{review=false;page=0;render()};
    el("Query").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();e.target.blur()}};
    el("Cart").onclick=()=>{review=!review;page=0;el("Query").value="";render()};
    el("Prev").onclick=()=>{page--;grid()};
    el("Next").onclick=()=>{page++;grid()};
    el("Grid").onclick=e=>{
      const id=e.target.closest("button")?.dataset.id;
      if(!id||busy)return;
      const entry=cart().find(r=>r.id===id);
      if(review){selected=id;render();announce(entry?.name||"");return}
      change(id,(entry?.quantity||0)+1);
      if(selected===id&&el("Query").value){el("Query").value="";el("Query").blur();page=0;grid()}
    };
    el("Plus").onclick=()=>change(selected,Number(el("Qty").value)+1);
    el("Minus").onclick=()=>change(selected,Number(el("Qty").value)-1);
    el("Qty").onchange=()=>change(selected,el("Qty").value===""?NaN:Number(el("Qty").value));
    el("Qty").onfocus=e=>e.target.select();
    for(const input of [el("Qty"),el("Received")])input.onkeydown=e=>{
      if(e.key==="Enter"){e.preventDefault();input.blur()}
    };
    el("Method").onchange=()=>{payment().value=el("Method").value;el("Received").value="";if(multi){$("posReceived").value="";posChange()}notice();render()};
    el("Received").oninput=()=>{
      if(multi){$("posReceived").value=el("Received").value;posChange()}
      render();
      notice(Number(el("Received").value)>0&&Number(el("Received").value)<total()?t("Montant insuffisant","Not enough cash","Xaalis bi doyul"):"",true);
    };
    el("Pay").onclick=charge;
    dlg.oncancel=e=>{if(busy)e.preventDefault()};
    dlg.onclose=()=>{
      if(dlg.open)return;
      panel?.close();panel=null;
      if(voice)window.speechSynthesis?.cancel();
      window.speechSynthesis?.removeEventListener("voiceschanged",updateVoice);
      document.documentElement.classList.remove("qs-open");
      dlg.textContent="";
    };
    dlg.showModal();
    window.SamaPulse?.refresh();
    document.documentElement.classList.add("qs-open");
    window.speechSynthesis?.addEventListener("voiceschanged",updateVoice);
    updateVoice();render();layout();
    if(!multi)notice(t("Un produit par vente","One product per sale","Benn mbir ci njaay bu nekk"));
  }
  const productMic=document.createElement("button");
  productMic.type="button";productMic.hidden=true;productMic.setAttribute("data-sama-user-text","");
  productMic.onclick=()=>microphone(true);
  $("productForm")?.prepend(productMic);
  function updateMic(){
    productMic.hidden=!(["owner","manager"].includes(active()?.role)&&getEffectiveSubscriptionPlan()==="premium"&&purchaseAllowed());
    productMic.style.display=productMic.hidden?"none":"";
    productMic.textContent="🎙️ "+t("Dicter un produit ou un achat","Dictate a product or purchase","Wax mbir walla jënd");
  }
  window.addEventListener("sama:inventory-ready",updateMic);
  window.addEventListener("sama:profile-changed",()=>{productMic.hidden=true;productMic.style.display="none";panel?.close()});
  $("language")?.addEventListener("change",updateMic);
  launcher.onclick=open;
  const mobile=window.matchMedia("(max-width: 900px), (pointer: coarse)");
  document.querySelectorAll('[data-view="sales"]').forEach(b=>b.addEventListener("click",()=>{
    launcher.textContent="🛒 "+label();
    if(mobile.matches)requestAnimationFrame(open);
  }));
  new MutationObserver(()=>{
    if(dlg.open&&!same())dlg.close();
    const hide=!permitted();if(launcher.hidden!==hide)launcher.hidden=hide;
  }).observe($("appShell"),{attributes:true,subtree:true,attributeFilter:["class","hidden"]});
  new MutationObserver(()=>{if(dlg.open&&!busy)render()}).observe($("saleProductResults"),{childList:true});
  window.addEventListener("sama:profile-changed",()=>{session++;if(dlg.open)dlg.close()});
  window.addEventListener("resize",layout);
  window.visualViewport?.addEventListener("resize",layout);
  window.visualViewport?.addEventListener("scroll",layout);
})();
