// First sale guidance. No sale, register or inventory mutation is performed here.
(() => {
  const el=id=>document.getElementById(id);
  const copy={
    fr:["Guide de démarrage","Premiers pas","Plus tard","Reprendre","Étapes terminées",
      ["Ajouter un produit","Indique son prix de vente, son coût d’achat et le stock disponible.","Aller aux produits"],
      ["Ouvrir la caisse","Compte les espèces déjà présentes dans le tiroir avant la première vente.","Aller à la caisse"],
      ["Enregistrer la première vente","Choisis le produit, la quantité et le paiement reçu. Vérifie le total avant de valider.","Aller aux ventes"],
      ["Caisse clôturée","Consulte le rapport de la journée. Tu pourras rouvrir la caisse demain.","Voir les rapports"],
      ["Vérifier la caisse","Vérifie la connexion et actualise la caisse avant de continuer.","Vérifier la caisse"],
      ["Préparer le stock","Renseigne la quantité disponible pour au moins un produit.","Voir les produits"],
      ["Vérifier l’abonnement","Les nouvelles opérations nécessitent un essai ou un forfait actif.","Voir les abonnements"]],
    en:["Getting started","First steps","Later","Resume","Steps completed",
      ["Add a product","Enter the selling price, purchase cost and quantity available.","Open products"],
      ["Open the register","Count the cash already in the drawer before the first sale.","Open register screen"],
      ["Record your first sale","Select a product, quantity and payment method. Check the total before confirming.","Open sales"],
      ["Register closed","View today’s report. You can open the register again tomorrow.","View reports"],
      ["Check the register","Check your connection and refresh the register.","Check register"],
      ["Update stock","Enter the available quantity for at least one product.","View products"],
      ["Check your subscription","A trial or active plan is required for new transactions.","View plans"]],
    wo:["Téereb ndimbal","Njëkk","Ci kanam","Kontine","Jéego yi jeex",
      ["Yokk ab njay","Bind njëgu jaay bi, njëgu jënd bi ak lim bi nga am.","Dem ci njay yi"],
      ["Ubbi kese gi","Wàññal xaalis bi nekk ci kese gi bala ngay jaay.","Dem ci kese gi"],
      ["Dugal sa njaay mu jëkk","Tànnal li nga jaay, lim bi ak fasoŋu fey gi. Seetal mottax bi bala ngay dëggal.","Dem ci njaay yi"],
      ["Kese gi tëj na","Seetal rapooru tey. Ëllëg nga koy ubbiwaat.","Seet rapoor yi"],
      ["Seetal kese gi","Seetal internet bi te yeesal kese gi.","Seet kese gi"],
      ["Yeesal li nga am","Bindal lim bi nga am ci benn njay.","Seet njay yi"],
      ["Seetal abonmaa bi","Soo bëggee dugal liggéey bu bees, sa abonmaa walla sa diiru seetlu war na dox.","Seet abonmaa yi"]]
  };
  let state=null;
  const active=()=>window.SamaStaffSession?.getActiveProfile?.();
  function key(){return "sama:pilot:88:"+state.business+":"+state.profile.id}
  function ensure(business,profile){
    if(!business||!profile||active()!==profile||currentBusinessId!==business)return false;
    if(!state||state.business!==business||state.profile!==profile){
      state={business,profile,ready:false,status:"unknown",later:false};
      try{state.later=localStorage.getItem(key())==="later"}catch{}
    }
    return true;
  }
  function draw(){
    const lang=el("language")?.value||"fr",t=copy[lang]||copy.fr;
    for(const link of document.querySelectorAll(".sb-start-link")){
      link.textContent=t[0];link.href="guide.html#"+lang;
    }
    const box=el("sbPilot");
    box.hidden=!state?.ready||state.profile!==active();
    if(box.hidden)return;
    const role=state.profile.role, allowed=subscriptionAllowsNewWrites(currentSubscription);
    const guided=!state.sold && (role==="owner"||role==="manager") && (allowed||role==="owner");
    el("pilotLabel").textContent=t[1];
    el("pilotResume").hidden=!guided||!state.later;
    el("pilotResume").textContent=t[3];
    el("pilotBody").hidden=!guided||state.later;
    if(!guided||state.later)return;
    const open=state.status==="open";
    const step=state.status==="closed"?8:!allowed?11:!state.stock?(state.products?10:5):state.status==="unknown"?9:open?7:6;
    const count=Number(state.stock)+Number(open);
    el("pilotProgress").textContent=t[4]+" · "+count+"/3";
    el("pilotMeter").value=count;
    el("pilotMeter").hidden=el("pilotProgress").hidden=[8,11].includes(step);
    const [title,tip,label]=t[step];
    el("pilotTitle").textContent=title;el("pilotTip").textContent=tip;
    el("pilotNext").textContent=label;el("pilotLater").textContent=t[2];
    el("pilotNext").dataset.target=["products","cash","sales","reports","cash","products","subscription"][step-5];
  }
  function defer(value){
    if(!state||active()!==state.profile)return;
    state.later=value;
    try{if(value)localStorage.setItem(key(),"later");else localStorage.removeItem(key())}catch{}
    draw();el(value?"pilotResume":"pilotNext").focus();
  }
  el("pilotLater").onclick=()=>defer(true);
  el("pilotResume").onclick=()=>defer(false);
  el("pilotNext").onclick=()=>{
    if(!state||state.business!==currentBusinessId||state.profile!==active())return;
    draw();
    if(el("pilotBody").hidden)return;
    const target=el("pilotNext").dataset.target;
    const button=document.querySelector('[data-view="'+target+'"]');
    if(!button||button.hidden||button.disabled)return;
    button.click();
    const section=el("view-"+target);
    if(section&&!section.hidden){
      section.tabIndex=-1;section.focus({preventScroll:true});section.scrollIntoView({block:"start"});
    }
  };
  window.addEventListener("sama:profile-changed",()=>{state=null;draw()});
  el("language")?.addEventListener("change",draw);
  document.addEventListener("DOMContentLoaded",draw);
  window.SamaPilot={
    inventory(b,p,products,sales){
      if(!ensure(b,p))return;
      state.ready=true;state.products=products.length;
      state.stock=products.some(item=>Number(item.stock)>0 && item.is_active!==false && item.sync_status!=="rejected");
      state.sold=sales.length>0;draw();
    },
    cash(b,p,status){if(ensure(b,p)){state.status=status;draw()}}
  };
})();