import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sama-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function money(value: unknown) {
  return new Intl.NumberFormat("fr-FR").format(Number(value ?? 0)) + " FCFA";
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}

async function markFailed(admin: any, reportId: string, message: string) {
  const { data, error } = await admin
    .from("daily_reports")
    .update({
      email_status: "failed",
      email_error: String(message).slice(0, 1000),
      email_sent_at: null,
    })
    .eq("id", reportId).or("email_status.is.null,email_status.neq.sent")
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("EMAIL_STATUS_FAILED_UPDATE_ERROR", error);
    throw new Error("Impossible d'enregistrer l'état d'échec du rapport.");
  }
  if (!data) throw new Error("Rapport introuvable lors de l'enregistrement de l'échec.");
}

// V113.5 — keep in sync with features.js. Never rewrite archived rows.
function normalizeLegacyDaily(r: Record<string, any>){
    if(r.local_pending||r.snapshot?.net_sales_total!=null||r.net_sales_total!==0||
      !Number.isSafeInteger(r.sales_total)||r.sales_total<=0||r.returns_total!==0||
      !Number.isSafeInteger(r.cost_of_goods)||!Number.isSafeInteger(r.expenses_total)||
      r.gross_profit!==r.sales_total-r.cost_of_goods||r.net_profit!==r.gross_profit-r.expenses_total)return r;
    return {...r,net_sales_total:r.sales_total,net_recalculated:true};
  }

