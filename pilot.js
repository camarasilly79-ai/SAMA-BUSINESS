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
  let timer,scope=null,stage=-1;
  const modal=document.createElement("dialog");
  modal.id="practice114";modal.setAttribute("data-sama-user-text","");
  modal.setAttribute("aria-labelledby","practiceTitle");
  document.body.append(modal);
  const t=(fr,en,wo)=>({en,wo}[el("language")?.value]||fr);
  const money=n=>n.toLocaleString("fr-FR")+" F";
  const demoLabel=()=>mandatory?t("Guide · 4 étapes","Guide · 4 steps","Tegtal · 4 jéego"):t("Démo complète · 6 étapes","Full demo · 6 steps","Misaal bu mat · 6 jéego");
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
    const missing=()=>t("Voix locale indisponible. Suis le cadre doré.","Follow the gold outline.","Toppal li ñu ràmmee.");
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
    modal.classList.remove('fullTour');demoWindow=null;
    silence();refreshVoice=null;narration="";
    scope=null;stage=-1;mandatory=false;runId++;
    if(modal.open)modal.close();
    modal.replaceChildren();
  }
  const cutoff=Date.parse("2026-12-27T00:00:00Z");
  const required=()=>state?.profile.role==="owner"&&Date.parse(currentUser?.created_at)>=cutoff;
  const passKey=()=>"sama:guide1242:"+currentUser.id;
  const passed=new Set();
  function complete(){
    if(!required())return true;
    try{return passed.has(passKey())||localStorage.getItem(passKey())==="done"}catch{return passed.has(passKey())}
  }
  let mandatory=false,runId=0;
  const create=(parent,tag,txt)=>{
    const n=document.createElement(tag);if(txt!=null)n.textContent=txt;parent.append(n);return n;
  };
  function action(parent,label,fn,primary=false){
    const b=create(parent,"button",label);b.type="button";if(primary)b.className="go";
    b.onclick=()=>{if(b.isConnected&&modal.open&&eligible()&&scope===state)fn()};return b;
  }
  function exitButton(parent){
    action(parent,mandatory?t("Changer de profil","Switch profile","Soppi profil"):t("Quitter la démo","Exit demo","Génn ci misaal bi"),()=>{
      if(mandatory){void logout();return}
      stop();
    });
  }
  function header(title){
    modal.classList.remove('fullTour');demoWindow=null;
    silence();refreshVoice=null;modal.replaceChildren();
    const top=create(modal,"div");top.className="guideTop";
    const name=create(top,"strong",title);name.id="practiceTitle";name.tabIndex=-1;
    exitButton(top);modal.scrollTop=0;
    return top;
  }
  function currentRun(id){return id===runId&&scope===state&&eligible()&&modal.open}
  function checkpoint1250(k){if(mandatory)window.SamaJourney1250?.mark(k)}
  function retry(id,finish){
    if(!currentRun(id))return;
    header(t("Connexion nécessaire","Connection required","Jokkul ci internet"));
    create(modal,"p",t("Vérifie ta connexion puis réessaie. Ta progression est conservée sur cet appareil.","Check your connection and retry. Progress is kept on this device.","Seetal sa jokkoo te jéemaat. Denc nañu fi nga tollu."));
    action(modal,t("Réessayer","Retry","Jéemaat"),()=>checkGuide(finish),true);
  }
  async function checkGuide(finish=false){
    checkpoint1250(finish?"confirm":"check");
    const id=++runId;
    header(t("Guide de démarrage","Getting started","Téereb ndimbal"));
    create(modal,"p",t("Vérification…","Checking…","Seet gi…"));
    try{
      const {data,error}=await supabaseClient.rpc("sama_guide_1242",{shop_id:scope.business,finish});
      if(!currentRun(id))return;
      if(error||typeof data?.done!=="boolean")throw Error();
      if(data.sector)rememberSector(data.sector);
      if(data.done){
        passed.add(passKey());try{localStorage.setItem(passKey(),"done")}catch{}
        pref("choice","done");pref("tour12431","0");pref("skip124","0");scope.skip=false;
        mandatory=false;stop();draw();return;
      }
      if(!data.sector)return pickSector();
      stage=Math.max(0,Math.min(3,parseInt(pref("tour12431"),10)||0));paintDemo();
    }catch{if(currentRun(id))checkpoint1250(finish?"confirm_error":"check_error");retry(id,finish)}
  }
  function pickSector(){
    checkpoint1250("sector");
    const id=++runId;
    header(t("Bienvenue","Welcome","Dalal ak jàmm")+" · "+currentBusinessName);
    create(modal,"p",t("Choisis ton activité, puis suis les 4 étapes pour découvrir ton bénéfice. Tu vas t’entraîner sans toucher à ta vraie boutique.","Choose your sector and follow 4 steps to see your profit. Your real shop stays unchanged.","Tànnal sa liggéey, topp 4 jéego yi ngir gis sa njariñ. Misaal rekk la."));
    const l=create(modal,"label",t("Secteur d’activité","Business sector","Sa liggéey"));
    const select=create(l,"select");select.add(new Option(t("Choisir","Choose","Tànn"),""));
    sectors.forEach((v,i)=>select.add(new Option(t(...v),String(i))));
    const other=create(modal,"input");other.hidden=true;other.maxLength=100;other.placeholder=t("Ton activité","Your sector","Sa liggéey");other.setAttribute("aria-label",other.placeholder);
    select.onchange=()=>{other.hidden=select.value!==String(sectors.length-1)};
    const note=create(modal,"p");note.setAttribute("role","status");
    const save=action(modal,t("Enregistrer et commencer","Save and start","Aar te tàmbali"),async()=>{
      const value=select.value===""?"":other.hidden?sectors[Number(select.value)][0]:other.value.trim();
      if(!value){note.textContent=t("Précise ton activité.","Choose your sector.","Tànnal sa liggéey.");return}
      save.disabled=true;
      try{
        const res=await window.SamaStaff.updateBusinessProfile({business_type:value});
        if(!currentRun(id))return;
        if(res?.business?.id!==state.business||res.business.business_type!==value)throw Error();
        rememberSector(value);state.skip=false;pref("skip124","0");
        if(el("businessSettingType"))el("businessSettingType").value=value;
        stage=0;paintDemo();
      }catch{if(currentRun(id))checkpoint1250("sector_error");save.disabled=false;note.textContent=t("Échec de l’enregistrement. Vérifie ta connexion et réessaie.","Could not save. Check your connection and retry.","Mënul a denc. Seetal sa jokkoo te jéemaat.")}
    },true);
  }
  function start(invite){
    if(!eligible()||modal.open)return;
    scope=state;mandatory=!complete();
    modal.showModal();
    if(mandatory){void checkGuide();return}
    if(invite){
      pref("choice","offered");header(demoLabel());
      create(modal,"p",t("Entraîne-toi avec les formulaires de ta boutique, sans modifier tes données.","Practise with the shop forms without changing your data.","Jéemal ci sa xëti bitig, te dara du soppeeku."));
      action(modal,t("Commencer","Start","Tàmbali"),()=>{stage=0;paintDemo()},true);
    }else{stage=0;paintDemo()}
  }
  let demoWindow=null;
  function paintDemo(){
    if(!eligible()||scope!==state)return stop();
    const id=++runId;
    silence();modal.replaceChildren();modal.classList.add("fullTour");
    modal.setAttribute("aria-label",demoLabel());
    const frame=create(modal,"iframe");frame.title=demoLabel();
    frame.setAttribute("sandbox","allow-scripts");
    const params=new URLSearchParams({lang:el("language").value,step:String(stage)});
    if(mandatory){params.set("required","1");params.set("express","1")}
    params.set("voice",pref("guideVoice")==="0"?"0":"1");
    frame.setAttribute("allow","autoplay");
    demoWindow={frame,id};checkpoint1250("loading");
    frame.src="demo-guidee.html#"+params.toString();
    const fallback=create(modal,"button",t("Recharger la démo","Reload demo","Yeesal misaal bi"));
    fallback.hidden=true;fallback.onclick=()=>paintDemo();
    setTimeout(()=>{if(currentRun(id)&&!demoWindow?.ready){checkpoint1250("timeout");modal.classList.remove("fullTour");frame.remove();fallback.hidden=false;exitButton(modal)}},15000);
  }
  window.addEventListener("message",e=>{
    const w=demoWindow,d=e.data;
    if(!w||!w.frame.isConnected||e.source!==w.frame.contentWindow||d?.tour!=="sama12431"||!currentRun(w.id))return;
    if(d.event==="voice"&&typeof d.value==="boolean"){pref("guideVoice",d.value?"1":"0");return}
    if(d.event==="shown"&&typeof d.value==="string"&&d.value.startsWith("d"+stage)){checkpoint1250(d.value);return}
    if(d.event==="ready"){w.ready=true;w.last=mandatory&&d.value===4?3:5;return}
    if(d.event==="progress"&&Number.isInteger(d.value)&&w.ready&&d.value===stage+1&&d.value<=w.last){
      stage=d.value;if(mandatory)pref("tour12431",String(stage));return;
    }
    if(d.event==="exit"){if(mandatory)void logout();else stop();return}
    if(d.event==="finish"&&w.ready&&stage===w.last){
      if(mandatory)void checkGuide(true);else{pref("choice","done");stop()}
    }
  });
  modal.oncancel=e=>{e.preventDefault();if(!mandatory)stop()};
  function enforce(){
    const p=active();
    if(!p||p.role!=="owner"||!currentBusinessId||el("appShell").hidden||el("appShell").classList.contains("hidden"))return;
    if(ensure(currentBusinessId,p)&&!complete()&&!modal.open)start(false);
  }
  modal.addEventListener("close",()=>{if(mandatory)enforce()});
  const launch=el("demoLaunch");
  launch.onclick=()=>start(false);
  function offer(){
    enforce();if(!complete()||document.querySelector("dialog[open]"))return;
    if(!eligible()||!state.ready||state.sold||state.later||modal.open||pref("choice")||!firstWeek()||!el("view-dashboard").classList.contains("active")||document.hidden)return;
    start(true);
  }
  new MutationObserver(()=>{if(scope&&!eligible())stop();enforce();if(!scope)offer()})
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
  window.addEventListener("online",()=>{if(state?.ready&&complete()){void readSector(state);draw()}});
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
    const firstBatch=step===5&&!!window.SamaCatalog1243?.start;
    el("pilotTitle").textContent=firstBatch?t("Tes premiers produits","Your first products","Sa njay yu jëkk yi"):title;
    el("pilotTip").textContent=firstBatch?t("Sélectionne plusieurs articles, indique tes prix et ton stock, puis valide une seule fois.","Pick items, enter prices and stock, then save once.","Tànnal ay njay, bind seeni njëg ak stok bi, ba noppi nga denc lépp."):tip;
    next.disabled=!!(choose&&(s.reading||s.busy||navigator.onLine===false));
    next.textContent=s.busy?t("Enregistrement…","Saving…","Aar gi…"):firstBatch?t("Créer mon catalogue","Create my catalogue","Sos sama kàttalog"):label;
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
    if(target==="products"&&state.products===0&&window.SamaCatalog1243?.start?.())return;
    const button=document.querySelector('[data-view="'+target+'"]');
    if(!button||button.hidden||button.disabled)return;
    button.click();
    const section=el("view-"+target);
    if(section&&!section.hidden){
      const field=target==="products"&&state.products===0?(el("catOpen")?.hidden===false?el("catOpen"):el("productName")):target==="cash"&&state.status==="none"?el("openingAmount"):target==="sales"&&!state.sold?(el("posHub")?.hidden?el("saleProductSearch"):el("posSearch")):null;
      const destination=field?.getClientRects?.().length?field.closest("form")||field:section;
      destination.tabIndex=-1;destination.focus({preventScroll:true});destination.scrollIntoView({block:"start"});
    }
  };
  window.addEventListener("sama:profile-changed",()=>{clearTimeout(timer);stop();state=null;draw();queueMicrotask(enforce)});
  el("language")?.addEventListener("change",draw);
  document.addEventListener("DOMContentLoaded",draw);
  window.addEventListener("sama:sale-recorded",e=>{
    if(!state?.ready||!eligible()||state.sold||state.later||state.profile!==e.detail?.profile)return;
    state.finished=true;state.sold=true;draw();
  });
  window.SamaPilot={
    sector(){if(!state||!live(state))return "";const value=state.sector||pref("sector124");return value==="-"?"":value||""},
    inventory(b,p,products,sales){
      if(!ensure(b,p))return;
      window.SamaCatalog1243?.refresh();
      const first=!state.ready;
      state.ready=true;state.products=products.filter(item=>item.is_active!==false&&item.sync_status!=="rejected").length;
      state.stock=products.some(item=>Number(item.stock)>0 && item.is_active!==false && item.sync_status!=="rejected");
      state.sold=sales.some(sale=>sale.sync_status!=="rejected" && !["cancelled","canceled","void"].includes(sale.status));
      if(state.sold)window.SamaJourney1250?.stop();
      if(!state.sold)state.finished=false;
      enforce();if(first&&!state.sold&&complete())void readSector(state);
      draw();offer();
    },
    cash(b,p,status){if(ensure(b,p)){state.status=status;draw()}}
  };
})();
