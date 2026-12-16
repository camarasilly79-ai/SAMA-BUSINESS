const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const file='sama-whatsapp-reports.ts'
const src=fs.readFileSync(fs.existsSync(file)?file:__dirname+'/../supabase/functions/sama-whatsapp-reports/index.ts','utf8')
const env={SAMA_WA_REPORT_PHONE_ID:'1452878031250668',SAMA_WA_REPORT_TEMPLATE:'sama_rapport_financier_v1',SAMA_WA_REPORT_APPROVED:'true'}
let run,calls=0
const query={select:()=>query,eq:()=>query,gte:()=>query,order:()=>query,limit:()=>({data:[{}]})}
vm.runInNewContext(require('node:module').stripTypeScriptTypes(src.replace(/^import .*$/gm,'')),{
 Deno:{serve:f=>run=f,env:{get:k=>env[k]||'fixture'}},Response,AbortSignal,
 createClient:()=>({rpc:()=>({data:true}),from:()=>query}),
 fetch:async(url,opts)=>{
   assert.equal(opts.method,undefined)
   assert(!url.endsWith('/messages'))
   calls++
   return Response.json({error:{code:200,error_subcode:5258005,message:'Restricted fixture'}},{status:403})
 }
})
;(async()=>{
 const req=token=>new Request('https://example.invalid',{method:'POST',headers:{'x-sama-dispatch-token':token},body:'{"dry_run":true}'})
 assert.equal((await run(req(''))).status,403)
 assert.equal(calls,0)
 const result=await (await run(req('a'.repeat(64)))).json()
 assert.equal(calls,4)
 assert.equal(result.issue,'restriction')
 assert.equal(result.subcode,5258005)
 assert.equal(result.verified,false)
 assert.equal(result.messaging,null)
 assert(!JSON.stringify(result).includes('fixture'))
 console.log('WhatsApp diagnostic OK')
})()
