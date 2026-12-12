// node tests/install.cjs — simulate browser and installation events without network access
const vm=require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict');
const code=fs.readFileSync('install.js','utf8');
function browser(userAgent,options={}) {
  const events={},storage=options.storage||{};
  const cards=[{},{}].map(()=>{const nodes={};return {nodes,attachShadow:()=>({querySelector:key=>nodes[key]={classList:{toggle(){}},setAttribute(){},replaceChildren(...items){this.steps=items.map(i=>i.textContent)}}})}});
  const mode={matches:false,addEventListener:(name,fn)=>events.mode=fn};
  const select={addEventListener:(name,fn)=>events.language=fn};
  vm.runInNewContext(code,{navigator:{userAgent,...options},matchMedia:()=>mode,Date,
    localStorage:{getItem:k=>storage[k],setItem:(k,v)=>storage[k]=v},
    document:{getElementById:()=>select,querySelectorAll:()=>cards,createElement:()=>({})},
    addEventListener:(name,fn)=>events[name]=fn});
  return {cards,events,storage,mode,select,action:cards[0].nodes.button,later:cards[0].nodes['button:last-child'],list:cards[0].nodes.ol};
}
(async()=>{
  for(const [ua,step] of [['iPhone','Partager'],['Android','Chrome'],['Mac Safari','Dock'],['Chrome Edg/','Edge'],['Firefox','Chrome ou Edge']]){
    const b=browser(ua);
    await b.action.onclick();
    assert.ok(!b.list.hidden && b.list.steps.join(' ').includes(step),ua);
    await b.action.onclick();assert.ok(b.list.hidden);
  }
  const ipad=browser('Mac Safari',{platform:'MacIntel',maxTouchPoints:5});
  await ipad.action.onclick();assert.match(ipad.list.steps[0],/Partager/);
  assert.ok(browser('iPhone',{standalone:true}).cards.every(c=>c.hidden));
  const b=browser('Android');
  let count=0, prevented=false;
  const prompt={preventDefault(){prevented=true},async prompt(){count++},userChoice:Promise.resolve({outcome:'dismissed'})};
  b.events.beforeinstallprompt(prompt);
  assert.ok(prevented && count===0 && b.action.textContent==='Installer');
  await Promise.all([b.action.onclick(),b.action.onclick()]);
  assert.equal(count,1);
  const next=browser('Android',{storage:b.storage});
  assert.ok(next.later.hidden);
  next.select.value='en';next.events.language();assert.equal(next.action.textContent,'Install SAMA BUSINESS');
  next.select.value='wo';next.events.language();assert.equal(next.action.textContent,'Samp SAMA BUSINESS');
  next.events.beforeinstallprompt({...prompt,userChoice:Promise.resolve({outcome:'accepted'})});
  await next.action.onclick();assert.ok(next.cards.every(c=>c.hidden));
  b.events.appinstalled();assert.ok(b.cards.every(c=>c.hidden));
  const desktop=browser('Chrome');desktop.mode.matches=true;desktop.events.mode();assert.ok(desktop.cards.every(c=>c.hidden));
  const fail=browser('Chrome');fail.events.beforeinstallprompt({...prompt,prompt(){throw Error('not available')}});
  await fail.action.onclick();assert.ok(!fail.list.hidden);
  const html=fs.readFileSync('index.html','utf8');
  assert.equal(html.match(/<sama-install hidden>/g).length,2);
  assert.ok(html.includes('install.js?v=75')&&fs.readFileSync('sw.js','utf8').includes('install.js?v=75'));
  console.log('Installation scenarios passed');
})().catch(e=>{console.error(e);process.exitCode=1});