Deno.serve(async (req: Request) => {
  let reportIdForStatus: string | null = null;
  let adminForStatus: any = null;

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !resendKey) {
      console.error("SERVER_CONFIG_MISSING", {
        supabaseUrl: !!supabaseUrl, anonKey: !!anonKey,
        serviceRoleKey: !!serviceRoleKey, resendKey: !!resendKey,
      });
      return json({ error: "Configuration serveur incomplète. Vérifie les secrets Supabase." }, 500);
    }

    const token = authHeader.slice(7);
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !userData.user) {
      console.error("REPORT_AUTH_ERROR", authError);
      return json({ error: "Session invalide ou expirée." }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const reportId = String(body?.report_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reportId)) {
      return json({ error: "Identifiant de rapport invalide." }, 400);
    }


    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    adminForStatus = admin;

    // La fonction exige deux preuves distinctes :
    // JWT Supabase valide + session métier PIN active transmise en x-sama-session.
    const sessionToken = (req.headers.get("x-sama-session") || "").trim();
    if (sessionToken.length < 32) {
      return json({ error: "Session métier requise. Reconnectez-vous au profil propriétaire." }, 401);
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionToken));
    const tokenHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { data: staffSession, error: staffSessionError } = await admin
      .from("business_staff_sessions")
      .select("id,business_id,staff_id,owner_user_id,role,expires_at,revoked_at")
      .eq("token_hash", tokenHash).maybeSingle();

    if (staffSessionError || !staffSession || staffSession.revoked_at ||
        new Date(staffSession.expires_at).getTime() <= Date.now()) {
      return json({ error: "Session métier invalide, expirée ou révoquée." }, 401);
    }
    if ((staffSession.role === "owner" && staffSession.owner_user_id !== userData.user.id) ||
        (staffSession.role !== "owner" && staffSession.owner_user_id !== null)) {
      return json({ error: "La session métier ne correspond pas à l'utilisateur connecté." }, 403);
    }

    const { data: activeOwner, error: activeOwnerError } = await admin
      .from("business_members").select("user_id")
      .eq("business_id", staffSession.business_id)
      .eq("user_id", userData.user.id).eq("role", "owner").maybeSingle();
    if (activeOwnerError || !activeOwner) {
      return json({ error: "Accès au commerce révoqué." }, 403);
    }

    if (staffSession.role === "owner") {
      // Le propriétaire est confirmé comme membre actif ci-dessus.
    } else if (staffSession.role === "manager" || staffSession.role === "cashier") {
      const { data: staff, error: staffError } = await admin.from("business_staff")
        .select("id,role,is_active").eq("id", staffSession.staff_id)
        .eq("business_id", staffSession.business_id).maybeSingle();
      if (staffError || !staff || !staff.is_active || staff.role !== staffSession.role) {
        return json({ error: "Profil employé désactivé ou modifié." }, 403);
      }
    } else {
      return json({ error: "Ce profil ne peut pas transmettre le rapport de caisse." }, 403);
    }
    await admin.from("business_staff_sessions")
      .update({ last_seen_at: new Date().toISOString() }).eq("id", staffSession.id);

    const { data: report, error: reportError } = await admin
      .from("daily_reports").select("*").eq("id", reportId).maybeSingle();
    if (reportError) {
      console.error("REPORT_READ_ERROR", reportError);
      throw new Error("Lecture du rapport impossible.");
    }
    if (!report) return json({ error: "Rapport introuvable." }, 404);
    if (report.business_id !== staffSession.business_id) {
      return json({ error: "Ce rapport n'appartient pas au commerce de la session active." }, 403);
    }

    const { data: register, error: registerError } = await admin
      .from("cash_registers").select("id,status,closed_by,closed_by_staff_id")
      .eq("id", report.register_id).eq("business_id", report.business_id).maybeSingle();
    if (registerError || !register || register.status !== "closed") {
      return json({ error: "La caisse liée à ce rapport n'est pas clôturée ou est introuvable." }, 409);
    }
    const isCurrentCloser = staffSession.role === "owner" ||
      (register.closed_by_staff_id === staffSession.staff_id);
    if (!isCurrentCloser) {
      return json({ error: "Seul le profil qui a clôturé cette caisse peut transmettre son rapport." }, 403);
    }

    if (report.email_status === "sent" || report.email_sent_at) {
      return json({ success: true, already_sent: true, message: "Ce rapport est déjà marqué comme envoyé." });
    }

    const { data: settings, error: settingsError } = await admin
      .from("report_delivery_settings")
      .select("channel, recipient_email, enabled")
      .eq("business_id", report.business_id).maybeSingle();
    if (settingsError) {
      console.error("REPORT_SETTINGS_READ_ERROR", settingsError);
      throw new Error("Lecture des paramètres d'envoi impossible.");
    }
    if (!settings?.enabled || !["email","both"].includes(settings.channel)) {
      return json({ skipped: true, message: "L'envoi par e-mail n'est pas activé dans les paramètres." });
    }

    reportIdForStatus = reportId;
    const recipient = String(settings.recipient_email ?? "").trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      await markFailed(admin, reportId, "Adresse e-mail du destinataire absente ou invalide.");
      return json({ error: "Adresse e-mail du destinataire absente ou invalide." }, 400);
    }

    const { data: business, error: businessError } = await admin
      .from("businesses").select("name").eq("id", report.business_id).maybeSingle();
    if (businessError) {
      console.error("BUSINESS_READ_ERROR", businessError);
      throw new Error("Lecture des informations du commerce impossible.");
    }

    const date = report.business_date
      ? new Intl.DateTimeFormat("fr-FR", {
          timeZone: "Africa/Dakar", day: "2-digit", month: "2-digit", year: "numeric",
        }).format(new Date(String(report.business_date) + "T12:00:00Z"))
      : "Date non renseignée";

    const businessName = String(business?.name || "Votre commerce");
    const safeBusinessName = escapeHtml(businessName);
    const subject = "Rapport de caisse - " + date + " - " + businessName;
    const daily = normalizeLegacyDaily(report);
    const payments = (report.payment_totals && typeof report.payment_totals === "object") ? report.payment_totals : {};
    const expensePayments = (report.expense_payment_totals && typeof report.expense_payment_totals === "object") ? report.expense_payment_totals : {};
    const labels: Record<string, string> = {
      credit: "À crédit", cash: "Espèces", wave: "Wave", orange_money: "Orange Money", other: "Autres moyens",
    };
    const rows = (values: Record<string, unknown>) => Object.entries(labels).map(([key, label]) =>
      '<tr><td style="padding:8px;border-bottom:1px solid #e8eeeb">' + label +
      '</td><td style="padding:8px;text-align:right;border-bottom:1px solid #e8eeeb;font-weight:600">' +
      money(values[key]) + "</td></tr>"
    ).join("");

    const html = `
      <div style="font-family:Arial,sans-serif;color:#24332e;max-width:680px;margin:auto;border:1px solid #e1e9e5;border-radius:14px;overflow:hidden">
        <div style="background:#123c32;color:#fff;padding:24px">
          <div style="font-size:22px;font-weight:800">SAMA BUSINESS</div>
          <div style="font-size:13px;margin-top:6px">RAPPORT JOURNALIER DE CAISSE</div>
          <div style="margin-top:14px">${safeBusinessName} · ${escapeHtml(date)}</div>
          <div style="display:inline-block;margin-top:12px;padding:6px 10px;background:#d9f4e5;color:#17623e;border-radius:20px;font-size:11px;font-weight:bold">CAISSE CLÔTURÉE</div>
        </div>
        <div style="padding:20px">
          <h3 style="color:#123c32">Résumé financier</h3>
          <p>Chiffre d'affaires brut : <strong>${money(report.sales_total)}</strong></p>
          <p>Retours et remboursements : <strong>${money(report.returns_total)} · ${Number(report.returns_count || 0)} retour(s)</strong></p>
          <p>Chiffre d'affaires net : <strong>${money(daily.net_sales_total ?? (Number(report.sales_total || 0) - Number(report.returns_total || 0)))}</strong></p>
          ${daily.net_recalculated ? "<p>Archive · ventes nettes recalculées à partir des ventes et retours.</p>" : ""}
          <p>Remboursements en espèces : <strong>${money(report.cash_refunds_total)}</strong></p>
          <p>Dépenses totales : <strong>${money(report.expenses_total)}</strong></p>
          <p style="background:#123c32;color:#fff;padding:14px;border-radius:8px">Bénéfice net : <strong>${money(report.net_profit)}</strong></p>
          <h3 style="color:#123c32">Détail des ventes</h3>
          <table style="width:100%;border-collapse:collapse">${rows(payments)}</table>
          <h3 style="color:#123c32;margin-top:22px">Détail des dépenses</h3>
          <table style="width:100%;border-collapse:collapse">${rows(expensePayments)}</table>
          ${report.snapshot?.supplier_rows?.length ? "<h3>Fournisseurs</h3>"+report.snapshot.supplier_rows.map(([label,value]:[string,number])=>
            "<p>"+escapeHtml(label)+" · <strong>"+money(value)+"</strong></p>").join("") : ""}
          ${report.snapshot?.cash_movements?.length ? "<h3>Mouvements de caisse</h3>"+report.snapshot.cash_movements.map((m:any)=>
            "<p>"+(m.direction==="in"?"Entrée":"Sortie")+" · "+escapeHtml(m.reason)+" · <strong>"+money(m.amount)+"</strong></p>").join("") : ""}
          <h3 style="color:#123c32;margin-top:22px">Contrôle de caisse</h3>
          <p>Fond initial : <strong>${money(report.opening_amount ?? report.snapshot?.opening_amount)}</strong></p>
          <p>Solde théorique : <strong>${money(report.cash_expected)}</strong></p>
          <p>Montant compté : <strong>${money(report.cash_counted)}</strong></p>
          <p>Écart de caisse : <strong>${money(report.cash_difference)}</strong></p>
          <p style="text-align:center;color:#77847e;font-size:12px;border-top:1px solid #e8eeeb;padding-top:14px">Document généré automatiquement par SAMA BUSINESS.<br>Votre commerce, mieux organisé.</p>
        </div>
      </div>`;

    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15000),
      headers: { "Authorization": "Bearer " + resendKey, "Content-Type": "application/json", "Idempotency-Key": "daily-"+reportId },
      body: JSON.stringify({
        from: Deno.env.get("SAMA_REPORT_FROM") || "SAMA BUSINESS <onboarding@resend.dev>",
        to: [recipient], subject, html,
      }),
    });
    const resendResult = await resendResponse.json().catch(() => ({}));

    if (resendResponse.ok && !resendResult?.id) {
      await markFailed(admin,reportId,"Envoi non confirmé par Resend.");
      return json({success:false,error:"Envoi non confirmé par Resend."},502);
    }
    if (!resendResponse.ok) {
      const resendMessage = String(resendResult?.message || resendResult?.name || "Erreur Resend inconnue");
      console.error("RESEND_SEND_ERROR", {
        status: resendResponse.status, name: resendResult?.name,
        message: resendMessage, recipient_domain: recipient.split("@")[1],
      });
      await markFailed(admin, reportId, "Resend " + resendResponse.status + ": " + resendMessage);
      return json({
        error: "Resend a refusé l'envoi. " + resendMessage,
        code: resendResult?.name || "RESEND_ERROR",
      }, 502);
    }

    const { data: updatedReport, error: sentStatusError } = await admin
      .from("daily_reports")
      .update({
        email_status: "sent",
        email_error: null,
        email_sent_at: new Date().toISOString(),
      })
      .eq("id", reportId)
      .select("id")
      .maybeSingle();

    if (sentStatusError || !updatedReport) {
      console.error("EMAIL_SENT_STATUS_SAVE_ERROR", sentStatusError || "No report row returned", {
        reportId, resendEmailId: resendResult?.id,
      });
      return json({
        success: false,
        email_accepted: true,
        error: "Resend a accepté l'e-mail, mais l'état du rapport n'a pas pu être enregistré. Ne relance pas immédiatement pour éviter un doublon.",
      }, 500);
    }

    console.log("CASH_REPORT_EMAIL_ACCEPTED", {
      reportId, resendEmailId: resendResult?.id, recipient_domain: recipient.split("@")[1],
    });
    return json({
      success: true,
      message: "Resend a accepté l'e-mail pour envoi.",
      email_id: resendResult?.id,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur serveur inconnue.";
    console.error("SEND_CASH_REPORT_FAILURE", {
      message, reportId: reportIdForStatus,
    });
    if (reportIdForStatus && adminForStatus) {
      try {
        await markFailed(adminForStatus, reportIdForStatus, message);
      } catch (statusError) {
        console.error("FAILURE_STATUS_PERSIST_ERROR", statusError);
      }
    }
    return json({ error: message || "Erreur serveur pendant l'envoi du rapport." }, 500);
  }
});
