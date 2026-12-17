"use strict";
(()=>{
  const receipt=document.createElement("dialog");
  receipt.id="saleReceipt";
  document.body.append(receipt);
  const tr=(fr,en,wo)=>({en,wo}[$("language")?.value]||fr);
  const cash=n=>Number(n).toLocaleString("fr-FR")+" FCFA";
  const profile=()=>window.SamaStaffSession?.getActiveProfile?.();
  let audio, enabled=true;
  try{enabled=localStorage.getItem("sama.saleSound")!=="off"}catch{}
  function unlock(){
    if(!enabled)return;
    try{
      audio??=new (window.AudioContext||window.webkitAudioContext)();
      if(audio.state!=="running")audio.resume().catch(()=>{});
    }catch{}
  }
  document.addEventListener("click",e=>{
    if(e.target.closest?.("#qsPay,#posForm button[type=submit],#saleForm button[type=submit]"))unlock();
  },true);
  document.addEventListener("submit",e=>{
    if(["saleForm","posForm"].includes(e.target.id))unlock();
  },true);
  const played=new Set();
  function chime(id){
    if(!id||played.has(id))return;
    played.add(id);
    if(played.size>500)played.delete(played.values().next().value);
    if(!enabled||audio?.state!=="running")return;
    try{
      const tone=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;
      tone.frequency.value=660;tone.frequency.setValueAtTime(880,t+.08);
      gain.gain.value=.065;gain.gain.exponentialRampToValueAtTime(.001,t+.22);
      tone.connect(gain);gain.connect(audio.destination);tone.start(t);tone.stop(t+.23);
    }catch{}
  }
  let current=null;
  function valid(){
    return current && current.owner===profile() && current.sale.business_id===currentBusinessId &&
      ["owner","manager","cashier"].includes(current.owner?.role);
  }
  function dismiss(){
    current=null;
    if(receipt.open)receipt.close();
    receipt.textContent="";
    document.documentElement.classList.remove("receipt-open");
  }
  function paint(){
    if(!valid())return dismiss();
    const {sale:s,shop,state}=current;
    const blocked=state==="blocked";
    const title=tr("Reçu de paiement","Payment receipt","Tike fey");
    const status=blocked?tr("Vente en conflit. Vérifiez l’historique.","Sale conflict. Check history.","Seetal njaay mi ci jaar-jaar bi."):
      state==="synced"?tr("Vente confirmée","Sale confirmed","Njaay mi dëggu na"):
      tr("Provisoire · synchronisation en attente","Provisional · pending sync","Tike buy xaar yeesal");
    const method={cash:tr("Espèces","Cash","Xaalis"),orange_money:"Orange Money",wave:"Wave",other:tr("Autre","Other","Yeneen")}[s.payment];
    const date=new Date(s.date).toLocaleString($("language")?.value==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar"});
    const lines=[shop,title,status,date,"N° "+s.id,""];
    const items=s.items||[{productName:s.productName,quantity:s.quantity,unitPrice:s.unitPrice,lineTotal:s.total}];
    for(const i of items)lines.push(i.productName+"\n"+i.quantity+" × "+cash(i.unitPrice)+" = "+cash(i.lineTotal));
    lines.push("",tr("Total","Total","Mboolem")+" · "+cash(s.total),method);
    if(s.payment==="cash"&&s.received!=null){
      lines.push(tr("Reçu","Received","Jot")+" · "+cash(s.received),tr("Monnaie","Change","Weccit")+" · "+cash(s.change));
    }
    lines.push("",tr("Merci pour votre achat !","Thank you!","Jërëjëf !"));
    const text=lines.join("\n");
    receipt.textContent="";
    receipt.setAttribute("aria-label",title);
    receipt.classList.toggle("conflict",blocked);
    const add=(parent,tag,value)=>{
      const n=document.createElement(tag);n.textContent=value;parent.append(n);return n;
    };
    const head=add(receipt,"header","");
    add(head,"b",blocked?"⚠": "✓ "+title);
    add(head,"strong",cash(s.total));
    add(head,"small",status).setAttribute("role","status");
    const paper=add(receipt,"article","");
    paper.setAttribute("data-sama-user-text","");
    add(paper,"h2",shop);add(paper,"p",date);add(paper,"small","N° "+s.id);
    for(const i of items){
      const row=add(paper,"section","");
      add(row,"b",i.productName);add(row,"span",i.quantity+" × "+cash(i.unitPrice));add(row,"strong",cash(i.lineTotal));
    }
    add(paper,"p",lines.slice(7+items.length).join("\n"));
    const foot=add(receipt,"footer","");
    const action=(label,handler)=>{
      const button=add(foot,"button",label);button.type="button";
      button.onclick=()=>{if(valid())handler();else dismiss()};
    };
    if(!blocked){
      action("🖨 "+tr("Imprimer","Print","Móol"),()=>window.print());
      action("↗ "+tr("Partager","Share","Séddoo"),async()=>{
        try{
          if(navigator.share)await navigator.share({title,text});
          else window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank","noopener,noreferrer");
        }catch(e){
          if(e.name!=="AbortError"&&valid())alert(tr("Partage indisponible. Essayez WhatsApp.","Sharing unavailable. Try WhatsApp.","Jéemal WhatsApp."));
        }
      });
      action("WhatsApp",()=>window.open("https://wa.me/?text="+encodeURIComponent(text),"_blank","noopener,noreferrer"));
    }
    if(!blocked&&state==="synced"&&["owner","manager"].includes(current.owner.role)&&typeof posAllowed==="function"&&posAllowed()&&window.SamaSaleDocument){
      action(tr("Facture","Invoice","Faktuur"),()=>{dismiss();window.SamaSaleDocument("bill",s.id)});
    }
    action((enabled?"🔊 ":"🔇 ")+tr("Son","Sound","Baati njaay"),()=>{
      enabled=!enabled;
      try{localStorage.setItem("sama.saleSound",enabled?"on":"off")}catch{}
      if(enabled)unlock();
      paint();
    });
    action(blocked?tr("Fermer","Close","Tëj"):tr("Nouvelle vente","New sale","Njaay bu bees"),dismiss);
    if(!receipt.open){receipt.showModal();document.documentElement.classList.add("receipt-open")}
  }
  window.addEventListener("sama:sale-recorded",({detail})=>{
    if(!detail?.sale || detail.profile!==profile() || detail.sale.business_id!==currentBusinessId)return;
    if(!["blocked","rejected"].includes(detail.sale.sync_status))chime(detail.sale.id);
    current={sale:detail.sale,owner:detail.profile,shop:currentBusinessName||"SAMA BUSINESS",state:"pending"};
    paint();
  });
  window.addEventListener("sama:receipt-state",({detail})=>{
    if(current && current.sale.id===detail.id && current.sale.business_id===detail.business){
      current.state=detail.state;paint();
    }
  });
  window.addEventListener("sama:profile-changed",dismiss);
  new MutationObserver(()=>{if(current&&(!valid()||$("appShell").hidden||$("appShell").classList.contains("hidden")))dismiss()})
    .observe($("appShell"),{attributes:true,attributeFilter:["class","hidden"],subtree:true});
  receipt.oncancel=dismiss;
})();
