const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const source=require("fs").readFileSync("supabase/functions/sama-orange-otp/index.ts","utf8")
 .replace(/^import .*$/m,"").replace(": number","").replace(": Request","").replace(/ as \{[^]*?\n    \};/,";");
test("Orange OTP only accepts signed Senegal phone codes and requires Orange acceptance",async()=>{
 let handler,status=201;
 const env={},calls=[];
 vm.runInNewContext(source,{Response,AbortSignal,Deno:{serve:h=>handler=h,env:{get:k=>env[k]}},
 Webhook:class{verify(body,headers){if(headers.signature!=="test")throw Error();return JSON.parse(body)}},
 fetch:async(url,options)=>{calls.push({url,options});return url.includes("oauth")?Response.json({access_token:"mock"}):new Response(null,{status})}});
 const send=(phone="221771234567",otp="123456",signature="test",phone_change="")=>handler(new Request("https://example.test",{method:"POST",headers:{signature},body:JSON.stringify({user:{phone,phone_change},sms:{otp}})}));
 assert.equal((await send()).status,503);
 Object.assign(env,{ORANGE_SMS_ENABLED:"true",ORANGE_SMS_BASIC:"mock",ORANGE_SMS_HOOK_SECRET:"mock"});
 assert.equal((await send(undefined,undefined,"invalid")).status,401);
 assert.equal((await send("33612345678")).status,400);
 assert.equal((await send(undefined,"rapport")).status,400);
 assert.equal((await send(undefined,undefined,undefined,"221771234568")).status,400);
 assert.equal(calls.length,0);
 assert.equal((await send()).status,200);
 const sms=JSON.parse(calls[1].options.body).outboundSMSMessageRequest;
 assert.equal(sms.address,"tel:+221771234567");
 assert.match(sms.outboundSMSTextMessage.message,/123456/);
 status=403;assert.equal((await send()).status,502);
});
