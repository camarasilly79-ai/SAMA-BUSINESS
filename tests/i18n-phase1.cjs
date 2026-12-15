const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync('app.js','utf8');
const start=app.indexOf('const translations = {'),end=app.indexOf('function translateSubscriptionStatus');
const {translations,rows}=vm.runInNewContext(app.slice(start,end)+';({translations,rows:[...samaI18nPhase1,...samaI18nPhase2]})');
test('phase 1 labels exist in both dictionaries',()=>{for(const [fr] of rows){for(const lang of ['en','wo']){assert.equal(typeof translations[lang][fr],'string',fr+' '+lang);assert.ok(translations[lang][fr].trim(),fr+' '+lang);}}});
test('French fallback and matching offline cache revision',()=>{assert.equal(translations.fr['Ticket de vente'],undefined);const html=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');const version=html.match(/app\.js\?v=([^"']+)/)[1];assert.ok(sw.includes('app.js?v='+version+'"'));});
