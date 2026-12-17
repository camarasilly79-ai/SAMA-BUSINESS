const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8');
const start=app.indexOf('const translations = {'),end=app.indexOf('function translateSubscriptionStatus');
const {translations,rows}=vm.runInNewContext(app.slice(start,end)+';({translations,rows:[...samaI18nPhase1,...samaI18nPhase2,...samaI18nPhase3,...samaI18nPhase4,...samaI18nPhase5,...samaI18nPhase6,...samaI18nPhase7]})');
test('phase 1 labels exist in both dictionaries',()=>{for(const [fr] of rows){for(const lang of ['en','wo']){assert.equal(typeof translations[lang][fr],'string',fr+' '+lang);assert.ok(translations[lang][fr].trim(),fr+' '+lang);}}});
test('French fallback and matching offline cache revision',()=>{assert.equal(translations.fr['Ticket de vente'],undefined);const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');const version=html.match(/app\.js\?v=([^"']+)/)[1];assert.ok(sw.includes('app.js?v='+version+'"'));});

const dynamicStart=app.indexOf('const samaDynamicLabels ='),dynamicEnd=app.indexOf('function applyLanguage(code)');
const dynamic=vm.runInNewContext(app.slice(dynamicStart,dynamicEnd)+';samaDynamicLabel');
test('dynamic quantities retain values and support all languages',()=>{assert.equal(dynamic('stock-remaining',3,'fr'),'— 3 restant(s)');assert.equal(dynamic('stock-remaining',3,'en'),'— 3 remaining');assert.equal(dynamic('stock-remaining',3,'wo'),'— 3 des');assert.equal(dynamic('sync-purchases',12,'en'),'Purchases and returns to sync (12)');assert.equal(dynamic('quantity','1.5','en'),'1.5 unit(s)');assert.equal(dynamic('quantity','<script>','en'),null);assert.equal(dynamic('unknown',3,'en'),null);assert.ok(app.includes('data-sama-user-text'));});

const msg=vm.runInNewContext(app.slice(start,end)+';samaMessageLabel');
test('service messages translate without changing the original payload',()=>{assert.equal(msg('Invalid login credentials','fr'),'Identifiants de connexion invalides.');assert.equal(msg('Code incorrect ou expiré.','en'),'Incorrect or expired code.');assert.equal(msg("Impossible d'enregistrer la vente localement : Quantité invalide.",'en'),'Unable to save sale locally: Invalid quantity.');assert.equal(msg('REF-123','wo'),'REF-123');assert.equal(msg('Opération impossible : REF-123','en'),'Operation failed: REF-123');});

const featureSource=fs.readFileSync('features.js','utf8');
const exportSource=featureSource.slice(featureSource.indexOf('function normalizeLegacyDaily'),featureSource.indexOf('function renderPeriodicReports'));
const exportLabels=vm.runInNewContext(app.slice(start,end)+';translations');
test('PDF reports: six periods, three languages, preserved amounts and names',()=>{
 for(const lang of ['fr','en','wo']) for(const [kind,type,title] of [['daily',null,'Rapport journalier'],['weekly',null,'Rapport hebdomadaire'],['periodic','monthly','Rapport mensuel'],['periodic','quarterly','Rapport trimestriel'],['periodic','semiannual','Rapport semestriel'],['periodic','annual','Rapport annuel']]){
 let output='';const tr=s=>exportLabels[lang][s]||s;const ctx={window:{SamaStaffSession:{getActiveProfile:()=>({role:'owner'})},samaTranslateLabel:tr,open:()=>({document:{open(){},write(s){output=s},close(){}}})},document:{getElementById:()=>({value:lang})},getBusinessId:()=> 'B',periodicAllowed:()=>true,number:Number,money:v=>String(v)+' FCFA',escapeHTML:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),paymentLabel:k=>k,setMessage:()=>{throw Error('unexpected error')}};
 const run=vm.runInNewContext(exportSource+';exportReportPdf',ctx);run({business_id:'B',report_type:type,sales_total:12500,top_products:[{name:'Riz & mil',quantity:3,total:12500}]},kind);
 assert.ok(output.includes('<h1>'+tr(title)+'</h1>'),lang+' '+title);assert.ok(output.includes('12500 FCFA'));assert.ok(output.includes('Riz &amp; mil'));assert.ok(output.includes(tr('Non renseigné')));assert.ok(output.includes('lang="'+lang+'"'));
 }
});

