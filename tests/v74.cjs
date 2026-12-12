// node tests/v74.cjs — no network, no browser storage
const fs=require("node:fs"),vm=require("node:vm");
const source=p=>fs.readFileSync(p,"utf8");
const env={console,document:{getElementById:()=>null,addEventListener(){},querySelectorAll:()=>[]},navigator:{onLine:true},addEventListener(){},setInterval(){},setTimeout(){},queueMicrotask,Intl,Date};
env.window=env;
vm.createContext(env);
vm.runInContext(source("features.js"),env);
vm.runInContext(source("app.js").split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0],env);
vm.runInContext(`(async()=>{
      // Minimal transactional double. Only commit the snapshot after all callbacks.
      let data={sales:{},expenses:{},sync_queue:{},app_context:{}};
      put=async (table,row)=>{data[table][row.id]=row};
      all=async table=>Object.values(data[table]);
      getLocalRecord=async(table,id)=>data[table][id];
      db={transaction(tables){
        let aborted=false;
        const copy=JSON.parse(JSON.stringify(data));
        const tx={abort(){aborted=true;tx.onabort()},objectStore(table){
          if(!tables.includes(table))throw Error("Out of scope store");
          return {get(id){
            const req={result:copy[table][id]};
            queueMicrotask(()=>{if(!aborted)req.onsuccess()});
            return req;
          },put(row){copy[table][row.id]=row},delete(id){delete copy[table][id]}};
        }};
        queueMicrotask(()=>queueMicrotask(()=>{if(!aborted){data=copy;tx.oncomplete()}}));
        return tx;
      }};

      let checks=0;
      function check(ok,name){if(!ok)throw Error(name);checks++}
      currentBusinessId="A";
      currentSubscription={plan:"business",status:"active",current_period_end:"2099-12-31"};
      
      const day="2026-12-12", at=t=>day+"T"+t+":00Z";
      const op={business_id:"A",entity:"sale",id:"q",payload:{sale_id:"s",occurred_at:at("09:00")}};
      check(blocksClosing(op,"A",day,false),"pending online");
      check(!blocksClosing(op,"A",day,true),"pending provisional");
      check(blocksClosing({...op,status:"blocked"},"A",day,true),"blocked offline");
      check(!blocksClosing({...op,entity:"report_delivery"},"A",day,false),"email");
      check(!blocksClosing(op,"B",day,false),"other shop");
      check(!blocksClosing({...op,status:"blocked"},"A","2026-12-13",false),"past rejection");
      for(const plan of ["starter","business","premium"]){
        for(const role of ["owner","manager","viewer","cashier"]){
          check(canOperateRegister(role,plan)===({owner:true,manager:true,viewer:false,cashier:plan!=="starter"})[role],role+plan);
        }
      }
      const profile={role:"cashier"};
      let token="test",runs=0;
      window.SamaStaffSession={getActiveProfile:()=>profile,getSessionToken:()=>token};
      const reg={status:"open",business_date:SamaFeatures.businessDate(),business_id:"A"};
      SamaFeatures.getTodayRegister=async()=>reg;
      const submit=guardRegisterAction(async()=>{runs++},"msg",true),event={preventDefault(){}};
      await Promise.all([submit(event),submit(event)]);
      check(runs===1,"double click");
      reg.status="closed";await submit(event);check(runs===1,"closed");
      reg.status="open";token=null;await submit(event);check(runs===1,"expired");
      token="test";
      const sale={id:"s",business_id:"A",date:at("09:00"),total:2000,payment:"cash",sync_status:"pending"};
      await put("sales",sale);await put("sync_queue",op);
      const real=db.transaction.bind(db);
      db.transaction=(...args)=>{const tx=real(...args);if(args[1]==="readwrite")queueMicrotask(()=>tx.abort());return tx};
      let aborted=false;
      try{await acknowledgeOperation(op)}catch{aborted=true}
      db.transaction=real;
      check(aborted && (await all("sync_queue")).length===1 && (await all("sales"))[0].sync_status==="pending","abort");
      await acknowledgeOperation(op);
      check(!(await all("sync_queue")).length && (await all("sales"))[0].sync_status==="synced","commit");
      await put("sales",{...sale,id:"early",date:at("08:59")});
      await put("sales",{...sale,id:"late",date:at("11:01")});
      await put("sales",{...sale,id:"rejected",sync_status:"rejected"});
      await put("sales",{...sale,id:"end",date:at("11:00"),total:3000});
      await put("expenses",{business_id:"A",id:"e",amount:500,date:at("10:00"),payment:"cash"});
      const totals=await SamaFeatures.getCashTotals({business_date:day,opened_at:at("09:00"),closed_at:at("11:00"),local_pending:true,local_new:true,opening_amount:1000});
      check(totals.salesTotal===5000 && totals.salesCount===2,"period");
      check(totals.expectedAmount===5500,"expected");
      const exp={id:"e",business_id:"A",sync_status:"pending"};
      await put("expenses",exp);
      await put("sync_queue",{...op,id:"expense-q",entity:"expense",payload:{expense_id:"e"}});
      await acknowledgeOperation(data.sync_queue["expense-q"]);
      check(data.expenses.e.sync_status==="synced"&&!data.sync_queue["expense-q"],"expense commit");
      const online={business_date:day,opened_at:at("09:00"),closed_at:at("11:00"),opening_amount:1000};
      const sources={get_sales:[{total_amount:5000,payment_method:"cash"}],get_expenses:[{amount:500,payment_method:"cash"}],get_sale_returns:[],get_cash_purchase_total:{total:0}};
      window.SamaGateway.call=async(action,filter)=>{
        check(Date.parse(filter.from)===Date.parse(at("09:00"))&&Date.parse(filter.to)===Date.parse(at("11:00"))+1,action);
        return sources[action];
      };
      const server=await SamaFeatures.getCashTotals(online);
      check(server.expectedAmount===totals.expectedAmount,"same totals");
      refreshConnectionStatus=async()=>{};
      let calls=0;
      window.SamaGateway.call=async()=>{calls++;return {}};
      await put("sync_queue",{...op,action:"create_cart_sale",status:"blocked",createdAt:at("09:00")});
      await put("sync_queue",{id:"close",entity:"cash",action:"close_register_offline",business_id:"A",createdAt:at("11:00"),payload:{occurred_at:at("11:00")}});
      await syncPendingOperations();
      check(calls===0 && !!data.sync_queue.close,"offline closure conflict");
      data.sync_queue={};
      let denied=false;
      try{await SamaFeatures.closeRegister("reg"," ")}catch(e){denied=e.message.includes("montant compté")}
      check(denied,"blank cash amount");
      return checks+" checks passed";
    })()`,env).then(console.log).catch(e=>{console.error(e);process.exitCode=1});
