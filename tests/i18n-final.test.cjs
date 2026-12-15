const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8'),features=fs.readFileSync('features.js','utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const source=part(app,'const translations = {','function translateSubscriptionStatus')+
part(app,'function getEffectiveSubscriptionPlan','function updateStaffRoleAvailability')+
part(app,'function subscriptionAllowsNewWrites','function requireCurrentSubscriptionWrite')+
part(app,'function canOperateRegister','function blocksClosing')+
part(app,'function canCurrentProfileViewReports','function updateProfileAccessUI')+
part(app,'function canViewBusinessAnalytics','function clearBusinessAnalytics')+
part(app,'function posAllowed()','function posTotal()')+
part(app,'function posPaymentState','function posChange')+
part(features,'function periodicAllowed','function resetReportFilters')+
';({translations,canOperateRegister,canCurrentProfileViewReports,canViewBusinessAnalytics,posAllowed,posPaymentState,periodicAllowed,subscriptionAllowsNewWrites})';
const keys=['Ventes','Produits','Dépenses','Caisse','Rapport journalier','Rapport hebdomadaire','Ticket de vente','Grille tarifaire','Connexion Internet nécessaire.'];
for(const plan of ['starter','business','premium'])for(const lang of ['fr','en','wo'])test(plan+' / '+lang+' : labels, permissions, cash and reports',()=>{
 let role='owner';const currentSubscription={plan,status:'active',current_period_end:'2099-01-01'};
 const api=vm.runInNewContext(source,{currentSubscription,window:{SamaStaffSession:{getActiveProfile:()=>({role})}}});
 for(const label of keys)assert.ok(lang==='fr'?label:api.translations[lang][label],label+' '+lang);
 for(role of ['owner','manager','cashier','viewer']){
  const management=['owner','manager'].includes(role),advanced=plan!=='starter';
  assert.equal(api.canOperateRegister(role),management||(advanced&&role==='cashier'));
  assert.equal(api.canCurrentProfileViewReports(),management||advanced);
  assert.equal(api.posAllowed(),advanced&&role!=='viewer');
  assert.equal(api.canViewBusinessAnalytics(),advanced&&management);
 }
 for(const type of ['monthly','quarterly','semiannual','annual'])assert.equal(api.periodicAllowed(type),plan==='premium'||(plan==='business'&&['monthly','quarterly'].includes(type)));
 assert.equal(api.posPaymentState(1250,'cash',1500).change,250);assert.equal(api.posPaymentState(1250,'cash',1000).valid,false);
 assert.equal(api.subscriptionAllowsNewWrites({...currentSubscription,current_period_end:'2000-01-01'}),false);
});
test('offline shell uses the same script revisions as the HTML',()=>{const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');for(const file of ['app.js','features.js','performance.js']){const match=[...html.matchAll(/src="([^"]+)"/g)].map(x=>x[1]).find(x=>x.startsWith(file+'?'));assert.ok(match,file);assert.ok(sw.includes('./'+match+'"'),match);}});
