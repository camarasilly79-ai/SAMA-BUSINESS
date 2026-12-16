// Node 24, DOM and authenticated gateway doubles.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const src=fs.readFileSync('app.js','utf8')
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.value=""}
 append(n){this.children.push(n)}
 replaceChildren(){this.children=[]}
 setAttribute(){}
 getBoundingClientRect(){return {top:20}}
 style={}
 textContent=""
 text(){return this.textContent+this.children.map(n=>n.text()).join(" ")}
}
const root=new Element(),owner={role:'owner'},calls=[]
let role=owner,plan="business",active=true
const ctx=vm.createContext({currentBusinessId:"shop",currentSubscription:{},getEffectiveSubscriptionPlan:()=>plan,
 subscriptionAllowsNewWrites:()=>active,document:{createElement:k=>new Element(k)},offlineCopy:x=>x,
 $:id=>id==="journalBody"?root:new Element(),formatMoney:n=>n+" FCFA",
 window:{SamaStaffSession:{getActiveProfile:()=>role},SamaGateway:{call:(action,body)=>new Promise(resolve=>calls.push({action,body,resolve}))}}})
vm.runInContext(src.slice(src.indexOf('let journalEpoch='),src.indexOf('let teamActivityRequest=')),ctx)
const open=()=>ctx.openJournal([{id:"m",full_name:"Manager"}],"shop",owner,"from","to")
const settle=()=>new Promise(r=>setImmediate(r))
const event={event_at:"2026-12-15T23:59:01Z",id:"one",kind:"edit",person:"<test>",label:"Rice",amount:650,details:{price:500,before:7,stock:6}}
;(async()=>{
 for(const no of ["manager","cashier","viewer"]){role={role:no};open()}
 role=owner;plan="starter";open();plan="premium";active=false;open()
 assert.equal(calls.length,0)
 active=true;open();assert.equal(calls[0].action,"get_team_activity")
 calls[0].resolve({events:[event],more:true});await settle()
 assert.match(root.text(),/23:59:01/);assert.match(root.text(),/500 FCFA → 650 FCFA/)
 assert.match(root.text(),/7 → 6/);assert.match(root.text(),/<test>/)
 const [,filters,,feed,pager]=root.children
 pager.children[0].onclick()
 assert.equal(calls[1].body.cursor.id,"one")
 filters.children[0].value="sale";filters.children[0].onchange()
 assert.equal(calls[2].body.kind,"sale");assert.equal(calls[2].body.cursor,null)
 calls[2].resolve({events:[{...event,kind:"sale",label:"NEW",items:"Rice × 2"}]})
 calls[1].resolve({events:[{...event,label:"STALE"}]});await settle()
 assert.match(feed.text(),/Rice × 2/);assert(!feed.text().includes("STALE"))
 filters.children[1].value="m";filters.children[1].onchange();assert.equal(calls[3].body.actor,"m")
 ctx.currentBusinessId="other";calls[3].resolve({events:[event]});await settle()
 assert.equal(feed.text(),"")
 ctx.resetJournal();assert.equal(root.text(),"")
 console.log("PASS journal roles, date, stock, price, pagination, filters, stale response and shop isolation")
})()
