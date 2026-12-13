// Premium · Équipe multi-boutiques
(() => {
  const el=id=>document.getElementById(id);
  const panel=el("networkTeam"), list=el("networkList"), status=el("networkStatus");
  if(!panel)return;
  const roles={manager:"Gestionnaire",cashier:"Caissier",viewer:"Consultation"};
  const events={sale:"Vente",refund:"Retour",expense:"Dépense",open:"Ouverture",close:"Clôture",assign:"Affectation",pause:"Suspension",resume:"Réactivation",role:"Rôle modifié"};
  let state=null, mode="people", version=0, busy=false, focusPerson=null;
  function owner(){return window.SamaStaffSession?.getActiveProfile?.()}
  function allowed(){
    return owner()?.role==="owner" && currentBusinessId && getEffectiveSubscriptionPlan()==="premium" &&
      outletDirectory.length>1 && !outletDirectory.some(s=>s.business_id===currentBusinessId&&s.managed);
  }
  function reset(){
    version++;state=null;busy=false;focusPerson=null;panel.hidden=true;list.replaceChildren();
    status.textContent="";el("networkSearch").value="";el("networkStats").textContent="";
    el("networkShop").replaceChildren();el("networkExpand").open=false;
    for(const control of panel.querySelectorAll("input,select,button"))control.disabled=false;
  }
  function add(parent,tag,txt="",cls=""){
    const node=document.createElement(tag);node.textContent=txt;node.className=cls;parent.append(node);return node;
  }
  function button(box,label,fn,cls=""){
    const node=add(box,"button",label,cls);node.type="button";node.onclick=fn;return node;
  }
  const currency=(n,s)=>Number(n).toLocaleString("fr-FR")+" "+(s.currency==="XOF"?"FCFA":s.currency||"");
  const shop=id=>state.shops.find(s=>s.id===id);
  const normalize=s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const labelCount=(n,label)=>n+" "+label+(n>1?"s":"");
  const sum=(rows,key)=>rows.reduce((n,p)=>n+Number(p[key]),0);
  function selector(parent,label,options,value){
    const node=add(add(parent,"label",label),"select");
    for(const [key,name] of options)node.add(new Option(name,key,false,key===value));
    return node;
  }
  async function credential(pin){
    const salt=crypto.getRandomValues(new Uint8Array(16));
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pin),"PBKDF2",false,["deriveBits"]);
    const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:210000,hash:"SHA-256"},key,256);
    const hex=a=>Array.from(a,n=>n.toString(16).padStart(2,"0")).join("");
    return ["pbkdf2_sha256","210000",hex(salt),hex(new Uint8Array(bits))].join("$");
  }
  async function request(args={},person=null,pin=""){
    if(busy||!allowed())return;
    const ticket=++version,profile=owner(),root=currentBusinessId;
    const valid=()=>ticket===version&&profile===owner()&&root===currentBusinessId&&allowed();
    const writing=!!args.p_action;
    busy=true;
    for(const c of panel.querySelectorAll("input,select,button"))c.disabled=true;
    status.textContent=writing?"Enregistrement…":"Actualisation…";
    try{
      if(!navigator.onLine)throw Error("Connexion requise.");
      if(writing&&["pause","role"].includes(args.p_action)){
        const queue=await all("sync_queue");
        if(queue.some(o=>o.operator_id===args.p_staff&&o.status!=="blocked"))
          throw Error("Synchronisez les opérations de ce profil avant de modifier son accès.");
      }
      if(pin)args.p_credential=await credential(pin);
      if(!valid())return;
      const {data,error}=await supabaseClient.rpc("sama_team_v95",{p_root:root,p_token:checkoutOwnerSession(),p_days:Number(el("networkDays").value),...args});
      if(!valid())return;
      if(error)throw error;
      state=data;
      const filter=el("networkShop"),selected=filter.value;
      filter.replaceChildren(new Option("Toutes les boutiques",""));
      for(const s of data.shops)filter.add(new Option(s.name,s.id,false,s.id===selected));
      focusPerson=person;
      status.textContent=writing?"Modification enregistrée.":"Données synchronisées · "+data.shops.length+" boutiques Premium actives";
      draw();
      if(writing){
        status.scrollIntoView({block:"nearest"});
        if(args.p_shop===root || data.staff.some(f=>f.id===args.p_staff&&f.shop===root))void loadStaffSettings(true);
      }
    }catch(e){
      if(!valid())return;
      state=null;list.replaceChildren();el("networkStats").textContent="";
      status.textContent=e.code==="P0001"||!e.code&&/^(Synchronisez|Connexion requise)/.test(e.message)?e.message:"Vérification impossible. Actualisez depuis le siège avant de réessayer.";
      status.scrollIntoView({block:"nearest"});
    }finally{
      if(ticket===version){busy=false;for(const c of panel.querySelectorAll("input,select,button"))c.disabled=false}
    }
  }
  function assignment(box,person,rows){
    const source=rows.find(f=>f.active);
    const free=state.shops.filter(s=>!rows.some(r=>r.shop===s.id));
    if(!source||!free.length)return;
    const part=add(box,"details","","ntAssign");
    add(part,"summary","Affecter à une boutique");
    const target=selector(part,"Boutique",free.map(s=>[s.id,s.name]));
    const role=selector(part,"Rôle dans cette boutique",Object.entries(roles),"viewer");
    const input=add(add(part,"label","Nouveau PIN local · 4 chiffres"),"input");
    Object.assign(input,{type:"password",inputMode:"numeric",maxLength:4,autoComplete:"new-password"});
    const msg=add(part,"p");msg.setAttribute("role","alert");
    button(part,"Confirmer l’affectation",()=>{
      if(!/^\d{4}$/.test(input.value)){msg.textContent="Saisissez les quatre chiffres du PIN.";input.focus();return}
      if(!confirm(source.name+" · "+shop(target.value).name+" · "+roles[role.value]+"\nCréer cet accès ?"))return;
      const pin=input.value;input.value="";
      request({p_action:"assign",p_staff:source.id,p_shop:target.value,p_role:role.value},person,pin);
    },"ntPrimary");
  }
  function access(box,f){
    const place=shop(f.shop),line=add(box,"section","","ntPlace");
    add(line,"strong",place.name);
    add(line,"p",roles[f.role]+" · "+(f.active?"Actif":"Suspendu"),f.active?"ntGood":"ntAlert");
    add(line,"p",labelCount(f.count,"vente")+" · "+currency(f.net,place));
    const history=add(line,"details");
    add(history,"summary","Historique · "+f.events.length);
    if(!f.events.length)add(history,"p","Aucune activité sur la période.");
    for(const e of f.events){
      const [kind,role]=e.kind.split("/");
      const time=new Date(e.at).toLocaleString("fr-FR",{timeZone:"Africa/Dakar",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
      add(history,"p",time+" · "+events[kind]+(role?" · "+roles[role]:"")+(e.amount!=null?" · "+currency(e.amount,place):""));
    }
    const actions=add(line,"details");
    add(actions,"summary","Gérer l’accès");
    const select=selector(actions,"Rôle local",Object.entries(roles),f.role);
    const explain=add(actions,"p");
    select.onchange=()=>explain.textContent=({manager:"Gestion du commerce et du stock",cashier:"Ventes et caisse",viewer:"Lecture seule"})[select.value];
    select.onchange();
    const confirmChange=label=>confirm(f.name+" · "+place.name+"\n"+label+" ? Les sessions en ligne de ce profil seront fermées. Synchronisez d’abord ses ventes sur chaque appareil.");
    button(actions,"Enregistrer le rôle",()=>{
      if(select.value===f.role){explain.textContent="Ce rôle est déjà attribué.";return}
      if(confirmChange("Passer à "+roles[select.value]))request({p_action:"role",p_staff:f.id,p_role:select.value},f.person);
    },"ntPrimary");
    const label=f.active?"Suspendre":"Réactiver";
    button(actions,label+" ici",()=>{if(confirmChange(label+" cet accès"))request({p_action:f.active?"pause":"resume",p_staff:f.id},f.person)},f.active?"ntDanger":"");
  }
  function draw(){
    list.replaceChildren();if(!state)return;
    const selected=el("networkShop").value,query=normalize(el("networkSearch").value.trim());
    const visible=state.staff.filter(f=>(!selected||f.shop===selected)&&normalize(f.name).includes(query));
    const people=new Set(visible.map(f=>f.person));
    el("networkStats").textContent=labelCount(people.size,"personne")+" · "+labelCount(visible.filter(f=>f.active).length,"accès actif")+" · "+labelCount(sum(visible,"count"),"vente");
    if(mode==="shops"){
      const shops=state.shops.filter(s=>!selected||s.id===selected).map(s=>({s,rows:visible.filter(f=>f.shop===s.id)})).sort((a,b)=>sum(b.rows,"count")-sum(a.rows,"count"));
      for(const {s,rows} of shops){
        const box=add(list,"details","","ntCard"),title=add(box,"summary");
        add(title,"strong",s.name);add(title,"span",labelCount(sum(rows,"count"),"vente")+" · "+currency(sum(rows,"net"),s));
        if(!rows.length)add(box,"p","Aucun profil correspondant.");
        for(const f of rows.sort((a,b)=>b.net-a.net))add(box,"p",f.name+" · "+labelCount(f.count,"vente")+" · "+currency(f.net,s));
      }
      return;
    }
    if(!people.size)add(list,"p",query||selected?"Aucun résultat.":"Créez un profil dans sa boutique pour commencer.");
    for(const person of people){
      const rows=state.staff.filter(f=>f.person===person),shown=visible.filter(f=>f.person===person);
      const box=add(list,"details","","ntCard"),title=add(box,"summary");
      box.open=focusPerson===person;
      add(title,"strong",shown[0].name);
      const sameCurrency=new Set(shown.map(f=>shop(f.shop).currency)).size===1;
      add(title,"span",shown.length+" accès · "+labelCount(sum(shown,"count"),"vente")+(sameCurrency?" · "+currency(sum(shown,"net"),shop(shown[0].shop)):""));
      for(const f of shown)access(box,f);
      assignment(box,person,rows);
    }
  }
  window.addEventListener("sama:profile-changed",reset);
  window.addEventListener("offline",reset);
  window.addEventListener("online",()=>{if(allowed())panel.hidden=false});
  window.addEventListener("sama:team-open",e=>{
    if(!allowed())return reset();
    panel.hidden=false;
    if(el("networkExpand").open&&!busy&&!e.detail?.networkSaved)request();
  });
  el("networkExpand").ontoggle=()=>{if(el("networkExpand").open&&!state)request()};
  el("networkDays").onchange=()=>request();
  el("networkRefresh").onclick=()=>request();
  el("networkShop").onchange=el("networkSearch").oninput=()=>{focusPerson=null;draw()};
  for(const btn of panel.querySelectorAll("[data-nt]"))btn.onclick=()=>{
    mode=btn.dataset.nt;
    for(const b of panel.querySelectorAll("[data-nt]"))b.setAttribute("aria-pressed",String(b===btn));
    draw();
  };
})();
