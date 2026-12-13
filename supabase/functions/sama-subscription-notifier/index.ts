import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.120.0";
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const esc=(x:unknown)=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
Deno.serve(async req=>{
 if(req.method!=="POST")return reply({error:"method"},405);
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),url=Deno.env.get("SUPABASE_URL"),token=req.headers.get("x-sama-dispatch-token")??"";
 if(!key||!url)return reply({error:"configuration"},503);
 if(!/^[a-f0-9]{64}$/.test(token))return reply({error:"forbidden"},403);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:authorized,error:ae}=await db.rpc("sama_verify_dispatch_token_v99",{candidate:token});
 if(ae||authorized!==true)return reply({error:"forbidden"},403);
 const {data:config,error:ce}=await db.from("sama_email_dispatch_config").select("enabled").eq("singleton",true).single();
 if(ce)return reply({error:"config"},503);
 if(!config?.enabled||Deno.env.get("SAMA_COMMERCIAL_EMAIL_ENABLED")==="false")return reply({enabled:false});
 const resend=Deno.env.get("RESEND_API_KEY");if(!resend)return reply({error:"configuration"},503);
 const {error:re}=await db.rpc("sama_recover_subscription_notices_v992");if(re)return reply({error:"recovery"},500);
 const {data:queued,error:qe}=await db.rpc("sama_enqueue_subscription_notices_v992");if(qe)return reply({error:"enqueue"},500);
 const table="sama_subscription_notice_outbox";
 const {data:jobs,error:je}=await db.from(table).select("*").eq("status","pending").order("created_at").limit(5);
 if(je)return reply({error:"queue"},500);
 let sent=0,cancelled=0,review=0;
 for(const j of jobs??[]){
  const {data:claim,error:cl}=await db.from(table).update({status:"sending",claimed_at:new Date().toISOString()}).eq("id",j.id).eq("status","pending").select("id").maybeSingle();
  if(cl||!claim)continue;
  try{
   const {data:u,error:ue}=await db.auth.admin.getUserById(j.user_id);
   if(ue||!u.user?.email||!u.user.email_confirmed_at)throw new Error("recipient_unverified");
   const {data:valid,error:ve}=await db.from("sama_subscription_notice_candidates").select("subscription_id").eq("subscription_id",j.subscription_id).eq("business_id",j.business_id).eq("user_id",j.user_id).eq("kind",j.kind).eq("milestone",j.milestone).eq("plan",j.plan).limit(1);
   if(ve)throw new Error("eligibility_read");
   if(!valid?.length){const {error}=await db.from(table).update({status:"cancelled",last_error:"no_longer_eligible"}).eq("id",j.id).eq("status","sending");if(error)throw new Error("state_uncertain");cancelled++;continue;}
   const {data:profile,error:le}=await db.from("profiles").select("preferred_language").eq("id",j.user_id).maybeSingle();
   if(le)throw new Error("language_read");
   const pref=String(profile?.preferred_language??"fr").toLowerCase().split(/[-_]/)[0];
   const lang=pref==="en"?"en":pref==="wo"?"wo":"fr";
   const messages={
    fr:{j7:"Votre abonnement arrive bientôt à échéance",j3:"Pensez à renouveler votre abonnement",j1:"Votre abonnement expire demain",expired:"Votre abonnement est arrivé à échéance",promotion:"Votre promotion est active",plan:"Forfait",start:"Début de la promotion",end:"Échéance",body:"Consultez votre espace abonnement pour vérifier votre situation et les offres disponibles.",cta:"Accéder à mon commerce",tag:"Votre commerce, mieux organisé."},
    en:{j7:"Your subscription expires soon",j3:"Remember to renew your subscription",j1:"Your subscription expires tomorrow",expired:"Your subscription has expired",promotion:"Your promotion is active",plan:"Plan",start:"Promotion starts",end:"Expiry date",body:"Visit your subscription page to check your status and available offers.",cta:"Open my business",tag:"Your business, better organized."},
    wo:{j7:"Sa abonmaa dina jeex ci fan yii",j3:"Bul fàtte yeesal sa abonmaa",j1:"Sa abonmaa dina jeex ëllëg",expired:"Sa abonmaa jeex na",promotion:"Sa promosiyoŋ tàmbali na",plan:"Abonmaa",start:"Bés bu promosiyoŋ bi tàmbali",end:"Bés bu abonmaa bi jeex",body:"Demal ci sa espace abonmaa ngir xool sa xaalisug abonmaa ak ofar yi am.",cta:"Dugg ci sama commerce",tag:"Sa commerce, gën a tëral."}
   };
   const m=messages[lang],heading=m[j.kind as "j7"|"j3"|"j1"|"expired"|"promotion"];if(!heading)throw new Error("unknown_kind");
   const date=new Date(j.milestone).toLocaleDateString(lang==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar"});
   const html='<div lang="'+lang+'" style="font-family:Arial;background:#f4f6f5;padding:16px"><div style="max-width:540px;margin:auto;background:white"><div style="background:#123c32;color:white;text-align:center;padding:24px;border-bottom:4px solid #c5a059"><img src="https://sama.elcamorgroup.com/assets/clean_modern_app_icon_style_logo_on_a_white_backgr.png" alt="SAMA BUSINESS" width="112" style="display:block;margin:auto;width:112px;height:auto"><h1>SAMA BUSINESS</h1><p>'+esc(m.tag)+'</p></div><div style="padding:24px;color:#123c32"><h2>'+esc(heading)+'</h2><p>'+esc(m.plan)+' : '+esc(j.plan.toUpperCase())+'</p><p>'+esc(j.kind==="promotion"?m.start:m.end)+' : '+esc(date)+'</p><p>'+esc(m.body)+'</p><a href="https://sama.elcamorgroup.com/" style="background:#123c32;color:white;padding:12px;display:inline-block;text-decoration:none">'+esc(m.cta)+'</a></div><div style="padding:16px;text-align:center;background:#eef3f0">ELCAMOR GROUP</div></div></div>';
   const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"subscription-notice-"+j.id},body:JSON.stringify({from:"SAMA BUSINESS <notifications@mail.elcamorgroup.com>",to:[u.user.email],subject:"SAMA BUSINESS — "+heading,html}),signal:AbortSignal.timeout(15000)});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||typeof result.id!=="string")throw new Error("resend_http_"+response.status);
   const {error:se}=await db.from(table).update({status:"sent",sent_at:new Date().toISOString(),provider_email_id:result.id,last_error:null}).eq("id",j.id).eq("status","sending");
   if(se)throw new Error("state_uncertain");sent++;
  }catch(e){
   const reason=e instanceof Error&&/^(recipient_unverified|eligibility_read|unknown_kind|state_uncertain|resend_http_[0-9]+)$/.test(e.message)?e.message:"dispatch_uncertain";
   await db.from(table).update({status:"review",last_error:reason}).eq("id",j.id).eq("status","sending");review++;
  }
 }
 return reply({enabled:true,queued,sent,cancelled,review});
});