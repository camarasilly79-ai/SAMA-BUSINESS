"use strict";
(()=>{
  const tr=(fr,en,wo)=>({en,wo}[$("language")?.value]||fr);
  const profile=()=>window.SamaStaffSession?.getActiveProfile?.();
  const labels={
    products:()=>tr("Produits","Products","Mbir yi"),
    expenses:()=>tr("Dépenses","Expenses","Génne"),
    cash:()=>tr("Caisse","Register","Kese"),
    catalog:()=>tr("Chercher","Search","Seet"),
    create:()=>tr("Ajouter","Add","Yokk"),
    history:()=>tr("Historique","History","Jaar-jaar"),
    expense:()=>tr("Dépense","Expense","Génne")
  };
  function filters(){
    const f=$("compactFilters");
    if(!f)return;
    const count=[...f.querySelectorAll("input,select")].filter(n=>n.value).length;
    f.querySelector("summary").textContent="🔎 "+tr("Filtres","Filters","Tànn")+(count?" · "+count:"");
  }
  $("compactFilters")?.addEventListener("input",filters);
  $("clearReportFilters")?.addEventListener("click",()=>setTimeout(filters,0));
  $("language")?.addEventListener("change",filters);
  document.querySelector('[data-view="reports"]')?.addEventListener("click",filters);
  filters();
  if(!window.HTMLDialogElement?.prototype.showModal)return;
  const modal=document.createElement("dialog");
  modal.id="mobileTools";
  const panel=id=>$(id).closest(".panel");
  const controls={
    products:[["catalog","🔍",panel("catalogSearch")],["create","＋",panel("productForm")]],
    expenses:[["expense","💸",panel("expenseForm")],["history","🕘",panel("expensesList")]],
    cash:[["status","",panel("cashStatus")],["opening","",panel("openCashForm")],["closing","",panel("closeCashForm")]]
  };
  let context=null;
  const formIcons={productName:"📦",productPrice:"🏷️",productCost:"🛍️",productStock:"🔢",expenseName:"📝",expenseAmount:"💵",expensePayment:"💳",openingAmount:"💵",countedAmount:"💰"};
  for(const [id,icon] of Object.entries(formIcons)){
    const input=$(id),label=document.querySelector('label[for="'+id+'"]');
    if(input.type==="number")input.inputMode="numeric";
    if(label)label.dataset.symbol=icon;
  }
  function paginate(reset=false){
    if(!context?.pager)return;
    const {pager,key}=context;
    const list=key==="catalog"?$("productsList"):key==="history"?$("expensesList"):null;
    pager.hidden=!list;
    if(!list)return;
    if(reset)context.page=0;
    const entries=Array.from(list.children).filter(n=>n.classList.contains("record")&&!n.hidden);
    const step=key==="catalog"?10:Math.max(1,Math.floor(list.clientHeight/115));
    const pages=Math.max(1,Math.ceil(entries.length/step));
    context.page=Math.max(0,Math.min(context.page,pages-1));
    const start=context.page*step;
    entries.forEach((n,i)=>n.classList.toggle("mt-skip",i<start||i>=start+step));
    pager.hidden=pages===1;
    pager.firstElementChild.disabled=!context.page;
    pager.lastElementChild.disabled=context.page===pages-1;
    pager.querySelector("b").textContent=(context.page+1)+" / "+pages;
    list.scrollTop=0;
  }
  function size(){
    if(!context)return;
    const v=window.visualViewport;
    modal.style.setProperty("--mh",(v?.height||innerHeight)+"px");
    modal.style.setProperty("--mt",(v?.offsetTop||0)+"px");
    modal.classList.toggle("short",(v?.height||innerHeight)<480);
    paginate();
  }
  function valid(){
    return context&&context.person===profile()&&context.business===currentBusinessId&&
      context.view.classList.contains("active")&&!context.view.hidden&&!$("appShell").hidden&&
      !$("appShell").classList.contains("hidden");
  }
  function exit(){
    if(!context)return;
    const old=context;context=null;
    if(modal.open)modal.close();
    for(const n of modal.querySelectorAll(".mt-skip"))n.classList.remove("mt-skip");
    if(old.catalogEntry)old.catalogEntry.marker.replaceWith(old.catalogEntry.node);
    for(const {node,marker} of old.slots){
      node.classList.remove("mt-inactive");
      node.removeAttribute("data-sheet");
      marker.replaceWith(node);
    }
    modal.textContent="";
    modal.remove();
    document.documentElement.classList.remove("tools-open");
  }
  function select(key){
    if(!valid())return exit();
    if(!context.slots.some(s=>s.key===key))return;
    context.key=key;
    for(const s of context.slots){
      s.node.classList.toggle("mt-inactive",context.kind!=="cash"&&s.key!==key);
      if(s.tab)s.tab.setAttribute("aria-pressed",String(s.key===key));
    }
    if(key==="catalog")$("catalogSearch").dispatchEvent(new Event("input"));
    paginate(true);
  }
  function updateCash(){
    if(context?.kind!=="cash")return;
    const opening=!$("openCashForm").hidden;
    panel("openCashForm").classList.toggle("mt-inactive",!opening);
    panel("closeCashForm").classList.toggle("mt-inactive",opening||($("closeCashForm").hidden&&$("expectedCash").textContent==="—"));
    modal.classList.toggle("read-only",$("closeCashForm").hidden);
  }
  function show(kind){
    if(context)return;
    const view=$("view-"+kind),person=profile();
    if(!person||!currentBusinessId||!view.classList.contains("active")||!view.getClientRects().length)return;
    const manager=["owner","manager"].includes(person.role);
    if(kind==="expenses"&&person.role==="cashier")return;
    const slots=[];
    context={kind,view,person,business:currentBusinessId,slots};
    modal.dataset.kind=kind;
    modal.setAttribute("aria-label",labels[kind]());
    modal.innerHTML='<header><button type="button" autofocus>‹ Menu</button><strong></strong></header><button type="button" data-sb-pulse data-sama-user-text hidden></button><nav></nav><main></main>';
    modal.querySelector("header strong").textContent=({products:"📦 ",cash:"💰 ",expenses:"💸 "})[kind]+labels[kind]();
    modal.querySelector("header button").onclick=exit;
    modal.oncancel=exit;
    const tabs=modal.querySelector("nav");
    for(const [key,icon,node] of controls[kind]){
      if(["create","expense"].includes(key)&&(!manager||node.querySelector("form").hidden))continue;
      const marker=document.createComment(key);
      node.before(marker);
      node.dataset.sheet=key;
      modal.querySelector("main").append(node);
      let tab;
      if(kind!=="cash"){
        tab=document.createElement("button");tab.type="button";
        tab.textContent=icon+" "+labels[key]();
        tab.onclick=()=>select(key);
        tabs.append(tab);
      }
      slots.push({key,node,marker,tab});
    }
    // Le catalogue intelligent doit rester accessible dans la feuille mobile.
    if(kind==="products"&&manager&&$("catalogEntry1249")){
      window.SamaCatalog1243?.refresh();
      const node=$("catalogEntry1249"),marker=document.createComment("catalogue");
      node.before(marker);context.catalogEntry={node,marker};
      modal.querySelector("#catalogSearch").before(node);
    }
    if(kind==="products"&&manager&&purchaseAllowed()){
      const orders=document.createElement("button");
      orders.type="button";orders.textContent=tr("Commandes","Orders","Komànd");
      orders.onclick=()=>{if(!valid())return exit();exit();openSupplierOrders();};
      tabs.append(orders);tabs.classList.add("order-tabs");
    }
    tabs.hidden=tabs.children.length<2||kind==="cash";
    if(kind!=="cash"){
      const pager=document.createElement("footer");
      pager.innerHTML='<button type="button">‹</button><b></b><button type="button">›</button>';
      pager.firstElementChild.setAttribute("aria-label",tr("Précédent","Previous","Bi jiitu"));
      pager.lastElementChild.setAttribute("aria-label",tr("Suivant","Next","Bi ci topp"));
      pager.firstElementChild.onclick=()=>{context.page--;paginate()};
      pager.lastElementChild.onclick=()=>{context.page++;paginate()};
      modal.append(pager);context.pager=pager;context.page=0;
    }
    view.append(modal);
    select(slots[0].key);
    if(!context)return;
    updateCash();size();
    modal.showModal();
    window.SamaPulse?.refresh();
    document.documentElement.classList.add("tools-open");
  }
  for(const kind of Object.keys(controls)){
    const launch=document.createElement("button");
    launch.className="qs-launch mt-launch";
    launch.type="button";
    const rename=()=>{launch.textContent="⚡ "+labels[kind]()};
    rename();$("language")?.addEventListener("change",rename);
    launch.onclick=()=>show(kind);
    $("view-"+kind).prepend(launch);
    document.querySelector('[data-view="'+kind+'"]')?.addEventListener("click",()=>{
      rename();
      const draft=kind==="products"&&document.querySelector('[data-view="products"]')?.dataset.voiceDraft;
      if(draft==="purchase")return;
      if(matchMedia("(max-width:900px), (pointer:coarse)").matches)requestAnimationFrame(()=>{
        show(kind);
        if(draft==="create"&&context?.kind==="products")select("create");
      });
    });
  }
  window.addEventListener("sama:voice-purchase",()=>{if(context?.kind==="products")exit()});
  window.addEventListener("sama:edit-product",()=>{if(context?.kind==="products")select("create")});
  $("productsList").addEventListener("click",e=>{if(e.target.closest("[data-purchase-product]"))exit()},true);
  const searchObserver=new MutationObserver(()=>{
    if(context?.key==="catalog")$("catalogSearch").dispatchEvent(new Event("input"));
  });
  searchObserver.observe($("productsList"),{childList:true});
  $("catalogSearch").addEventListener("input",()=>queueMicrotask(()=>paginate(true)));
  new MutationObserver(()=>{if(context?.key==="history")paginate(true)}).observe($("expensesList"),{childList:true});
  window.addEventListener("sama:profile-changed",exit);
  window.addEventListener("resize",size);
  window.visualViewport?.addEventListener("resize",size);
  window.visualViewport?.addEventListener("scroll",size);
  new MutationObserver(()=>{
    if(context&&!valid())exit();
  }).observe($("appShell"),{subtree:true,attributes:true,attributeFilter:["hidden","class"]});
  const cashObserver=new MutationObserver(updateCash);
  for(const id of ["openCashForm","closeCashForm","expectedCash"])cashObserver.observe($(id),{attributes:true,attributeFilter:["hidden"],childList:true});
})();
