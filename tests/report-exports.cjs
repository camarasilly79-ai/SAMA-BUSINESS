const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const src=fs.readFileSync("features.js","utf8");
function part(a,b){const i=src.indexOf(a),j=src.indexOf(b,i+1);assert(i>=0&&j>i);return src.slice(i,j)}
let role="owner",html="",result;
const ctx=vm.createContext({window:{SamaStaffSession:{getActiveProfile:()=>({role})},open:()=>({document:{open(){},write(h){html=h},close(){}}})},
 getBusinessId:()=>"A",periodicAllowed:()=>true,offlineCopy:f=>f,document:{getElementById:()=>({value:"fr"})},setMessage:m=>{result=m}});
vm.runInContext(part("const PAYMENT_LABELS","let currentRegister")+part("function money(","function formatDate")+part("function paymentLabel","function normalizePayments")+part("function normalizeLegacyDaily","function renderPeriodicReports"),ctx);
const totals={sales_total:2000,returns_total:1000,net_sales_total:1000,expenses_total:100,cost_of_goods:600,gross_profit:400,net_profit:300,
 cash_expected:1050,cash_counted:1050,cash_difference:0,credit_collected:300,cash_purchases:250};
const daily={business_id:"A",business_date:"2025-08-31",...totals,snapshot:{cash_purchases:250,credit_collected:300},payment_totals:[{method:"cash",amount:500},{method:"cash",amount:500}],top_products:[{product_name:"<bad>",quantity:2,total:2000}]};
ctx.exportReportPdf(daily,"daily");
assert(!html.includes("<bad>"));assert(html.includes("&lt;bad&gt;"));assert(!html.includes("Montants à vérifier"));
assert(html.includes("Imprimer ou enregistrer en PDF"));assert.match(html,/Espèces<\/td><td>1\s000 FCFA/);
assert(html.includes("250 FCFA"));assert(html.includes("300 FCFA"));
for(const kind of ["weekly","periodic"]){
 const list=[{date:"2025-08-31",expected:1050,counted:1050,difference:0}];
 const snapshot={totals,payments:kind==="weekly"?{sales:{credit:217},expenses:{wave:100}}:{credit:217},
  cash_closures:kind==="weekly"?list:{closures:list,cash_difference_total:0}};
 ctx.exportReportPdf({business_id:"A",report_type:"monthly",snapshot,status:"incomplete"},kind);
 for(const piece of ["Rapport incomplet","2025-08-31","217 FCFA","250 FCFA","300 FCFA","À crédit"])assert(html.includes(piece),piece);
}
ctx.exportReportPdf({...daily,net_profit:500},"daily");assert(html.includes("Montants à vérifier"));
const legacy={business_id:"A",net_sales_total:0,returns_total:0,sales_total:4000,cost_of_goods:2500,gross_profit:1500,expenses_total:200,net_profit:1300,snapshot:{}};
ctx.exportReportPdf(legacy,"daily");assert(html.includes("recalculées"));assert.equal(legacy.net_sales_total,0);
assert.equal(ctx.normalizeLegacyDaily({...legacy,snapshot:{net_sales_total:0}}).net_sales_total,0);
assert.equal(ctx.normalizeLegacyDaily({...legacy,net_profit:200}).net_sales_total,0);
html="";ctx.exportReportPdf({...daily,business_id:"B"},"daily");assert(!html);
ctx.exportReportPdf({...daily,local_pending:true},"daily");assert(!html);
role="cashier";ctx.exportReportPdf(daily,"daily");assert(!html);
console.log("PASS daily, weekly, periodic print content, totals, permissions and provisional reports");
