"use strict";
(()=>{
  const by=id=>document.getElementById(id);
  const one=(root,q)=>root.querySelector(q);
  const all=(root,q)=>Array.from(root.querySelectorAll(q));
  const role=()=>window.SamaStaffSession?.getActiveProfile?.()?.role;
  const make=(tag,cls="")=>{
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(tag==="button")n.type="button";
    return n;
  };
  const localized=[];
  const local=(node,fr,en,wo)=>{
    node.setAttribute("data-sama-user-text","");
    const render=()=>{
      const value=({en,wo})[document.documentElement.lang]||fr;
      if(node.textContent!==value)node.textContent=value;
    };
    localized.push(render);render();return node;
  };
  const back=(fn,labels)=>{
    const b=local(make("button","cn-back"),...labels);
    b.onclick=fn;return b;
  };
  const bring=node=>{
    if(node.getClientRects().length&&node.getBoundingClientRect().top<0)
      node.scrollIntoView({block:"start"});
  };
  const dashboard=by("view-dashboard"),settings=by("view-settings"),plans=by("subscriptionPlans");
  if(!dashboard||!settings||!plans)return;
  const metrics=one(dashboard,".dashboard-grid");
  const menu=make("div","cn-home");
  const panels=one(dashboard,".dashboard-panels");
  const tiles=[
    [by("alerts").parentElement,"⚠️","Alertes stock","Stock alerts","Yégle stok"],
    [by("recent").parentElement,"🕘","Activité","Activity","Jaar-jaar"],
    [one(dashboard,".sama-trend-panel"),"📈","Courbe des ventes","Sales trend","Doxinu njaay"],
    [by("businessAnalytics"),"📊","Statistiques","Statistics","Xibaar yi"],
    [by("performance97"),"🎯","Objectifs","Performance","Njëmu liggéey"],
    [by("groupReport"),"🏪","Boutiques","Stores","Bitig yi"]
  ].filter(([node])=>node);
  let opened=null;
  const homeBack=back(()=>showHome(null,true),["‹ Accueil","‹ Home","‹ Kër"]);
  metrics.after(menu,homeBack);
  const blocked=n=>n.hidden||n.classList.contains("hidden")||n.style.display==="none";
  function isUnavailable(node){
    return blocked(node)||(node===by("recent").parentElement&&!["owner","manager"].includes(role()));
  }
  function showHome(target,scroll=false){
    opened=target;

    for(const [node,,,,,button] of tiles){
      button.hidden=isUnavailable(node);
      if(target===node&&button.hidden)opened=null;
    }
    for(const [node] of tiles)node.classList.toggle("cn-away",node!==opened);
    for(const node of [metrics,by("sbPilot"),by("trialReminder"),one(dashboard,"sama-install")])
      node?.classList.toggle("cn-away",!!opened);
    panels.classList.toggle("cn-away",!opened||!panels.contains(opened));
    menu.hidden=!!opened;homeBack.hidden=!opened;
    if(scroll)bring(opened?homeBack:dashboard);
  }
  const watchHome=new MutationObserver(()=>{
    if(tiles.some(([node,,,,,btn])=>btn.hidden!==isUnavailable(node)))showHome(opened);
  });
  for(const tile of tiles){
    const [node,icon,...labels]=tile;
    const button=make("button"),badge=make("span");
    badge.textContent=icon;badge.setAttribute("aria-hidden","true");
    button.append(badge,local(make("b"),...labels));
    if(node.contains(by("alerts"))){
      const count=make("small");
      const update=()=>{
        const n=by("alerts").querySelectorAll(".warning").length;
        count.hidden=!n;count.textContent=String(n);
      };
      new MutationObserver(update).observe(by("alerts"),{childList:true});
      update();button.append(count);
    }
    button.onclick=()=>showHome(node,true);
    menu.append(button);tile.push(button);
    watchHome.observe(node,{attributes:true,attributeFilter:["hidden","class","style"]});
  }
  dashboard.classList.add("cn-dashboard");showHome(null);
  one(document,'[data-view="dashboard"]')?.addEventListener("click",()=>showHome(null,true));

  // Retain the existing settings handlers, form values and role checks.
  const layout=one(settings,".settings-layout"),content=one(layout,".settings-content");
  const closeSettings=()=>{
    layout.classList.remove("cn-inside");
    bring(settings);
  };
  const settingsBack=back(closeSettings,["‹ Paramètres","‹ Settings","‹ Tëralin"]);
  content.prepend(settingsBack);
  layout.classList.add("cn-layout");
  settings.append(one(settings,".sb-links"));
  all(layout,"[data-settings-panel]").forEach(button=>{
    button.addEventListener("click",()=>{
      if(role()!=="owner")return;
      layout.classList.add("cn-inside");bring(settings);
    });
  });
  one(document,'[data-view="settings"]')?.addEventListener("click",closeSettings);
  function fold(box,heading){
    const title=one(box,heading);
    if(!title)return;
    const wrapper=make("details","cn-fold"),summary=make("summary");
    wrapper.open=false;
    box.before(wrapper);summary.append(title);
    wrapper.append(summary,box);
    wrapper.addEventListener("toggle",()=>{
      if(!wrapper.open)return;
      for(const other of all(wrapper.parentElement,":scope > .cn-fold"))if(other!==wrapper)other.open=false;
      bring(wrapper);
    });
  }
  for(const box of all(settings,".security-settings-card"))fold(box,".security-settings-heading");
  for(const box of all(settings,".rd-box"))fold(box,"h2");
  const team=one(settings,'[data-settings-content="team"] .settings-subsection');
  if(team)fold(team,"h3");
  const prefs=one(settings,'[data-settings-content="preferences"] .settings-placeholder');
  if(prefs){
    const langs=make("div","cn-lang");
    for(const [code,title] of [["fr","Français"],["wo","Wolof"],["en","English"]]){
      const btn=make("button");btn.textContent=title;btn.lang=code;
      btn.setAttribute("data-sama-user-text","");
      btn.onclick=()=>{by("language").value=code;by("language").dispatchEvent(new Event("change",{bubbles:true}))};
      langs.append(btn);
    }
    prefs.replaceWith(langs);
  }

  const cards=all(plans,".subscription-plan-card");
  const choice=make("div","cn-plans");
  const grid=one(plans,".subscription-plan-grid");
  grid.before(choice);
  const tabs=[];
  let selected;
  const currentPlan=()=>typeof getEffectiveSubscriptionPlan==="function"?getEffectiveSubscriptionPlan():"starter";
  function pick(plan){
    selected=tabs.some(x=>x.plan===plan)?plan:"starter";
    for(const tab of tabs){
      const active=tab.plan===selected;
      tab.btn.setAttribute("aria-pressed",String(active));
      tab.card.classList.toggle("cn-away",!active);
      if(!active){tab.rates.open=false;tab.benefits.open=false;}
    }
    one(plans,".subscription-feature-disclaimer").hidden=selected!=="premium";
  }
  function prices(){
    for(const {card,amount} of tabs){
      amount.textContent=one(card,".subscription-price strong").textContent+" F";
    }
  }
  for(const card of cards){
    const plan=one(card,"[data-unitech-plan]").dataset.unitechPlan;
    const btn=make("button"),name=make("b"),amount=make("span");
    name.textContent=one(card,"h3").textContent;
    btn.dataset.plan=plan;btn.append(name,amount);choice.append(btn);
    btn.onclick=()=>pick(plan);
    const rates=make("details","cn-rates"),sheet=one(card,".subscription-rate-sheet");
    sheet.before(rates);
    rates.append(local(make("summary"),"Tarifs sur 1, 3 ou 12 mois","1, 3 or 12 months","1, 3 walla 12 weer"),sheet);
    const list=one(card,".subscription-feature-list");
    const benefits=make("details","cn-benefits");
    const summary=local(make("summary"),"Tous les avantages","All benefits","Njariñ yépp");
    const brief=make("div","cn-brief");
    const info={
      starter:["Une boutique · vente, stock et crédits","One shop · sales, stock and credit","Benn bitig · njaay, stok ak bor"],
      business:["Starter + caissier, panier et factures","Starter + cashier, cart and invoices","Starter + caissier, panier ak faktuur"],
      premium:["Business + multi-boutiques et pilotage","Business + multiple stores and insights","Business + saytu ay bitig"]
    }[plan];
    local(brief,...info);
    list.before(brief,benefits);benefits.append(summary,list);
    benefits.ontoggle=()=>{if(benefits.open)rates.open=false};
    rates.ontoggle=()=>{if(rates.open)benefits.open=false};
    tabs.push({plan,btn,card,amount,rates,benefits});
    new MutationObserver(prices).observe(one(card,".subscription-price strong"),{childList:true,characterData:true,subtree:true});
  }
  const resetPlans=()=>{
    for(const tab of tabs){tab.benefits.open=false;tab.rates.open=false}
    prices();pick(currentPlan());
  };
  plans.classList.add("cn-subscription");resetPlans();
  by("subscriptionTab").addEventListener("click",resetPlans);
  one(document,'[data-view="subscription"]').addEventListener("click",()=>bring(by("view-subscription")));
  const langUpdate=()=>{
    for(const update of localized)update();
    all(settings,".cn-lang button").forEach(b=>b.setAttribute("aria-pressed",String(b.lang===document.documentElement.lang)));
  };
  new MutationObserver(langUpdate).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  langUpdate();
  window.addEventListener("sama:profile-changed",()=>{
    showHome(null);layout.classList.remove("cn-inside");
    all(settings,".cn-fold").forEach(f=>f.open=false);resetPlans();
  });
})();

