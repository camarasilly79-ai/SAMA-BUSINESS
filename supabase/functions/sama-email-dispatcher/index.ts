import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const esc=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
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
  const resend=Deno.env.get("RESEND_API_KEY");
  if(!resend)return reply({error:"configuration"},503);
  const {data:config,error:configError}=await db.from("sama_email_dispatch_config").select("enabled").eq("singleton",true).single();
  if(configError)return reply({error:"dispatch_config"},503);
  if(config?.enabled!==true || Deno.env.get("SAMA_COMMERCIAL_EMAIL_ENABLED")==="false")return reply({enabled:false});
  const {data:jobs,error}=await db.from("sama_email_outbox").select("id,payment_id,attempts,kind").eq("status","pending").eq("kind","payment_receipt").lte("next_attempt_at",new Date().toISOString()).order("created_at").limit(10);
  if(error)return reply({error:"queue_read"},500);
  let sent=0,review=0;
  for(const j of jobs??[]){
    const {data:claimed,error:claimError}=await db.from("sama_email_outbox").update({status:"sending",attempts:j.attempts+1}).eq("id",j.id).eq("status","pending").select("id").maybeSingle();
    if(claimError||!claimed)continue;
    try{
      const {data:payment,error:pe}=await db.from("subscription_payments").select("id,user_id,business_id,status,plan,amount,currency,order_reference,paid_at,period_months,provider_reference,provider_payload").eq("id",j.payment_id).single();
      if(pe||!payment||payment.status!=="completed"||!payment.paid_at||payment.currency!=="XOF")throw new Error("payment_not_eligible");
      const {data:member,error:me}=await db.from("business_members").select("role").eq("user_id",payment.user_id).eq("business_id",payment.business_id).eq("role","owner").maybeSingle();
      if(me||!member)throw new Error("recipient_not_authorized");
      const {data:u,error:ue}=await db.auth.admin.getUserById(payment.user_id);
      if(ue||!u.user?.email||!u.user.email_confirmed_at)throw new Error("recipient_not_verified");
      const sandbox=payment.provider_payload?.sandbox??payment.provider_payload?.data?.sandbox;
      const test= sandbox===true || /^test_/i.test(payment.provider_reference??"");
      if(!test && sandbox!==false)throw new Error("payment_environment_unknown");
      const heading=test?"Confirmation de paiement simulé":"Confirmation de paiement";
      const amount=new Intl.NumberFormat("fr-FR").format(payment.amount)+" FCFA";
      const html='<div style="background:#f4f6f5;padding:16px;font-family:Arial,sans-serif"><div style="max-width:540px;margin:auto;background:white"><div style="background:#123c32;color:white;padding:24px;text-align:center;border-bottom:4px solid #c5a059"><h1>SAMA BUSINESS</h1><p>Votre commerce, mieux organisé.</p></div><div style="padding:24px;color:#123c32"><h2>'+heading+'</h2><h2>'+esc(amount)+'</h2><p>Forfait : '+esc(payment.plan.toUpperCase())+'</p><p>Durée achetée : '+esc(payment.period_months)+' mois</p><p>Référence : '+esc(payment.order_reference)+'</p><p>Date : '+esc(new Date(payment.paid_at).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"}))+'</p><p>'+(test?"TEST — aucun encaissement réel.":"Paiement confirmé. Ce message ne constitue pas une facture fiscale.")+'</p><a style="display:inline-block;background:#123c32;color:white;padding:14px;text-decoration:none" href="https://sama.elcamorgroup.com/">Accéder à mon commerce</a></div><div style="padding:20px;text-align:center;background:#eef3f0">ELCAMOR GROUP</div></div></div>';
      const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"payment-receipt-"+j.id},body:JSON.stringify({from:"SAMA BUSINESS <facturation@mail.elcamorgroup.com>",to:[u.user.email],subject:(test?"[TEST] ":"")+"SAMA BUSINESS — "+heading,html}),signal:AbortSignal.timeout(15000)});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||typeof result.id!=="string")throw new Error("resend_http_"+response.status);
      const {error:se}=await db.from("sama_email_outbox").update({status:"sent",sent_at:new Date().toISOString(),provider_email_id:result.id,last_error:null}).eq("id",j.id).eq("status","sending");
      if(se)throw new Error("send_state_uncertain");
      sent++;
    }catch(e){
      const reason=e instanceof Error&&/^(payment_not_eligible|recipient_not_authorized|recipient_not_verified|payment_environment_unknown|resend_http_[0-9]+|send_state_uncertain)$/.test(e.message)?e.message:"dispatch_uncertain";
      await db.from("sama_email_outbox").update({status:"review",last_error:reason}).eq("id",j.id).eq("status","sending");
      review++;
    }
  }
  return reply({enabled:true,sent,review});
});