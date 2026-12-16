const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const read=p=>fs.readFileSync(p,'utf8')
const app=read('app.js'),html=read('index.html'),commerce=read('commerce.js')
const dict=vm.runInNewContext(app.slice(app.indexOf('const translations ='),app.indexOf('const originalText = new WeakMap',app.indexOf('const translations =')))+';translations',{window:{}})
vm.runInNewContext(commerce.slice(commerce.indexOf('for(const [fr,[en,wo]]'),commerce.indexOf('applyLanguage(')),{translations:dict})
const body=html.split('<body')[1].replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g,'')
const labels=new Set([...body.split(/<[^>]+>/),...Array.from(body.matchAll(/(?:placeholder|aria-label|title|alt)="([^"]+)"/g),m=>m[1])].map(x=>x.trim().replaceAll('&amp;','&')))
const fixed=/^(SAMA BUSINESS|SB|Français|English|Wolof|Starter|Business|Premium|PREMIUM ·|BUSINESS \/ PREMIUM|FCFA|[−% ·\d\s]+FCFA|Wave|Orange Money|NINEA|RCCM|E-mail|WhatsApp|Dakar|contact@commerce.sn|responsable@exemple.com|\+221 7X XXX XX XX|Écouter les rubriques)$/
let count=0
for(const x of labels)if(/[a-zA-Z]/.test(x)&&!fixed.test(x)){
 for(const lang of ['en','wo'])assert(dict[lang][x],lang+' '+x)
 count++
}
const events={},spoken=[],observers=[]
function el(){return {firstElementChild:{},classList:{contains:()=>false},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},addEventListener(k,f){this[k]=f}}}
const tabs=[...html.split('<nav class="main-navigation"')[1].split('</nav>')[0].matchAll(/<span>([^<]+)<\/span>/g)].map(m=>({...el(),querySelector:()=>({textContent:dict.en[m[1]]})}))
assert.equal(tabs.length,8)
tabs[0].classList.contains=c=>c==='active'
const toggle=el(),doc={documentElement:{lang:'en'},getElementById:()=>toggle,querySelector:()=>({querySelectorAll:()=>tabs})}
const win={speechSynthesis:{getVoices:()=>[{localService:true,lang:'en-GB'},{localService:false,lang:'wo-SN'}],cancel(){},speak:p=>spoken.push(p.name)},SpeechSynthesisUtterance:class{constructor(name){this.name=name}},addEventListener:(k,v)=>events[k]=v}
const nav=read('compact-nav.js')
vm.runInNewContext(nav.slice(nav.indexOf('function setupSpokenNavigation(')),{window:win,document:doc,MutationObserver:class{constructor(f){observers.push(f)}observe(){}}})
assert.equal(tabs[0]['aria-current'],'page')
tabs[1].click();assert.equal(spoken.length,0)
toggle.click();tabs[1].click();assert.deepEqual(spoken,['Home','Sales'])
events['sama:profile-changed']();tabs[2].click();assert.equal(spoken.length,2)
doc.documentElement.lang='wo';observers[1]();assert(toggle.hidden)
console.log('PASS',count,'static labels, 8 destinations, local voice and profile reset')