// Announce only built-in destinations, never balances or personal names.
function setupSpokenNavigation(nav,toggle){
  if(!nav||!toggle)return;
  const tabs=Array.from(nav.querySelectorAll("button[data-view]"));
  const audio=window.speechSynthesis;
  let voice=null,enabled=false,language="";
  const notice=document.createElement("small");
  notice.setAttribute("role","status");
  notice.setAttribute("data-sama-user-text","");
  notice.hidden=true;
  notice.style.cssText="flex-basis:100%;background:#fff;color:#104c39;padding:6px;border-radius:8px";
  toggle.after(notice);
  const current=()=>{
    for(const tab of tabs){
      if(tab.classList.contains("active")&&!tab.hidden)tab.setAttribute("aria-current","page");
      else tab.removeAttribute("aria-current");
    }
  };
  const paint=()=>{
    toggle.setAttribute("aria-pressed",String(enabled));
    toggle.firstElementChild.textContent=enabled?"🔊":"🔈";
  };
  const stop=()=>{
    if(enabled)audio?.cancel();
    enabled=false;notice.hidden=true;paint();
  };
  const refresh=()=>{
    const lang=document.documentElement.lang||"fr";
    if(language!==lang)stop();
    language=lang;
    const label=({fr:"Écouter les menus et les champs",en:"Read menus and field labels aloud",wo:"Déglu turu pàcc yi ak li nga war a bind"})[lang];
    toggle.title=label;toggle.setAttribute("aria-label",label);
    voice=audio?.getVoices?.().find(v=>v.localService&&v.lang.toLowerCase().split(/[-_]/)[0]===lang);
    if(!window.SpeechSynthesisUtterance)voice=null;
    toggle.hidden=false;
    if(!voice&&enabled)stop();
    if(voice)notice.hidden=true;
  };
  function speak(tab){
    if(!enabled||!voice||!tab||tab.hidden||tab.classList.contains("hidden"))return;
    const name=tab.querySelector("span")?.textContent.trim();
    readLabel(name);
  }
  function readLabel(name){
    if(!enabled||!voice||!name)return;
    audio.cancel();
    const phrase=new window.SpeechSynthesisUtterance(name);
    phrase.lang=voice.lang;phrase.voice=voice;phrase.rate=0.9;
    audio.speak(phrase);
  }
  toggle.addEventListener("click",()=>{
    if(enabled)return stop();
    refresh();
    if(!voice){
      notice.textContent=({fr:"Aucune voix française locale disponible sur cet appareil.",en:"No local English voice is available on this device.",wo:"Amul baatu wolof ci aparey bii."})[language];
      notice.hidden=!notice.hidden;
      return;
    }
    enabled=true;paint();speak(tabs.find(t=>t.classList.contains("active")));
  });
  for(const tab of tabs)tab.addEventListener("click",()=>speak(tab));
  // Lire uniquement le libellé des champs prévus, jamais leur contenu.
  const fields=new Set(["productName","productPrice","productCost","productStock","productBarcode",
    "saleProductSearch","saleQty","salePayment","expenseName","expenseAmount","expensePayment",
    "openingAmount","countedAmount","cashMoveType","cashMoveAmount","cashMoveReason"]);
  document.addEventListener("focusin",event=>{
    const input=event.target;
    if(!enabled||!fields.has(input.id)||input.disabled||input.hidden)return;
    const label=document.querySelector('label[for="'+input.id+'"]');
    readLabel(label?.textContent.trim());
  });
  new MutationObserver(current).observe(nav,{subtree:true,attributes:true,attributeFilter:["class","hidden"]});
  new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
  audio?.addEventListener?.("voiceschanged",refresh);
  window.addEventListener("sama:profile-changed",stop);
  current();refresh();
}
setupSpokenNavigation(document.querySelector(".main-navigation"),document.getElementById("navVoice"));
