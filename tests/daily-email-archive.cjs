const fs = require('node:fs'), assert = require('node:assert/strict'), vm = require('node:vm');
const client = fs.readFileSync('features.js','utf8');
const server = fs.readFileSync('supabase/functions/send-cash-report/index.ts','utf8');
const extract = src => src.match(/function normalizeLegacyDaily[\s\S]*?\n  }/)[0].replace(': Record<string, any>', '');
assert.equal(extract(client),extract(server));
const normalize = vm.runInNewContext('('+extract(server)+')');
const archive = Object.freeze({sales_total:5000,returns_total:0,net_sales_total:0,cost_of_goods:2000,expenses_total:900,gross_profit:3000,net_profit:2100});
const template = server.slice(server.indexOf("<p>Chiffre d'affaires net"),server.indexOf("<p>Remboursements en espèces"));
const render = report => vm.runInNewContext('`'+template+'`',{report,daily:normalize(report),money:String});
assert.match(render(archive),/strong>5000<.*\n.*Archive/);
assert.equal(archive.net_sales_total,0);
for(const patch of [{local_pending:true},{snapshot:{net_sales_total:0}},{net_profit:1},{gross_profit:1},{returns_total:5000},{cost_of_goods:null},{sales_total:0},{returns_total:500,net_sales_total:4500}]){
  const r={...archive,...patch};
  assert.equal(normalize(r),r);
  assert.ok(render(r).includes('<strong>'+r.net_sales_total+'</strong>'));
  assert.doesNotMatch(render(r),/Archive/);
}
console.log('PASS V113.5 daily email, full refund, partial refund, immutable archives and parity');
