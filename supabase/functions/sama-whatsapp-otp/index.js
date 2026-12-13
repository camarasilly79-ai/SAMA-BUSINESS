import { Webhook } from "npm:standardwebhooks@1.0.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store"
};
const failure = (status) => Response.json({
  error: { http_code: status, message: "WhatsApp verification unavailable" }
}, { status });

Deno.serve(async (req) => {
  const env = (key) => Deno.env.get(key)?.trim();
  const secret = env("SAMA_WA_HOOK_SECRET")?.replace(/^v1,whsec_/, "");
  const token = env("SAMA_WA_TOKEN");
  const id = env("SAMA_WA_PHONE_ID");
  const name = env("SAMA_WA_TEMPLATE") || "sama_verification";
  const language = env("SAMA_WA_LANGUAGE") || "fr";
  const enabled = Boolean(secret && token && id && /^\d+$/.test(id) &&
    env("SAMA_WA_ENABLED") === "true");
  if (req.method === "OPTIONS") return new Response(null, {headers:cors});
  if (req.method === "GET") return Response.json({enabled}, {headers:cors});
  if (req.method !== "POST") return failure(405);
  if (!enabled) return failure(503);
  let event;
  try {
    event = new Webhook(secret).verify(await req.text(), Object.fromEntries(req.headers));
  } catch {
    return failure(401);
  }
  // Only a first phone association is supported. Never send to a different pending number.
  const current = event?.user?.phone?.replace(/^\+/, "");
  const pending = event?.user?.phone_change?.replace(/^\+/, "");
  const to = current || pending;
  const code = event?.sms?.otp;
  if (!to || !/^[1-9]\d{7,14}$/.test(to) || (current && pending && current !== pending) ||
      typeof code !== "string" || !/^\d{6,10}$/.test(code)) return failure(400);
  const parameters = [{type:"text", text:code}];
  try {
    const res = await fetch("https://graph.facebook.com/v27.0/"+id+"/messages", {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(4000),
      headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
      body:JSON.stringify({
        messaging_product:"whatsapp", to, type:"template",
        template:{name, language:{code:language}, components:[
          {type:"body", parameters},
          {type:"button", sub_type:"url", index:"0", parameters}
        ]}
      })
    });
    if (!res.ok || !(await res.json()).messages?.[0]?.id) return failure(502);
    return Response.json({});
  } catch {
    return failure(502);
  }
});
