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
    if(!eligible()||!state.ready||state.sold||state.later||modal.open||pref("choice")||!firstWeek()||!el("view-dashboard").classList.contains("active")||document.hidden)return;
    start(true);
  }
  new MutationObserver(()=>{if(scope&&!eligible())stop();if(!scope)offer()})
    .observe(el("appShell"),{attributes:true,attributeFilter:["class","hidden"]});
  new MutationObserver(offer).observe(el("view-dashboard"),{attributes:true,attributeFilter:["class"]});
  document.addEventListener("visibilitychange",offer);
  document.addEventListener("close",offer,true);
  const sectors=[
    ["Boutique alimentaire","Grocery shop","Bitiku lekk"],
    ["Supérette","Mini-market","Siperet"],
    ["Cosmétiques","Beauty products","Li ñuy taarale"],
    ["Habillement","Clothing","Yére"],
    ["Téléphonie et accessoires","Phones and accessories","Telefon ak ay jumtukaayam"],
    ["Quincaillerie","Hardware","Jumtukaayi tabax"],
    ["Restauration","Food service","Togg ak jaay lekk"],
    ["Autre","Other","Yeneen"]
  ];
  const live=s=>s===state&&s.business===currentBusinessId&&active()===s.profile;
  function rememberSector(value){
    state.sector=value;
    pref("sector124",value||"-");
  }
  async function readSector(s){
    if(!s||!live(s)||s.sold||s.profile.role!=="owner"||s.busy||s.checked)return;
    const cached=pref("sector124");
    if(cached&&cached!=="-")s.sector=cached;
    s.skip=pref("skip124")==="1";
    if(navigator.onLine===false||!window.SamaStaff?.getBusinessProfile)return;
    s.checked=true;s.reading=true;
    try{
      const result=await window.SamaStaff.getBusinessProfile();
      if(!live(s))return;
      if(!result?.business||result.business.id!==s.business)throw Error();
      rememberSector((result.business.business_type||"").trim());
    }catch{if(live(s))s.checked=false}
    finally{if(live(s)){s.reading=false;draw()}}
  }
  window.addEventListener("online",()=>{if(state?.ready){void readSector(state);draw()}});
  window.addEventListener("offline",()=>{if(state?.ready)draw()});
  function options124(){
    const select=el("kind124"),other=el("other124");
    if(select.dataset.lang!==el("language").value||select.dataset.business!==state.business||select.dataset.profile!==String(state.profile.id)){
      const same=select.dataset.business===state.business&&select.dataset.profile===String(state.profile.id);select.dataset.profile=String(state.profile.id);
      const prev=same?select.value:"";
      if(!same)other.value="";
      select.replaceChildren(new Option(t("Choisir une activité","Choose a sector","Tànnal sa liggéey"),""));
      sectors.forEach((v,i)=>select.add(new Option(t(...v),String(i))));
      select.value=prev;select.dataset.lang=el("language").value;select.dataset.business=state.business;
    }
    other.hidden=select.value!==String(sectors.length-1);
    other.placeholder=t("Précise ton activité","Enter your sector","Waxal sa liggéey");
    other.setAttribute("aria-label",other.placeholder);
    el("label124").textContent=t("Secteur d’activité","Business sector","Sa liggéey");
    el("skip124").textContent=t("Continuer sans préciser","Skip this step","Kontine te bañ koo tànn");
    select.disabled=other.disabled=el("skip124").disabled=!!state.busy;
  }
  el("kind124").onchange=()=>{if(state){state.error=false;options124();draw()}};
  el("other124").oninput=()=>{if(state){state.error=false;draw()}};
  el("skip124").onclick=()=>{
    if(!eligible()||state.busy||state.profile.role!=="owner")return;
    state.skip=true;pref("skip124","1");draw();
  };
  async function saveSector(){
    const s=state,index=el("kind124").value;
    if(!eligible()||s.busy||s.reading||s.profile.role!=="owner"||!subscriptionAllowsNewWrites(currentSubscription))return;
    const value=index===""?"":el("other124").hidden?sectors[Number(index)]?.[0]:el("other124").value.trim();
    if(!value){el(index===""?"kind124":"other124").focus();return}
    s.busy=true;s.error=false;draw();
    try{
      const result=await window.SamaStaff.updateBusinessProfile({business_type:value});
      if(!live(s))return;
      if(result?.business?.id!==s.business||result.business.business_type!==value)throw Error();
      rememberSector(value);
      const field=el("businessSettingType");if(field&&!field.value)field.value=value;
    }catch{if(live(s))s.error=true}
    finally{if(live(s)){s.busy=false;draw()}}
  }
  const hints=["products","cash","sales"].map(view=>{
    const bar=document.createElement("aside"),hint=document.createElement("span"),go=document.createElement("button");
    bar.hidden=true;bar.className="guide124";bar.setAttribute("data-sama-user-text","");
    go.type="button";go.onclick=()=>{if(eligible())el("pilotNext").click()};
    bar.append(hint,go);el("view-"+view)?.prepend(bar);
    return {view,bar,hint,go};
  });
  function paintGuide(){
    const lang=el("language")?.value||"fr",words=copy[lang]||copy.fr;
    for(const link of document.querySelectorAll(".sb-start-link")){
      link.textContent=words[0];link.href="guide.html#"+lang;
    }
    launch.textContent="▶ "+demoLabel();
    const box=el("sbPilot"),body=el("pilotBody"),next=el("pilotNext"),later=el("pilotLater");
    for(const {bar} of hints)bar.hidden=true;
    box.hidden=!state?.ready||!live(state)||!["owner","manager"].includes(state.profile.role)||
      (state.sold&&!state.finished);
    if(box.hidden)return;
    const s=state,owner=s.profile.role==="owner",allowed=subscriptionAllowsNewWrites(currentSubscription);
    if(!allowed&&!owner){box.hidden=true;return}
    const done=s.sold,open=s.status==="open",sector=owner&&!s.skip;
    const choose=sector&&!s.sector&&!done&&allowed&&s.status!=="closed";
    el("pilotLabel").textContent=words[1];
    el("pilotResume").hidden=!s.later;
    el("pilotResume").textContent=words[3];body.hidden=s.later;
    if(s.later)return;
    el("hello124").textContent=done?t("Bravo, première vente enregistrée !","Your first sale is recorded!","Ndokkale, bind nga sa njaay mu jëkk !"):
      t("Bienvenue","Welcome","Dalal ak jàmm")+" · "+(currentBusinessName||"SAMA BUSINESS");
    const step=done?0:s.status==="closed"?8:!allowed?11:choose?12:!s.stock?(s.products?10:5):s.status==="unknown"?9:open?7:6;
    const steps=[
      [t("Activité","Sector","Liggéey"),!!s.sector,[12]],
      [t("Produit en stock","Stock ready","Stok bi"),s.stock,[5,10]],
      [t("Caisse ouverte","Register open","Kees bi ubbeeku na"),open,[6,9]],
      [t("Première vente","First sale","Njaay mu jëkk"),done,[7]]
    ];
    if(!sector||done&&!s.sector)steps.shift();
    const path=el("path124");path.replaceChildren();
    steps.forEach(([name,ok,ids],i)=>{
      const li=document.createElement("li");li.textContent=(ok||done?"✓ ":(i+1)+" · ")+name;
      if(ok||done)li.className="done";
      if(ids.includes(step))li.setAttribute("aria-current","step");
      path.append(li);
    });
    const meter=el("pilotMeter"),count=done?steps.length:steps.filter(x=>x[1]).length;
    meter.max=steps.length;meter.value=count;
    el("pilotProgress").textContent=words[4]+" · "+count+"/"+steps.length;
    meter.hidden=el("pilotProgress").hidden=step===11;
    el("activity124").hidden=!choose;
    if(choose)options124();
    el("note124").textContent=!choose?"":s.error||navigator.onLine===false?
      t("Connexion nécessaire pour enregistrer l’activité. Tu peux passer cette étape et la compléter dans Paramètres.","Connect to save your sector, or skip and complete it in Settings.","Jokkul ci internet ngir aar sa liggéey, walla nga kontine te mottali ko ci Paramètres."):s.reading?t("Vérification…","Checking…","Seet gi…"):"";
    const [title,tip,label]=done?[t("Vente enregistrée","Sale recorded","Njaay bi bind na"),t("Retrouve le détail dans les ventes. Hors ligne, la synchronisation se fera à la reconnexion.","View the details in Sales. Offline sales sync when you reconnect.","Seetal ci Njaay yi. Soo jokkoowaat, dina yónnee sa njaay."),t("Voir les ventes","View sales","Seet njaay yi")]:
      choose?[t("Que vends-tu ?","What do you sell?","Lan ngay jaay ?"),t("Choisis ton activité principale. Tu pourras la modifier dans Paramètres.","Select your main activity. You can change it in Settings.","Tànnal sa liggéey bu ëpp solo. Mën nga koo soppi ci Paramètres."),t("Enregistrer et continuer","Save and continue","Aar te kontine")]:words[step];
    el("pilotTitle").textContent=title;el("pilotTip").textContent=tip;
    next.disabled=!!(choose&&(s.reading||s.busy||navigator.onLine===false));
    next.textContent=s.busy?t("Enregistrement…","Saving…","Aar gi…"):label;
    later.textContent=done?t("Terminer","Finish","Jeexal"):words[2];
    next.dataset.target=done?"sales":choose?"sector":["products","cash","sales","reports","cash","products","subscription"][step-5];
    if(!choose&&allowed&&step!==8)for(const {view,bar,hint,go} of hints){
      bar.hidden=false;
      hint.textContent=done?el("hello124").textContent:view===next.dataset.target?tip:title;
      go.hidden=done||view===next.dataset.target;go.textContent=label;
    }
  }
  function draw(){paintGuide()}
  function defer(value){
    if(!state||active()!==state.profile)return;
    if(state.sold){state.finished=false;draw();return}
    state.later=value;
    try{if(value)localStorage.setItem(key(),"later");else localStorage.removeItem(key())}catch{}
    draw();el(value?"pilotResume":"pilotNext").focus();
  }
  el("pilotLater").onclick=()=>defer(true);
  el("pilotResume").onclick=()=>defer(false);
  el("pilotNext").onclick=()=>{
    if(!state||state.business!==currentBusinessId||state.profile!==active())return;
    draw();
    if(el("sbPilot").hidden||el("pilotBody").hidden||!eligible())return;
    const target=el("pilotNext").dataset.target;
    if(target==="sector"){void saveSector();return}
    const button=document.querySelector('[data-view="'+target+'"]');
    if(!button||button.hidden||button.disabled)return;
    button.click();
    const section=el("view-"+target);
    if(section&&!section.hidden){
      const field=target==="products"&&state.products===0?el("productName"):target==="cash"&&state.status==="none"?el("openingAmount"):target==="sales"&&!state.sold?(el("posHub")?.hidden?el("saleProductSearch"):el("posSearch")):null;
      const destination=field?.getClientRects?.().length?field.closest("form")||field:section;
      destination.tabIndex=-1;destination.focus({preventScroll:true});destination.scrollIntoView({block:"start"});
    }
  };
  window.addEventListener("sama:profile-changed",()=>{clearTimeout(timer);stop();state=null;draw()});
  el("language")?.addEventListener("change",draw);
  document.addEventListener("DOMContentLoaded",draw);
  window.addEventListener("sama:sale-recorded",e=>{
    if(!state?.ready||!eligible()||state.sold||state.later||state.profile!==e.detail?.profile)return;
    state.finished=true;state.sold=true;draw();
  });
  window.SamaPilot={
    inventory(b,p,products,sales){
      if(!ensure(b,p))return;
      const first=!state.ready;
      state.ready=true;state.products=products.filter(item=>item.is_active!==false&&item.sync_status!=="rejected").length;
      state.stock=products.some(item=>Number(item.stock)>0 && item.is_active!==false && item.sync_status!=="rejected");
      state.sold=sales.some(sale=>sale.sync_status!=="rejected" && !["cancelled","canceled","void"].includes(sale.status));
      if(!state.sold)state.finished=false;
      if(first&&!state.sold)void readSector(state);
      draw();offer();
    },
    cash(b,p,status){if(ensure(b,p)){state.status=status;draw()}}
  };
})();
