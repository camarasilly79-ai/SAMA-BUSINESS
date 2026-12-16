const assert=require("node:assert/strict"),vm=require("node:vm"),src=require("node:fs").readFileSync("app.js","utf8");
const {replenishment,orderMessage}=vm.runInNewContext(src.slice(src.indexOf("function replenishment("),src.indexOf("let restockView="))+";({replenishment,orderMessage})");
const now=Date.parse("2026-12-16T16:00:00Z"),base={business_id:"a",threshold:2,cost:500};
const products=[{...base,id:"x",name:"Riz",stock:3},{...base,id:"y",name:"Mil",stock:0},{...base,id:"z",name:"Sel",stock:5},{...base,id:"f",name:"Farine",stock:0,business_id:"b"}];
const sale={business_id:"a",productId:"x",quantity:99,date:"2026-12-16T12:00:00Z"};
const sales=[{...sale,items:[{productId:"x",quantity:30,returnedQuantity:3},{productId:"z",quantity:1}]},
 {...sale,date:"2026-11-19T00:00:00Z",quantity:1},{...sale,date:"2026-11-18T23:59:59Z"},{...sale,business_id:"b"},{...sale,sync_status:"rejected"},{...sale,status:"cancelled"},{...sale,date:"2026-12-17T00:00Z"}];
for(const n of [7,14,30]){
 const rows=replenishment(products,sales,"a",n,now).rows;
 assert.equal(rows.length,3);
 const [mil,riz,sel]=rows;
 assert.equal(mil.days,null);assert.equal(mil.qty,3);
 assert.equal(riz.units,28);assert.equal(riz.days,3);assert.equal(riz.qty,n-3);
 assert.equal(sel.qty,0);
 assert.equal(orderMessage("Liste",rows.filter(r=>r.qty)), "Liste\n• Mil × 3\n• Riz × "+(n-3));
}
assert.equal(replenishment(products,[],"a",7,now).rows.find(r=>r.id==="x").qty,0);
console.log("PASS restock, Dakar date boundaries, multi-product returns, thresholds, isolation, 3 horizons, private costs");
