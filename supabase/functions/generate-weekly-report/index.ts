import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sama-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const money = (v: unknown) => new Intl.NumberFormat("fr-FR").format(Number(v ?? 0)) + " FCFA";
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]!));
const sum = (rows: any[], key: string) => rows.reduce((n, r) => n + Number(r?.[key] ?? 0), 0);
const addMap = (target: Record<string, number>, source: unknown) => {
  if (!source || typeof source !== "object") return;
  for (const [k, v] of Object.entries(source as Record<string, unknown>)) target[k] = (target[k] || 0) + Number(v || 0);
};
const paymentNames: Record<string,string> = { credit:"À crédit", cash:"Espèces", wave:"Wave", orange_money:"Orange Money", other:"Autres moyens" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Méthode non autorisée." }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ error: "Connexion requise." }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resend = Deno.env.get("RESEND_API_KEY");
    if (!url || !anon || !service) return reply({ error: "Configuration Supabase incomplète." }, 500);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession:false, autoRefreshToken:false } });
    const { data: ud, error: ue } = await userClient.auth.getUser(auth.slice(7));
    if (ue || !ud.user) return reply({ error: "Session invalide ou expirée." }, 401);
    const body = await req.json().catch(() => ({}));
    const businessId = String(body?.business_id || "");
    const weekEnd = String(body?.week_end || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId) || !/^\d{4}-\d{2}-\d{2}$/.test(weekEnd))
      return reply({ error: "Commerce ou date de fin invalide." }, 400);

    const endDate = new Date(weekEnd + "T12:00:00Z");
    if (Number.isNaN(endDate.getTime()) || endDate.toISOString().slice(0,10) !== weekEnd || endDate.getUTCDay() !== 0)
      return reply({ error: "La date de fin doit être un dimanche." }, 400);
    const startDate = new Date(endDate); startDate.setUTCDate(startDate.getUTCDate() - 6);
    const weekStart = startDate.toISOString().slice(0,10);
    const nextMonday = new Date(endDate); nextMonday.setUTCDate(nextMonday.getUTCDate() + 1);
    const rangeEnd = nextMonday.toISOString().slice(0,10);

    const admin = createClient(url, service, { auth: { persistSession:false, autoRefreshToken:false } });

    // JWT Supabase + session métier PIN active. Le rôle cashier/manager est
    // accepté uniquement pour l'automatisation déclenchée par sa propre clôture.
    const sessionToken = (req.headers.get("x-sama-session") || "").trim();
    if (sessionToken.length < 32) return reply({ error: "Session métier requise." }, 401);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionToken));
    const tokenHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { data: staffSession, error: sessionError } = await admin.from("business_staff_sessions")
      .select("id,business_id,staff_id,owner_user_id,role,expires_at,revoked_at")
      .eq("token_hash", tokenHash).maybeSingle();

    if (sessionError || !staffSession || staffSession.revoked_at ||
        new Date(staffSession.expires_at).getTime() <= Date.now()) {
      return reply({ error: "Session métier invalide, expirée ou révoquée." }, 401);
    }
    if (staffSession.business_id !== businessId ||
        (staffSession.role === "owner" && staffSession.owner_user_id !== ud.user.id) ||
        (staffSession.role !== "owner" && staffSession.owner_user_id !== null)) {
      return reply({ error: "La session active ne correspond pas à ce commerce." }, 403);
    }

    const { data: activeOwner, error: activeOwnerError } = await admin.from("business_members").select("user_id")
      .eq("business_id", businessId).eq("user_id", ud.user.id).eq("role", "owner").maybeSingle();
    if (activeOwnerError || !activeOwner) return reply({ error: "Accès au commerce révoqué." }, 403);

    if (staffSession.role === "owner") {
      // Le propriétaire est confirmé comme membre actif ci-dessus.
    } else if (staffSession.role === "manager" || staffSession.role === "cashier") {
      const { data: staff, error: staffError } = await admin.from("business_staff")
        .select("id,role,is_active").eq("id", staffSession.staff_id)
        .eq("business_id", businessId).maybeSingle();
      if (staffError || !staff || !staff.is_active || staff.role !== staffSession.role) {
        return reply({ error: "Profil employé désactivé ou modifié." }, 403);
      }
    } else {
      return reply({ error: "Ce profil ne peut pas déclencher le rapport hebdomadaire." }, 403);
    }

    const { data: sundayRegister, error: re } = await admin.from("cash_registers")
      .select("id,status,closed_by,closed_by_staff_id")
      .eq("business_id", businessId).eq("business_date", weekEnd).maybeSingle();
    if (re) throw new Error("Vérification de la clôture du dimanche impossible.");
    if (!sundayRegister || sundayRegister.status !== "closed")
      return reply({ error: "La caisse du dimanche doit être clôturée avant de générer le rapport hebdomadaire.", code:"SUNDAY_NOT_CLOSED" }, 409);

    const closedByCurrentSession = staffSession.role === "owner" ||
      sundayRegister.closed_by_staff_id === staffSession.staff_id;
    if (!closedByCurrentSession) {
      return reply({ error: "Le rapport automatique doit être déclenché par le profil qui a clôturé la caisse du dimanche." }, 403);
    }
    await admin.from("business_staff_sessions")
      .update({ last_seen_at: new Date().toISOString() }).eq("id", staffSession.id);

    const { data: existing, error: ex } = await admin.from("weekly_reports").select("id,email_status,email_sent_at")
      .eq("business_id", businessId).eq("week_start", weekStart).maybeSingle();
    if (ex) throw new Error("Vérification de l'archive hebdomadaire impossible.");
    if (existing?.email_status === "sent" || existing?.email_sent_at)
      return reply({ success:true, already_exists:true, report_id:existing.id, message:"Le rapport de cette semaine est déjà archivé et envoyé." });

    const [dailyQ, movementsQ, productsQ, businessQ, recipientsQ, ownersQ] = await Promise.all([
      admin.from("daily_reports").select("business_date,sales_count,sales_total,expenses_total,cost_of_goods,gross_profit,net_profit,payment_totals,expense_payment_totals,top_products,cash_expected,cash_counted,cash_difference,returns_count,returns_total,net_sales_total,cash_refunds_total")
        .eq("business_id",businessId).gte("business_date",weekStart).lte("business_date",weekEnd).order("business_date"),
      admin.from("stock_movements").select("product_id,movement_type,quantity_delta,occurred_at")
        .eq("business_id",businessId).gte("occurred_at",weekStart+"T00:00:00Z").lt("occurred_at",rangeEnd+"T00:00:00Z"),
      admin.from("products").select("id,name,stock_quantity,low_stock_threshold,purchase_cost,sale_price,is_active")
        .eq("business_id",businessId).eq("is_active",true),
      admin.from("businesses").select("name").eq("id",businessId).maybeSingle(),
      admin.from("weekly_report_recipients").select("recipient_email,label").eq("business_id",businessId).eq("is_active",true),
      admin.from("business_members").select("user_id").eq("business_id",businessId).eq("role","owner"),
    ]);
    if (dailyQ.error || movementsQ.error || productsQ.error || businessQ.error || recipientsQ.error || ownersQ.error)
      throw new Error("Lecture des données hebdomadaires impossible.");

    const daily = dailyQ.data || [];
    const movements = movementsQ.data || [];
    const products = productsQ.data || [];
    const paymentSales: Record<string,number> = {};
    const paymentExpenses: Record<string,number> = {};
    daily.forEach((d:any) => { addMap(paymentSales,d.payment_totals); addMap(paymentExpenses,d.expense_payment_totals); });
    const productRank: Record<string,{name:string,quantity:number,revenue:number}> = {};
    daily.forEach((d:any) => {
      const list = Array.isArray(d.top_products) ? d.top_products : [];
      list.forEach((p:any) => {
        const name = String(p.name || p.product_name || "Produit");
        const key = name.toLowerCase();
        if (!productRank[key]) productRank[key] = { name, quantity:0, revenue:0 };
        productRank[key].quantity += Number(p.quantity || p.total_quantity || 0);
        productRank[key].revenue += Number(p.revenue || p.total || 0);
      });
    });
    const movementByProduct: Record<string,number> = {};
    const movementTypes: Record<string,number> = {};
    movements.forEach((m:any) => {
      movementByProduct[m.product_id] = (movementByProduct[m.product_id] || 0) + Number(m.quantity_delta || 0);
      movementTypes[m.movement_type] = (movementTypes[m.movement_type] || 0) + Number(m.quantity_delta || 0);
    });
    const stock = products.map((p:any) => ({
      product_id:p.id, name:p.name, current:Number(p.stock_quantity || 0),
      estimated_opening:Number(p.stock_quantity || 0) - (movementByProduct[p.id] || 0),
      movement:Number(movementByProduct[p.id] || 0),
      low_stock:Number(p.stock_quantity || 0) <= Number(p.low_stock_threshold || 0),
      out_of_stock:Number(p.stock_quantity || 0) <= 0,
    }));
    const cashAnomalies = daily.filter((d:any) => Number(d.cash_difference || 0) !== 0)
      .map((d:any) => ({ date:d.business_date, difference:Number(d.cash_difference || 0) }));
    const computed = {
      business_name:businessQ.data?.name || "Commerce",
      period:{ start:weekStart, end:weekEnd, timezone:"Africa/Dakar" },
      totals:{
        sales_count:sum(daily,"sales_count"), sales_total:sum(daily,"sales_total"),
        returns_count:sum(daily,"returns_count"), returns_total:sum(daily,"returns_total"),
        net_sales_total:sum(daily,"sales_total")-sum(daily,"returns_total"), cash_refunds_total:sum(daily,"cash_refunds_total"),
        expenses_total:sum(daily,"expenses_total"), cost_of_goods:sum(daily,"cost_of_goods"),
        gross_profit:sum(daily,"gross_profit"), net_profit:sum(daily,"net_profit"),
        cash_expected:sum(daily,"cash_expected"), cash_counted:sum(daily,"cash_counted"),
        cash_difference:sum(daily,"cash_difference"), closed_days:daily.length,
      },
      payments:{ sales:paymentSales, expenses:paymentExpenses },
      top_products:Object.values(productRank).sort((a,b)=>b.quantity-a.quantity).slice(0,10),
      stock:{ products:stock, low_stock:stock.filter(p=>p.low_stock), out_of_stock:stock.filter(p=>p.out_of_stock),
        movements_by_type:movementTypes, movements_count:movements.length },
      cash_closures:daily.map((d:any)=>({date:d.business_date,expected:Number(d.cash_expected||0),counted:Number(d.cash_counted||0),difference:Number(d.cash_difference||0)})),
      anomalies:{ cash_differences:cashAnomalies, days_without_daily_report:7-daily.length },
      generated_at:new Date().toISOString(),
    };
    // Preserve the first snapshot and never downgrade an accepted send to pending.
    const draft={business_id:businessId,week_start:weekStart,week_end:weekEnd,
      status:daily.length===7?"complete":"incomplete",snapshot:computed,generated_at:new Date().toISOString(),
      generated_by:ud.user.id,email_status:"pending"};
    if(!existing){
      const {error}=await admin.from("weekly_reports").upsert(draft,{onConflict:"business_id,week_start",ignoreDuplicates:true});
      if(error)throw Error("Archivage hebdomadaire impossible.");
    }else if(existing.email_status==null){
      const {error}=await admin.from("weekly_reports").update(draft).eq("id",existing.id)
        .is("email_status",null).is("email_sent_at",null);
      if(error)throw Error("Mise à jour de l’archive impossible.");
    }
    const {data:saved,error:saveError}=await admin.from("weekly_reports").select("id,snapshot,email_status,email_sent_at")
      .eq("business_id",businessId).eq("week_start",weekStart).single();
    if(saveError||!saved)throw Error("Lecture de l’archive impossible.");
    if(saved.email_status==="sent"||saved.email_sent_at)return reply({success:true,already_exists:true,report_id:saved.id});
    const snapshot=saved.snapshot;
    if(!snapshot?.totals||!snapshot?.payments?.sales||!snapshot?.stock?.low_stock||!snapshot?.anomalies?.cash_differences)
      return reply({success:false,error:"Archive incomplète. Vérifiez le rapport."},409);

    const emails = new Set<string>();
    (recipientsQ.data || []).forEach((r:any)=>{ if (r.recipient_email) emails.add(String(r.recipient_email).trim()); });
    for (const owner of ownersQ.data || []) {
      const { data: ownerData } = await admin.auth.admin.getUserById(owner.user_id);
      if (ownerData?.user?.email) emails.add(ownerData.user.email);
    }
    const recipientList = [...emails].sort().filter(e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (!resend || recipientList.length === 0) {
      await admin.from("weekly_reports").update({email_status:"failed",email_error:!resend?"Secret RESEND_API_KEY absent.":"Aucun destinataire valide."}).eq("id",saved.id).neq("email_status","sent");
      return reply({success:true,report_id:saved.id,email_status:"failed",message:"Rapport archivé. Envoi e-mail non effectué : configuration ou destinataire manquant.",snapshot});
    }
    const fmt = (v:unknown)=>money(v);
    const totals = snapshot.totals;
    const topRows = snapshot.top_products.map((p:any)=>`<tr><td>${esc(p.name)}</td><td style="text-align:right">${p.quantity}</td><td style="text-align:right">${fmt(p.revenue)}</td></tr>`).join("");
    const stockRows = snapshot.stock.low_stock.slice(0,25).map((p:any)=>`<tr><td>${esc(p.name)}</td><td>${p.current}</td><td>${p.out_of_stock?"Rupture":"Stock bas"}</td></tr>`).join("");
    const html = `<div style="font-family:Arial,sans-serif;max-width:720px;margin:auto;color:#24332e;border:1px solid #e1e9e5;border-radius:14px;overflow:hidden">
      <header style="background:#123c32;color:white;padding:24px"><b style="font-size:23px">SAMA BUSINESS</b><p>RAPPORT HEBDOMADAIRE</p><b>${esc(snapshot.business_name)}</b><p>Du ${weekStart} au ${weekEnd}</p></header>
      <main style="padding:22px"><h3>Résumé financier</h3>
      <p>Chiffre d'affaires brut : <b>${fmt(totals.sales_total)}</b></p><p>Retours et remboursements : <b>${fmt(totals.returns_total)}</b> (${totals.returns_count} retour(s))</p><p>Chiffre d'affaires net : <b>${fmt(totals.net_sales_total)}</b></p><p>Remboursements espèces : <b>${fmt(totals.cash_refunds_total)}</b></p><p>Dépenses : <b>${fmt(totals.expenses_total)}</b></p>
      <p>Coût des marchandises : <b>${fmt(totals.cost_of_goods)}</b></p><p>Bénéfice net : <b>${fmt(totals.net_profit)}</b></p>
      <p>Transactions : <b>${totals.sales_count}</b> · Jours clôturés : <b>${totals.closed_days}/7</b></p>
      <h3>Ventes par moyen de paiement</h3><table width="100%">${Object.entries(paymentNames).map(([k,n])=>`<tr><td>${n}</td><td style="text-align:right">${fmt(snapshot.payments.sales[k]||0)}</td></tr>`).join("")}</table>
      <h3>Produits les plus vendus</h3><table width="100%"><tr><th align="left">Produit</th><th>Qté</th><th>Ventes</th></tr>${topRows||"<tr><td colspan='3'>Données détaillées non disponibles</td></tr>"}</table>
      <h3>Alertes de stock</h3><table width="100%">${stockRows||"<tr><td>Aucune alerte de stock</td></tr>"}</table>
      <h3>Clôtures et écarts de caisse</h3><p>${snapshot.anomalies.cash_differences.length} jour(s) avec écart de caisse. Écart cumulé : <b>${fmt(totals.cash_difference)}</b></p>
      <p>Rapport archivé automatiquement par SAMA BUSINESS.</p></main></div>`;
    const response = await fetch("https://api.resend.com/emails",{signal:AbortSignal.timeout(15000),method:"POST",headers:{"Authorization":"Bearer "+resend,"Content-Type":"application/json","Idempotency-Key":"weekly-"+saved.id},body:JSON.stringify({
      from:Deno.env.get("SAMA_REPORT_FROM") || "SAMA BUSINESS <onboarding@resend.dev>",to:recipientList,subject:`Rapport hebdomadaire SAMA BUSINESS - ${weekStart} au ${weekEnd}`,html
    })});
    const result = await response.json().catch(()=>({}));
    if(response.ok&&!result?.id){
      await admin.from("weekly_reports").update({email_status:"failed",email_error:"Envoi non confirmé par Resend."}).eq("id",saved.id).neq("email_status","sent");
      return reply({success:false,email_status:"failed",error:"Envoi non confirmé par Resend."},502);
    }
    if (!response.ok) {
      const msg = String(result?.message || result?.name || "Erreur Resend");
      await admin.from("weekly_reports").update({email_status:"failed",email_error:(`Resend ${response.status}: ${msg}`).slice(0,1000)}).eq("id",saved.id).neq("email_status","sent");
      return reply({success:true,report_id:saved.id,email_status:"failed",email_error:msg,message:"Rapport archivé, mais Resend a refusé l'envoi."});
    }
    const {error:deliveryError}=await admin.from("weekly_reports").update({email_status:"sent",email_error:null,email_sent_at:new Date().toISOString()}).eq("id",saved.id).neq("email_status","sent");
    if(deliveryError)return reply({success:false,error:"Envoi accepté, état non enregistré."},503);
    return reply({success:true,report_id:saved.id,email_status:"sent",message:"Rapport hebdomadaire généré, archivé et transmis.",snapshot});
  } catch (e) {
    console.error("GENERATE_WEEKLY_REPORT_ERROR",e);
    return reply({error:e instanceof Error?e.message:"Erreur serveur inconnue."},500);
  }
});
