import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
Deno.serve(async (req) => {
 const u = new URL(req.url);
 if (req.method === "GET") {
  const token = Deno.env.get("WHATSAPP_WEBHOOK_VERIFY_TOKEN");
  const challenge = u.searchParams.get("hub.challenge");
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token && challenge !== null) {
   return new Response(challenge, {status:200,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}});
  }
  return new Response("Forbidden",{status:403});
 }
 if(req.method === "POST"){
  const secret=Deno.env.get("WHATSAPP_APP_SECRET")||Deno.env.get("META_APP_SECRET");
  if(!secret)return new Response(null,{status:503});
  const sig=req.headers.get("x-hub-signature-256")||"";
  if(!/^sha256=[0-9a-f]{64}$/i.test(sig))return new Response(null,{status:403});
  const raw=await req.arrayBuffer();
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes=Uint8Array.from(sig.slice(7).match(/../g)!,x=>parseInt(x,16));
  if(!await crypto.subtle.verify("HMAC",key,bytes,raw))return new Response(null,{status:403});
  let body;
  try{body=JSON.parse(new TextDecoder().decode(raw))}catch{return new Response(null,{status:400})}
  if(body?.object!=="whatsapp_business_account")return new Response(null,{status:400});
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const allowed=new Map<string,string[]>([
    ["sent",["accepted"]],["failed",["accepted","sent"]],
    ["delivered",["accepted","sent","failed"]],["read",["accepted","sent","failed","delivered"]]
  ]);
  for(const entry of body.entry??[]){
   if(entry.id!=="3048241242193988")continue;
   for(const change of entry.changes??[]){
    const v=change.value;
    if(change.field!=="messages"||v?.metadata?.phone_number_id!=="1452878031250668")continue;
    for(const s of v.statuses??[]){
     const prior=allowed.get(s.status);
     if(!prior||typeof s.id!=="string"||!s.id)continue;
     const code=s.errors?.[0]?.code;
     const {error}=await db.from("sama_wa_reports").update({
       state:s.status,meta_code:s.status==="failed"&&Number.isInteger(code)?code:null
     }).eq("provider_message_id",s.id).in("state",prior);
     if(error)return new Response(null,{status:503});
    }
   }
  }
  return new Response("OK");
 }
 return new Response("Method not allowed",{status:405});
});
