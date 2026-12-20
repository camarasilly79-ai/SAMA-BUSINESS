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
test("V118.1 benefits, register and backups translated",()=>{
 const {translations}=vm.runInNewContext(source);
 const lists=[...fs.readFileSync('index.html','utf8').matchAll(/<ul class="subscription-feature-list">([\s\S]*?)<\/ul>/g)];
 assert.equal(lists.length,3);
 const benefits=lists.flatMap(m=>[...m[1].matchAll(/<li>([^<]+)<\/li>/g)].map(x=>x[1]));
 assert.ok(benefits.length>=20);
 for(const lang of ["en","wo"])for(const k of [...benefits,"Choisir ou écrire un motif","Enregistrer le mouvement","Historique des sauvegardes","Restaurer cette fiche","Suivant"])assert.ok(translations[lang][k],k);
});
test("V118.1 spoken fields never read values or use remote voices",()=>{
 const js=fs.readFileSync("compact-nav.js","utf8");
 const events={},said=[],root={lang:"en"},notice={setAttribute(){},style:{}};
 const toggle={setAttribute(){},firstElementChild:{},after(){},addEventListener(k,f){events[k]=f}};
 const listen=(k,f)=>events[k]=f;
 const win={addEventListener:listen,SpeechSynthesisUtterance:class{constructor(t){this.text=t}},
 speechSynthesis:{cancel(){},speak(u){said.push(u.text)},getVoices:()=>[{lang:"en-US",localService:true},{lang:"wo-SN",localService:false}]}};
 const doc={documentElement:root,createElement:()=>notice,querySelector:()=>({textContent:"Selling price"}),addEventListener:listen};
 vm.runInNewContext(js.slice(js.indexOf("function setupSpokenNavigation"),js.lastIndexOf("setupSpokenNavigation(document"))+";setupSpokenNavigation(nav,toggle)",{window:win,document:doc,toggle,nav:{querySelectorAll:()=>[]},MutationObserver:class{constructor(f){this.f=f}observe(n){if(n===root)events.lang=this.f}}});
 const focus=id=>events.focusin({target:{id,value:"SECRET"}});
 focus("productPrice");events.click();focus("productPrice");focus("password");
 events["sama:profile-changed"]();focus("productName");
 events.click();root.lang="wo";events.lang();events.click();focus("productPrice");
 assert.equal(notice.hidden,false);assert.deepEqual(said,["Selling price"]);
});
require("./pilot-v119.cjs");

function waFixture(phone=true,enabled=true){
 const calls=[],state={SUPABASE_URL:"https://example.test",SUPABASE_KEY:"public",AbortSignal,
 fetch:async url=>({ok:true,json:async()=>url.endsWith("settings")?{disable_signup:false,external:{phone}}:{enabled}}),
 supabaseClient:{auth:{
  signInWithOtp:async args=>{calls.push(args);return {error:null}},
  verifyOtp:async args=>{calls.push(args);return args.token==="123456"?{data:{session:{},user:{id:"P"}}}:{error:Error()}}
 }},currentUser:null,loadUserBusiness:async()=>calls.push("load")};
 vm.runInNewContext(part(app,"function waAccountPhone","function setupWaAccount"),state);
 return {state,calls};
}
test("WhatsApp • local Senegal numbers, international prefix and invalid numbers",()=>{
 const n=waFixture().state.waAccountPhone;
 for(const raw of ["77 123 45 67","00221771234567","221771234567","+221 771234567"])assert.equal(n(raw),"+221771234567");
 for(const raw of ["+2217712","77123456","abc","+2217712345678"])assert.equal(n(raw),"");
});
test("WhatsApp • disabled provider or disabled phone login prevents OTP",async()=>{
 for(const flags of [[true,false],[false,true],[false,false]]){
  const {state,calls}=waFixture(...flags);
  assert.equal(await state.requestWaAccount("+221771234567",false),false);assert.equal(calls.length,0);
 }
});
test("WhatsApp • sign-in never creates accounts, OTP before loading business, no SMS fallback",async()=>{
 const {state,calls}=waFixture();
 await state.requestWaAccount("+221771234567",false);
 assert.equal(calls[0].options.shouldCreateUser,false);assert.equal(calls[0].options.channel,"whatsapp");
 await state.requestWaAccount("+221771234567",true,"Test","Shop");
 assert.equal(calls[1].options.data.business_name,"Shop");assert.equal(calls[1].options.shouldCreateUser,true);
 await assert.rejects(state.verifyWaAccount("+221771234567","000000"));assert.equal(state.currentUser,null);
 await state.verifyWaAccount("+221771234567","123456");assert.equal(state.currentUser.id,"P");assert.equal(calls.at(-1),"load");
});
