import {test} from "node:test";
import assert from "node:assert/strict";
import {handle} from "../supabase/functions/sama-assistant/index.ts";
const cfg={SUPABASE_URL:"https://mock.invalid",SUPABASE_ANON_KEY:"public",SUPABASE_SERVICE_ROLE_KEY:"service",OPENAI_API_KEY:"private",SAMA_AI_ENABLED:"true"};
const payload={shop:"11111111-1111-4111-8111-111111111111",period:"7",question:"Pourquoi ?",consent:true,history:["ventes","Résumé"]};
async function run({data={},enabled=true,authorized=true,quota=true,ok=true,staff=true}={}){
 const calls=[];
 const req=new Request("https://mock.invalid",{method:"POST",headers:{authorization:"Bearer user",...(staff?{"x-sama-session":"owner-session"}:{})},body:JSON.stringify({...payload,...data})});
 const metrics={net:10,cost:6,sales_count:2,name:"secret-name"};
 const response=await handle(req,k=>enabled?cfg[k]:undefined,async(url,opts)=>{
   calls.push([url,opts]);
   if(url.endsWith("v97"))return Response.json({metrics:{current:metrics,previous:metrics},products:["private-product"],sellers:["private-person"]},{status:authorized?200:403});
   if(url.endsWith("reserve"))return Response.json(quota);
   return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:"Conseil"}]}]},{status:ok?200:500});
 });
 return {calls,status:response.status,body:await response.json()};
}
for(const [label,options,status,count] of [
 ["disabled",{enabled:false},503,0],["no consent",{data:{consent:false}},400,0],
 ["no session",{staff:false},401,0],["invalid period",{data:{period:"year"}},400,0],
 ["long history",{data:{history:Array(5).fill("a")}},400,0],
 ["access denied",{authorized:false},403,1],["quota",{quota:false},429,2],["provider failure",{ok:false},502,3]
])test(label,async()=>{const r=await run(options);assert.equal(r.status,status);assert.equal(r.calls.length,count)});
test("approved aggregates only",async()=>{
 const r=await run({data:{p_target:800,products:["fake"]}});
 assert.equal(r.body.answer,"Conseil");
 const [auth,reserve,ai]=r.calls.map(x=>x[1]);
 assert.equal(auth.headers.Authorization,"Bearer user");
 assert.equal(reserve.headers.Authorization,"Bearer service");
 assert.ok(!auth.body.includes("p_target"));
 assert.doesNotMatch(ai.body,/secret-name|owner-session|private-product|private-person|fake|11111111/);
 const p=JSON.parse(ai.body);
 assert.equal(p.store,false);
 assert.equal(JSON.parse(p.input).indicateurs.periode.margeBrute,4);
});
import fs from "node:fs";
import vm from "node:vm";
test("UI opt-in, 2-turn memory, reset, fallback and shop change", async()=>{
 const src=fs.readFileSync("performance.js","utf8"),nodes=[],requests=[];
 const element=()=>({style:{},prepend(){},setAttribute(){},replaceChildren(){},querySelectorAll(){return []}});
 const node=(parent,tag,textContent)=>{const n={...element(),tag,textContent};nodes.push(n);return n};
 let valid=true,mode="normal";
 const ctx={node,document:{createElement:element,getElementById:()=>({})},period:"7",getDakarDateKey:()=>"2026-12-14",checkoutOwnerSession:()=>"owner",cash:String,
 window:{SamaStaffSession:{getSessionToken:()=>"owner"},SamaGateway:{getSales:async()=>[]}},
 supabaseClient:{functions:{invoke:async(_,opts)=>{
  requests.push(opts.body);
  if(mode==="fail")throw Error();
  if(mode==="switch")valid=false;
  return {data:{answer:"réponse"}};
 }}}};
 vm.runInNewContext(src.slice(src.indexOf(" function normalizeQuery"),src.indexOf(" const owner="))+';assistantPanel({prepend(){}},validFn,"A")',{...ctx,validFn:()=>valid});
 const form=nodes.find(x=>x.tag==="form"),[ai,input]=nodes.filter(x=>x.tag==="input");
 const ask=async q=>{input.value=q;await form.onsubmit({preventDefault(){}})};
 await ask("Bonjour");assert.equal(requests.length,0);
 ai.checked=true;ai.onchange();
 for(const q of ["un","deux","trois","quatre"])await ask(q);
 assert.deepEqual([...requests.at(-1).history],["deux","réponse","trois","réponse"]);
 nodes.find(x=>x.textContent==="Effacer la discussion").onclick();
 mode="fail";await ask("Ventes du jour");
 assert.equal(requests.at(-1).history.length,0);
 assert.ok(nodes.some(n=>n.textContent?.includes("Ventes brutes synchronisées")));
 mode="switch";await ask("test");
 assert.equal(nodes.filter(n=>n.textContent==="OpenAI · réponse").length,4);
});
