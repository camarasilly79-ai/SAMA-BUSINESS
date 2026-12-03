
/* ============================================================
   SAMA BUSINESS V1
   MODULE CAISSE ET RAPPORTS PROFESSIONNELS
   - Ouverture et fermeture de caisse
   - Calcul des ventes et dépenses
   - Rapports journaliers détaillés
   - Historique des clôtures
   - Détails des rapports
   - Partage WhatsApp
   - Envoi et renvoi des rapports par email
   - Rapports hebdomadaires automatiques
   - Archive des rapports hebdomadaires
   - Destinataires hebdomadaires réservés au propriétaire
   ============================================================ */

window.SamaFeatures = window.SamaFeatures || {};

(function (app) {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const PAYMENT_LABELS = {
    cash: "Espèces",
    wave: "Wave",
    orange_money: "Orange Money",
    other: "Autres moyens"
  };

  const PAYMENT_METHODS = [
    "cash",
    "wave",
    "orange_money",
    "other"
  ];

  let currentRegister = null;
  let currentReports = [];
  let currentWeeklyReports = [];
  let currentWeeklyRecipients = [];
  let reportDetailsOpen = null;
  let weeklyDetailsOpen = null;
  let reportBusy = false;
  let weeklyBusy = false;
  let isBusinessOwner = false;
  let weeklyRecipientEventsReady = false;

  /* ============================================================
     OUTILS GÉNÉRAUX
     ============================================================ */

  function getClient() {
    if (typeof supabaseClient !== "undefined") {
      return supabaseClient;
    }

    throw new Error("Connexion Supabase indisponible.");
  }

  function businessDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Dakar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);

    const values = {};
    parts.forEach((part) => {
      values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
  }

  function money(value) {
    return new Intl.NumberFormat("fr-FR", {
      maximumFractionDigits: 0
    }).format(Number(value || 0)) + " FCFA";
  }

  function number(value) {
    const result = Number(value || 0);
    return Number.isFinite(result) ? result : 0;
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function formatDate(value) {
    if (!value) return "Non renseigné";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Non renseigné";
    }

    return date.toLocaleString("fr-FR", {
      timeZone: "Africa/Dakar",
      dateStyle: "medium",
      timeStyle: "short"
    });
  }

  function getBusinessId() {
    if (typeof currentBusinessId !== "undefined") {
      return currentBusinessId;
    }

    return null;
  }

  function setMessage(message, error = false) {
    const target = $("reportsMessage");

    if (!target) return;

    target.textContent = message;
    target.style.color = error ? "#b42318" : "#1d765d";
  }

  function getErrorMessage(error) {
    return error?.message ||
      error?.details ||
      error?.hint ||
      "Une erreur inattendue est survenue.";
  }

  function paymentLabel(method) {
    return PAYMENT_LABELS[method] || "Autre";
  }

  function normalizePayments(values) {
    const result = {};

    PAYMENT_METHODS.forEach((method) => {
      result[method] = 0;
    });

    if (Array.isArray(values)) {
      values.forEach((item) => {
        if (item?.method && PAYMENT_METHODS.includes(item.method)) {
          result[item.method] += number(item.amount);
        }
      });

      return result;
    }

    if (values && typeof values === "object") {
      PAYMENT_METHODS.forEach((method) => {
        result[method] = number(values[method]);
      });
    }

    return result;
  }

  function totalPayments(values) {
    return Object.values(normalizePayments(values))
      .reduce((sum, value) => sum + number(value), 0);
  }

  function paymentRows(values) {
    const payments = normalizePayments(values);

    return PAYMENT_METHODS
      .filter((method) => payments[method] !== 0)
      .map((method) => `
        <div class="report-line">
          <span>${escapeHTML(paymentLabel(method))}</span>
          <strong>${money(payments[method])}</strong>
        </div>
      `)
      .join("") || `
        <p class="muted">Aucun paiement enregistré.</p>
      `;
  }

  function getPeriod(register) {
    const start = register?.opened_at || register?.created_at;
    const end = register?.closed_at || new Date().toISOString();

    return { start, end };
  }

  function isSunday(dateString) {
    if (!dateString) return false;

    const date = new Date(`${dateString}T12:00:00Z`);

    return !Number.isNaN(date.getTime()) &&
      date.getUTCDay() === 0;
  }

  function getMondayFromSunday(sunday) {
    const date = new Date(`${sunday}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 6);
    return date.toISOString().slice(0, 10);
  }

  /* ============================================================
     RECHERCHE DE LA CAISSE DU JOUR
     ============================================================ */

  async function getTodayRegister() {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    const { data, error } = await client
      .from("cash_registers")
      .select("*")
      .eq("business_id", businessId)
      .eq("business_date", businessDate())
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) throw error;

    return data?.[0] || null;
  }

  /* ============================================================
     CALCUL DES VENTES ET DES DÉPENSES
     ============================================================ */

  async function getCashTotals(register) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId || !register) {
      return {
        salesTotal: 0,
        expensesTotal: 0,
        cashSales: 0,
        cashExpenses: 0,
        expectedAmount: 0,
        paymentTotals: {},
        expensePaymentTotals: {}
      };
    }

    const period = getPeriod(register);

    const [
      { data: sales, error: salesError },
      { data: expenses, error: expensesError }
    ] = await Promise.all([
      client
        .from("sales")
        .select("total_amount,payment_method,occurred_at,status")
        .eq("business_id", businessId)
        .gte("occurred_at", period.start)
        .lte("occurred_at", period.end),

      client
        .from("expenses")
        .select("amount,payment_method,occurred_at")
        .eq("business_id", businessId)
        .gte("occurred_at", period.start)
        .lte("occurred_at", period.end)
    ]);

    if (salesError) throw salesError;
    if (expensesError) throw expensesError;

    const paymentTotals = {};
    const expensePaymentTotals = {};

    PAYMENT_METHODS.forEach((method) => {
      paymentTotals[method] = 0;
      expensePaymentTotals[method] = 0;
    });

    let salesTotal = 0;
    let expensesTotal = 0;

    (sales || []).forEach((sale) => {
      if (sale.status && sale.status !== "completed") return;

      const amount = number(sale.total_amount);
      const method = PAYMENT_METHODS.includes(sale.payment_method)
        ? sale.payment_method
        : "other";

      salesTotal += amount;
      paymentTotals[method] += amount;
    });

    (expenses || []).forEach((expense) => {
      const amount = number(expense.amount);
      const method = PAYMENT_METHODS.includes(expense.payment_method)
        ? expense.payment_method
        : "other";

      expensesTotal += amount;
      expensePaymentTotals[method] += amount;
    });

    const cashSales = number(paymentTotals.cash);
    const cashExpenses = number(expensePaymentTotals.cash);
    const openingAmount = number(register.opening_amount);

    const expectedAmount =
      openingAmount + cashSales - cashExpenses;

    return {
      salesTotal,
      expensesTotal,
      cashSales,
      cashExpenses,
      expectedAmount,
      paymentTotals,
      expensePaymentTotals
    };
  }

  async function getDailyPaymentTotals(register) {
    const totals = await getCashTotals(register);
    return totals.paymentTotals;
  }

  async function getDailyCashRegister() {
    const register = await getTodayRegister();

    if (!register) return null;

    const totals = await getCashTotals(register);

    return {
      ...register,
      ...totals
    };
  }

  async function getDailyReports() {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    const { data, error } = await client
      .from("daily_reports")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;

    return data || [];
  }

  /* ============================================================
     VÉRIFICATION DU PROPRIÉTAIRE
     ============================================================ */

  async function checkBusinessOwner() {
    const client = getClient();
    const businessId = getBusinessId();

    isBusinessOwner = false;

    if (!businessId) return false;

    const { data: userData, error: userError } =
      await client.auth.getUser();

    if (userError || !userData?.user) {
      return false;
    }

    const { data, error } = await client
      .from("business_members")
      .select("role")
      .eq("business_id", businessId)
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (error) {
      console.error("Vérification du propriétaire :", error);
      return false;
    }

    isBusinessOwner = data?.role === "owner";

    return isBusinessOwner;
  }

  /* ============================================================
     RAPPORTS HEBDOMADAIRES
     ============================================================ */

  async function getWeeklyReports() {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    const { data, error } = await client
      .from("weekly_reports")
      .select("*")
      .eq("business_id", businessId)
      .order("week_start", { ascending: false })
      .limit(52);

    if (error) throw error;

    currentWeeklyReports = data || [];

    return currentWeeklyReports;
  }

  async function loadWeeklyRecipients() {
    const client = getClient();
    const businessId = getBusinessId();

    currentWeeklyRecipients = [];

    if (!businessId || !isBusinessOwner) {
      return [];
    }

    const { data, error } = await client
      .from("weekly_report_recipients")
      .select("id,recipient_email,label,is_active")
      .eq("business_id", businessId)
      .order("created_at", { ascending: true });

    if (error) throw error;

    currentWeeklyRecipients = data || [];

    return currentWeeklyRecipients;
  }

  async function addWeeklyRecipient(email, label = "") {
    const client = getClient();
    const businessId = getBusinessId();

    if (!isBusinessOwner) {
      throw new Error("Seul le propriétaire peut gérer les destinataires.");
    }

    const normalizedEmail = String(email || "")
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new Error("Adresse email invalide.");
    }

    const { data: userData } = await client.auth.getUser();

    const { error } = await client
      .from("weekly_report_recipients")
      .upsert({
        business_id: businessId,
        recipient_email: normalizedEmail,
        label: String(label || "").trim() || null,
        is_active: true,
        created_by: userData?.user?.id || null
      }, {
        onConflict: "business_id,recipient_email"
      });

    if (error) throw error;

    await loadWeeklyRecipients();
    renderWeeklySection();

    return true;
  }

  async function removeWeeklyRecipient(recipientId) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!isBusinessOwner) {
      throw new Error("Seul le propriétaire peut gérer les destinataires.");
    }

    if (!recipientId) {
      throw new Error("Destinataire introuvable.");
    }

    const { error } = await client
      .from("weekly_report_recipients")
      .delete()
      .eq("id", recipientId)
      .eq("business_id", businessId);

    if (error) throw error;

    await loadWeeklyRecipients();
    renderWeeklySection();

    return true;
  }

  async function generateWeeklyReport(weekEnd) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    if (!weekEnd || !isSunday(weekEnd)) {
      throw new Error("La date de fin doit être un dimanche.");
    }

    if (weeklyBusy) {
      throw new Error("Une génération hebdomadaire est déjà en cours.");
    }

    weeklyBusy = true;

    try {
      const { data, error } = await client.functions.invoke(
        "generate-weekly-report",
        {
          body: {
            business_id: businessId,
            week_end: weekEnd
          }
        }
      );

      if (error) throw error;

      if (!data?.success) {
        throw new Error(
          data?.error || "La génération du rapport hebdomadaire a échoué."
        );
      }

      await getWeeklyReports();

      renderWeeklySection();

      return data;

    } finally {
      weeklyBusy = false;
    }
  }

  async function tryGenerateWeeklyAfterClosing(register) {
    if (!register || !isSunday(register.business_date)) {
      return null;
    }

    try {
      setMessage(
        "Clôture enregistrée. Génération du rapport hebdomadaire..."
      );

      const result = await generateWeeklyReport(register.business_date);

      if (result.email_status === "sent") {
        setMessage(
          "Clôture enregistrée. Rapport hebdomadaire généré et envoyé."
        );
      } else {
        setMessage(
          "Clôture enregistrée. Rapport hebdomadaire archivé. Vérifiez le statut de l'email."
        );
      }

      return result;

    } catch (error) {
      console.error("Génération hebdomadaire :", error);

      setMessage(
        "Clôture enregistrée. Le rapport hebdomadaire pourra être généré ultérieurement : " +
        getErrorMessage(error),
        true
      );

      return null;
    }
  }

  function renderWeeklyDetails(report) {
    const snapshot = report.snapshot || {};
    const totals = snapshot.totals || {};
    const payments = snapshot.payments || {};
    const stock = snapshot.stock || {};

    const topProducts = Array.isArray(snapshot.top_products)
      ? snapshot.top_products
      : [];

    const closures = Array.isArray(snapshot.cash_closures)
      ? snapshot.cash_closures
      : [];

    const lowStock = Array.isArray(stock.low_stock)
      ? stock.low_stock
      : [];

    const productRows = topProducts.map((product, index) => `
      <div class="report-line">
        <span>${index + 1}. ${escapeHTML(product.name)}</span>
        <strong>${number(product.quantity)} vendu(s)</strong>
      </div>
    `).join("") || `
      <p class="muted">Aucun classement de produit disponible.</p>
    `;

    const stockRows = lowStock.map((product) => `
      <div class="report-line">
        <span>${escapeHTML(product.name)}</span>
        <strong>
          ${number(product.current)} restant(s)
          ${product.out_of_stock ? " — Rupture" : " — Stock bas"}
        </strong>
      </div>
    `).join("") || `
      <p class="muted">Aucune alerte de stock.</p>
    `;

    const closureRows = closures.map((closure) => `
      <div class="report-line">
        <span>${escapeHTML(closure.date)}</span>
        <strong>
          Écart : ${money(closure.difference)}
        </strong>
      </div>
    `).join("") || `
      <p class="muted">Aucune clôture détaillée disponible.</p>
    `;

    return `
      <div class="report-detail">

        <div class="report-section">
          <h4>Résumé financier de la semaine</h4>

          <div class="report-line">
            <span>Chiffre d'affaires</span>
            <strong>${money(totals.sales_total)}</strong>
          </div>

          <div class="report-line">
            <span>Nombre de ventes</span>
            <strong>${number(totals.sales_count)}</strong>
          </div>

          <div class="report-line">
            <span>Dépenses</span>
            <strong>${money(totals.expenses_total)}</strong>
          </div>

          <div class="report-line">
            <span>Coût des marchandises</span>
            <strong>${money(totals.cost_of_goods)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice brut</span>
            <strong>${money(totals.gross_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice net</span>
            <strong>${money(totals.net_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Jours clôturés</span>
            <strong>${number(totals.closed_days)} / 7</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Répartition des paiements reçus</h4>
          ${paymentRows(payments.sales)}
        </div>

        <div class="report-section">
          <h4>Répartition des dépenses</h4>
          ${paymentRows(payments.expenses)}
        </div>

        <div class="report-section">
          <h4>Produits les plus vendus</h4>
          ${productRows}
        </div>

        <div class="report-section">
          <h4>Alertes de stock</h4>
          ${stockRows}
        </div>

        <div class="report-section">
          <h4>Clôtures de caisse</h4>
          ${closureRows}
        </div>

        <div class="report-section">
          <h4>État du rapport</h4>

          <div class="report-line">
            <span>Complétude</span>
            <strong>
              ${report.status === "complete" ? "Complet" : "Incomplet"}
            </strong>
          </div>

          <div class="report-line">
            <span>Transmission email</span>
            <strong>
              ${report.email_status === "sent"
                ? "Envoyé"
                : report.email_status === "failed"
                  ? "Échec"
                  : "En attente"}
            </strong>
          </div>

          ${report.email_error ? `
            <p class="report-error">
              ${escapeHTML(report.email_error)}
            </p>
          ` : ""}

          <small class="muted">
            Généré le ${escapeHTML(formatDate(report.generated_at))}
          </small>
        </div>

      </div>
    `;
  }

  function renderWeeklySection() {
    const target = $("reportsList");

    if (!target) return;

    const reports = currentWeeklyReports || [];

    const recipientHTML = isBusinessOwner ? `
      <div class="report-section weekly-recipient-panel">
        <h4>Destinataires du rapport hebdomadaire</h4>

        <p class="muted">
          Le propriétaire reçoit automatiquement le rapport.
          Vous pouvez ajouter d'autres destinataires.
        </p>

        <form id="weeklyRecipientForm" class="weekly-recipient-form">
          <input
            type="email"
            id="weeklyRecipientEmail"
            placeholder="Adresse email du destinataire"
            required
          >

          <input
            type="text"
            id="weeklyRecipientLabel"
            placeholder="Nom ou fonction (facultatif)"
          >

          <button type="submit" class="button">
            Ajouter le destinataire
          </button>
        </form>

        <div class="weekly-recipient-list">
          ${currentWeeklyRecipients.map((recipient) => `
            <div class="report-line">
              <span>
                <strong>${escapeHTML(recipient.recipient_email)}</strong>
                ${recipient.label ? `
                  <small class="muted">
                    ${escapeHTML(recipient.label)}
                  </small>
                ` : ""}
              </span>

              <button
                type="button"
                class="button secondary"
                data-remove-weekly-recipient="${escapeHTML(recipient.id)}"
              >
                Retirer
              </button>
            </div>
          `).join("") || `
            <p class="muted">Aucun destinataire supplémentaire.</p>
          `}
        </div>
      </div>
    ` : "";

    const reportsHTML = reports.length
      ? reports.map((report) => {
          const snapshot = report.snapshot || {};
          const totals = snapshot.totals || {};
          const open = weeklyDetailsOpen === report.id;

          const emailLabel = report.email_status === "sent"
            ? "Email envoyé"
            : report.email_status === "failed"
              ? "Échec de l'envoi"
              : "Email en attente";

          return `
            <article class="record report-record weekly-report-record">

              <div class="report-record-header">
                <div>
                  <strong>
                    Rapport hebdomadaire
                  </strong>

                  <small class="muted">
                    Du ${escapeHTML(report.week_start)}
                    au ${escapeHTML(report.week_end)}
                  </small>

                  <small class="muted">
                    ${report.status === "complete"
                      ? "Semaine complète"
                      : "Rapport incomplet"}
                  </small>
                </div>

                <div class="report-record-total">
                  <strong>
                    ${money(totals.sales_total)}
                  </strong>

                  <small class="${report.email_status === "sent"
                    ? "success"
                    : report.email_status === "failed"
                      ? "danger"
                      : "muted"}">
                    ${escapeHTML(emailLabel)}
                  </small>
                </div>
              </div>

              <div class="report-record-actions">
                <button
                  type="button"
                  class="button secondary"
                  data-toggle-weekly-report="${escapeHTML(report.id)}"
                >
                  ${open ? "Masquer les détails" : "Voir le rapport"}
                </button>
              </div>

              ${open ? renderWeeklyDetails(report) : ""}

            </article>
          `;
        }).join("")
      : `
        <div class="record">
          <p class="muted">
            Aucun rapport hebdomadaire archivé pour le moment.
          </p>
        </div>
      `;

    const section = `
      <section class="weekly-reports-section">
        <h3>Rapports hebdomadaires</h3>

        <p class="muted">
          Synthèse du lundi au dimanche, après clôture de la caisse du dimanche.
        </p>

        ${recipientHTML}

        <div class="weekly-report-history">
          ${reportsHTML}
        </div>
      </section>
    `;

    target.insertAdjacentHTML(
      "afterbegin",
      section
    );

    setupWeeklyRecipientEvents();
  }

  async function loadWeeklyReports() {
    try {
      await checkBusinessOwner();

      const tasks = [
        getWeeklyReports()
      ];

      if (isBusinessOwner) {
        tasks.push(loadWeeklyRecipients());
      }

      await Promise.all(tasks);

      renderWeeklySection();

      return currentWeeklyReports;

    } catch (error) {
      console.error("Chargement des rapports hebdomadaires :", error);

      setMessage(
        "Impossible de charger les rapports hebdomadaires : " +
        getErrorMessage(error),
        true
      );

      throw error;
    }
  }

  function setupWeeklyRecipientEvents() {
    const target = $("reportsList");

    if (!target || weeklyRecipientEventsReady) return;

    weeklyRecipientEventsReady = true;

    target.addEventListener("submit", async (event) => {
      if (event.target.id !== "weeklyRecipientForm") return;

      event.preventDefault();

      if (!isBusinessOwner) {
        setMessage(
          "Seul le propriétaire peut gérer les destinataires.",
          true
        );
        return;
      }

      const email = $("weeklyRecipientEmail")?.value;
      const label = $("weeklyRecipientLabel")?.value;
      const button = event.target.querySelector("button[type='submit']");

      if (button) button.disabled = true;

      try {
        await addWeeklyRecipient(email, label);

        setMessage("Destinataire hebdomadaire ajouté.");

      } catch (error) {
        setMessage(
          "Ajout impossible : " + getErrorMessage(error),
          true
        );

      } finally {
        if (button) button.disabled = false;
      }
    });

    target.addEventListener("click", async (event) => {
      const remove = event.target.closest(
        "[data-remove-weekly-recipient]"
      );

      const toggle = event.target.closest(
        "[data-toggle-weekly-report]"
      );

      if (toggle) {
        const id = toggle.dataset.toggleWeeklyReport;

        weeklyDetailsOpen = weeklyDetailsOpen === id
          ? null
          : id;

        renderWeeklySection();

        return;
      }

      if (remove) {
        if (!isBusinessOwner) {
          setMessage(
            "Seul le propriétaire peut retirer un destinataire.",
            true
          );
          return;
        }

        remove.disabled = true;

        try {
          await removeWeeklyRecipient(
            remove.dataset.removeWeeklyRecipient
          );

          setMessage("Destinataire retiré.");

        } catch (error) {
          setMessage(
            "Suppression impossible : " + getErrorMessage(error),
            true
          );

        } finally {
          remove.disabled = false;
        }
      }
    });
  }

  /* ============================================================
     OUVERTURE DE CAISSE
     ============================================================ */

  async function openRegister(openingAmount) {
    const client = getClient();
    const businessId = getBusinessId();

    const amount = Number(openingAmount);

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Le montant initial est invalide.");
    }

    const existing = await getTodayRegister();

    if (existing?.status === "open") {
      throw new Error("Une caisse est déjà ouverte aujourd'hui.");
    }

    const { data, error } = await client.rpc(
      "open_cash_register",
      {
        p_business_id: businessId,
        p_opening_amount: Math.round(amount)
      }
    );

    if (error) throw error;

    currentRegister = await getTodayRegister();

    if (!currentRegister && data) {
      currentRegister = Array.isArray(data) ? data[0] : data;
    }

    return currentRegister;
  }

  /* ============================================================
     ACTUALISATION DE LA CAISSE
     ============================================================ */

  async function refreshRegister() {
    const register = await getTodayRegister();

    currentRegister = register;

    if (!register) return null;

    const totals = await getCashTotals(register);

    if (register.status === "open") {
      currentRegister = {
        ...register,
        expected_amount: totals.expectedAmount,
        sales_cash_total: totals.cashSales,
        expenses_cash_total: totals.cashExpenses
      };
    } else {
      currentRegister = register;
    }

    return currentRegister;
  }

  /* ============================================================
     FERMETURE DE CAISSE
     ============================================================ */

  async function closeRegister(registerId, countedAmount) {
    const client = getClient();

    const amount = Number(countedAmount);

    if (!registerId) {
      throw new Error("Identifiant de caisse introuvable.");
    }

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Le montant compté est invalide.");
    }

    const register = await getTodayRegister();

    if (!register || register.id !== registerId) {
      throw new Error("La caisse demandée est introuvable.");
    }

    if (register.status !== "open") {
      throw new Error("Cette caisse est déjà clôturée.");
    }

    const { data, error } = await client.rpc(
      "close_cash_register",
      {
        p_register_id: registerId,
        p_counted_amount: Math.round(amount)
      }
    );

    if (error) throw error;

    let report = Array.isArray(data) ? data[0] : data;

    if (typeof report === "string") {
      report = { id: report };
    }

    if (!report || typeof report !== "object") {
      report = {};
    }

    let reportId =
      report.id ||
      report.report_id ||
      report.daily_report_id;

    if (!reportId) {
      const { data: savedReport, error: reportError } = await client
        .from("daily_reports")
        .select("*")
        .eq("register_id", registerId)
        .maybeSingle();

      if (reportError) throw reportError;

      if (savedReport) {
        report = savedReport;
        reportId = savedReport.id;
      }
    }

    currentRegister = await getTodayRegister();

    if (reportId) {
      const { data: completeReport } = await client
        .from("daily_reports")
        .select("*")
        .eq("id", reportId)
        .maybeSingle();

      if (completeReport) {
        report = completeReport;
      }
    }

    const closedReport = {
      ...report,
      id: reportId || report.id || null,
      report_id: reportId || null,
      cash_expected:
        report.cash_expected ??
        report.expected_amount ??
        currentRegister?.expected_amount ??
        0,
      cash_difference:
        report.cash_difference ??
        report.difference ??
        currentRegister?.difference ??
        0
    };

    /*
     * La clôture quotidienne est déjà enregistrée.
     * Le rapport hebdomadaire est généré ensuite, sans
     * annuler ni bloquer la clôture si l'email échoue.
     */

    await tryGenerateWeeklyAfterClosing(register);

    try {
      await loadReports();
      await loadWeeklyReports();
    } catch (refreshError) {
      console.error("Actualisation des rapports :", refreshError);
    }

    return closedReport;
  }

  /* ============================================================
     ENVOI D'UN RAPPORT JOURNALIER PAR EMAIL
     ============================================================ */

  async function sendReportEmail(reportId) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId || !reportId) {
      throw new Error("Rapport ou entreprise introuvable.");
    }

    const { data: settings, error: settingsError } = await client
      .from("report_delivery_settings")
      .select("channel,recipient_email,enabled")
      .eq("business_id", businessId)
      .maybeSingle();

    if (settingsError) throw settingsError;

    if (!settings || !settings.enabled) {
      return {
        skipped: true,
        message: "La transmission automatique est désactivée."
      };
    }

    if (settings.channel !== "email" || !settings.recipient_email) {
      return {
        skipped: true,
        message: "La transmission par email n'est pas configurée."
      };
    }

    const { data, error } = await client.functions.invoke(
      "send-cash-report",
      {
        body: {
          report_id: reportId
        }
      }
    );

    if (error) throw error;

    if (data?.success !== true && !data?.skipped) {
      throw new Error(
        data?.error || "L'envoi de l'email n'a pas été confirmé."
      );
    }

    return data;
  }

  /* ============================================================
     PARTAGE WHATSAPP
     ============================================================ */

  function buildReportText(report) {
    const snapshot = report.snapshot || {};

    const paymentTotals = normalizePayments(
      report.payment_totals || snapshot.payment_totals
    );

    const expensePayments = normalizePayments(
      report.expense_payment_totals ||
      snapshot.expense_payment_totals
    );

    const lines = [
      "*SAMA BUSINESS — RAPPORT JOURNALIER*",
      "",
      `Date : ${report.business_date || "Non renseignée"}`,
      `Ouverture : ${formatDate(report.opened_at || snapshot.opened_at)}`,
      `Fermeture : ${formatDate(report.closed_at || snapshot.closed_at)}`,
      "",
      "*VENTES*",
      `Nombre de ventes : ${number(report.sales_count ?? snapshot.sales_count)}`,
      `Total des ventes : ${money(report.sales_total ?? report.total_sales ?? snapshot.sales_total)}`,
      "",
      "*PAIEMENTS REÇUS*"
    ];

    PAYMENT_METHODS.forEach((method) => {
      lines.push(
        `${paymentLabel(method)} : ${money(paymentTotals[method])}`
      );
    });

    lines.push(
      "",
      "*DÉPENSES*",
      `Total des dépenses : ${money(report.expenses_total ?? snapshot.expenses_total)}`
    );

    PAYMENT_METHODS.forEach((method) => {
      lines.push(
        `Dépenses ${paymentLabel(method)} : ${money(expensePayments[method])}`
      );
    });

    lines.push(
      "",
      "*RÉSULTAT*",
      `Coût des marchandises : ${money(report.cost_of_goods ?? snapshot.cost_of_goods)}`,
      `Bénéfice brut : ${money(report.gross_profit ?? snapshot.gross_profit)}`,
      `Bénéfice net : ${money(report.net_profit ?? snapshot.net_profit)}`,
      "",
      "*CAISSE*",
      `Fond initial : ${money(snapshot.opening_amount ?? report.opening_amount)}`,
      `Espèces attendues : ${money(report.cash_expected ?? snapshot.cash_expected)}`,
      `Espèces comptées : ${money(report.cash_counted ?? snapshot.cash_counted)}`,
      `Différence : ${money(report.cash_difference ?? snapshot.cash_difference)}`,
      "",
      "Rapport généré par SAMA BUSINESS.",
      "Votre commerce, mieux organisé."
    );

    return lines.join("\n");
  }

  function shareWhatsApp(reportId) {
    const report = currentReports.find(
      (item) => item.id === reportId
    );

    if (!report) {
      setMessage("Rapport introuvable.", true);
      return;
    }

    const text = encodeURIComponent(buildReportText(report));

    window.open(
      `https://wa.me/?text=${text}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  /* ============================================================
     DÉTAIL D'UN RAPPORT JOURNALIER
     ============================================================ */

  function renderReportDetails(report) {
    const snapshot = report.snapshot || {};

    const payments = report.payment_totals ||
      snapshot.payment_totals || {};

    const expensePayments = report.expense_payment_totals ||
      snapshot.expense_payment_totals || {};

    const emailStatus = report.email_status || "pending";

    let emailLabel = "Non envoyé";

    if (emailStatus === "sent") {
      emailLabel = "Email envoyé";
    } else if (emailStatus === "failed") {
      emailLabel = "Échec de l'envoi";
    } else if (emailStatus === "sending") {
      emailLabel = "Envoi en cours";
    }

    const retryButton = emailStatus === "failed"
      ? `
        <button
          type="button"
          class="button secondary"
          data-retry-report="${escapeHTML(report.id)}"
        >
          Renvoyer le rapport par email
        </button>
      `
      : "";

    return `
      <div class="report-detail">

        <h3>Détails de la clôture</h3>

        <div class="report-section">
          <h4>Informations générales</h4>

          <div class="report-line">
            <span>Date commerciale</span>
            <strong>${escapeHTML(report.business_date || "—")}</strong>
          </div>

          <div class="report-line">
            <span>Ouverture</span>
            <strong>${escapeHTML(formatDate(report.opened_at || snapshot.opened_at))}</strong>
          </div>

          <div class="report-line">
            <span>Fermeture</span>
            <strong>${escapeHTML(formatDate(report.closed_at || snapshot.closed_at))}</strong>
          </div>

          <div class="report-line">
            <span>Fond de caisse initial</span>
            <strong>${money(snapshot.opening_amount ?? report.opening_amount)}</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Ventes</h4>

          <div class="report-line">
            <span>Nombre de ventes</span>
            <strong>${number(report.sales_count ?? snapshot.sales_count)}</strong>
          </div>

          <div class="report-line">
            <span>Total des ventes</span>
            <strong>${money(report.sales_total ?? report.total_sales ?? snapshot.sales_total)}</strong>
          </div>

          <h4>Répartition des paiements</h4>
          ${paymentRows(payments)}
        </div>

        <div class="report-section">
          <h4>Dépenses</h4>

          <div class="report-line">
            <span>Total des dépenses</span>
            <strong>${money(report.expenses_total ?? snapshot.expenses_total)}</strong>
          </div>

          <h4>Mode de paiement des dépenses</h4>
          ${paymentRows(expensePayments)}
        </div>

        <div class="report-section">
          <h4>Résultat financier</h4>

          <div class="report-line">
            <span>Coût des marchandises</span>
            <strong>${money(report.cost_of_goods ?? snapshot.cost_of_goods)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice brut</span>
            <strong>${money(report.gross_profit ?? snapshot.gross_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice net</span>
            <strong>${money(report.net_profit ?? snapshot.net_profit)}</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Contrôle de caisse</h4>

          <div class="report-line">
            <span>Espèces attendues</span>
            <strong>${money(report.cash_expected ?? snapshot.cash_expected)}</strong>
          </div>

          <div class="report-line">
            <span>Espèces comptées</span>
            <strong>${money(report.cash_counted ?? snapshot.cash_counted)}</strong>
          </div>

          <div class="report-line">
            <span>Écart de caisse</span>
            <strong>${money(report.cash_difference ?? snapshot.cash_difference)}</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Transmission du rapport</h4>

          <div class="report-line">
            <span>Statut email</span>
            <strong>${escapeHTML(emailLabel)}</strong>
          </div>

          ${report.email_sent_at || report.sent_at ? `
            <div class="report-line">
              <span>Envoyé le</span>
              <strong>${escapeHTML(formatDate(report.email_sent_at || report.sent_at))}</strong>
            </div>
          ` : ""}

          ${report.email_error ? `
            <p class="report-error">
              ${escapeHTML(report.email_error)}
            </p>
          ` : ""}

          ${retryButton}
        </div>

        <div class="report-actions">
          <button
            type="button"
            class="button secondary"
            data-share-report="${escapeHTML(report.id)}"
          >
            Partager sur WhatsApp
          </button>
        </div>

      </div>
    `;
  }

  /* ============================================================
     HISTORIQUE DES RAPPORTS JOURNALIERS
     ============================================================ */

  function renderReports(reports = currentReports) {
    const target = $("reportsList");

    if (!target) return;

    currentReports = reports || [];

    const weeklySection = target.querySelector(
      ".weekly-reports-section"
    );

    if (weeklySection) {
      weeklySection.remove();
    }

    if (!currentReports.length) {
      target.innerHTML = `
        <div class="record">
          <p class="muted">Aucun rapport de clôture enregistré.</p>
        </div>
      `;

      renderWeeklySection();
      return;
    }

    target.innerHTML = currentReports.map((report) => {
      const opened = formatDate(report.opened_at);
      const closed = formatDate(report.closed_at);

      const status = report.email_status || "pending";

      let statusLabel = "Email non envoyé";
      let statusClass = "muted";

      if (status === "sent") {
        statusLabel = "Email envoyé";
        statusClass = "success";
      } else if (status === "failed") {
        statusLabel = "Échec email — renvoi possible";
        statusClass = "danger";
      } else if (status === "sending") {
        statusLabel = "Email en cours d'envoi";
      }

      const detailsOpen = reportDetailsOpen === report.id;

      return `
        <article class="record report-record">

          <div class="report-record-header">
            <div>
              <strong>
                Clôture du ${escapeHTML(report.business_date || "Date inconnue")}
              </strong>

              <small class="muted">
                Ouverture : ${escapeHTML(opened)}
              </small>

              <small class="muted">
                Fermeture : ${escapeHTML(closed)}
              </small>
            </div>

            <div class="report-record-total">
              <strong>
                ${money(report.sales_total ?? report.total_sales)}
              </strong>

              <small class="${statusClass}">
                ${escapeHTML(statusLabel)}
              </small>
            </div>
          </div>

          <div class="report-record-actions">

            <button
              type="button"
              class="button secondary"
              data-toggle-report="${escapeHTML(report.id)}"
            >
              ${detailsOpen ? "Masquer les détails" : "Voir le rapport"}
            </button>

            <button
              type="button"
              class="button secondary"
              data-share-report="${escapeHTML(report.id)}"
            >
              WhatsApp
            </button>

            ${status === "failed" ? `
              <button
                type="button"
                class="button secondary"
                data-retry-report="${escapeHTML(report.id)}"
              >
                Renvoyer email
              </button>
            ` : ""}

          </div>

          ${detailsOpen ? renderReportDetails(report) : ""}

        </article>
      `;
    }).join("");

    renderWeeklySection();
  }

  async function loadReports() {
    try {
      const reports = await getDailyReports();

      currentReports = reports;

      renderReports(reports);

      return reports;

    } catch (error) {
      console.error("Chargement des rapports :", error);

      setMessage(
        "Impossible de charger les rapports : " + getErrorMessage(error),
        true
      );

      throw error;
    }
  }

  /* ============================================================
     RENVOI MANUEL DES EMAILS EN ÉCHEC
     ============================================================ */

  async function retryReportEmail(reportId) {
    if (reportBusy) return;

    const report = currentReports.find(
      (item) => item.id === reportId
    );

    if (!report) {
      setMessage("Rapport introuvable.", true);
      return;
    }

    reportBusy = true;

    setMessage("Nouvelle tentative d'envoi du rapport...");

    try {
      await sendReportEmail(reportId);

      setMessage("Demande de renvoi effectuée.");

    } catch (error) {
      console.error("Renvoi du rapport impossible :", error);

      setMessage(
        "Échec du renvoi : " + getErrorMessage(error),
        true
      );

    } finally {
      reportBusy = false;

      try {
        await loadReports();
      } catch (error) {
        console.error(error);
      }
    }
  }

  /* ============================================================
     ÉVÉNEMENTS DE L'HISTORIQUE JOURNALIER
     ============================================================ */

  function setupReportEvents() {
    const target = $("reportsList");

    if (!target || target.dataset.featuresReady === "true") {
      return;
    }

    target.dataset.featuresReady = "true";

    target.addEventListener("click", async (event) => {
      const toggle = event.target.closest("[data-toggle-report]");
      const share = event.target.closest("[data-share-report]");
      const retry = event.target.closest("[data-retry-report]");

      if (toggle) {
        const id = toggle.dataset.toggleReport;

        reportDetailsOpen = reportDetailsOpen === id
          ? null
          : id;

        renderReports();

        return;
      }

      if (share) {
        shareWhatsApp(share.dataset.shareReport);
        return;
      }

      if (retry) {
        const button = retry;

        button.disabled = true;

        try {
          await retryReportEmail(button.dataset.retryReport);
        } finally {
          button.disabled = false;
        }
      }
    });
  }

  /* ============================================================
     FILTRES DES RAPPORTS
     ============================================================ */

  function setupReportFilters() {
    if ($("reportSearch")) {
      $("reportSearch").addEventListener("input", filterReports);
    }

    if ($("reportStatusFilter")) {
      $("reportStatusFilter").addEventListener("change", filterReports);
    }

    if ($("reportDateFilter")) {
      $("reportDateFilter").addEventListener("change", filterReports);
    }
  }

  function filterReports() {
    const search = ($("reportSearch")?.value || "")
      .trim()
      .toLowerCase();

    const status = $("reportStatusFilter")?.value || "";
    const date = $("reportDateFilter")?.value || "";

    const filtered = currentReports.filter((report) => {
      const reportDate = report.business_date || "";
      const reportStatus = report.email_status || "pending";

      const matchesSearch =
        !search || reportDate.toLowerCase().includes(search);

      const matchesStatus =
        !status || reportStatus === status;

      const matchesDate =
        !date || reportDate === date;

      return matchesSearch && matchesStatus && matchesDate;
    });

    renderReports(filtered);
  }

  /* ============================================================
     INITIALISATION
     ============================================================ */

  function init() {
    setupReportEvents();
    setupReportFilters();
    setupWeeklyRecipientEvents();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* ============================================================
     API PUBLIQUE UTILISÉE PAR app.js
     ============================================================ */

  app.money = money;
  app.businessDate = businessDate;

  app.getTodayRegister = getTodayRegister;
  app.getDailyReports = getDailyReports;

  app.getCashTotals = getCashTotals;
  app.getDailyPaymentTotals = getDailyPaymentTotals;
  app.getDailyCashRegister = getDailyCashRegister;

  app.openRegister = openRegister;
  app.closeRegister = closeRegister;
  app.refreshRegister = refreshRegister;

  app.renderReports = renderReports;
  app.loadReports = loadReports;

  app.sendReportEmail = sendReportEmail;
  app.retryReportEmail = retryReportEmail;

  app.shareWhatsApp = shareWhatsApp;

  app.getWeeklyReports = getWeeklyReports;
  app.loadWeeklyReports = loadWeeklyReports;
  app.generateWeeklyReport = generateWeeklyReport;
  app.addWeeklyRecipient = addWeeklyRecipient;
  app.removeWeeklyRecipient = removeWeeklyRecipient;

})(window.SamaFeatures);


