// First sale guidance. No sale, register or inventory mutation is performed here.
(() => {
  const el=id=>document.getElementById(id);
  const copy={
    fr:["Guide de démarrage","Premiers pas","Plus tard","Reprendre","Étapes terminées",
      ["Ajouter un produit","Indique son prix de vente, son coût d’achat et le stock disponible.","Aller aux produits"],
      ["Ouvrir la caisse","Compte les espèces déjà présentes dans le tiroir avant la première vente.","Aller à la caisse"],
      ["Enregistrer la première vente","Choisis le produit, la quantité et le paiement reçu. Vérifie le total avant de valider.","Aller aux ventes"],
      ["Caisse clôturée","Consulte le rapport de la journée. Vérifie les montants avant de quitter.","Voir les rapports"],
      ["Vérifier la caisse","Vérifie la connexion et actualise la caisse avant de continuer.","Vérifier la caisse"],
      ["Préparer le stock","Renseigne la quantité disponible pour au moins un produit.","Voir les produits"],
      ["Vérifier l’abonnement","Les nouvelles opérations nécessitent un essai ou un forfait actif.","Voir les abonnements"]],
    en:["Getting started","First steps","Later","Resume","Steps completed",
      ["Add a product","Enter the selling price, purchase cost and quantity available.","Open products"],
      ["Open the register","Count the cash already in the drawer before the first sale.","Open register screen"],
      ["Record your first sale","Select a product, quantity and payment method. Check the total before confirming.","Open sales"],
      ["Register closed","View today’s report. Check the amounts before leaving.","View reports"],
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
      if(scope)stop();
      state={business,profile,ready:false,status:"unknown",later:false};
      try{state.later=localStorage.getItem(key())==="later"}catch{}
    }
    return true;
  }
  const week=7*86400000, memory=new Map();
  let timer,scope=null,stage=-1,lesson=null;
  const modal=document.createElement("dialog");
  modal.id="practice114";modal.setAttribute("data-sama-user-text","");
  modal.setAttribute("aria-labelledby","practiceTitle");
  document.body.append(modal);
  const t=(fr,en,wo)=>({en,wo}[el("language")?.value]||fr);
  const money=n=>n.toLocaleString("fr-FR")+" F";
  const demoLabel=()=>t("Démo guidée","Guided demo","Jàngal ak misaal");
  function pref(name,value){
    const k="sb114:"+JSON.stringify([state.business,state.profile.id,name]);
    if(value!==undefined){
      memory.set(k,value);
      try{localStorage.setItem(k,value)}catch{}
    }
    try{return memory.get(k)||localStorage.getItem(k)}catch{return memory.get(k)}
  }
  function firstWeek(){
    let start=Number(pref("start"));
    const created=Date.parse(state.profile.created_at||currentUser?.created_at);
    if(!start||Number.isFinite(created)&&created<start){
      start=Number.isFinite(created)?created:Date.now();
      pref("start",String(start));
    }
    const remaining=start+week-Date.now();
    clearTimeout(timer);
    if(remaining>0)timer=setTimeout(draw,Math.min(remaining+100,week));
    return remaining>0;
  }
  function eligible(){
    return !!state&&state.business===currentBusinessId&&state.profile===active()&&
      !el("appShell").hidden&&!el("appShell").classList.contains("hidden");
  }
  let narration="",utterance=null,refreshVoice=null;
  function silence(){
    if(!utterance)return;
    utterance=null;
    try{window.speechSynthesis?.cancel()}catch{}
  }
  function voiceControls(add,script){
    const lang=el("language")?.value||"fr";
    const controls=add("div","");controls.className="practiceAudio";
    const listen=add("button","",controls),again=add("button","",controls);
    listen.type=again.type="button";
    again.textContent=t("↻ Réécouter","↻ Replay","↻ Dégluwaat");
    const feedback=add("span","",controls);feedback.setAttribute("role","status");
    const speech=window.speechSynthesis;
    const live=()=>refreshVoice===update&&scope===state&&eligible()&&modal.open;
    function voices(){
      try{return window.SpeechSynthesisUtterance?speech?.getVoices().filter(v=>v.localService)||[]:[]}catch{return []}
    }
    const find=code=>voices().find(v=>v.lang.toLowerCase().split(/[-_]/)[0]===code);
    const name=code=>({fr:"Français",wo:"Wolof",en:"English"})[code];
    const missing=()=>t("Voix locale indisponible. Suis le doigt.","Local voice unavailable. Follow the hand.","Baat bi amul. Toppal baaraam bi.");
    function update(){
      const choice=[lang,"fr","en","wo"].find(find);
      if(narration&&!find(narration)){silence();narration=""}
      listen.textContent=narration?t("🔇 Couper","🔇 Mute","🔇 Fajal"):!choice||choice===lang?t("🔊 Écouter","🔊 Listen","🔊 Déglu"):"🔊 "+name(choice);
      listen.setAttribute("aria-pressed",String(!!narration));
      again.hidden=!narration;
      feedback.textContent=!choice?missing():narration&&narration!==lang?name(narration):"";
      return choice;
    }
    function play(){
      if(!live()||!narration||document.hidden)return;
      silence();
      const voice=find(narration);
      if(!voice){update();return}
      const failed=()=>{utterance=null;narration="";update();feedback.textContent=missing()};
      try{
        const u=new window.SpeechSynthesisUtterance(script(narration));
        utterance=u;u.lang=voice.lang;u.voice=voice;u.rate=.9;
        u.onend=()=>{if(utterance===u)utterance=null};
        u.onerror=()=>{if(utterance===u&&live())failed()};
        speech.speak(u);
      }catch{failed()}
    }
    listen.onclick=()=>{
      if(!live())return;
      if(narration){silence();narration="";update();return}
      narration=update()||"";update();play();
    };
    again.onclick=play;
    refreshVoice=update;update();
    if(narration)play();
  }
  window.speechSynthesis?.addEventListener?.("voiceschanged",()=>refreshVoice?.());
  document.addEventListener("visibilitychange",()=>{if(document.hidden)silence()});
  window.addEventListener("pagehide",silence);
  function stop(){
    silence();refreshVoice=null;narration="";
    scope=null;stage=-1;lesson=null;
    if(modal.open)modal.close();
    modal.replaceChildren();
  }
  function training(){
    const book={stock:0,cash:0,sold:0,expense:0,closed:false};
    const actions=["products","save","open","sales","milk","cash","pay","ticket","spend","close","report"];
    let index=0;
    return {book,advance(action){
      if(index>=actions.length||action!==actions[index])return false;
      if(action==="save")book.stock=10;
      if(action==="open")book.cash=5000;
      if(action==="pay"){book.sold=500;book.stock--;book.cash+=500}
      if(action==="spend"){book.expense=200;book.cash-=200}
      if(action==="close")book.closed=true;
      index++;return true;
    }};
  }
  function start(invite){
    if(!eligible()||modal.open||document.querySelector("dialog[open]"))return;
    scope=state;stage=invite?-1:0;lesson=training();
    paintDemo();modal.showModal();
    if(invite)pref("choice","offered");
  }
  function paintDemo(){
    if(!eligible()||scope!==state)return stop();
    const book=lesson.book;
    silence();refreshVoice=null;
    const stepsFor=t=>[
      ["products",t("Ouvre les produits pour préparer le stock.","Open Products to prepare stock.","Ubbil Mbir yi ngir waajal stok bi."),["📦 "+t("Produits","Products","Mbir yi"),"💰 "+t("Caisse","Register","Kees")]],
      ["save",t("Ajoute 10 bouteilles de lait à 500 F l’unité.","Add 10 bottles of milk at 500 F each.","Dugalal 10 butéeli meew, 500 F bu nekk."),["＋ 🥛 "+t("Ajouter le lait","Add milk","Yokk meew mi")+" × 10"]],
      ["open",t("Ouvre la caisse avec 5 000 F de départ.","Open the register with 5,000 F.","Ubbil kees bi ak 5 000 F."),["💰 "+t("Ouvrir","Open","Ubbi")+" · 5 000 F"]],
      ["sales",t("Un client arrive. Ouvre la vente rapide.","A customer arrives. Open Quick sale.","Kiliyaan ñëw na. Ubbil Jaay léegi."),["🛒 "+t("Vente rapide","Quick sale","Jaay léegi"),"📦 "+t("Produits","Products","Mbir yi")]],
      ["milk",t("Choisis une bouteille de lait.","Choose one bottle of milk.","Tànnal benn butéelu meew."),["🥛 "+t("Lait","Milk","Meew")+" · 500 F","🍞 "+t("Pain","Bread","Mburu")]],
      ["cash",t("Le client paie en espèces. Choisis son mode de paiement.","The customer pays cash. Choose the payment method.","Kiliyaan bi dafay fey ci xaalis. Tànnal xaalis."),["💵 "+t("Espèces","Cash","Xaalis"),"Wave","Orange Money"]],
      ["pay",t("Tu reçois 1 000 F. Rends 500 F et encaisse la vente.","You receive 1,000 F. Give 500 F change and charge the sale.","Jot nga 1 000 F. Dellil 500 F, nga nangu pey gi."),["✓ "+t("Encaisser","Charge","Fey")+" · 500 F"]],
      ["ticket",t("La vente est enregistrée. Consulte le reçu.","Sale recorded. View the receipt.","Denc nañu njaay mi. Seetal tike bi."),["🧾 "+t("Voir le ticket","View receipt","Seet tike bi")]],
      ["spend",t("Enregistre 200 F de transport payés en espèces.","Record a 200 F cash transport expense.","Bindal 200 F yi nga fey ci yoon wi."),["💸 "+t("Dépense","Expense","Génne")+" · 200 F"]],
      ["close",t("Tu comptes 5 300 F. Clôture la caisse fictive.","You count 5,300 F. Close the practice register.","Limbal nga 5 300 F. Tëjal keesu misaal bi."),["🔒 "+t("Clôturer","Close register","Tëj kees bi")+" · 5 300 F"]],
      ["report",t("Vérifie le résultat de ta journée.","Check your daily results.","Seetal njureefu bés bi."),["📊 "+t("Rapport de caisse","Register report","Rapooru kees bi")]]
    ];
    const steps=stepsFor(t);
    modal.replaceChildren();
    const point=stage;
    const add=(tag,value,parent=modal)=>{
      const n=document.createElement(tag);n.textContent=value;parent.append(n);return n;
    };
    const button=(label,fn,primary=false)=>{
      const b=add("button",label);b.type="button";b.className=primary?"go":"";
      b.onclick=()=>{
        if(!modal.open||scope!==state||!eligible())return stop();
        if(point===stage&&b.isConnected)fn();
      };return b;
    };
    add("small","SAMA BUSINESS · "+t("BOUTIQUE FICTIVE","PRACTICE SHOP","BITIGU MISAAL"));
    const title=add("h2",stage<0?demoLabel():stage===steps.length?t("Bravo !","Well done!","Jërëjëf!"):t("Étape ","Step ","Jéego ")+(stage+1)+" / "+steps.length);
    title.id="practiceTitle";title.tabIndex=-1;
    add("p",t("Aucun effet sur tes ventes, ton stock ou ta caisse.","Your sales, stock and register stay unchanged.","Sa njaay, sa stok ak sa kees duñu soppeeku.")).className="safe";
    if(stage<0){
      add("p",t("Veux-tu apprendre à vendre ? À chaque étape, touche le bouton indiqué. Tu peux quitter à tout moment.","Learn to sell? Tap the marked button at each step. You can leave at any time.","Ndax bëgg nga jàng jaay? Bësal butoŋ bi ñu la won ci jéego bu nekk. Mën nga génn saa su la neexee."));
      button(t("Oui, commencer","Yes, start","Waaw, tàmbali"),()=>{pref("choice","accepted");stage=0;paintDemo()},true);
      button(t("Non merci","No thanks","Déedéet, jërëjëf"),()=>{pref("choice","declined");stop()});
    }else{
      voiceControls(add,code=>{
        const say=(fr,en,wo)=>({en,wo}[code]||fr);
        if(stage===steps.length)return say("Bravo ! La caisse contient cinq mille trois cents francs. Aucun écart.","Well done! The register holds five thousand three hundred francs. No difference.","Jërëjëf! Juróomi junni ak ñetti téeméer faraŋ la kees bi am. Dara wuute wul.");
        const [,hint,labels]=stepsFor(say)[stage];
        const target=labels[0].replace(/[^\p{L}\p{M}\d ]/gu," ").replace(/\bF\b/g,say("francs","francs","faraŋ")).trim();
        return (hint+" "+say("Appuie sur ","Tap ","Bësal ")+target).replace(/(\d)[ ,\u202f](?=\d{3}\b)/g,"$1").replace(/\bF\b/g,say("francs","francs","faraŋ"));
      });
      const meter=add("progress","");meter.max=steps.length;meter.value=stage;
      meter.setAttribute("aria-label",title.textContent);
      const summary=add("section","");
      add("b","🥛 "+t("Stock","Stock","Stok")+" · "+book.stock,summary);
      add("b","💰 "+money(book.cash),summary);
      if(stage===8)add("p","🧾 "+t("Ticket fictif","Practice receipt","Tike misaal")+" · 🥛 × 1 · 500 F");
      if(stage===steps.length){
        add("p",t("Ventes","Sales","Njaay")+" +500 F · "+t("Dépenses","Expenses","Génne")+" −200 F");
        add("strong",t("Caisse finale","Closing cash","Xaalisu kees bi")+" · "+money(book.cash));
        add("p",t("Écart de caisse","Cash difference","Li wuute")+" · 0 F");
        button(t("Terminer","Finish","Jeexal"),stop,true);
        button(t("Recommencer","Restart","Tàmbaliwaat"),()=>{lesson=training();stage=0;paintDemo()});
      }else{
        const [action,hint,labels]=steps[stage];
        add("p",hint).className="hint";
        const choices=labels.map((label,i)=>({label,i}));
        if(stage%2===0)choices.reverse();
        for(const {label,i} of choices){
          const b=button(label,()=>{
            if(i||!lesson.advance(action))return;
            stage++;if(stage===steps.length)pref("choice","done");paintDemo();
          },!i);b.disabled=i!==0;
          if(!i){
            const hand=add("span","👆",b);
            hand.className="practiceHand";hand.setAttribute("aria-hidden","true");
          }
        }
        button(t("Quitter la démo","Exit demo","Génn ci misaal bi"),stop);
      }
    }
    modal.scrollTop=0;title.focus({preventScroll:true});
    if(stage>=0)window.requestAnimationFrame?.(()=>{
      if(modal.open&&stage===point&&title.isConnected)modal.querySelector(".go")?.scrollIntoView({block:"nearest"});
    });
  }
  modal.oncancel=e=>{e.preventDefault();stop()};
  const launch=el("demoLaunch");
  launch.onclick=()=>start(false);
  function offer(){
    if(!eligible()||!state.ready||modal.open||pref("choice")||!firstWeek()||!el("view-dashboard").classList.contains("active")||document.hidden)return;
    start(true);
  }
  new MutationObserver(()=>{if(scope&&!eligible())stop();if(!scope)offer()})
    .observe(el("appShell"),{attributes:true,attributeFilter:["class","hidden"]});
  new MutationObserver(offer).observe(el("view-dashboard"),{attributes:true,attributeFilter:["class"]});
  document.addEventListener("visibilitychange",offer);
  document.addEventListener("close",offer,true);
  function draw(){
    const lang=el("language")?.value||"fr",t=copy[lang]||copy.fr;
    for(const link of document.querySelectorAll(".sb-start-link")){
      link.textContent=t[0];link.href="guide.html#"+lang;
    }
    launch.textContent="▶ "+demoLabel();
    const box=el("sbPilot");
    box.hidden=!state?.ready||state.profile!==active()||!firstWeek();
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
  window.addEventListener("sama:profile-changed",()=>{clearTimeout(timer);stop();state=null;draw()});
  el("language")?.addEventListener("change",draw);
  document.addEventListener("DOMContentLoaded",draw);
  window.SamaPilot={
    inventory(b,p,products,sales){
      if(!ensure(b,p))return;
      state.ready=true;state.products=products.length;
      state.stock=products.some(item=>Number(item.stock)>0 && item.is_active!==false && item.sync_status!=="rejected");
      state.sold=sales.length>0;draw();offer();
    },
    cash(b,p,status){if(ensure(b,p)){state.status=status;draw()}}
  };
})();
