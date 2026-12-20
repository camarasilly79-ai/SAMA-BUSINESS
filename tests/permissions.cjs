// Node 22.13+ : node tests/permissions.cjs depuis la racine du dépôt.
// Exécute le code de décision de l'application et du Gateway sans requête réseau.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const read = path => fs.readFileSync(path, "utf8");
const gateway = read("supabase/functions/sama-data-gateway/index.ts");
const app = read("app.js"), features = read("features.js");
function part(source, start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i+1);
  assert(i >= 0 && j > i, start);
  return source.slice(i, j);
}
const AsyncFunction = (async()=>{}).constructor;
const rules = part(gateway, "const allowedActions", "Deno.serve") +
  "if(!allowedActions.has(action)) return 403;\n" +
  part(gateway, "const effectivePlan =", "let result: any;") + "return 200;";
const authorize = new AsyncFunction("role","action","planEntitlement","admin","session","body","json",rules);
const db = {from(){return this},update(){return this},eq(){return this}};
const check = (role,action,plan,allowed=true) => authorize(role,action,{plan,allowed},db,{}, {},(_,code)=>code);
const ui = new Function("currentSubscription","window",
  part(app,"function getEffectiveSubscriptionPlan","function updateStaffRoleAvailability")+
  part(app,"function subscriptionAllowsNewWrites","function requireCurrentSubscriptionWrite")+
  part(app,"function canOperateRegister","function blocksClosing")+
  part(app,"function canViewBusinessAnalytics","function clearBusinessAnalytics")+
  part(app,"function posAllowed()", "\n")+
  part(app,"function canCurrentProfileViewReports","function updateProfileAccessUI")+
  part(features,"  function periodicAllowed","  function resetReportFilters")+
  "return {canOperateRegister,posAllowed,canViewBusinessAnalytics,canCurrentProfileViewReports,periodicAllowed}");
const actions = new Function(part(gateway,"const allowedActions","Deno.serve")+"return allowedActions")();
const viewer = "get_products get_categories get_expenses get_cash_registers get_daily_reports".split(" ");
const cashier = [...viewer,..."get_sales get_sale_returns create_sale create_sale_idempotent create_cart_sale process_sale_return open_register close_register open_register_offline close_register_offline get_cash_purchase_total".split(" ")];
const ownerOnly = "claim_reports backup_list backup_read backup_create backup_restore get_report_settings save_report_settings get_weekly_recipients add_weekly_recipient remove_weekly_recipient get_team_activity".split(" ");
const advanced = "pay_supplier get_supplier_debts submit_purchase get_purchases get_inventory_reports get_inventory_overview submit_inventory_count get_business_dashboard get_team_activity create_cart_sale".split(" ");
(async()=>{
  const futureRules=rules.replace("const allowedActions = new Set([",'const allowedActions = new Set(["future_test",');
  const future=new AsyncFunction("role","action","planEntitlement","admin","session","body","json",futureRules);
  for(const role of ["manager","cashier","viewer","unknown"]){
    assert.equal(await future(role,"future_test",{plan:"premium",allowed:true},db,{},{},(_,code)=>code),403);
  }
  let count=0;
  for (const plan of ["starter","business","premium"]) {
    for (const role of ["owner","manager","cashier","viewer"]) {
      const plus = plan!=="starter", management = ["owner","manager"].includes(role);
      const enabled = plus || management;
      for (const action of actions) {
        const expected = enabled && (plus || !advanced.includes(action)) &&
          (role==="owner" || (role==="manager" && !ownerOnly.includes(action)) ||
          (role==="cashier" && cashier.includes(action)) || (role==="viewer" && viewer.includes(action)));
        assert.equal(await check(role,action,plan)===200,expected,[plan,role,action].join("/"));
        count++;
      }
      const page=ui({plan,status:"active",current_period_end:"2099-01-01"},{SamaStaffSession:{getActiveProfile:()=>({role})}});
      assert.equal(page.canOperateRegister(role), enabled && role!=="viewer");
      assert.equal(page.posAllowed(),plus && role!=="viewer");
      assert.equal(page.canViewBusinessAnalytics(),plus && management);
      assert.equal(page.canCurrentProfileViewReports(),enabled);
      assert.equal(page.periodicAllowed("monthly"),plus);
      assert.equal(page.periodicAllowed("annual"),plan==="premium");
      if (enabled && role!=="viewer") {
        assert.equal(await check(role,"open_register",plan,false),402);
        assert.equal(await check(role,"create_sale",plan,false),402);
        assert.equal(await check(role,"close_register",plan,false),200);
      }
    }
  }
  assert.equal(await check("unknown","get_products","premium"),403);
  console.log(count+" décisions du Gateway validées, contrôles interface et échéance réussis.");
})().catch(err=>{console.error(err);process.exitCode=1});
