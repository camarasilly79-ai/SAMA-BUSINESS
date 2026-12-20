import { Webhook } from "npm:standardwebhooks@1.0.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store"
};
function failure(status: number) {
  return Response.json({error:{http_code:status,message:"SMS unavailable"}},{status,headers});
}
Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("ORANGE_SMS_HOOK_SECRET")?.replace(/^v1,whsec_/, "");
  const basic = Deno.env.get("ORANGE_SMS_BASIC")?.trim().replace(/^Basic\s+/i, "");
  const enabled = !!secret && !!basic && Deno.env.get("ORANGE_SMS_ENABLED")==="true";
  if (req.method==="OPTIONS") return new Response(null,{headers});
  if (req.method==="GET") return Response.json({enabled},{headers});
  if (req.method!=="POST") return failure(405);
  if (!enabled || !secret || !basic) return failure(503);
  let event;
  try {
    event = new Webhook(secret).verify(await req.text(),Object.fromEntries(req.headers)) as {
      user?: {phone?:string,phone_change?:string}, sms?: {otp?:string}
    };
  } catch { return failure(401); }
  const phone = event?.user?.phone;
  const otp = event?.sms?.otp;
  if (event?.user?.phone_change || typeof phone!=="string" || !/^\+?2217\d{8}$/.test(phone)
      || typeof otp!=="string" || !/^\d{6,10}$/.test(otp)) return failure(400);
  try {
    const signal = AbortSignal.timeout(4000);
    const auth = await fetch("https://api.orange.com/oauth/v3/token",{
      method:"POST",signal,redirect:"error",
      headers:{Authorization:"Basic "+basic,"Content-Type":"application/x-www-form-urlencoded"},
      body:"grant_type=client_credentials"
    });
    if (!auth.ok) return failure(502);
    const {access_token} = await auth.json();
    if (!access_token) return failure(502);
    const senderAddress = "tel:+2210000";
    const result = await fetch("https://api.orange.com/smsmessaging/v1/outbound/"+encodeURIComponent(senderAddress)+"/requests",{
      method:"POST",signal,redirect:"error",
      headers:{Authorization:"Bearer "+access_token,"Content-Type":"application/json"},
      body:JSON.stringify({outboundSMSMessageRequest:{
        address:"tel:+"+phone.replace(/^\+/,""),senderAddress,
        outboundSMSTextMessage:{message:"SAMA BUSINESS - Code de verification : "+otp+". Ne le partagez jamais."}
      }})
    });
    if (result.status!==201) return failure(502);
    return Response.json({},{headers});
  } catch { return failure(502); }
});
