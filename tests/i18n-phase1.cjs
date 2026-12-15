const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8');
const start=app.indexOf('const translations = {'),end=app.indexOf('function translateSubscriptionStatus');
const {translations,rows}=vm.runInNewContext(app.slice(start,end)+';({translations,rows:[...samaI18nPhase1,...samaI18nPhase2,...samaI18nPhase3]})');
test('phase 1 labels exist in both dictionaries',()=>{for(const [fr] of rows){for(const lang of ['en','wo']){assert.equal(typeof translations[lang][fr],'string',fr+' '+lang);assert.ok(translations[lang][fr].trim(),fr+' '+lang);}}});
test('French fallback and matching offline cache revision',()=>{assert.equal(translations.fr['Ticket de vente'],undefined);const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');const version=html.match(/app\.js\?v=([^"']+)/)[1];assert.ok(sw.includes('app.js?v='+version+'"'));});

const dynamicStart=app.indexOf('const samaDynamicLabels ='),dynamicEnd=app.indexOf('function applyLanguage(code)');
const dynamic=vm.runInNewContext(app.slice(dynamicStart,dynamicEnd)+';samaDynamicLabel');
test('dynamic quantities retain values and support all languages',()=>{assert.equal(dynamic('stock-remaining',3,'fr'),'— 3 restant(s)');assert.equal(dynamic('stock-remaining',3,'en'),'— 3 remaining');assert.equal(dynamic('stock-remaining',3,'wo'),'— 3 des');assert.equal(dynamic('sync-purchases',12,'en'),'Purchases and returns to sync (12)');assert.equal(dynamic('quantity','1.5','en'),'1.5 unit(s)');assert.equal(dynamic('quantity','<script>','en'),null);assert.equal(dynamic('unknown',3,'en'),null);assert.ok(app.includes('data-sama-user-text'));});

const msg=vm.runInNewContext(app.slice(start,end)+';samaMessageLabel');
test('service messages translate without changing the original payload',()=>{assert.equal(msg('Invalid login credentials','fr'),'Identifiants de connexion invalides.');assert.equal(msg('Code incorrect ou expiré.','en'),'Incorrect or expired code.');assert.equal(msg("Impossible d'enregistrer la vente localement : Quantité invalide.",'en'),'Unable to save sale locally: Invalid quantity.');assert.equal(msg('REF-123','wo'),'REF-123');assert.equal(msg('Opération impossible : REF-123','en'),'Operation failed: REF-123');});
