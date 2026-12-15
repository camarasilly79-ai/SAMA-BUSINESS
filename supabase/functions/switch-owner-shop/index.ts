import { createClient } from "npm:@supabase/supabase-js@2.120.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,"0")).join("");
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method"},405);
 try{
 const jwt=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
 if(!jwt||!url||!anon||!service)return json({error:"auth"},401);
 const client=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+jwt}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:auth,error:authError}=await client.auth.getUser(jwt);
 if(authError||!auth.user)return json({error:"auth"},401);
 const body=await req.json(),from=body.source,to=body.target,token=body.owner_session,device=body.device_id;
 if(!uuid(from)||!uuid(to)||from===to||!uuid(device)||typeof token!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(token))return json({error:"invalid"},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const user=auth.user.id,now=new Date().toISOString();
 const {data:session,error:se}=await admin.from("business_staff_sessions").select("expires_at,device_id").eq("business_id",from).eq("owner_user_id",user).eq("role","owner").eq("device_id",device).eq("token_hash",await hash(token)).is("revoked_at",null).gt("expires_at",now).maybeSingle();
 if(se||!session)return json({error:"session"},403);
 const {data:directory,error:de}=await client.rpc("sama_directory");
 if(de||!Array.isArray(directory)||![from,to].every(id=>directory.some(r=>r.business_id===id)))return json({error:"directory"},403);
 for(const id of [from,to]){
 const {data:m,error:me}=await admin.from("business_members").select("role").eq("business_id",id).eq("user_id",user).maybeSingle();
 if(me||m?.role!=="owner")return json({error:"owner"},403);
 const {data:e,error:ee}=await admin.rpc("get_subscription_entitlement",{p_business_id:id});
 if(ee||!e?.allowed||e.plan!=="premium")return json({error:"premium"},403);
 }
 // A revoked destination device must be unlocked using the normal PIN flow.
 const {data:sourceDevice,error:sd}=await admin.from("business_devices").select("device_name,device_type,revoked_at").eq("business_id",from).eq("device_id",device).maybeSingle();
 const {data:targetDevice,error:td}=await admin.from("business_devices").select("revoked_at").eq("business_id",to).eq("device_id",device).maybeSingle();
 if(sd||td||!sourceDevice||sourceDevice.revoked_at||targetDevice?.revoked_at)return json({error:"device"},403);
 if(!targetDevice){const {error}=await admin.from("business_devices").insert({business_id:to,device_id:device,device_name:sourceDevice.device_name,device_type:sourceDevice.device_type});if(error)return json({error:"device"},409);}
 const {data:pin,error:pe}=await admin.from("business_owner_pin_credentials").select("locked_until").eq("business_id",to).eq("owner_user_id",user).maybeSingle();
 if(pe||!pin||(pin.locked_until&&Date.parse(pin.locked_until)>Date.now()))return json({error:"pin"},403);
 const raw=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
 const expires_at=session.expires_at;
 if(Date.parse(expires_at)<=Date.now())return json({error:"expired"},403);
 const {error:ie}=await admin.from("business_staff_sessions").insert({business_id:to,role:"owner",owner_user_id:user,staff_id:null,device_id:device,token_hash:await hash(raw),expires_at});
 if(ie)return json({error:"session"},503);
 return json({success:true,business_id:to,profile:{id:user,role:"owner",full_name:"Propriétaire"},session_token:raw,expires_at});
 }catch{return json({error:"switch_failed"},500)}
});
