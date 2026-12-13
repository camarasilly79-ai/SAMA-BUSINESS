(() => {
  'use strict';
  const groups={all:'Tous les commerces',shop:'Un commerce',starter:'Starter',business:'Business',premium:'Premium'};
  const kinds={news:'Annonce',promotion:'Promotion',maintenance:'Maintenance',expiry:'Échéance',welcome:'Bienvenue'};
  const safe=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const date=v=>new Date(v).toLocaleString('fr-FR',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Dakar'});
  const options=(choices,key)=>Object.entries(choices).map(([k,v])=>`<option value="${safe(k)}" ${k===key?'selected':''}>${safe(v)}</option>`).join('');
  window.SamaNews={mount({founder,identity,send,stores}){
    const host=document.createElement('div');
    document.body.append(host);
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=`<style>
    *{box-sizing:border-box}
    dialog{width:min(94vw,630px);max-height:90vh;max-height:90dvh;overflow:hidden;border:none;border-radius:20px;background:#f3f7f5;color:#143e34;font:15px/1.48 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:0;box-shadow:0 20px 80px #042c2840}
    dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#092f2a99}
    header,.row,.meta{display:flex;align-items:center;justify-content:space-between;gap:8px}
    header{padding:12px 16px;color:white;background:#064c3b;border-bottom:3px solid #dfb764;font-size:17px}
    main{padding:16px 16px calc(16px + env(safe-area-inset-bottom));overflow:auto;overscroll-behavior:contain}
    button,select,textarea,input{font:inherit;border:1px solid #c9ddd4;border-radius:12px;min-height:46px;padding:10px 12px;background:white;color:#103c31;min-width:0;max-width:100%;touch-action:manipulation}
    button{font-weight:650;cursor:pointer}button:disabled{opacity:.55}button:hover{border-color:#006149}
    header button{background:#ffffff14;color:#fff;border:0}button.primary{background:#07624b;color:white;border-color:#07624b}
    .row,.meta{flex-wrap:wrap}.row>*{flex:1 1 auto}
    label,form,.stack,article,.card{display:grid;gap:10px;min-width:0;overflow-wrap:anywhere}
    label{gap:5px;font-weight:600;font-size:14px}input,select,textarea{font-weight:400;width:100%;font-size:16px}
    article,.card{background:white;border-radius:15px;padding:15px;border:1px solid #d8e4df;text-align:left}
    .card{font-weight:400;width:100%}.new{border-left:4px solid #087555}.new b{color:#096349}
    .meta,small,p{font-size:13px;color:#4f675e;line-height:1.5}
    .meta span{font-weight:650;border-radius:10px;padding:4px 9px;background:#e1f2ea;color:#076149}
    .meta .maintenance,.meta .expiry{background:#ffedc9;color:#834809}
    .body{white-space:pre-wrap;overflow-wrap:anywhere}
    h2,p{margin:0}h2{font-size:19px;line-height:1.3}.danger{color:#a73321}.notice{background:#fff3d7;border-radius:12px;padding:12px;color:#70480c}
    #status:not(:empty){padding:10px 16px;background:#fff5de;color:#784d12}
    [hidden]{display:none!important}
    @media(max-width:530px){dialog{width:100vw;max-width:100vw;max-height:94dvh;margin:auto 0 0;border-radius:20px 20px 0 0}main{padding-inline:12px}header{font-size:16px}}
    </style><dialog aria-label="Messages SAMA BUSINESS"><header><b>${founder?'Communication':'Mes annonces'}</b><button data-do="close">Fermer</button></header><div id="status" role="status"></div><main></main></dialog>`;
    const $=s=>root.querySelector(s),modal=$('dialog'),main=$('main'),status=$('#status');
    let key=null,serial=0,unread=0,last=0,busy=false,draft=null,posts=[],filter='all';
    function badge(){
      const el=document.getElementById('samaNewsOpen');
      if(!el)return;
      el.hidden=!key;
      if(el.dataset.badge===String(unread))return;
      el.dataset.badge=String(unread);
      el.innerHTML='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0v4l2 4H3l2-4zm5 10q2 3 4 0"/></svg><span>'+(founder?'Annonces et promotions':'Annonces')+'</span>'+(unread?'<strong>'+unread+' non lue'+(unread>1?'s':'')+'</strong>':'')+'<span aria-hidden="true">›</span>';
    }
    function clear(){
      serial++;draft=null;posts=[];busy=false;filter='all';main.replaceChildren();status.textContent='';
    }
    function reset(){key=null;unread=0;last=0;modal.close();clear();badge()}
    async function tick(force=false){
      const now=identity();
      if(key!==now){reset();key=now}
      badge();
      if(!now||founder||document.hidden||modal.open||!navigator.onLine||(!force&&Date.now()-last<45000))return;
      last=Date.now();const id=++serial;
      try{const r=await send({action:'count'});if(id===serial&&key===identity()){unread=r.unread;badge()}}
      catch(e){if(id===serial&&e.message==='403')reset()}
    }
    const meta=x=>`<div class="meta"><span class="${safe(x.category)}">${kinds[x.category]}</span>${x.published?date(x.published):''}</div>`;
    const content=x=>`${meta(x)}<h2>${safe(x.title)}</h2><div class="body">${safe(x.body)}</div>`;
    const back='<button data-do="back">← Retour à la liste</button>';
    function list(){
      draft=null;
      const subset=posts.filter(x=>filter==='all'||(founder?(filter==='removed'?x.withdrawn:!x.withdrawn):!x.opened));
      main.innerHTML=`<div class="stack"><div class="row">${founder?'<button class="primary" data-do="new">Nouvelle annonce</button>':''}<button data-do="list">Actualiser</button></div>
      ${founder?'<details><summary>Messages automatiques</summary><p>Bienvenue pendant les 7 premiers jours du commerce. Rappel pendant les 3 derniers jours d’essai ou les 7 derniers jours d’abonnement. Ces messages sont calculés à l’ouverture de l’application et ne figurent pas dans cet historique.</p></details>':'<p>La lecture est partagée entre le propriétaire et les gestionnaires du commerce.</p>'}
      <select aria-label="Filtrer les annonces" id="filter">${options(founder?{all:'Toutes les annonces',active:'Publiées',removed:'Retirées'}:{all:'Toutes les annonces',new:'Non lues'},filter)}</select>
      ${subset.map(x=>`<button class="card ${!founder&&!x.opened?'new':''}" data-do="detail" data-id="${safe(x.id)}">${meta(x)}<b>${safe(x.title)}</b>
        <small>${founder?(x.withdrawn?'Retirée · ':'')+safe(x.audience)+' · Ouvertures '+x.opened+' / '+x.total:x.opened?'Lue':'● Non lue'}</small></button>`).join('')||'<article>Aucune annonce dans cette liste.</article>'}</div>`;
      $('#filter').onchange=e=>{filter=e.target.value;list()};
    }
    function detail(x){
      if(!x){list();return}
      main.innerHTML=`<div class="stack">${back}<article>${content(x)}</article>
      ${founder?`<article><b>${safe(x.audience)}</b><p>Ouvertures par commerce · ${x.opened} sur ${x.total}</p>
      ${x.withdrawn?'<small>Retirée le '+date(x.withdrawn)+'</small>':'<button class="danger" data-do="withdraw" data-id="'+safe(x.id)+'">Retirer cette annonce</button>'}</article>`:''}</div>`;
    }
    function compose(){
      const d=draft||{audience:'shop',category:'news'};
      main.innerHTML=`<div class="stack">${back}<h2>Nouvelle annonce</h2><form>
      <label>Type<select name="category">${options({news:'Annonce',promotion:'Promotion',maintenance:'Maintenance'},d.category)}</select></label>
      <label>Destinataires<select name="audience">${options(groups,d.audience)}</select></label>
      <label id="recipient">Commerce<select name="business"><option value="">Sélectionner un commerce</option>
      ${stores().map(x=>`<option value="${x.id}" ${x.id===d.business?'selected':''}>${safe(x.name)}${x.city?' · '+safe(x.city):''} · ${safe(x.id.slice(0,6))}</option>`).join('')}</select></label>
      <p id="scope"></p><label>Titre<input name="title" minlength="3" maxlength="100" required value="${safe(d.title)}"></label>
      <label>Message<textarea name="body" minlength="3" rows="5" maxlength="2000" required>${safe(d.body)}</textarea></label>
      <p>Visible dans l’application uniquement. Une promotion annoncée ne modifie ni les tarifs ni les droits.</p>
      <button class="primary">Vérifier les destinataires</button></form></div>`;
      const form=$('form'),aud=form.elements.audience;
      function scope(){
        const single=aud.value==='shop';
        $('#recipient').hidden=!single;
        form.elements.business.disabled=!single;
        form.elements.business.required=single;
        $('#scope').textContent=single?'':aud.value==='all'?'Tous les commerces inscrits, y compris les comptes suspendus.':'Formule enregistrée en cours, essais inclus et commerces suspendus exclus.';
      }
      scope();aud.onchange=scope;
      form.onsubmit=e=>{
        e.preventDefault();
        const values=Object.fromEntries(new FormData(form));
        if(values.title.trim().length<3||values.body.trim().length<3){status.textContent='Renseignez le titre et le message.';return}
        draft={...values,request:crypto.randomUUID()};
        run({...draft,action:'preview'});
      };
    }
    function preview(r){
      draft.fingerprint=r.fingerprint;
      main.innerHTML=`<div class="stack"><h2>Aperçu avant publication</h2><div class="notice"><b>${safe(r.label)}</b> · ${r.total} commerce${r.total>1?'s':''}</div><article>${content(draft)}</article>
      <button data-do="publish" class="primary" ${r.total?'':'disabled'}>Publier pour ${r.total} commerce${r.total>1?'s':''}</button><button data-do="edit">Modifier</button>${back}</div>`;
    }
    async function run(payload){
      if(busy||!key||identity()!==key)return;
      busy=true;const id=++serial;
      main.inert=true;status.textContent='Chargement…';
      try{
        if(!navigator.onLine)throw Error('offline');
        const r=await send(payload);
        if(id!==serial||key!==identity()||!modal.open)return;
        status.textContent='';main.scrollTop=0;
        if(payload.action==='preview'){preview(r);return}
        posts=r.posts;unread=r.unread||0;last=Date.now();badge();
        if(payload.action==='read')detail(posts.find(x=>x.id===payload.id));
        else{
          if(payload.action==='publish'||payload.action==='withdraw'){
            filter='all';status.textContent=payload.action==='publish'?'Annonce publiée.':'Annonce retirée.';
          }
          list();
        }
      }catch(e){
        if(id!==serial)return;
        status.textContent=e.message==='offline'?'Connexion Internet requise.':e.message==='403'?'Accès refusé. Rouvrez votre profil.':payload.action==='publish'?'Publication non confirmée. Vérifiez l’historique avant de refaire un aperçu.':'Action non confirmée. Actualisez la liste.';
        if(!main.querySelector('button'))main.innerHTML='<button data-do="list">Réessayer</button>';
      }finally{if(id===serial){busy=false;main.inert=false}}
    }
    function canClose(){return !busy&&(!(draft||$('textarea')?.value.trim()||$('input')?.value.trim())||confirm('Abandonner cette annonce ?'))}
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-do]');if(!b||busy)return;
      const op=b.dataset.do,id=b.dataset.id;
      status.textContent='';
      if(op==='close'){if(canClose())modal.close();return}
      if(op==='back'){if(canClose())list()}
      if(op==='new'||op==='edit')compose();
      if(op==='list')run({action:'list'});
      if(op==='detail'){
        const x=posts.find(v=>v.id===id);
        if(founder)detail(x);else run({action:'read',id});
      }
      if(op==='publish'&&draft?.fingerprint)run({...draft,action:'publish'});
      if(op==='withdraw'&&confirm('Retirer ce message des boîtes de réception ? Les lectures déjà enregistrées resteront visibles.'))run({action:'withdraw',id});
      main.scrollTop=0;
    });
    modal.oncancel=e=>{if(!canClose())e.preventDefault()};
    modal.onclose=()=>{if(!modal.open)clear()};
    document.addEventListener('click',e=>{
      if(!e.target.closest('#samaNewsOpen'))return;
      tick();if(!key)return;
      main.inert=false;modal.showModal();run({action:'list'});
    });
    window.addEventListener('pagehide',reset);
    window.addEventListener('online',()=>tick(true));
    document.addEventListener('visibilitychange',()=>tick(!document.hidden));
    setInterval(()=>tick(),2000);
    return {reset,tick};
  }};
})();
