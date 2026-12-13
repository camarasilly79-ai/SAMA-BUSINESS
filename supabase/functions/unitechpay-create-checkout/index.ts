import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

const PLAN_PRICES: Record<string, number> = { starter: 3000, business: 5000, premium: 10000 };
const PLAN_RANK: Record<string, number> = { starter: 1, business: 2, premium: 3 };
const PERIODS: Record<string, { months: number; discount: number }> = {
  monthly: { months: 1, discount: 0 },
  quarterly: { months: 3, discount: 0.05 },
  yearly: { months: 12, discount: 0.10 },
};
const periodPrice = (plan: string, months: number, discount: number) =>
  Math.round(PLAN_PRICES[plan] * months * (1 - discount));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const apiKey = Deno.env.get("UNITECHPAY_API_KEY");
    if (!apiKey) return json({ error: "Secret UNITECHPAY_API_KEY absent." }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "Session requise." }, 401);

    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await authClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Session invalide." }, 401);

    const body = await req.json().catch(() => ({}));
    const plan = String(body.plan || "").toLowerCase();
    const businessId = String(body.business_id || "");
    const billingPeriod = String(body.billing_period || "monthly").toLowerCase();
    if (!Object.hasOwn(PLAN_PRICES,plan)) return json({ error: "Forfait invalide." }, 400);
    if (!Object.hasOwn(PERIODS,billingPeriod)) return json({ error: "Durée de facturation invalide." }, 400);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId)) {
      return json({ error: "Identifiant entreprise invalide." }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: membership, error: membershipError } = await admin
      .from("business_members").select("business_id, role")
      .eq("business_id", businessId).eq("user_id", userData.user.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership || membership.role !== "owner") {
      return json({ error: "Seul le propriétaire peut gérer l'abonnement." }, 403);
    }

    const profileToken = body.owner_session;
    if (typeof profileToken !== "string" || profileToken.length !== 43)
      return json({error:"Rouvre ton profil propriétaire pour continuer."},403);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(profileToken));
    const profileHash = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
    const {data: ownerSession,error: sessionError}=await admin.from("business_staff_sessions")
      .select("id").eq("token_hash",profileHash).eq("role","owner").eq("owner_user_id",userData.user.id)
      .eq("business_id",businessId).is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
    if(sessionError || !ownerSession) return json({error:"Session propriétaire expirée. Rouvre ton profil."},403);

    const { data: sub, error: subError } = await admin.from("subscriptions")
      .select("plan,status,current_period_end,plan_started_at,upgrade_window_ends_at,billing_period,period_months")
      .eq("business_id", businessId).maybeSingle();
    if (subError) throw subError;

    const now = Date.now();
    const periodEnd = sub?.current_period_end ? new Date(sub.current_period_end).getTime() : 0;
    const isActive = sub?.status === "active" && periodEnd > now;
    const currentPlan = String(sub?.plan || "starter");
    let isUpgrade = false;
    let upgradeRestartsPeriod = false;
    let appliedCredit = 0;
    let previousPlan: string | null = null;
    let creditAmount = 0;
    let amount = 0;
    let effectivePeriod = PERIODS[billingPeriod];
    let effectiveBillingPeriod = billingPeriod;

    if (isActive) {
      const currentRank = PLAN_RANK[currentPlan] || 0;
      const requestedRank = PLAN_RANK[plan] || 0;
      if (requestedRank > currentRank) {
        const upgradeDeadline = sub?.upgrade_window_ends_at ? new Date(sub.upgrade_window_ends_at).getTime() : 0;
        const start = sub?.plan_started_at ? new Date(sub.plan_started_at).getTime() : 0;
        isUpgrade = true;
        previousPlan = currentPlan;
        if (!upgradeDeadline || now >= upgradeDeadline || !start || periodEnd <= start) {
          // Standard purchase: the new period starts on confirmed payment.
          upgradeRestartsPeriod = true;
          amount = periodPrice(plan, effectivePeriod.months, effectivePeriod.discount);
        } else {
          const months = Number(sub.period_months || 1);
          const oldPeriod = String(sub.billing_period || "monthly");
          const oldDiscount = oldPeriod === "quarterly" ? 0.05 : oldPeriod === "yearly" ? 0.10 : 0;
          const newTotal = periodPrice(plan, months, oldDiscount);
          const oldTotal = periodPrice(currentPlan, months, oldDiscount);
          const remainingRatio = Math.max(0, Math.min(1, (periodEnd - now) / (periodEnd - start)));
          if (billingPeriod === oldPeriod) {
            creditAmount = Math.max(0, newTotal - oldTotal);
            amount = Math.max(1, Math.ceil(creditAmount * remainingRatio));
            appliedCredit = Math.max(0, newTotal - amount);
            effectivePeriod = { months, discount: oldDiscount };
            effectiveBillingPeriod = oldPeriod;
          } else {
            upgradeRestartsPeriod = true;
            const newPeriodTotal = periodPrice(plan, effectivePeriod.months, effectivePeriod.discount);
            creditAmount = Math.floor(oldTotal * remainingRatio);
            appliedCredit = creditAmount;
            amount = newPeriodTotal - creditAmount;
            if (amount < 1) return json({error:"Le crédit restant couvre cette durée. Choisissez une durée plus longue ou conservez votre période actuelle."}, 409);
          }
        }
      } else if (requestedRank === currentRank) {
        if (periodEnd - now > 7 * 24 * 60 * 60 * 1000) {
          return json({ error: "Le renouvellement du même forfait est disponible pendant les 7 derniers jours de votre abonnement." }, 409);
        }
        amount = periodPrice(plan, effectivePeriod.months, effectivePeriod.discount);
      } else {
        return json({ error: "Le passage à un forfait inférieur sera disponible au prochain renouvellement." }, 409);
      }
    } else {
      amount = periodPrice(plan, effectivePeriod.months, effectivePeriod.discount);
    }

    const quote = {
      amount, currency: "XOF", plan, billing_period: effectiveBillingPeriod,
      period_months: effectivePeriod.months, is_upgrade: isUpgrade,
      upgrade_restarts_period: upgradeRestartsPeriod,
      credit_amount: appliedCredit,
      full_price: periodPrice(plan, effectivePeriod.months, effectivePeriod.discount),
      current_period_end: sub?.current_period_end || null,
    };
    if (body.quote_only === true) return json({success:true, ...quote});
    if (!Number.isSafeInteger(body.confirmed_amount) || body.confirmed_amount !== amount) {
      return json({error:"Le montant a changé. Consultez le nouveau devis avant de confirmer."}, 409);
    }

    // Un checkout UnitechPay est configuré pour expirer après 60 minutes.
    // On conserve une marge de 5 minutes avant de libérer la commande en base.
    const expiryCutoff = new Date(Date.now() - 65 * 60 * 1000).toISOString();
    const { error: expireError } = await admin.from("subscription_payments")
      .update({ status: "expired" })
      .eq("business_id", businessId)
      .eq("status", "pending")
      .lt("created_at", expiryCutoff);
    if (expireError) throw expireError;

    const pendingSince = expiryCutoff;
    const { data: pendingPayment, error: pendingError } = await admin.from("subscription_payments")
      .select("order_reference,created_at,plan,billing_period,amount,checkout_url,is_upgrade,upgrade_restarts_period")
      .eq("business_id", businessId)
      .eq("status", "pending")
      .gte("created_at", pendingSince)
      .limit(1)
      .maybeSingle();
    if (pendingError) throw pendingError;
    if (pendingPayment) {
      if (pendingPayment.plan === plan && pendingPayment.billing_period === effectiveBillingPeriod &&
          pendingPayment.is_upgrade === isUpgrade && pendingPayment.upgrade_restarts_period === upgradeRestartsPeriod &&
          pendingPayment.checkout_url && body.confirmed_amount === pendingPayment.amount) {
        return json({success:true, checkout_url:pendingPayment.checkout_url, order_reference:pendingPayment.order_reference, amount:pendingPayment.amount, currency:"XOF"});
      }
      return json({ error: "Un paiement est déjà en attente pour ce commerce. Termine-le ou réessaie après son expiration." }, 409);
    }

    const orderReference = `SAMA-${Date.now()}-${crypto.randomUUID()}`;
    const { error: insertError } = await admin.from("subscription_payments").insert({
      business_id: businessId,
      user_id: userData.user.id,
      plan,
      amount,
      currency: "XOF",
      order_reference: orderReference,
      status: "pending",
      billing_period: effectiveBillingPeriod,
      period_months: effectivePeriod.months,
      is_upgrade: isUpgrade,
      previous_plan: previousPlan,
      credit_amount: creditAmount,
      upgrade_restarts_period: upgradeRestartsPeriod,
    });
    if (insertError?.code === "23505") {
      return json({ error: "Un paiement vient d'être lancé pour ce commerce. Termine-le avant d'en créer un autre." }, 409);
    }
    if (insertError) throw insertError;

    const appUrl = "https://camarasilly79-ai.github.io/SAMA-BUSINESS/";
    const checkoutResponse = await fetch("https://api.unitech.sn/api?action=create_checkout", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount,
        order_reference: orderReference,
        description: isUpgrade
          ? `Passage ${currentPlan.toUpperCase()} vers ${plan.toUpperCase()} - SAMA BUSINESS`
          : `Abonnement SAMA BUSINESS ${plan.toUpperCase()} - ${effectiveBillingPeriod}`,
        success_url: appUrl + "?payment_return=1&order_reference=" + encodeURIComponent(orderReference),
        cancel_url: appUrl + "?payment_cancel=1",
        customer_name: userData.user.user_metadata?.full_name || "",
        customer_email: userData.user.email || "",
        country: "SN",
        countries: ["SN"],
        fees_payer: "merchant",
        expires_in: 60,
      }),
    });
    const providerResult = await checkoutResponse.json().catch(() => ({}));
    const checkoutData = providerResult?.data || {};
    if (!checkoutResponse.ok || providerResult?.success !== true || !checkoutData.checkout_url) {
      await admin.from("subscription_payments").update({ status: "failed", provider_payload: providerResult })
        .eq("order_reference", orderReference);
      return json({ error: providerResult?.message || "UnitechPay n'a pas créé le paiement." }, 502);
    }

    const { error: updateError } = await admin.from("subscription_payments")
      .update({ checkout_id: checkoutData.checkout_id || null, checkout_url: checkoutData.checkout_url, provider_payload: providerResult })
      .eq("order_reference", orderReference);
    if (updateError) throw updateError;

    return json({
      success: true, checkout_url: checkoutData.checkout_url, checkout_id: checkoutData.checkout_id,
      order_reference: orderReference, amount, currency: "XOF", plan,
      billing_period: effectiveBillingPeriod, period_months: effectivePeriod.months,
      is_upgrade: isUpgrade, credit_amount: creditAmount, sandbox: checkoutData.sandbox ?? true,
    });
  } catch (error) {
    console.error("unitechpay-create-checkout:", error);
    return json({ error: "Impossible de créer le paiement pour le moment." }, 500);
  }
});