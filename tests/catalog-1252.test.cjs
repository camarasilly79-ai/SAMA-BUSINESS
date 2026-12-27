const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const code=fs.readFileSync("catalog1243.js","utf8");
class Element{
 constructor(tag,text){this.tag=tag;this.textContent=text;this.children=[];this.dataset={};this.value="";this.attrs={}}
 append(...items){this.children.push(...items)}
 add(n){this.append(n)}
 replaceChildren(...items){this.children=items}
 setAttribute(k,v){this.attrs[k]=v}
 addEventListener(){}
 closest(){return null}
 showModal(){this.open=true}
 close(){this.open=false;this.onclose()}
 focus(){this.focused=true}
 scrollIntoView(){}
}
const elements=n=>[n,...n.children.flatMap(elements)];
function shop(role='owner'){
 const body=new Element("body"),ids={},get=id=>ids[id]??=new Element(id),events={},saved=[],queue=[];
 const p={id:"user",role},document={body,createElement:t=>new Element(t),getElementById:get,querySelectorAll:()=>[],querySelector:()=>null};
 const window={addEventListener(k,cb){events[k]=cb},SamaStaffSession:{getActiveProfile:()=>p},SamaPilot:{sector:()=>"Boutique alimentaire"}};
 let id=0;
 const scope={window,document,navigator:{onLine:false},Option:Element,currentBusinessId:"A",currentSubscription:{},subscriptionAllowsNewWrites:()=>true,
 all:async()=>saved,savePending:(tx,o)=>queue.push(o),uuid:()=>String(++id),render:async()=>{},
 recoveryTransaction:async(names,fn)=>{
 const req={result:saved};let aborted=false;
 fn({objectStore:()=>({getAll:()=>req,add:x=>saved.push(x)}),abort(){aborted=true}});
 req.onsuccess();if(aborted)throw Error("aborted");
 }};
 vm.runInNewContext(code,scope);
 const dialog=body.children[0],find=(tag)=>elements(dialog).filter(x=>x.tag===tag);
 const click=txt=>{const b=find("button").find(x=>x.textContent.includes(txt));assert.ok(b,txt);assert.ok(!b.disabled);return b.onclick()};
 return {get,events,scope,saved,queue,dialog,find,click,start:()=>window.SamaCatalog1243.start()};
}
const next=()=>new Promise(resolve=>setImmediate(resolve));
function type(input,v){input.value=v;input.oninput()}
test("V125.2 • cinq articles, stock commun, brouillon et enregistrement unique hors connexion",async()=>{
 const s=shop();assert.ok(s.start());await next();s.click("Les 5 premiers");s.click("Prix et stock");
 assert.equal(s.find("fieldset").length,5);
 const fields=s.find("input");type(fields[4],"0");fields[0].value="12";s.click("Remplir les vides");
 assert.equal(fields[4].value,"0");assert.equal(fields[8].value,"12");
 s.find("fieldset").forEach(el=>{const inputs=elements(el).filter(x=>x.tag==="input");type(inputs[1],"500");type(inputs[2],"300")});
 s.click("Fermer");assert.equal(s.saved.length,0);s.start();await next();
 assert.equal(s.find("input")[2].value,"500");
 const save=s.find("button").find(b=>b.textContent.includes("Ajouter au stock"));await Promise.all([save.onclick(),save.onclick()]);
 assert.equal(s.saved.length,5);assert.equal(s.queue.length,5);
 assert.deepEqual(s.saved.map(r=>r.stock),[0,12,12,12,12]);
 assert.ok(s.saved.every((r,i)=>r.id===s.queue[i].payload.product_id&&r.business_id==="A"&&s.queue[i].status==="pending"));
 assert.match(s.get("pilotStock1252").textContent,/Synchronisation en attente/);
});
test("V125.2 • articles personnalisés, saisie incomplète et isolation du profil",async()=>{
 const s=shop("manager");s.start();await next();
 type(s.find("input")[0],"Farine locale");s.click("Ajouter «");s.click("Prix et stock");await s.click("Ajouter au stock");
 assert.ok(s.find("input")[1].focused);assert.equal(s.saved.length,0);
 s.click("Fermer");s.events["sama:profile-changed"]();s.start();await next();
 assert.equal(s.find("fieldset").length,0);assert.ok(s.find("button").find(b=>b.textContent.includes("Prix et stock")).disabled);
 for(const role of ["cashier","viewer"])assert.equal(shop(role).start(),false);
});
test("V125.2 • secteur, sélection multiple et variantes de nom en double",async()=>{
 const s=shop();s.saved.push({name:"Riz brisé 1 kg",business_id:"A"},{name:"Huile 1 L",business_id:"B"});
 s.start();await next();assert.equal(s.find("select")[0].value,"0");s.click("＋ Tous");
 const sector=s.find("select")[0];sector.value="1";sector.onchange();s.click("＋ Tous");s.click("Prix et stock");
 const cards=s.find("fieldset"),names=cards.map(n=>elements(n).find(x=>x.tag==="input").value);
 assert.equal(names.length,new Set(names).size);assert.ok(names.includes("Huile 1 L"));assert.ok(!names.includes("Riz brisé 1 kg"));
 type(s.find("input")[1],"RIZ BRISE 1 KG");await s.click("Ajouter au stock");
 assert.equal(s.queue.length,0);assert.ok(s.find("input")[1].focused);
});