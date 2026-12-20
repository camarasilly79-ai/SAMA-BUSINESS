import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const enc = new TextEncoder();
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
const allowedActions = new Set([
  "claim_reports",
  "backup_list","backup_read","backup_create","backup_restore",
  "pay_supplier", "get_supplier_debts", "submit_purchase", "get_purchases", "get_cash_purchase_total", "get_inventory_reports", "get_inventory_overview", "submit_inventory_count", "get_business_dashboard", "get_team_activity", "get_products", "get_categories", "get_sales", "get_sale_returns", "get_expenses",
  "get_cash_registers", "get_daily_reports", "get_periodic_reports", "create_sale", "create_expense",
  "create_cart_sale", "create_sale_idempotent", "create_expense_idempotent", "process_sale_return",
  "cash_move", "open_register", "close_register", "open_register_offline", "close_register_offline", "get_report_settings", "save_report_settings",
  "create_product", "update_product", "deactivate_product", "adjust_stock",
  "get_weekly_reports", "get_weekly_recipients",
  "add_weekly_recipient", "remove_weekly_recipient",
  "get_customers", "create_customer", "update_customer", "delete_customer",
  "get_suppliers", "create_supplier", "update_supplier", "delete_supplier",
  "get_stock_movements", "adjust_stock",
  "create_category", "update_category", "delete_category"
]);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !service) return json({ error: "Configuration serveur incomplète." }, 500);

    const rawToken = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!rawToken || rawToken.length < 32) return json({ error: "Session requise." }, 401);

    const digest = await crypto.subtle.digest("SHA-256", enc.encode(rawToken));
    const tokenHash = hex(new Uint8Array(digest));
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: session, error: sessionErr } = await admin.from("business_staff_sessions")
      .select("id,business_id,staff_id,owner_user_id,role,expires_at,revoked_at")
      .eq("token_hash", tokenHash).maybeSingle();

    if (sessionErr || !session || session.revoked_at || !(Date.parse(session.expires_at) > Date.now()) || !session.business_id || !session.id) {
      return json({ error: "Session expirée ou révoquée. Reconnectez-vous." }, 401);
    }

    if (session.role === "owner") {
      if (!session.owner_user_id) return json({error:"Session invalide."},401);
      const { data: member, error } = await admin.from("business_members").select("role")
        .eq("business_id", session.business_id).eq("user_id", session.owner_user_id).maybeSingle();
      if (error || member?.role !== "owner") {
        await admin.from("business_staff_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", session.id);
        return json({ error: "Accès propriétaire révoqué." }, 403);
      }
    } else {
      if (!session.staff_id || !["manager","cashier","viewer"].includes(session.role)) return json({error:"Profil invalide."},403);
      const { data: staff, error } = await admin.from("business_staff")
        .select("id,full_name,role,is_active,removed_at").eq("id", session.staff_id)
        .eq("business_id", session.business_id).maybeSingle();
      if (error || !staff || staff.is_active !== true || staff.removed_at || staff.role !== session.role) {
        await admin.from("business_staff_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", session.id);
        return json({ error: "Profil désactivé ou modifié. Reconnectez-vous." }, 403);
      }
    }

    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    if (!allowedActions.has(action)) return json({ error: "Action non autorisée ou non disponible." }, 403);

    const role = session.role;
    const businessId = session.business_id;

    // Le plan effectif est déterminé côté serveur (y compris les promotions).
    const { data: planEntitlement, error: planEntitlementError } = await admin.rpc(
      "get_subscription_entitlement",
      { p_business_id: businessId }
    );
    if (planEntitlementError || !planEntitlement) {
      console.error("Subscription plan lookup failed:", planEntitlementError);
      return json({ error: "Vérification du forfait indisponible. Réessaie dans un instant." }, 503);
    }
    const effectivePlan = String(planEntitlement.plan || "starter").toLowerCase();

    // Starter ne donne accès qu'aux espaces propriétaire et gestionnaire.
    if (effectivePlan === "starter" && (role === "cashier" || role === "viewer")) {
      await admin.from("business_staff_sessions")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", session.id);
      return json({
        error: "Le forfait Starter comprend uniquement les espaces propriétaire et gestionnaire. Passe à Business pour utiliser un profil caissier ou consultation.",
        code: "PLAN_ROLE_RESTRICTED"
      }, 403);
    }

    if(["pay_supplier","get_supplier_debts","submit_purchase","get_purchases","get_inventory_reports","get_inventory_overview","submit_inventory_count"].includes(action) && (!["owner","manager"].includes(role)||!["business","premium"].includes(effectivePlan)||!planEntitlement.allowed)) return json({error:"Inventaire avancé réservé à Business ou Premium."},403);
    if(action==="get_business_dashboard" && (!["owner","manager"].includes(role) || !["business","premium"].includes(effectivePlan) || !planEntitlement.allowed)) return json({error:"Tableau de bord avancé réservé à Business ou Premium."},403);
    if(action==="get_team_activity" && (role!=="owner" || !["business","premium"].includes(effectivePlan) || !planEntitlement.allowed)) return json({error:"Activité de l’équipe réservée au propriétaire Business ou Premium."},403);
    if (action==="create_cart_sale" && (!["owner","manager","cashier"].includes(role) || !["business","premium"].includes(effectivePlan) || !planEntitlement.allowed))
      return json({error:"Point de vente réservé à Business ou Premium."},403);
    // Autorisation par liste blanche : tout rôle inconnu est refusé.
    // Les viewers sont strictement en lecture seule.
    const viewerReadActions = new Set([
      "get_products","get_categories","get_expenses","get_cash_registers","get_daily_reports"
    ]);

    const cashierActions = new Set([
      "get_products",
      "get_categories",
      "get_sales",
      "get_sale_returns",
      "get_cash_registers",
      "get_daily_reports",
      "get_expenses", // Lecture limitée aux montants nécessaires au calcul de caisse
      "create_sale",
      "create_sale_idempotent", "create_cart_sale",
      "process_sale_return",
      "open_register",
      "close_register", "open_register_offline", "close_register_offline", "get_cash_purchase_total"
    ]);

    const ownerManagerOnlyActions = new Set([
      "get_customers", "create_customer", "update_customer", "delete_customer",
      "get_suppliers", "create_supplier", "update_supplier", "delete_supplier",
      "get_stock_movements", "get_periodic_reports",
      "create_category", "update_category", "delete_category"
    ]);

    // New actions default to owner only until explicitly delegated.
    const managerActions = new Set([
      ...cashierActions, ...ownerManagerOnlyActions,
      "pay_supplier", "get_supplier_debts", "submit_purchase", "get_purchases",
      "get_inventory_reports", "get_inventory_overview", "submit_inventory_count",
      "get_business_dashboard", "create_expense", "create_expense_idempotent", "cash_move", "create_product", "update_product",
      "deactivate_product", "adjust_stock", "get_weekly_reports"
    ]);

    if (role === "owner") {
      // Le propriétaire peut utiliser toutes les actions autorisées ci-dessus.
    } else if (role === "manager") {
      if (!managerActions.has(action)) {
        return json({ error: "Seul le propriétaire peut accéder à ces paramètres." }, 403);
      }
    } else if (role === "cashier") {
      if (!cashierActions.has(action)) {
        return json({ error: "Droits insuffisants pour ce profil caissier." }, 403);
      }
    } else if (role === "viewer") {
      if (!viewerReadActions.has(action)) {
        return json({ error: "Le profil consultation dispose uniquement d'un accès en lecture." }, 403);
      }
    } else {
      return json({ error: "Rôle inconnu ou non autorisé." }, 403);
    }

    if (ownerManagerOnlyActions.has(action) && role !== "owner" && role !== "manager") {
      return json({ error: "Droits insuffisants pour cette opération." }, 403);
    }

    await admin.from("business_staff_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", session.id);

    // Contrôle serveur de l'abonnement : les consultations restent accessibles
    // après échéance afin que le commerçant conserve l'accès à son historique.
    // Toute nouvelle écriture métier est refusée tant que l'abonnement est expiré.
    const writeActions = new Set([
      "backup_restore",
      "create_sale", "create_cart_sale", "create_sale_idempotent", "process_sale_return", "adjust_stock",
      "create_expense", "create_expense_idempotent",
      "cash_move", "open_register", "close_register", "open_register_offline", "close_register_offline",
      "create_product", "update_product", "deactivate_product",
      "save_report_settings",
      "add_weekly_recipient", "remove_weekly_recipient",
      "create_customer", "update_customer", "delete_customer",
      "create_supplier", "update_supplier", "delete_supplier",
      "create_category", "update_category", "delete_category"
    ]);
    if (writeActions.has(action) && !planEntitlement.allowed) {
      // Autoriser la clôture d'une caisse déjà ouverte : elle archive le rapport
      // journalier et ne permet ni vente, ni dépense, ni nouvelle ouverture.
      const isClosingExistingRegister = action === "close_register" || action === "close_register_offline";

      // Une opération hors connexion réellement effectuée pendant la période
      // payée peut être synchronisée après échéance. Toute opération postérieure
      // à l'échéance reste refusée. Les écritures directes restent bloquées.
      const occurredAt = typeof body.occurred_at === "string" ? Date.parse(body.occurred_at) : NaN;
      const entitlementEnd = planEntitlement.promo_ends_at ||
        planEntitlement.current_period_end ||
        planEntitlement.trial_ends_at;
      const periodEnd = typeof entitlementEnd === "string"
        ? Date.parse(entitlementEnd)
        : NaN;
      const isPreExpiryOfflineSync =
        (action === "create_sale_idempotent" || action === "create_expense_idempotent" || action === "open_register_offline" || action === "cash_move") &&
        Number.isFinite(occurredAt) &&
        Number.isFinite(periodEnd) &&
        occurredAt <= periodEnd;

      if (!isClosingExistingRegister && !isPreExpiryOfflineSync) {
        return json({
          error: "L'abonnement de ce commerce est arrivé à échéance. Les nouvelles opérations sont bloquées. Renouvelle ton forfait pour reprendre l'activité.",
          code: "SUBSCRIPTION_EXPIRED",
          subscription: planEntitlement
        }, 402);
      }
    }

    let result: any;
    const dated = (action==="process_sale_return" || action==="submit_purchase") && body.occurred_at !== undefined;
    const stamp = dated ? {p_occurred_at:body.occurred_at,p_register_id:body.register_id||null} : {};
    if(dated && (typeof body.occurred_at!=="string" || !Number.isFinite(Date.parse(body.occurred_at))))
      return json({error:"Date invalide."},400);

    if(action==="claim_reports"){
      if(role!=="owner")return json({error:"Accès propriétaire requis."},403);
      const {data,error}=await admin.rpc("claim_reports_1173",{p_token:tokenHash});
      if(error||data?.business_id!==businessId)throw Error("Vérification des envois indisponible.");
      result=data;
    }else if(action.startsWith("backup_")){
      if(role!=="owner")return json({error:"Profil propriétaire requis."},403);
      const {data,error}=await admin.rpc("owner_backups_1171",{
        p_token:tokenHash,p_action:action,p_ref:body.ref||null,p_item:body.product_id||null,p_version:body.version||null
      });
      if(error)return json({error:error.code==="P0001"?error.message:"Copie indisponible. Actualisez la liste."},error.code==="P0001"?409:503);
      if(!data||data.business_id!==businessId)return json({error:"Commerce incorrect."},403);
      return new Response(JSON.stringify({success:true,data,profile:{id:session.owner_user_id,role}}),
        {headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
    }else if(action==="cash_move"){
      if(!["owner","manager"].includes(role))return json({error:"Accès refusé."},403);
      if(!Number.isSafeInteger(body.amount)||body.amount<1||!["in","out"].includes(body.direction)||
        typeof body.reason!=="string"||!body.reason.trim()||body.reason.length>200||
        !Number.isFinite(Date.parse(body.occurred_at)))return json({error:"Mouvement invalide."},400);
      const {data,error}=await admin.rpc("gateway_cash_move_v1169",{p_token:tokenHash,p_id:body.id,p_register:body.register_id,
        p_at:body.occurred_at,p_direction:body.direction,p_amount:body.amount,p_reason:body.reason.trim()});
      if(error)return json({error:error.code==="P0001"?error.message:"Enregistrement indisponible."},error.code==="P0001"?409:503);
      result=data;
    }else if(action==="create_cart_sale"){
      if(!Array.isArray(body.lines)||body.lines.length<1||body.lines.length>100)return json({error:"Panier invalide."},400);
      const {data,error}=await admin.rpc("gateway_cart_sale",{p_token_hash:tokenHash,p_sale_id:body.sale_id,p_lines:body.lines,p_payment:body.payment_method,p_occurred_at:body.occurred_at});
      if(error)return json({error:error.message},error.code==="P0001"?409:500);result=data;
    }else if(action==="pay_supplier"){
      if(!Number.isSafeInteger(body.amount)||body.amount<=0)return json({error:"Montant invalide."},400);
      const {data,error}=await admin.rpc("gateway_pay_supplier",{p_token_hash:tokenHash,p_id:body.id,p_purchase_id:body.purchase_id,p_amount:body.amount,p_method:body.method});
      if(error)return json({error:error.message},400);result=data;
    }else if(action==="get_supplier_debts"){
      const {data,error}=await admin.rpc("gateway_supplier_debts",{p_business:businessId});if(error)throw error;result=data||[];
    }else if(action==="submit_purchase"){
      if(!Array.isArray(body.lines)||body.lines.length<1||body.lines.length>100)return json({error:"Approvisionnement invalide."},400);
      const {data,error}=await admin.rpc(dated?"gateway_submit_purchase_v1022":"gateway_submit_purchase",{...stamp,p_token_hash:tokenHash,p_id:body.id,p_supplier:body.supplier,p_invoice:body.invoice||"",p_payment:body.payment,p_lines:body.lines});
      if(error)return json({error:error.message},error.code==="P0001"?409:500);result=data;
    }else if(action==="get_purchases"){
      const {data,error}=await admin.from("stock_purchases").select("id,supplier_name,invoice_reference,payment_method,total,created_at,lines").eq("business_id",businessId).order("created_at",{ascending:false}).limit(100);
      if(error)throw error;result=data||[];
    }else if(action==="get_cash_purchase_total"){
      if(!["owner","manager","cashier"].includes(role))return json({error:"Droits insuffisants."},403);
      const from=Date.parse(body.from),to=Date.parse(body.to);
      if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>172800000)return json({error:"Période invalide."},400);
      const {data,error}=await admin.rpc("gateway_cash_purchase_total",{p_business:businessId,p_from:new Date(from).toISOString(),p_to:new Date(to).toISOString()});if(error)throw error;result={total:data};
      if(body.register_id){
        result.movements=[];
        let size=null;
        for(;;){
        const moves=await admin.from("cash_movements").select("id,direction,amount,reason,occurred_at",{count:"exact"})
          .eq("business_id",businessId).eq("cash_register_id",body.register_id)
          .gte("occurred_at",new Date(from).toISOString()).lt("occurred_at",new Date(to).toISOString()).order("occurred_at",{ascending:true}).order("id",{ascending:true})
          .range(result.movements.length,result.movements.length+199);
        if(moves.error||!moves.data||moves.count==null||(size!==null&&size!==moves.count))throw Error("Mouvements incomplets");
        size=moves.count;
        result.movements.push(...moves.data);
        if(result.movements.length===size)break;
        if(!moves.data.length||result.movements.length>size)throw Error("Mouvements incomplets");
        }
      }
    }else if(action==="get_inventory_reports") {
      const before=typeof body.before==="string"?body.before:null;
      let q=admin.from("inventory_reports").select("id,actor_name,actor_role,reason,snapshot,created_at").eq("business_id",businessId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(50);
      if(before){if(!Number.isFinite(Date.parse(before)))return json({error:"Date invalide."},400);q=q.lt("created_at",before);}
      const {data,error}=await q;if(error)throw error;result=data||[];
    } else if(action==="get_inventory_overview") {
      const [products,movements,staff]=await Promise.all([
        admin.from("products").select("id,name,stock_quantity,sale_price,purchase_cost,low_stock_threshold,updated_at,is_active").eq("business_id",businessId).order("name").limit(501),
        admin.from("stock_movements").select("id,product_id,movement_type,quantity_delta,reason,occurred_at,performed_by_staff_id").eq("business_id",businessId).order("occurred_at",{ascending:false}).limit(100),
        admin.from("business_staff").select("id,full_name").eq("business_id",businessId)
      ]);
      if(products.error||movements.error||staff.error)throw products.error||movements.error||staff.error;
      result={products:(products.data||[]).slice(0,500),truncated:(products.data||[]).length>500,movements:movements.data||[],staff:staff.data||[]};
    } else if(action==="submit_inventory_count") {
      if(!Array.isArray(body.lines)||body.lines.length<1||body.lines.length>100||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>200) return json({error:"Inventaire invalide."},400);
      const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if(body.lines.some((r:any)=>!r||!uuidPattern.test(r.product_id)||!Number.isSafeInteger(r.counted)||r.counted<0||r.counted>1000000000||typeof r.expected_updated_at!=="string"||!Number.isFinite(Date.parse(r.expected_updated_at))))return json({error:"Quantité ou version invalide."},400);
      const {data,error}=await admin.rpc("gateway_inventory_count",{p_token_hash:tokenHash,p_lines:body.lines,p_reason:body.reason.trim()});
      if(error){if(/Conflit de stock/.test(error.message))return json({error:error.message},409);throw error;}result=data;
    } else if(action==="get_business_dashboard") {
      const from=typeof body.from==="string"?Date.parse(body.from):NaN;
      const to=typeof body.to==="string"?Date.parse(body.to):NaN;
      if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>31*86400000||to>Date.now()+86400000||from%86400000!==0||to%86400000!==0) return json({error:"Période invalide."},400);
      const {data,error}=await admin.rpc("gateway_business_dashboard",{p_business_id:businessId,p_from:new Date(from).toISOString(),p_to:new Date(to).toISOString()});
      if(error)throw error;result=data;
    } else if(action==="get_team_activity") {
      const from=typeof body.from==="string"?Date.parse(body.from):NaN;
      const to=typeof body.to==="string"?Date.parse(body.to):NaN;
      if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>32*86400000||to>Date.now()+86400000) return json({error:"Période invalide."},400);
      if(body.journal===true){
        const kind=body.kind??"all",actor=body.actor??"all",cursor=body.cursor??null;
        const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
        if(!["all","sale","expense","return","open","close","product"].includes(kind)||
           (!["all","none"].includes(actor)&&!uuid(actor))||
           (cursor!==null&&(!uuid(cursor.id)||!["sale","expense","return","open","close","create","edit","archive"].includes(cursor.kind)||
             typeof cursor.event_at!=="string"||!Number.isFinite(Date.parse(cursor.event_at)))))
          return json({error:"Filtre invalide."},400);
        const {data,error}=await admin.rpc("gateway_team_journal_1129",{
          p_business_id:businessId,p_from:new Date(from).toISOString(),p_to:new Date(to).toISOString(),
          p_kind:kind,p_actor:actor,p_cursor:cursor?{id:cursor.id,kind:cursor.kind,event_at:cursor.event_at}:null
        });
        if(error)throw error;
        result={events:(data||[]).slice(0,20),more:(data||[]).length>20};
      }else{
      const {data,error}=await admin.rpc("gateway_team_activity",{p_business_id:businessId,p_from:new Date(from).toISOString(),p_to:new Date(to).toISOString()});
      if(error)throw error;result=data||[];
      }
    } else if (action === "process_sale_return") {
      const returnId = typeof body.return_id === "string" ? body.return_id : "";
      const saleId = typeof body.sale_id === "string" ? body.sale_id : "";
      const saleItemId = typeof body.sale_item_id === "string" ? body.sale_item_id : "";
      const quantity = Number(body.quantity);
      const refundMethod = body.refund_method;
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(returnId) || !uuidPattern.test(saleId) || !uuidPattern.test(saleItemId) ||
          !Number.isSafeInteger(quantity) || quantity <= 0 ||
          !["cash", "wave", "orange_money", "other"].includes(refundMethod) ||
          typeof body.restock !== "boolean" || reason.length < 5 || reason.length > 240) {
        return json({ error: "Informations du retour invalides." }, 400);
      }
      const { data, error } = await admin.rpc(dated?"gateway_process_sale_return_v1022":"gateway_process_sale_return", {...stamp,
        p_token_hash: tokenHash, p_return_id: returnId, p_sale_id: saleId,
        p_sale_item_id: saleItemId, p_quantity: quantity, p_refund_method: refundMethod,
        p_restock: body.restock, p_reason: reason
      });
      if (error && dated && error.code==="P0001")return json({error:error.message},409);
      if (error) throw error;
      result = data;
    } else if (action === "open_register_offline" || action === "close_register_offline") {
      if (!["owner","manager","cashier"].includes(role)) return json({error:"Profil non autorisé."},403);
      const opening = action === "open_register_offline";
      const amount = Number(opening ? body.opening_amount : body.counted_amount);
      const registerId = body.register_id;
      const occurredAt = body.occurred_at;
      if (typeof registerId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(registerId) ||
          !Number.isSafeInteger(amount) || amount < 0 || typeof occurredAt !== "string" || !Number.isFinite(Date.parse(occurredAt)))
        return json({error:"Données de caisse invalides."},400);
      const {data,error}=await admin.rpc(opening?"gateway_open_cash_register_offline":"gateway_close_cash_register_offline",{
        p_token_hash:tokenHash,p_register_id:registerId,p_occurred_at:occurredAt,
        ...(opening?{p_opening_amount:amount}:{p_counted_amount:amount})
      });
      if(error) return json({error:error.message},error.code==="P0001"?409:500);
      result=data;
    } else if (action === "open_register") {
      const openingAmount = Number(body.opening_amount);
      if (!Number.isSafeInteger(openingAmount) || openingAmount < 0) {
        return json({ error: "Montant initial invalide." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_open_cash_register", {
        p_token_hash: tokenHash,
        p_opening_amount: openingAmount
      });
      if (error) throw error;
      result = data;
    } else if (action === "close_register") {
      const registerId = typeof body.register_id === "string" ? body.register_id : "";
      const countedAmount = Number(body.counted_amount);
      if (!registerId || !Number.isSafeInteger(countedAmount) || countedAmount < 0) {
        return json({ error: "Données de clôture invalides." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_close_cash_register", {
        p_token_hash: tokenHash,
        p_register_id: registerId,
        p_counted_amount: countedAmount
      });
      if (error) throw error;
      result = data;
    } else if (action === "create_sale_idempotent") {
      const saleId = typeof body.sale_id === "string" ? body.sale_id : "";
      const productId = typeof body.product_id === "string" ? body.product_id : "";
      const quantity = Number(body.quantity);
      const payment = body.payment_method;
      const occurredAt = typeof body.occurred_at === "string" ? body.occurred_at : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(saleId) || !uuidPattern.test(productId) ||
          !Number.isSafeInteger(quantity) || quantity <= 0 ||
          !["cash", "wave", "orange_money", "other"].includes(payment) ||
          !occurredAt || Number.isNaN(Date.parse(occurredAt))) {
        return json({ error: "Données de vente hors connexion invalides." }, 400);
      }
      const expectedPrice = body.expected_unit_price == null ? null : Number(body.expected_unit_price);
      if(expectedPrice !== null && (!Number.isSafeInteger(expectedPrice) || expectedPrice <= 0)) return json({error:"Prix de vente invalide."},400);
      const { data, error } = await admin.rpc("gateway_create_sale_checked", {
        p_token_hash: tokenHash,
        p_sale_id: saleId,
        p_product_id: productId,
        p_quantity: quantity,
        p_payment_method: payment,
        p_occurred_at: occurredAt,
        p_expected_price: expectedPrice
      });
      if (error) { if (/Conflit de prix|Stock insuffisant|contenu différent|Produit introuvable/.test(error.message)) return json({error:error.message},409); throw error; }
      result = { sale_id: data };
    } else if (action === "create_expense_idempotent") {
      const expenseId = typeof body.expense_id === "string" ? body.expense_id : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const amount = Number(body.amount);
      const category = typeof body.category === "string" ? body.category : "";
      const payment = body.payment_method || "cash";
      const occurredAt = typeof body.occurred_at === "string" ? body.occurred_at : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(expenseId) || !name || name.length > 120 ||
          !Number.isSafeInteger(amount) || amount <= 0 ||
          !["cash", "wave", "orange_money", "other"].includes(payment) ||
          !occurredAt || Number.isNaN(Date.parse(occurredAt))) {
        return json({ error: "Données de dépense hors connexion invalides." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_create_expense_idempotent", {
        p_token_hash: tokenHash,
        p_expense_id: expenseId,
        p_name: name,
        p_amount: amount,
        p_category: category,
        p_payment_method: payment,
        p_occurred_at: occurredAt
      });
      if (error) throw error;
      result = { expense_id: data };
    } else if (action === "create_sale") {
      const productId = typeof body.product_id === "string" ? body.product_id : "";
      const quantity = Number(body.quantity);
      const payment = body.payment_method;
      if (!productId || !Number.isFinite(quantity) || quantity <= 0 ||
          !["cash", "wave", "orange_money", "other"].includes(payment)) {
        return json({ error: "Données de vente invalides." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_create_sale", {
        p_token_hash: tokenHash,
        p_product_id: productId,
        p_quantity: quantity,
        p_payment_method: payment
      });
      if (error) throw error;
      result = { sale_id: data };
    } else if (action === "create_expense") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const amount = Number(body.amount);
      const category = typeof body.category === "string" ? body.category : "";
      const payment = body.payment_method || "cash";
      if (!name || name.length > 120 || !Number.isSafeInteger(amount) || amount <= 0 ||
          !["cash", "wave", "orange_money", "other"].includes(payment)) {
        return json({ error: "Données de dépense invalides." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_create_expense", {
        p_token_hash: tokenHash,
        p_name: name,
        p_amount: amount,
        p_category: category,
        p_payment_method: payment
      });
      if (error) throw error;
      result = { expense_id: data };
    } else if (action === "get_report_settings" || action === "save_report_settings") {
      if(role!=="owner")return json({error:"Accès réservé au propriétaire."},403);
      const clean=(v:unknown)=>{
        let n=String(v??"").trim().replace(/[\s().-]/g,"").replace(/^00/,"+");
        if(/^7\d{8}$/.test(n))n="221"+n;
        return /^\+?[1-9]\d{9,14}$/.test(n)?"+"+n.replace(/^\+/,""):"";
      };
      const phone=clean(body.recipient_phone);
      const otpReady=Deno.env.get("SAMA_WA_OTP_APPROVED")==="true";
      const reportsReady=Deno.env.get("SAMA_WA_REPORT_APPROVED")==="true";
      const settings=admin.from("report_delivery_settings");
      const checks=admin.from("sama_report_checks");
      const {data:proof,error:pe}=await checks.select("verified_phone,verified_at").eq("business_id",businessId).maybeSingle();
      if(pe)throw pe;
      if(action==="get_report_settings"){
        const [prefs,mail,weekly,wa]=await Promise.all([
          settings.select("channel,recipient_phone,recipient_email,enabled").eq("business_id",businessId).maybeSingle(),
          admin.from("daily_reports").select("id,business_date,created_at,email_status,email_sent_at").eq("business_id",businessId).order("created_at",{ascending:false}).limit(45),
          admin.from("weekly_reports").select("id,week_end,created_at,email_status,email_sent_at").eq("business_id",businessId).order("week_end",{ascending:false}).limit(12),
          admin.from("sama_wa_reports").select("source,report_id,created_at,state,meta_code,retry_at").eq("business_id",businessId).order("created_at",{ascending:false}).limit(20)
        ]);
        if(prefs.error||mail.error||weekly.error||wa.error)throw new Error("settings");
        const history=[...(mail.data||[]).map(m=>({channel:"email",state:m.email_sent_at?"sent":m.email_status||"unconfirmed",id:m.id,at:m.email_sent_at||m.created_at,date:m.business_date,source:"daily_reports"})),
          ...(weekly.data||[]).map(w=>({channel:"email",state:w.email_sent_at?"sent":w.email_status||"archived",id:w.id,at:w.email_sent_at||w.created_at,date:w.week_end,source:"weekly_reports"})),
          ...(mail.data||[]).filter(m=>new Date(m.business_date+"T12:00:00Z").getUTCDay()===0&&
            ((weekly.data||[]).length<12||m.business_date>=weekly.data![11].week_end)&&
            !(weekly.data||[]).some(w=>w.week_end===m.business_date)).map(m=>({channel:"email",state:"missing",id:m.id,at:m.created_at,date:m.business_date,source:"weekly_reports"})),
          ...(wa.data||[]).map(w=>({channel:"whatsapp",state:w.state,id:w.report_id,at:w.created_at,code:w.meta_code,source:w.source}))]
          .sort((x,y)=>Date.parse(y.at)-Date.parse(x.at));
        result={...prefs.data,verified_phone:proof?.verified_phone??null,otpReady,reportsReady,history};
      }else if(body.operation==="retry_wa"){
        if(!reportsReady)return json({error:"Envoi WhatsApp en attente d’activation."},409);
        const {data:p}=await settings.select("*").eq("business_id",businessId).eq("enabled",true).in("channel",["whatsapp","both"]).maybeSingle();
        if(!p||p.recipient_phone!==proof?.verified_phone)return json({error:"Vérifiez le destinataire."},409);
        const now=new Date().toISOString();
        const {data:retry,error}=await admin.from("sama_wa_reports").update({state:"pending",meta_code:null,retry_at:now,created_at:now})
          .eq("business_id",businessId).eq("settings_id",p.id).eq("settings_updated",p.updated_at)
          .eq("report_id",String(body.report_id)).eq("source",String(body.source)).eq("state","rejected")
          .select("report_id").maybeSingle();
        if(error||!retry)return json({error:"Relance impossible. Vérifiez les réglages et le statut."},409);
        result={queued:true};
      }else if(["request_code","confirm_code"].includes(body.operation)){
        if(!phone)return json({error:"Numéro international invalide."},400);
        const start=body.operation==="request_code";
        if(start){
          const {data:u,error}=await admin.auth.admin.getUserById(session.owner_user_id);
          if(error)throw error;
          if(u.user.phone_confirmed_at&&clean(u.user.phone)===phone){
            const {error}=await checks.upsert({business_id:businessId,verified_phone:phone,verified_at:new Date().toISOString(),digest:null,pending_phone:null});
            if(error)throw error;
            return json({success:true,data:{verified:true}});
          }
          if(!otpReady)return json({error:"Codes WhatsApp indisponibles chez Meta. Utilisez un numéro déjà confirmé sur votre compte ou conservez l’e-mail."},409);
        }
        const code=start?String(crypto.getRandomValues(new Uint32Array(1))[0]%900000+100000):String(body.code||"");
        if(!/^\d{6}$/.test(code))return json({error:"Saisissez les six chiffres."},400);
        const key=await crypto.subtle.importKey("raw",enc.encode(service),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
        const digest=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(["report",businessId,session.id,phone,code].join("|")))));
        const {data:status,error}=await admin.rpc("sama_report_check",{p_business:businessId,p_phone:phone,p_digest:digest,p_start:start});
        if(error)throw error;
        if(status==="limit")return json({error:"Patientez une minute entre les demandes. Quatre codes maximum par heure."},429);
        if(start&&status==="ready"){
          const bearer=Deno.env.get("SAMA_WA_TOKEN"),sender=Deno.env.get("SAMA_WA_REPORT_PHONE_ID");
          if(!bearer||!sender)return json({error:"Service WhatsApp indisponible."},503);
          const parameters=[{type:"text",text:code}];
          const res=await fetch("https://graph.facebook.com/v25.0/"+sender+"/messages",{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
            headers:{Authorization:"Bearer "+bearer,"Content-Type":"application/json"},
            body:JSON.stringify({messaging_product:"whatsapp",to:phone.slice(1),type:"template",template:{name:"sama_verification_rapports_v1",language:{code:"fr"},components:[
              {type:"body",parameters},{type:"button",sub_type:"url",index:"0",parameters}]}})});
          if(!res.ok||!(await res.json()).messages?.[0]?.id)return json({error:"Meta n’a pas accepté le code."},502);
          result={requested:true};
        }else if(status==="verified")result={verified:true};
        else return json({error:"Code incorrect ou expiré."},400);
      }else{
        if(body.operation)return json({error:"Action inconnue."},400);
        const channel=body.channel,enabled=body.enabled===true,email=String(body.recipient_email||"").trim();
        if(!["whatsapp","email","both"].includes(channel))return json({error:"Canal invalide."},400);
        if(channel!=="whatsapp"&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))return json({error:"Adresse e-mail invalide."},400);
        if(channel!=="email"&&(!phone||(enabled&&phone!==proof?.verified_phone)))return json({error:"Vérifiez le numéro WhatsApp avant activation."},409);
        if(enabled&&channel==="whatsapp"&&!reportsReady)return json({error:"WhatsApp en attente d’activation. Conservez l’e-mail."},409);
        const {data,error}=await settings.upsert({business_id:businessId,channel,recipient_phone:channel==="email"?null:phone,recipient_email:channel==="whatsapp"?null:email,enabled,updated_by:session.owner_user_id},{onConflict:"business_id"}).select("channel,recipient_phone,recipient_email,enabled").single();
        if(error)throw error;
        result=data;
      }
    } else if (action === "create_product" || action === "update_product") {
      const productId = typeof body.product_id === "string" ? body.product_id : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const price = Number(body.sale_price);
      const cost = Number(body.purchase_cost ?? 0);
      const stock = Number(body.stock_quantity);
      const threshold = Number(body.low_stock_threshold ?? 5);
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const categoryId = typeof body.category_id === "string" && uuidPattern.test(body.category_id)
        ? body.category_id : null;
      if (!uuidPattern.test(productId) || !name || name.length > 120 ||
          !Number.isSafeInteger(price) || price <= 0 ||
          !Number.isSafeInteger(cost) || cost < 0 ||
          !Number.isFinite(stock) || stock < 0 ||
          !Number.isFinite(threshold) || threshold < 0 ||
          (body.category_id && !categoryId)) {
        return json({ error: "Informations produit invalides." }, 400);
      }
      const checked = action === "update_product" && typeof body.expected_updated_at === "string";
      if(checked && Number.isNaN(Date.parse(body.expected_updated_at))) return json({error:"Version produit invalide."},400);
      const { data, error } = await admin.rpc("gateway_product_event_1129", {
        p_product_id: productId,
        p_business_id: businessId,
        p_name: name,
        p_sale_price: price,
        p_purchase_cost: cost,
        p_stock_quantity: stock,
        p_low_stock_threshold: threshold,
        p_category_id: categoryId,
        p_staff_id: session.staff_id || null,
        p_action:action==="create_product"?"create":"edit",p_expected_updated_at:checked?body.expected_updated_at:null
      });
      if (error) { if (/Conflit de stock|Produit introuvable/.test(error.message)) return json({error:error.message},409); throw error; }
      if (!data?.id) return json({ error: "Le produit n'a pas été confirmé." }, 500);
      result = { product: data };
    } else if (action === "deactivate_product") {
      const productId = typeof body.product_id === "string" ? body.product_id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId)) {
        return json({ error: "Identifiant produit invalide." }, 400);
      }
      const {data,error}=await admin.rpc("gateway_product_event_1129",{
        p_business_id:businessId,p_product_id:productId,p_staff_id:session.staff_id||null,p_action:"archive"
      });
      if(error)throw error;
      if(!data?.id)return json({error:"Produit introuvable dans ce commerce."},404);
      result={id:data.id,is_active:data.is_active};
    } else if (action === "get_weekly_reports") {
      const { data, error } = await admin.from("weekly_reports")
        .select("id,business_id,week_start,week_end,status,snapshot,generated_at,generated_by,email_status,email_error,email_sent_at,created_at,updated_at")
        .eq("business_id", businessId)
        .order("week_start", { ascending: false })
        .limit(52);
      if (error) throw error;
      result = data || [];
    } else if (action === "get_weekly_recipients") {
      const { data, error } = await admin.from("weekly_report_recipients")
        .select("id,recipient_email,label,is_active,created_at")
        .eq("business_id", businessId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      result = data || [];
    } else if (action === "add_weekly_recipient") {
      const email = typeof body.recipient_email === "string"
        ? body.recipient_email.trim().toLowerCase() : "";
      const label = typeof body.label === "string" ? body.label.trim() : "";
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || label.length > 80) {
        return json({ error: "Adresse email ou nom du destinataire invalide." }, 400);
      }
      const { data, error } = await admin.from("weekly_report_recipients").upsert({
        business_id: businessId,
        recipient_email: email,
        label: label || null,
        is_active: true,
        created_by: session.owner_user_id
      }, { onConflict: "business_id,recipient_email" })
        .select("id,recipient_email,label,is_active,created_at").single();
      if (error) throw error;
      result = data;
    } else if (action === "remove_weekly_recipient") {
      const recipientId = typeof body.recipient_id === "string" ? body.recipient_id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recipientId)) {
        return json({ error: "Identifiant du destinataire invalide." }, 400);
      }
      const { data, error } = await admin.from("weekly_report_recipients")
        .delete().eq("id", recipientId).eq("business_id", businessId)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Destinataire introuvable." }, 404);
      result = data;

    } else if (action === "get_customers" || action === "get_suppliers") {
      const table = action === "get_customers" ? "customers" : "suppliers";
      const { data, error } = await admin.from(table)
        .select("id,business_id,name,phone,created_at")
        .eq("business_id", businessId).order("name").limit(500);
      if (error) throw error;
      result = data || [];
    } else if (action === "create_customer" || action === "create_supplier") {
      const table = action === "create_customer" ? "customers" : "suppliers";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      if (!name || name.length > 120 || phone.length > 40) {
        return json({ error: "Nom ou téléphone invalide." }, 400);
      }
      const { data, error } = await admin.from(table).insert({
        id: crypto.randomUUID(), business_id: businessId,
        name, phone: phone || null
      }).select("id,business_id,name,phone,created_at").single();
      if (error) throw error;
      result = data;
    } else if (action === "update_customer" || action === "update_supplier") {
      const table = action === "update_customer" ? "customers" : "suppliers";
      const id = typeof body.id === "string" ? body.id : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
          !name || name.length > 120 || phone.length > 40) {
        return json({ error: "Identifiant, nom ou téléphone invalide." }, 400);
      }
      const { data, error } = await admin.from(table).update({
        name, phone: phone || null
      }).eq("id", id).eq("business_id", businessId)
        .select("id,business_id,name,phone,created_at").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Enregistrement introuvable dans ce commerce." }, 404);
      result = data;
    } else if (action === "delete_customer" || action === "delete_supplier") {
      const table = action === "delete_customer" ? "customers" : "suppliers";
      const id = typeof body.id === "string" ? body.id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        return json({ error: "Identifiant invalide." }, 400);
      }
      const { data, error } = await admin.from(table).delete()
        .eq("id", id).eq("business_id", businessId)
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Enregistrement introuvable dans ce commerce." }, 404);
      result = data;
    } else if (action === "adjust_stock") {
      if (role !== "owner" && role !== "manager") {
        return json({ error: "Seul le propriétaire ou le gestionnaire peut corriger le stock." }, 403);
      }
      const productId = typeof body.product_id === "string" ? body.product_id : "";
      const quantity = Number(body.new_quantity);
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(productId) || !Number.isSafeInteger(quantity) || quantity < 0 ||
          reason.length < 5 || reason.length > 240) {
        return json({ error: "Produit, quantité ou motif invalide." }, 400);
      }
      const { data, error } = await admin.rpc("gateway_adjust_stock", {
        p_token_hash: tokenHash,
        p_product_id: productId,
        p_new_quantity: quantity,
        p_reason: reason
      });
      if (error) throw error;
      result = data;
    } else if (action === "get_stock_movements") {
      const { data, error } = await admin.from("stock_movements")
        .select("id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,created_at,performed_by_staff_id")
        .eq("business_id", businessId).order("occurred_at", { ascending: false }).limit(500);
      if (error) throw error;
      result = data || [];
    } else if (action === "create_category" || action === "update_category" || action === "delete_category") {
      const id = typeof body.id === "string" ? body.id : "";
      if (action === "create_category") {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name || name.length > 80) return json({ error: "Nom de catégorie invalide." }, 400);
        const { data, error } = await admin.from("categories").insert({
          id: crypto.randomUUID(), business_id: businessId, name
        }).select("id,business_id,name,created_at").single();
        if (error) throw error;
        result = data;
      } else {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          return json({ error: "Identifiant de catégorie invalide." }, 400);
        }
        if (action === "update_category") {
          const name = typeof body.name === "string" ? body.name.trim() : "";
          if (!name || name.length > 80) return json({ error: "Nom de catégorie invalide." }, 400);
          const { data, error } = await admin.from("categories").update({ name })
            .eq("id", id).eq("business_id", businessId)
            .select("id,business_id,name,created_at").maybeSingle();
          if (error) throw error;
          if (!data) return json({ error: "Catégorie introuvable." }, 404);
          result = data;
        } else {
          const { data, error } = await admin.from("categories").delete()
            .eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
          if (error) throw error;
          if (!data) return json({ error: "Catégorie introuvable." }, 404);
          result = data;
        }
      }
    } else if (action === "get_products") {
      const paged = body.page_offset !== undefined;
      const offset = paged ? body.page_offset : 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483000)
        return json({error:"Position de lecture invalide."},400);
      const {data,error,count} = await admin.from("products")
        .select("id,business_id,category_id,name,sku,sale_price,purchase_cost,stock_quantity,low_stock_threshold,is_active,created_at,updated_at",paged ? {count:"exact"} : {})
        .eq("business_id",businessId).eq("is_active",true)
        .order("name").order("id").range(offset,offset+(paged?249:499));
      if(error)throw error;
      result=data||[];
      if(paged){
        if(count===null||!Number.isSafeInteger(count)||offset+result.length>count)
          return json({error:"Catalogue modifié. Actualisez les données."},503);
        return json({success:true,data:result,page:{offset,total:count},
          profile:{id:role==="owner"?session.owner_user_id:session.staff_id,role}});
      }
    } else if (action === "get_categories") {
      const { data, error } = await admin.from("categories")
        .select("id,business_id,name,created_at").eq("business_id", businessId).order("name").limit(300);
      if (error) throw error; result = data || [];
    } else if (["get_sales","get_sale_returns","get_expenses"].includes(action)) {
      const cashierRead = action === "get_expenses" && role === "cashier";
      if (cashierRead && (typeof body.from !== "string" || typeof body.to !== "string")) {
        return json({ error: "Période requise pour consulter les totaux de caisse." }, 400);
      }
      const sales = action === "get_sales", returns = action === "get_sale_returns";
      const table = sales ? "sales" : returns ? "sale_returns" : "expenses";
      const stamp = returns ? "created_at" : "occurred_at";
      const compact = body.projection === "cash_totals" && typeof body.from === "string" && typeof body.to === "string";
      const columns = compact && sales ? "id,business_id,payment_method,total_amount,status,occurred_at"
        : compact && returns ? "id,business_id,refund_amount,refund_method,created_at"
        : compact && !cashierRead ? "id,business_id,amount,occurred_at,payment_method"
        : sales
        ? "id,business_id,sale_number,payment_method,total_amount,status,device_id,occurred_at,created_at,performed_by_staff_id,sale_items(id,product_id,product_name_snapshot,quantity,unit_price,unit_cost,line_total),sale_returns(id,sale_item_id,quantity,refund_amount,refund_method,restock,reason,created_at)"
        : returns
          ? "id,business_id,sale_id,sale_item_id,product_id,quantity,refund_amount,refund_method,original_payment_method,restock,reason,processed_by_staff_id,created_at"
          : cashierRead ? "business_id,amount,occurred_at,payment_method"
          : "id,business_id,name,amount,category,occurred_at,created_at,payment_method,performed_by_staff_id";
      const paged = body.page_offset !== undefined;
      const offset = paged ? body.page_offset : 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483000) {
        return json({error:"Position de lecture invalide."},400);
      }
      // Contrat historique conservé pour les versions précédentes.
      const size = paged ? 250 : returns ? 500 : 300;
      let q = admin.from(table).select(columns, paged ? {count:"exact"} : {})
        .eq("business_id",businessId).order(stamp,{ascending:false}).order("id",{ascending:false});
      if (typeof body.from === "string") q = q.gte(stamp,body.from);
      if (typeof body.to === "string") q = q.lt(stamp,body.to);
      const {data,error,count} = await q.range(offset,offset+size-1);
      if (error) throw error;
      result = data || [];
      if (paged) {
        if (count === null || !Number.isSafeInteger(count) || offset + result.length > count) {
          return json({error:"Lecture incomplète. Actualisez les données."},503);
        }
        return json({success:true, data:result, page:{offset,total:count},
          profile:{id:role==="owner"?session.owner_user_id:session.staff_id,role}});
      }
    } else if (action === "get_cash_registers") {
      const { data, error } = await admin.from("cash_registers")
        .select("id,business_id,business_date,opening_amount,opened_at,opened_by,closing_amount,expected_amount,difference,sales_cash_total,expenses_cash_total,cash_refunds_total,status,closed_at,closed_by,opened_by_staff_id,closed_by_staff_id")
        .eq("business_id", businessId).order("business_date", { ascending: false }).limit(90);
      if (error) throw error; result = data || [];
    } else if (action === "get_daily_reports") {
      const { data, error } = await admin.from("daily_reports")
        .select("id,business_id,business_date,register_id,sales_count,sales_total,returns_count,returns_total,net_sales_total,cash_refunds_total,expenses_total,cost_of_goods,gross_profit,net_profit,payment_totals,expense_payment_totals,top_products,cash_expected,cash_counted,cash_difference,snapshot,created_at,email_status,email_error,email_sent_at,generated_by_staff_id")
        .eq("business_id", businessId).order("business_date", { ascending: false }).limit(90);
      if (error) throw error; result = data || [];
    } else if (action === "get_periodic_reports") {
      // Les rapports périodiques suivent strictement le forfait effectif.
      // Starter : aucun rapport périodique ; Business : mensuel et trimestriel ; Premium : tous.
      if (effectivePlan === "starter") {
        result = [];
      } else {
        let reportsQuery = admin.from("business_periodic_reports")
          .select("id,business_id,report_type,period_start,period_end,status,snapshot,generated_at,updated_at,email_status,email_error,email_sent_at")
          .eq("business_id", businessId);
        if (effectivePlan === "business") {
          reportsQuery = reportsQuery.in("report_type", ["monthly","quarterly"]);
        } else if (effectivePlan !== "premium") {
          result = [];
          reportsQuery = null;
        }
        if (reportsQuery) {
          const { data, error } = await reportsQuery
            .order("period_start", { ascending: false }).limit(100);
          if (error) throw error;
          result = data || [];
        }
      }
    }

    if(!["owner","manager"].includes(role)||!["business","premium"].includes(effectivePlan)){
      for(const row of Array.isArray(result)?result:[result]){
        if(row?.snapshot)delete row.snapshot.supplier_rows;
        if(row?.report?.snapshot)delete row.report.snapshot.supplier_rows;
      }
    }
    return json({
      success: true,
      profile: { id: session.role === "owner" ? session.owner_user_id : session.staff_id, role: session.role },
      data: result
    });
  } catch (err) {
    console.error("sama-data-gateway error", err);
    return json({ error: "Erreur serveur lors de la lecture des données." }, 500);
  }
});