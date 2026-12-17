const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const src=fs.readFileSync("quick-sale.js","utf8");
const store=new Map(),audio=new Map();
let sheet,voices=[],spoken=[];
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.value=""}
 append(n){this.children.push(n)}
 get childElementCount(){return this.children.length}
 replaceChildren(){this.children=[]}
 setAttribute(k,v){this[k]=v}
 addEventListener(name,cb){this.events[name]=cb}
 remove(){}
 pause(){}
 removeAttribute(k){delete this[k]}
 showModal(){this.open=true;sheet=this}
 close(){this.open=false;this.events.close?.();this.onclose()}
}
const items=[{id:"1",name:"Riz",price:500},{id:"2",name:"Lait",price:400}];
const ctx={localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},business:"A",person:{id:"p",role:"owner"},session:1,same:()=>true,busy:false,page:1,voice:true,
 t:(f,e,w)=>w,lang:()=>"wo",money:String,grid(){},catalog:()=>items,norm:x=>x.toLowerCase(),
 document:{createElement:t=>new Element(t),body:new Element("body")},window:{speechSynthesis:{getVoices:()=>voices,cancel(){},speak:u=>spoken.push(u)}},
 SpeechSynthesisUtterance:class{constructor(text){this.text=text}},
 getLocalRecord:async(_,key)=>audio.get(key),put:async(_,v)=>audio.set(v.id,v),
 URL:{createObjectURL:()=>"blob:test",revokeObjectURL(){}}};
const run=s=>vm.runInNewContext(s,ctx);
run(src.slice(src.indexOf("  let favorites="),src.indexOf("  function notice(")));
(async()=>{
 run("chooseFavorites()");
 const list=sheet.children.at(-1),search=sheet.children[3];
 list.children[1].onclick();
 assert.equal(run("ranked(catalog(),readFavorites())[0].id"),"2");
 assert.equal(items[0].id,"1");
 search.value="riz";search.oninput();assert.equal(list.children.length,1);
 sheet.close();ctx.business="B";assert.equal(run("readFavorites().size"),0);
 ctx.business="A";ctx.person.id="z";assert.equal(run("readFavorites().size"),0);
 ctx.person.id="p";run("chooseFavorites()");sheet.children.at(-1).children[0].onclick();
 assert.equal(run("readFavorites().size"),0);sheet.close();
 voices=[{lang:"wo",localService:false},{lang:"fr-FR",localService:true}];
 assert.equal(run("localVoice()"),undefined);
 await run("voiceHelp()");const file=sheet.children.find(n=>n.tag==="label").children[0];
 file.files=[{type:"audio/mp4",size:300}];file.onchange();await new Promise(r=>setImmediate(r));
 assert.equal(audio.size,1);sheet.close();
 ctx.person.role="cashier";await run("voiceHelp()");
 assert.equal(sheet.children.find(n=>n.tag==="audio").hidden,false);
 assert.ok(!sheet.children.find(n=>n.tag==="label"));sheet.close();
 ctx.business="B";await run("voiceHelp()");assert.equal(sheet.children.find(n=>n.tag==="audio").hidden,true);
 voices.push({lang:"wo-SN",localService:true});run("announce(guide())");
 assert.equal(spoken[0].lang,"wo-SN");assert.match(spoken[0].text,/Tànnal/);
 console.log("PASS favorites, filter, profile and shop isolation, offline Wolof voice, local guide and owner access");
})().catch(e=>{console.error(e);process.exitCode=1});
