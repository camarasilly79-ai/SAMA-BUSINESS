// node tests/first-pin.cjs — profils fictifs, sans session distante.
const fs=require("node:fs"),assert=require("node:assert/strict"),vm=require("node:vm");
const source=fs.readFileSync("app.js","utf8");
const fields={}, $=id=>fields[id]??={value:"",focus(){},replaceChildren(){},querySelector:()=>null,
 classList:{toggle(k,v){this.hidden=v},remove(){this.hidden=false},add(){this.hidden=true}}};
const owner={id:"a",role:"owner"},staff={id:"b",role:"cashier"};
let saved=0,opened=0,active=null,configured=false;
const window={samaNewOwnerBusiness:"shop",
 SamaStaff:{setOwnerPin:async()=>{configured=true;saved++}},
 SamaStaffSession:{loginOwner:async()=>{if(!configured)throw Error("PIN_NOT_CONFIGURED");active=owner},
 loginStaff:async()=>{active=staff},getSessionToken:()=>active?"fixture":null,getActiveProfile:()=>active}};
const context=vm.createContext({window,$,currentBusinessId:"shop",currentUser:owner,navigator:{onLine:true},
 isStarterSubscription:()=>false,setMessage:(id,msg)=>$(id).textContent=msg,startApplication:async()=>opened++});
vm.runInContext(source.slice(source.indexOf("const STARTER_MANAGER_PIN_REQUIRED"),source.indexOf("async function init()")),context);
const submit=()=>context.authenticateSelectedProfile({preventDefault(){}});
(async()=>{
 await context.openSelectedProfile(owner);
 assert($("profilePinConfirm").required);
 $("profilePinInput").value="1234";$("profilePinConfirm").value="2345";
 await submit();assert.equal(saved,0);assert.equal(opened,0);
 $("profilePinConfirm").value="1234";await submit();assert.equal(saved,1);assert.equal(opened,1);
 assert.equal($("profilePinInput").value,"");assert.equal($("profilePinConfirm").value,"");
 active=null;await context.openSelectedProfile(owner);assert(!$("profilePinConfirm").required);
 $("profilePinInput").value="1234";await submit();assert.equal(saved,1);assert.equal(opened,2);
 active=null;configured=false;await context.openSelectedProfile(owner);$("profilePinInput").value="1234";await submit();
 assert($("profilePinConfirm").required);assert.equal(opened,2);
 await context.openSelectedProfile(staff);assert(!$("profilePinConfirm").required);assert($("profilePinConfirm").classList.hidden);
 console.log("V88 OK · création, confirmation, reconnexion et changement de profil");
})().catch(e=>{console.error(e);process.exitCode=1});