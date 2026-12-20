const {test}=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const html=require("node:fs").readFileSync("crm-fondateur.html","utf8");
const source=html.split("<script>").pop().split("</script>")[0];
class Node{
 constructor(tag){Object.assign(this,{tag,children:[],dataset:{},classList:{toggle(){}},value:"",textContent:""})}
 append(...ns){for(const n of ns){n.parentNode=this;this.children.push(n)}}
 replaceChildren(...ns){this.children=[];this.append(...ns)}
 add(n){this.append(n)}
 all(){return [this,...this.children.flatMap(n=>n.all())]}
 text(){return this.all().map(n=>n.textContent).join(" ")}
 setAttribute(){}removeAttribute(){}addEventListener(){}reset(){}showModal(){this.open=true}close(){this.open=false}
}
const tick=()=>new Promise(r=>setImmediate(r));
function setup(){
 const nodes={},calls=[],shop={id:"A",name:"Épicerie",state:{plan:"starter",status:"trial",trial:"2026-12-22",revision:1},errors:2,sales:0};
 const dashboard={at:"2026-12-20",shops:1,users:1,selling:0,stores:[shop],sync:{errors:2,waiting:0},plans:{trials:1},finance:{paying:0,mrr:0,failures:[],accounts:{}},pay:{test:19,gross:0},history:[],months:[]};
 const ticket={num:4,id:"T",subject:"Aide",name:"Test",priority:"normal",status:"open",revision:5};
 const state={confirm:false,replies:{founder_crm_v107:{data:{prospects:[]}},pilot_dashboard_v6:{data:dashboard},sama_support_v7:{data:{tickets:[ticket],messages:[]}},pilot_change_v5:{data:null}}};
 for(const m of html.matchAll(/id="([\w-]+)"/g))nodes[m[1]]=new Node(m[1]);
 const client={auth:{onAuthStateChange(){},signOut(){},signInWithPassword:async()=>({})},rpc:async(n,a)=>{calls.push([n,a]);return state.replies[n]}};
 const context={document:{getElementById:id=>nodes[id],createElement:t=>new Node(t)},window:{supabase:{createClient:()=>client},addEventListener(){}},Option:class extends Node{},confirm:()=>state.confirm};
 vm.runInNewContext(source,context);
 const login=async()=>{nodes.loginForm.onsubmit({preventDefault(){}});await tick()};
 const tab=k=>nodes.deskNav.children.find(n=>n.dataset.tab===k).onclick();
 return {nodes,state,calls,login,tab,shop};
}
test("Founder dashboard separates tests and payments, exposes all views and clears on logout",async()=>{
 const {nodes:n,login,calls,tab}=setup();
 assert.equal(calls.length,0);await login();
 assert.match(n.deskBody.text(),/Activité des commerces/);
 tab("finance");assert.match(n.deskBody.text(),/Tests 19/);assert.match(n.deskBody.text(),/Encaissements cumulés 0 FCFA/);
 tab("history");tab("support");tab("crm");assert.equal(n.crmArea.hidden,false);
 tab("stores");assert.match(n.deskBody.text(),/Échéance proche/);
 await n.logout.onclick();assert.equal(n.workspace.hidden,true);assert.equal(n.deskBody.children.length,0);
});
test("Founder controls refuse unauthorized CRM sessions",async()=>{
 const {nodes:n,login,calls,state}=setup();state.replies.founder_crm_v107={error:{code:"42501"}};
 await login();assert.equal(n.workspace.hidden,true);assert.equal(calls.length,1);
});
test("Founder late dashboard response cannot restore a signed out session",async()=>{
 const {nodes:n,login,state,calls}=setup();let done;
 const old=state.replies.pilot_dashboard_v6;
 state.replies.pilot_dashboard_v6=new Promise(r=>done=r);
 await login();await n.logout.onclick();done(old);await tick();
 assert.equal(n.deskBody.children.length,0);assert.equal(calls.length,2);
});
test("Pilot access requires confirmation and checks the loaded revision on conflict",async()=>{
 const {nodes:n,login,tab,state,calls,shop}=setup();await login();tab("stores");
 n.deskBody.all().find(x=>x.className==="deskShop").onclick();
 const form=n.deskDialog.all().find(x=>x.tag==="form");
 form.all().find(x=>x.tag==="textarea").value="Test pilote";
 const submit=()=>form.onsubmit({preventDefault(){}});
 submit();assert.equal(calls.length,3);
 state.confirm=true;state.replies.pilot_change_v5={error:{code:"P0001"}};
 submit();await tick();assert.equal(calls[3][1].expected_state,shop.state);
 assert.match(n.deskDialog.text(),/non confirmée/);
});
test("Founder ticket read, cancelled reply and confirmed reply with revision",async()=>{
 const {nodes:n,login,tab,state,calls}=setup();await login();tab("support");
 n.deskBody.all().find(x=>x.className==="deskShop").onclick();await tick();
 assert.equal(calls.at(-1)[1].p_data.action,"read");
 n.deskDialog.all().find(x=>x.tag==="textarea").value="Réponse fictive";
 const send=n.deskDialog.all().find(x=>x.textContent==="Envoyer la réponse");
 send.onclick();assert.equal(calls.length,4);state.confirm=true;send.onclick();await tick();
 const payload=calls.at(-1)[1].p_data;assert.equal(payload.revision,5);assert.equal(payload.action,"reply");
});