const receiptSrc=app.slice(app.indexOf('function buildPosReceipt'),app.indexOf('async function submitPos'));
test('receipts preserve financial values, escape names and mark pending sales in all languages',()=>{
 const ctx={escapeHTML:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),formatMoney:v=>String(v)+' FCFA'};
 const build=vm.runInNewContext(receiptSrc+';buildPosReceipt',ctx);
 for(const lang of ['fr','en','wo']){const tr=(s,l)=>translations[l][s]||s;const sale={id:'REF-1',date:'2026-12-15T12:00:00Z',items:[{productName:'Riz <mil>',quantity:2,unitPrice:200,lineTotal:400}],total:400,received:500,change:100,payment:'cash',sync_status:'pending'};
 const out=build(sale,'Boutique & Fils',lang,tr);assert.ok(out.includes('lang="'+lang+'"'));assert.ok(out.includes(tr('Ticket de vente',lang)));assert.ok(out.includes(tr('Document provisoire — vente en attente de synchronisation',lang)));assert.ok(out.includes('Riz &lt;mil&gt;'));assert.ok(out.includes('Boutique &amp; Fils'));for(const n of [200,400,500,100])assert.ok(out.includes(n+' FCFA'));const mobile=build({...sale,payment:'wave',sync_status:'synced'},'Boutique',lang,tr);assert.ok(!mobile.includes(tr('Monnaie à rendre',lang)));assert.ok(!mobile.includes('class="pending"'));}
});
test('printing rejects other businesses and rejected or blocked sales',()=>{let printed=0;const ctx={currentBusinessId:'A',currentBusinessName:'Boutique',posAllowed:()=>true,window:{open:()=>({document:{write(){printed++},close(){}},print(){}})},$:()=>({value:'fr'}),escapeHTML:String,formatMoney:String};const print=vm.runInNewContext(receiptSrc+';printPosTicket',ctx);for(const sale of [{business_id:'B',sync_status:'synced'},{business_id:'A',sync_status:'rejected'},{business_id:'A',sync_status:'blocked'}])print(sale);assert.equal(printed,0);});

test('plan labels and security settings are available in both languages',()=>{for(const key of ['Passer à Business →','Passer à Premium →','Modifier le PIN propriétaire','Envoi des rapports','Grille tarifaire','Gestion de plusieurs boutiques'])for(const lang of ['en','wo'])assert.ok(translations[lang][key],key+' '+lang);assert.ok(app.includes('button.textContent = "Passer à " + name + " →";'));});

const engineStart=app.indexOf('const originalText = new WeakMap();'),engineEnd=app.indexOf('/* ============================================================\n   CAISSE ET RAPPORTS',engineStart);
test('translation observer batches updates, preserves user text and restores French',()=>{
 const callbacks=[],listeners={},observations=[];let observer;
 const select={value:'en',addEventListener:(k,fn)=>listeners[k]=fn};
 const label={nodeValue:'Ventes',parentElement:{closest:()=>null}};
 const user={nodeValue:'Ventes',parentElement:{closest:s=>s.includes('data-sama-user-text')?{}:null}};
 class HTMLInputElement {}
 const input=Object.assign(new HTMLInputElement(),{type:"text",value:'Ventes',closest:()=>null,hasAttribute:k=>k==='placeholder',getAttribute:()=> 'Ventes',setAttribute(){}});
 const document={body:{},documentElement:{lang:'fr'},createTreeWalker:()=>{let i=0;return {nextNode:()=>[label,user][i++]||null}},querySelectorAll:s=>s.startsWith('[data-sama-i18n]')?[]:[input]};
 const ctx={document,HTMLInputElement,NodeFilter:{SHOW_TEXT:4},$:()=>select,localStorage:{getItem:()=> 'en',setItem(){}},translations:{fr:{},en:{Ventes:'Sales'},wo:{Ventes:'Njaay'}},samaMessageLabel:s=>s,requestAnimationFrame:fn=>callbacks.push(fn),MutationObserver:class{constructor(fn){this.fn=fn;observer=this}observe(...args){observations.push(args)}disconnect(){observations.push('disconnect')}},console};
 const run=vm.runInNewContext(app.slice(engineStart,engineEnd)+';({setupLanguage,applyLanguage})',ctx);run.setupLanguage();assert.equal(label.nodeValue,'Sales');assert.equal(user.nodeValue,'Ventes');assert.equal(input.value,'Ventes');observer.fn();observer.fn();observer.fn();assert.equal(callbacks.length,1);callbacks.shift()();assert.ok(observations.includes('disconnect'));select.value='wo';listeners.change();assert.equal(label.nodeValue,'Njaay');select.value='fr';listeners.change();assert.equal(label.nodeValue,'Ventes');assert.equal(document.documentElement.lang,'fr');
});
