const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const qs=fs.readFileSync("quick-sale.js","utf8"),app=fs.readFileSync("app.js","utf8");
const nodes={},profile={role:"owner"},product={business_id:"A",stock:0,id:"x",name:"Croissant",cost:100};
const $=id=>nodes[id]??={value:"",hidden:true,reset(){},scrollIntoView(){},classList:{contains:k=>k==="active"}};
const win=new EventTarget(),nav={dataset:{},click(){this.mode=this.dataset.voiceDraft}};
const ctx={window:win,Event,document:{querySelector:()=>nav},dlg:{close(){}},$,purchaseCatalog:[product],purchaseBusy:false,
 purchaseAllowed:()=>true,active:()=>profile,getEffectiveSubscriptionPlan:()=>"premium",editingProductId:null,productSaving:false,
 currentBusinessId:"A",norm:s=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim(),t:x=>x,money:String,
 setMessage(){},purchaseRows:[],orderMode(){},drawPurchaseLines(){},purchaseKey:null};
vm.runInNewContext(qs.slice(qs.indexOf("  function parseVoice"),qs.indexOf("  function microphone("))+app.slice(app.indexOf("function openPurchase("),app.indexOf("async function loadPurchaseHistory(")),ctx);
const draft=s=>ctx.stockCommand(ctx.parseVoice(s));
const cmd="Ajouter un nouveau produit Fromage prix d’achat 100 prix de vente 150 stock 50";
const order=draft(cmd);
assert.equal(order.cmd.name,"Fromage");assert.equal(order.cmd.stock,50);
assert.ok(draft("Ajoute un produit Croissant achat 10 vente 15").error);
assert.ok(draft("Ajoute 20 pains au stock").error);
assert.equal(ctx.parseVoice("Ajoute 0 croissants au stock"),null);
assert.equal(draft("Réapprovisionne 3 croissants à 120").cost,120);
assert.equal(draft("Add 3 croissants to stock").cmd.qty,3);
assert.equal(draft("Yokkal 3 croissant ci stok bi").cmd.qty,3);
profile.role="cashier";assert.ok(draft(cmd).error);assert.ok(draft("Ajoute 20 croissants au stock").error);
profile.role="manager";ctx.editingProductId="z";assert.ok(draft(cmd).error);ctx.editingProductId=null;
ctx.fillStock(order,false,()=>{});assert.equal(nav.mode,"create");
assert.deepEqual(["Name","Cost","Price","Stock"].map(k=>$("product"+k).value),["Fromage","100","150","50"]);
assert.ok(draft(cmd).error);
const restock="Ajoute 20 croissants au stock";
ctx.purchaseCatalog.push({...product,id:"y"});assert.ok(draft(restock).error);ctx.purchaseCatalog.pop();
ctx.fillStock(draft(restock),true,()=>{});
assert.equal(ctx.purchaseRows[0].quantity,"20");assert.equal(ctx.purchaseRows[0].unit_cost,"100");
assert.equal(product.stock,0);assert.equal($("purchasePanel").hidden,false);assert.ok(draft(restock).error);
console.log("PASS voice stock forms, zero stock, roles, names, price, duplicate and draft protection");
