const test=require('node:test'),assert=require('node:assert/strict');
const src=require('node:fs').readFileSync('supabase/functions/manage-business-staff/index.ts','utf8');
const js=require('node:module').stripTypeScriptTypes(src.replace(/^import .*$/m,''));
for(const plan of ['starter','business','premium'])test('PIN optionnel '+plan,async()=>{
 let handler,changeDuringLogin=false;
 const tables={business_members:{role:'owner'},business_staff_sessions:{id:'owner'},business_devices:{id:'device'}};
 const admin={auth:{getUser:()=>({data:{user:{id:'user'}}})},rpc:()=>({data:{plan}}),
 from(t){
   let many=false;
   const q={select(){return q},eq(k,v){if(k==='pin_hash')many=true;return q},is(){return q},gt(){return q},
     update(){return q},insert(v){if(t==="business_staff_sessions"&&changeDuringLogin)tables.business_staff={...tables.business_staff,is_active:false};if(t.startsWith('business_staff')&&t!=='business_staff_sessions')tables[t]={id:'member',is_active:true,...v};return q},
     upsert(v){if(t==='business_staff_pin_credentials')tables[t]=v;return q},
     single(){return {data:tables[t]}},maybeSingle(){return q.single()},order(){return {data:[tables[t]]}},
     then(resolve){resolve({data:many?[tables[t]]:null})}};
   return q;
 }};
 new Function('Deno','createClient',js)({serve:f=>handler=f,env:{get:()=> 'test'}},()=>admin);
 const call=async body=>{const r=await handler(new Request('https://local.test',{method:'POST',headers:{authorization:'Bearer test'},body:JSON.stringify({business_id:'shop',device_id:crypto.randomUUID(),...body})}));return [r.status,await r.json()]};
 const create={action:'create_staff',role:'manager',full_name:'Test',owner_session:'x'.repeat(43)};
 assert.equal((await call(create))[0],400);
 assert.equal((await call({...create,without_pin:true,owner_session:null}))[0],403);
 for(const role of ['cashier','viewer','manager']){
   assert.equal((await call({...create,role,without_pin:true}))[0],plan==='starter'&&role!=='manager'?403:200);
 }
 const list=(await call({action:'list_staff'}))[1].staff[0];
 assert.equal(list.without_pin,true);assert.equal(list.pin_hash,undefined);
 const login={action:'verify_pin',identity:'staff',staff_id:'member',without_pin:true};
 const [status,result]=await call(login);
 assert.equal(status,200);assert.equal(result.offline_authorization,null);assert.ok(result.session_token);
 assert.equal((await call({...login,identity:'owner'}))[0],400);
 assert.equal((await call({...create,action:'set_staff_pin',staff_id:'member',pin:'8152'}))[0],200);
 assert.equal((await call(login))[0],403);
 assert.equal((await call({...login,without_pin:false,pin:'8152'}))[0],200);
 changeDuringLogin=true;
 const changed=await call({...login,without_pin:false,pin:'8152'});
 assert.equal(changed[0],403);
 assert.equal(changed[1].session_token,undefined);
 changeDuringLogin=false;
 tables.business_staff.is_active=true;
 delete tables.business_staff_pin_credentials;
 assert.equal((await call(login))[0],409);
});
