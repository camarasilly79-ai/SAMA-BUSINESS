// SAMA BUSINESS — Support partagé. Le serveur détermine les droits et le commerce.
(() => {
'use strict';
const categories={claim:'Réclamation',bug:'Problème technique',payment:'Facturation',help:'Demande d’aide',idea:'Suggestion'};
const statuses={open:'Ouvert',progress:'En cours',waiting:'Réponse envoyée',resolved:'Résolu'};
const priorities={normal:'Normale',high:'Haute',urgent:'Urgente'};
const authors={owner:'Propriétaire',manager:'Gestionnaire',founder:'Support SAMA'};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=v=>new Date(v).toLocaleString('fr-FR',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Dakar'});
const options=(map,selected)=>Object.entries(map).map(([v,label])=>`<option value="${v}" ${selected===v?'selected':''}>${label}</option>`).join('');
const icon='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M5 17H3V5h18v12H11l-6 4zM7 9h10M7 13h6"/></svg>';
function mount({founder,send,identity}){
  const host=document.createElement('div');
  document.body.append(host);
  const root=host.attachShadow({mode:'closed'});
  root.innerHTML=`<style>
  *{box-sizing:border-box}dialog{width:min(94vw,620px);max-height:90vh;max-height:90dvh;padding:0;border:none;border-radius:20px;background:#f5f8f7;color:#133e34;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden;box-shadow:0 20px 80px #041f2940}
  dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#03271f99}
  header,.row,.meta,.tools{display:flex;gap:10px;align-items:center;justify-content:space-between}
  header{padding:12px 16px;background:#064b39;color:white;border-bottom:3px solid #d5b668;flex:none}
  header b{display:flex;gap:9px;align-items:center;font-size:17px}
  main{padding:16px;overflow:auto;overscroll-behavior:contain;padding-bottom:calc(18px + env(safe-area-inset-bottom))}
  input,button,select,textarea{border:1px solid #c9dbd5;background:white;border-radius:12px;padding:11px;color:#133e34;font:inherit;min-height:46px;min-width:0;max-width:100%}
  button{font-weight:650;cursor:pointer;touch-action:manipulation}button:disabled{opacity:.55}button:hover{border-color:#008261}
  header button{background:#ffffff18;color:white;border:0}button.primary{color:white;background:#056249;border-color:#056249}
  label{display:grid;gap:5px;font-weight:600;font-size:14px}
  input,select,textarea{width:100%;font-size:16px;font-weight:400}
  form,.stack{display:grid;gap:12px}textarea{min-height:110px;resize:vertical}
  h2,p{margin:0}h2{font-size:19px}small,.meta,.hint{font-size:13px;line-height:1.5;color:#50695f}
  .meta,.tools,.row{flex-wrap:wrap}.tools>*{flex:1 1 115px}
  .tools{margin-bottom:12px}button.ticket,article,.empty,.stats,form.box{border-radius:15px;background:white;padding:15px;border:1px solid #dfe9e4}
  button.ticket{display:grid;gap:6px;text-align:left;width:100%;font-weight:400}
  button.ticket.unread{border-left:4px solid #007c58}.unread b{color:#006244}
  .pill{font-weight:650;color:#12533f;background:#e5f4ed;border-radius:20px;padding:4px 9px;font-size:12px}
  .urgent{background:#ffede5;color:#a33315}.stats{display:flex;gap:8px;margin-bottom:14px}
  .stats div{flex:1;font-size:12px;color:#526e63}.stats b{display:block;font-size:20px;color:#064b39}
  article{max-width:94%}article.mine{margin-left:auto;background:#e1f2eb}article p{white-space:pre-wrap;margin-top:7px}
  .event{color:#466257;text-align:center;font-size:13px;padding:6px 0}
  #error:not(:empty){padding:12px 16px;color:#932e1f;background:#fff0eb}
  .stack>*,.stack,.ticket,.box{min-width:0;overflow-wrap:anywhere}
  @media(max-width:520px){dialog{width:100vw;max-width:100vw;max-height:94dvh;margin:auto 0 0;border-radius:20px 20px 0 0}main{padding:14px 12px calc(16px + env(safe-area-inset-bottom))}header b{font-size:16px}}
  </style><dialog aria-label="Assistance SAMA BUSINESS"><header><b>${icon} Support SAMA</b><button data-op="close">Fermer</button></header><div id="error" role="alert"></div><main></main></dialog>`;
  const $=s=>root.querySelector(s), box=$('dialog'), main=$('main');
  let current=null,seq=0,loading=false,items=[],active=null,filter='',query='',unread=null,last=0,requestId='',draft=false;
  function badge(){
    const trigger=document.getElementById('samaSupportOpen');
    if(!trigger)return;
    trigger.hidden=!current;
    const label=unread===null?'':unread>0?unread+' non lu'+(unread>1?'s':''):'';
    if(trigger.dataset.count!==String(unread)){
      trigger.dataset.count=String(unread);
      trigger.innerHTML=icon+'<span>'+(founder?'Support commerçants':'Aide et réclamations')+'</span><strong>'+label+'</strong><span aria-hidden="true">›</span>';
    }
  }
  function reset(){
    current=null;seq++;items=[];active=null;unread=null;last=0;draft=false;query='';filter='';loading=false;requestId='';
    box.close();main.replaceChildren();$('#error').textContent='';badge();
  }
  async function tick(force=false){
    const key=identity();
    if(current!==key){reset();current=key}
    badge();
    if(!key||document.hidden||!navigator.onLine||loading||(!force&&Date.now()-last<45000))return;
    last=Date.now();const id=seq;
    try{
      const r=await send({action:'count'});
      if(id!==seq||identity()!==key)return;
      unread=r.unread;badge();
      if(box.open&&!active&&!draft&&main.querySelector('#results')&&document.activeElement!==host)load({action:'list'});
    }catch(e){if(id===seq&&e.message==='403')reset()}
  }
  function cards(){
    const results=items.filter(x=>(filter==='unread'?x.unread:filter==='urgent'?x.priority==='urgent'&&x.status!=='resolved':!filter||x.status===filter)&&
      (x.name+' '+x.subject+' '+x.num+' '+categories[x.category]).toLowerCase().includes(query.trim().toLowerCase()));
    $('#results').innerHTML=results.map(x=>`<button class="ticket ${x.unread?'unread':''}" data-op="read" data-id="${x.id}">
      <div class="meta"><span>Nº ${x.num} · ${categories[x.category]}</span><span>${x.unread?'● Non lu':''}</span></div>
      <b>${esc(x.subject)}</b>${founder?'<span>'+esc(x.name)+'</span>':''}
      <div class="row"><span class="pill">${statuses[x.status]}</span>${x.priority!=='normal'?'<span class="pill urgent">'+priorities[x.priority]+'</span>':''}<small>${date(x.updated_at)}</small></div></button>`).join('')||'<p class="empty">'+(items.length?'Aucun résultat pour cette recherche.':founder?'Aucune demande reçue.':'Aucune demande pour le moment. Utilisez « Nouvelle demande » pour contacter le support.')+'</p>';
  }
  function list(){
    const rated=items.filter(x=>x.rating);
    const avg=rated.length?(rated.reduce((v,t)=>v+t.rating,0)/rated.length).toLocaleString('fr-FR',{maximumFractionDigits:1})+'/5':'—';
    main.innerHTML=`<div class="tools">${founder?'':'<button class="primary" data-op="new">Nouvelle demande</button>'}<button data-op="list">Actualiser</button></div>
      <div class="stats"><div><b>${items.filter(x=>x.status!=='resolved').length}</b>En cours</div><div><b>${unread}</b>Non lus</div><div><b>${avg}</b>${rated.length} avis</div></div>
      <div class="tools"><input type="search" aria-label="Rechercher" placeholder="Rechercher…" value="${esc(query)}"><select aria-label="Filtrer les demandes">${options({'':'Toutes',unread:'Non lues',urgent:'Urgentes',...statuses},filter)}</select></div><div class="stack" id="results"></div>`;
    $('input').oninput=e=>{query=e.target.value;cards()};
    $('select').onchange=e=>{filter=e.target.value;cards()};
    cards();
  }
  const back='<button data-op="list">← Demandes</button>';
  const note='<p class="hint">Échange partagé avec le propriétaire, les gestionnaires et le support. Ne communiquez aucun PIN, mot de passe ou code de paiement.</p>';
  function create(){
    draft=true;requestId=crypto.randomUUID();
    main.innerHTML=`<div class="stack">${back}<h2>Nouvelle demande</h2><form data-action="create">
      <label>Catégorie<select name="category">${options(categories)}</select></label>
      <label>Objet<input name="subject" required minlength="3" maxlength="120" placeholder="Ex. Écart de caisse"></label>
      <label>Description<textarea name="body" required minlength="3" maxlength="2000" placeholder="Que s’est-il passé ? À quel moment ?"></textarea></label>
      ${note}<button class="primary">Envoyer au support</button></form></div>`;
    main.scrollTop=0;
  }
  function thread(messages,action){
    const x=active;
    main.innerHTML=`<div class="stack"><div class="row">${back}<button data-op="read" data-id="${x.id}">Actualiser</button></div>
      <small>Nº ${x.num} · ${esc(x.name)} · ${categories[x.category]}</small><h2>${esc(x.subject)}</h2>
      <div class="meta"><span class="pill">${statuses[x.status]}</span>Priorité · ${priorities[x.priority]}</div>
      ${founder?`<form data-action="manage" class="box"><div class="tools"><label>Priorité<select name="priority">${options(priorities,x.priority)}</select></label><label>État<select name="status">${options(statuses,x.status)}</select></label></div><button>Mettre à jour</button></form>`:''}
      ${messages.map(m=>{
        const stamp=date(m.at);
        if(m.kind==='manage'){const [s,p]=m.body.split('/');return '<div class="event">Support · '+statuses[s]+' · Priorité '+priorities[p]+'<br>'+stamp+'</div>'}
        if(m.kind==='rate')return '<div class="event">Satisfaction · '+esc(m.body)+'/5 · '+stamp+'</div>';
        return `<article class="${(m.author==='founder')===founder?'mine':''}"><div class="meta"><b>${authors[m.author]}</b><span>${stamp}</span></div><p>${esc(m.body)}</p></article>`
      }).join('')}
      ${!founder&&x.status==='resolved'&&!x.rating?`<form class="box" data-action="rate"><label>Votre satisfaction<select name="rating" required><option value="">Choisir une note</option>${[1,2,3,4,5].map(n=>'<option value="'+n+'">'+n+' / 5</option>').join('')}</select></label><button>Envoyer ma note</button></form>`:''}
      <form data-action="reply"><label>Réponse<textarea required name="body" maxlength="2000" placeholder="Votre message…"></textarea></label>${note}<button class="primary">${x.status==='resolved'?'Rouvrir et répondre':'Envoyer la réponse'}</button></form></div>`;
    if(action==='reply')main.scrollTop=main.scrollHeight;
  }
  async function load(payload){
    if(loading||!current||identity()!==current)return;
    const id=++seq;
    loading=true;$('#error').textContent='';
    main.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{
      if(!navigator.onLine)throw Error('offline');
      const r=await send(payload);
      if(seq!==id||!box.open||identity()!==current)return;
      items=r.tickets;active=items.find(x=>x.id===r.id)||null;draft=false;
      unread=items.filter(x=>x.unread).length;badge();last=Date.now();
      main.scrollTop=0;
      if(active)thread(r.messages,payload.action);else list();
    }catch(e){
      if(seq!==id)return;
      $('#error').textContent=e.message==='403'?'Profil non autorisé ou session expirée. Rouvrez votre profil.':e.message==='offline'?'Connexion Internet requise. Aucun envoi effectué.':e.message==='409'?'Demande modifiée. Copiez votre texte puis actualisez la conversation.':'Opération non confirmée. Vérifiez vos demandes ou réessayez.';
      if(!main.querySelector('button'))main.innerHTML='<button data-op="list">Réessayer</button>';
    }finally{if(seq===id){loading=false;main.querySelectorAll('button').forEach(b=>b.disabled=false)}}
  }
  function discard(){return !main.querySelector('textarea')?.value.trim()||confirm('Abandonner le message en cours ?')}
  root.addEventListener('click',e=>{
    const b=e.target.closest('[data-op]');if(!b||!discard())return;
    const op=b.dataset.op;
    if(op==='close')box.close();
    else if(op==='new')create();
    else load({action:op,id:b.dataset.id});
  });
  box.oncancel=e=>{if(!discard())e.preventDefault()};
  box.onclose=()=>{if(box.open)return;seq++;loading=false;active=null;items=[];draft=false;main.replaceChildren();$('#error').textContent=''};
  root.addEventListener('submit',e=>{
    e.preventDefault();
    const form=e.target,action=form.dataset.action,values=Object.fromEntries(new FormData(form));
    if(values.body!==undefined&&(values.body.trim().length<(action==='create'?3:1)||values.subject?.trim().length<3)){$('#error').textContent='Complétez les champs sans espaces inutiles.';return}
    if(action==='manage'&&values.status===active.status&&values.priority===active.priority){$('#error').textContent='Modifiez la priorité ou le statut.';return}
    if(action!=='reply'&&action!=='create'&&!discard())return;
    load({action,...values,id:active?.id,revision:active?.revision,request:requestId});
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest('#samaSupportOpen'))return;
    tick();if(!current)return;
    box.showModal();main.innerHTML='<p>Ouverture des demandes…</p>';load({action:'list'});
  });
  window.addEventListener('pagehide',reset);
  window.addEventListener('online',()=>tick(true));
  document.addEventListener('visibilitychange',()=>tick(!document.hidden));
  setInterval(()=>tick(),2000);
  return {reset,tick};
}
window.SamaSupport={mount};
})();
