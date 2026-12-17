const vm=require("node:vm"),fs=require("node:fs"),assert=require("node:assert/strict");
const src=fs.readFileSync("commerce.js","utf8");
let dialog,stops=0,added=[],photos=0,detect=async()=>"00123";
function element(tag){
 const el={tag,nodes:[],setAttribute(){},append(n){this.nodes.push(n)},remove(){},showModal(){this.open=true},close(){this.open=false},readyState:3,async play(){}};
 if(tag==="dialog")dialog=el;
 return el;
}
const trigger={},quick=Object.assign(new EventTarget(),{open:true}),window=new EventTarget();
const ctx={window,document:Object.assign(new EventTarget(),{body:element("body"),createElement:element}),
 $:id=>id==="qsScan"?trigger:quick,scope:"A",generation:1,identity:()=>"A",posAllowed:()=>true,
 saleScreen:()=>"quick",tr:s=>s,validCode:()=>true,frameCode:()=>detect(),clearTimeout,setTimeout,
 navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stops++}}]})}},
 scan:(p,t)=>{assert.equal(t,trigger);photos++},addByCode:async(code,t)=>{assert.equal(t,trigger);added.push(code)}};
vm.runInNewContext(src.slice(src.indexOf("let stopQuickCamera"),src.indexOf("function scan(product=")),ctx);
(async()=>{
 await Promise.all([window.SamaScanPhone(),window.SamaScanPhone()]);
 assert.deepEqual(added,["00123"]);assert.equal(stops,1);assert.ok(!dialog.open);
 let finish;detect=()=>new Promise(r=>finish=r);
 await window.SamaScanPhone();dialog.nodes.at(-1).onclick();finish("999");await Promise.resolve();
 assert.equal(stops,2);assert.equal(added.length,1);
 ctx.navigator.mediaDevices=null;await window.SamaScanPhone();
 assert.equal(dialog.nodes[1].hidden,true);dialog.nodes.at(-2).onclick();assert.equal(photos,1);
 console.log("PASS single scan, camera shutdown, late result discarded and photo fallback");
})().catch(e=>{console.error(e);process.exitCode=1});
