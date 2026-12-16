const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const source=n=>fs.readFileSync(fs.existsSync(n+'.ts')?n+'.ts':__dirname+'/../supabase/functions/'+n+'/index.ts','utf8')
let handler,state='accepted',secret='fixture'
const db={from:()=>({update:row=>({eq:(field,id)=>({in:(_,prior)=>{
 if(field==='provider_message_id'&&id==='test'&&prior.includes(state))state=row.state
 return {}
}})})})}
for(const name of ['send-cash-report','generate-weekly-report','sama-whatsapp-reports','sama-whatsapp-webhook']){
 const js=require('node:module').stripTypeScriptTypes(source(name).replace(/^import .*$/gm,''))
 const script=new vm.Script(js)
 if(name.endsWith('webhook'))script.runInNewContext({Deno:{env:{get:()=>secret},serve:f=>handler=f},URL,Response,TextEncoder,TextDecoder,crypto,createClient:()=>db})
}
async function post(status,valid=true,id='test'){
 const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'3048241242193988',changes:[{field:'messages',value:{metadata:{phone_number_id:'1452878031250668'},statuses:[{id,status}]}}]}]})
 const sig=require('node:crypto').createHmac('sha256',valid?'fixture':'bad').update(body).digest('hex')
 return (await handler(new Request('https://example.invalid',{method:'POST',body,headers:{'x-hub-signature-256':'sha256='+sig}}))).status
}
;(async()=>{
 assert.equal(await post('read',false),403)
 await post('read',true,'other')
 assert.equal(state,'accepted')
 for(const s of ['sent','failed','delivered','read']){assert.equal(await post(s),200);assert.equal(state,s)}
 for(const s of ['read','failed','sent','delivered'])await post(s)
 assert.equal(state,'read')
 secret=''
 assert.equal(await post('sent'),503)
 console.log('Delivery OK')
})()
