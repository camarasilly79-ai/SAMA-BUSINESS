import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async req=>{
  if(req.method!=="POST")return reply({error:"method"},405);
  const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const url=Deno.env.get("SUPABASE_URL");
  const token=req.headers.get("x-sama-dispatch-token")??"";
  if(!key||!url)return reply({error:"configuration"},503);
  if(!/^[a-f0-9]{64}$/.test(token))return reply({error:"forbidden"},403);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authorized,error:authError}=await db.rpc("sama_verify_dispatch_token_v99",{candidate:token});
  if(authError||authorized!==true)return reply({error:"forbidden"},403);
 const bearer=Deno.env.get("SAMA_WA_TOKEN"),phone=Deno.env.get("SAMA_WA_REPORT_PHONE_ID");
 if(!bearer||!phone)return reply({error:"config"},503);
 async function send(to:string,template:object){
 const r=await fetch("https://graph.facebook.com/v25.0/"+phone+"/messages",{method:"POST",headers:{"Authorization":"Bearer "+bearer,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to,type:"template",template}),signal:AbortSignal.timeout(15000)});
 const b=await r.json();const id=b.messages?.[0]?.id;return {id,ok:r.ok,accepted:r.ok&&typeof id==="string"&&!!id,code:b.error?.code??null,status:b.messages?.[0]?.message_status??null};
 }

 const template=Deno.env.get("SAMA_WA_REPORT_TEMPLATE");
 const dry=(await req.json().catch(()=>({}))).dry_run===true;
 const table="sama_wa_reports";
 const {data:jobs,error}=await db.from(table).select("*").eq("state","pending").gte("created_at",new Date(Date.now()-86400000).toISOString()).order("created_at").limit(3);
 if(error)return reply({error:"outbox"},500);
 const configured=phone==="1452878031250668"&&template==="sama_rapport_financier_v1";
 const enabled=configured&&Deno.env.get("SAMA_WA_REPORT_APPROVED")==="true";
 if(dry&&configured){
 async function inspect(path:string){
   try{
     const res=await fetch("https://graph.facebook.com/v25.0/"+path,{
       headers:{Authorization:"Bearer "+bearer},signal:AbortSignal.timeout(8000)
     });
     const value=await res.json();
     const reason=String(value.error?.message??"").toLowerCase();
     const issue=/blocked|restricted|disabled|suspended/.test(reason)?"restriction":/permission|scope|access/.test(reason)?"access":/expired/.test(reason)?"expired":null;
     return {issue,subcode:value.error?.error_subcode??null,ok:res.ok,code:value.error?.code??null,data:res.ok?value:null};
   }catch{return {ok:false,code:"NETWORK",data:null}}
 }
 const account="3048241242193988/";
 const [number,permissions,templates,apps]=await Promise.all([
   inspect(phone+"?fields=display_phone_number"),
   inspect("me/permissions"),
   inspect(account+"message_templates?fields=name,language,status&name=sama_rapport_financier_v1"),
   inspect(account+"subscribed_apps")
 ]);
 const granted=(scope:string)=>permissions.ok?permissions.data.data?.some((p:any)=>p.permission===scope&&p.status==="granted")??null:null;
 return reply({
   receipt_ready:!!(Deno.env.get("WHATSAPP_APP_SECRET")||Deno.env.get("META_APP_SECRET")),
   enabled,configured,dry,queued:jobs.length,
   verified:number.ok&&String(number.data.display_phone_number).replace(/\D/g,"")==="221769603940",
   issue:number.issue,subcode:number.subcode,code:number.code,permissions_code:permissions.code,
   management:granted("whatsapp_business_management"),messaging:granted("whatsapp_business_messaging"),
   templates_code:templates.code,approved:templates.ok?templates.data.data?.some((t:any)=>t.name===template&&t.language==="fr"&&t.status==="APPROVED")??null:null,
   apps_code:apps.code,has_subscription:apps.ok?!!apps.data.data?.length:null
 });
 }
 if(!enabled||dry)return reply({enabled,dry,queued:jobs.length,templateConfigured:!!template});
 let accepted=0;
 for(const j of jobs){
 const id={source:j.source,report_id:j.report_id};
 if(!["daily_reports","weekly_reports","business_periodic_reports"].includes(j.source))continue;
 const {data:s,error:e}=await db.from("report_delivery_settings").select("recipient_phone").match({id:j.settings_id,business_id:j.business_id,enabled:true,updated_at:j.settings_updated}).in("channel",["whatsapp","both"]).maybeSingle();
 if(e)continue;
 const to=s?.recipient_phone?.replace(/[ ()+-]/g,"")??"";
 if(!/^([1-9]\d{9,14}|7\d{8})$/.test(to)){await db.from(table).update({state:"invalid_settings"}).match(id).eq("state","pending");continue}
 const {data:r}=await db.from(j.source).select("*").match({id:j.report_id,business_id:j.business_id}).maybeSingle();
 if(!r)continue;
 const totals=r.business_date?r:r.snapshot?.totals;
 const params=[r.business_date?"journalier":r.week_end?"hebdomadaire":({monthly:"mensuel",quarterly:"trimestriel",semiannual:"semestriel",annual:"annuel",yearly:"annuel"} as Record<string,string>)[r.report_type]??r.report_type,String(r.business_date??r.week_end??r.period_end??"").split("-").reverse().join("/"),totals?.net_sales_total??totals?.sales_total,totals?.expenses_total,totals?.net_profit];
 if(params.some(x=>x==null||x==="")||!params.slice(2).every(x=>Number.isFinite(Number(x)))){await db.from(table).update({state:"incomplete"}).match(id).eq("state","pending");continue}
 const {data:claimed}=await db.from(table).update({state:"sending"}).match(id).eq("state","pending").select("report_id");
 if(!claimed?.length)continue;
 try{
 const result=await send(to.length===9?"221"+to:to,{name:template,language:{code:"fr"},components:[{type:"body",parameters:params.map(x=>({type:"text",text:String(x)}))}]});
 const {error:saveError}=await db.from(table).update({provider_message_id:result.accepted?result.id:null,state:result.accepted?"accepted":result.ok?"unknown":"rejected",meta_code:result.code}).match(id).eq("state","sending");
 if(saveError)throw saveError;
 if(result.accepted)accepted++;
 }catch{await db.from(table).update({state:"unknown"}).match(id).eq("state","sending")}
 }
 return reply({accepted});
});
