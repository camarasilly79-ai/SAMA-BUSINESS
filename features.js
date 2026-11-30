

/* ============================================================
   SAMA BUSINESS V1
   MODULE CAISSE ET RAPPORTS PROFESSIONNELS
   AVEC RENVOI EMAIL DES RAPPORTS EN ÉCHEC
   ============================================================ */

window.SamaFeatures = window.SamaFeatures || {};

(function (app) {
  "use strict";

  const $f = (id) => document.getElementById(id);

  const PAYMENT_METHODS = [
    "cash",
    "wave",
    "orange_money",
    "other"
  ];

  const PAYMENT_LABELS = {
    cash: "Espèces",
    wave: "Wave",
    orange_money: "Orange Money",
    other: "Autres moyens"
  };

  function money(value) {
    return new Intl.NumberFormat("fr-FR")
      .format(Number(value || 0)) + " FCFA";
  }

  function businessDate() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Dakar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());
  }

  function dateBoundaries(date = businessDate()) {
    const start = new Date(date + "T00:00:00Z");
    const end = new Date(start);

    end.setUTCDate(end.getUTCDate() + 1);

    return {
      start: start.toISOString(),
      end: end.toISOString()
    };
  }

  function formatReportDate(date) {
    if (!date) return "Date non renseignée";

    const parts = String(date).split("-");

    if (parts.length !== 3) return escapeHTML(date);

    return parts[2] + "/" + parts[1] + "/" + parts[0];
  }

  function isOwner() {
    return typeof isBusinessOwner !== "undefined" &&
      isBusinessOwner === true;
  }

  async function getTodayRegister() {
    if (!currentBusinessId) {
      throw new Error("Entreprise non identifiée.");
    }

    const { data, error } = await supabaseClient
      .from("cash_registers")
      .select("*")
      .eq("business_id", currentBusinessId)
      .eq("business_date", businessDate())
      .maybeSingle();

    if (error) throw error;

    return data;
  }

  async function getDailyReports() {
    if (!currentBusinessId) return [];

    const { data, error } = await supabaseClient
      .from("daily_reports")
      .select("*")
      .eq("business_id", currentBusinessId)
      .order("business_date", { ascending: false });

    if (error) throw error;

    return data || [];
  }

  function emptyPaymentTotals() {
    return {
      cash: 0,
      wave: 0,
      orange_money: 0,
      other: 0
    };
  }

  function addPaymentAmount(totals, method, amount) {
    const key = PAYMENT_METHODS.includes(method)
      ? method
      : "other";

    totals[key] += Number(amount || 0);
  }

  function paymentTotal(totals) {
    return Object.values(totals)
      .reduce((sum, value) => sum + Number(value || 0), 0);
  }

  function electronicTotal(totals) {
    return Number(totals.wave || 0) +
      Number(totals.orange_money || 0) +
      Number(totals.other || 0);
  }

  async function getDailyPaymentTotals(date = businessDate()) {
    if (!currentBusinessId) {
      throw new Error("Entreprise non identifiée.");
    }

    const { start, end } = dateBoundaries(date);

    const [salesResult, expensesResult] = await Promise.all([
      supabaseClient
        .from("sales")
        .select("total_amount, payment_method")
        .eq("business_id", currentBusinessId)
        .eq("status", "completed")
        .gte("occurred_at", start)
        .lt("occurred_at", end),

      supabaseClient
        .from("expenses")
        .select("amount, payment_method")
        .eq("business_id", currentBusinessId)
        .gte("occurred_at", start)
        .lt("occurred_at", end)
    ]);

    if (salesResult.error) throw salesResult.error;
    if (expensesResult.error) throw expensesResult.error;

    const sales = emptyPaymentTotals();
    const expenses = emptyPaymentTotals();

    (salesResult.data || []).forEach(item => {
      addPaymentAmount(
        sales,
        item.payment_method,
        item.total_amount
      );
    });

    (expensesResult.data || []).forEach(item => {
      addPaymentAmount(
        expenses,
        item.payment_method,
        item.amount
      );
    });

    return {
      sales,
      expenses,
      salesTotal: paymentTotal(sales),
      expensesTotal: paymentTotal(expenses),
      salesCash: sales.cash,
      expensesCash: expenses.cash,
      salesElectronic: electronicTotal(sales),
      expensesElectronic: electronicTotal(expenses)
    };
  }

  async function getDailyCashRegister(date) {
    if (!currentBusinessId) {
      throw new Error("Entreprise non identifiée.");
    }

    const { data, error } = await supabaseClient
      .from("cash_registers")
      .select("*")
      .eq("business_id", currentBusinessId)
      .eq("business_date", date)
      .maybeSingle();

    if (error) throw error;

    return data;
  }

  async function getCashTotals() {
    const totals = await getDailyPaymentTotals();

    return {
      salesCash: totals.salesCash,
      expensesCash: totals.expensesCash,
      sales: totals.sales,
      expenses: totals.expenses,
      salesTotal: totals.salesTotal,
      expensesTotal: totals.expensesTotal
    };
  }

  async function openRegister(openingAmount) {
    const amount = Number(openingAmount);

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Montant d'ouverture invalide.");
    }

    if (!currentBusinessId) {
      throw new Error("Entreprise non identifiée.");
    }

    const { data, error } = await supabaseClient.rpc(
      "open_cash_register",
      {
        p_business_id: currentBusinessId,
        p_opening_amount: Math.round(amount)
      }
    );

    if (error) throw error;

    return data;
  }

  async function closeRegister(registerId, countedAmount) {
    const amount = Number(countedAmount);

    if (!registerId) {
      throw new Error("Caisse introuvable.");
    }

    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error("Montant compté invalide.");
    }

    const { data, error } = await supabaseClient.rpc(
      "close_cash_register",
      {
        p_register_id: registerId,
        p_counted_amount: Math.round(amount)
      }
    );

    if (error) throw error;

    return data;
  }

  async function refreshRegister() {
    const register = await getTodayRegister();

    if (!register || register.status !== "open") {
      return register;
    }

    const totals = await getCashTotals();

    const expectedAmount =
      Number(register.opening_amount || 0) +
      totals.salesCash -
      totals.expensesCash;

    return {
      ...register,
      sales_cash_total: totals.salesCash,
      expenses_cash_total: totals.expensesCash,
      expected_amount: expectedAmount
    };
  }

  function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, function (char) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[char];
    });
  }

  function renderPaymentDetails(title, totals) {
    totals = totals || emptyPaymentTotals();

    return `
      <div class="sb-report-section">
        <h4>${escapeHTML(title)}</h4>

        ${PAYMENT_METHODS.map(method => `
          <div class="sb-report-line">
            <span>${PAYMENT_LABELS[method]}</span>
            <strong>${money(totals[method] || 0)}</strong>
          </div>
        `).join("")}

        <div class="sb-report-total">
          <span>Total</span>
          <strong>${money(paymentTotal(totals))}</strong>
        </div>
      </div>
    `;
  }

  function renderElectronicDetails(title, totals) {
    totals = totals || emptyPaymentTotals();

    return `
      <div class="sb-report-section">
        <h4>${escapeHTML(title)}</h4>

        <div class="sb-report-line">
          <span>Wave</span>
          <strong>${money(totals.wave)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Orange Money</span>
          <strong>${money(totals.orange_money)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Autres moyens</span>
          <strong>${money(totals.other)}</strong>
        </div>

        <div class="sb-report-total">
          <span>Total électronique</span>
          <strong>${money(electronicTotal(totals))}</strong>
        </div>
      </div>
    `;
  }

  function renderCashDetails(report, payments) {
    const register = report.cashRegister || {};

    const opening = Number(register.opening_amount || 0);
    const salesCash = Number(payments.salesCash || 0);
    const expensesCash = Number(payments.expensesCash || 0);

    const calculatedExpected =
      opening + salesCash - expensesCash;

    const expected = register.expected_amount != null
      ? Number(register.expected_amount)
      : calculatedExpected;

    const difference = Number(
      register.difference ??
      report.cash_difference ??
      0
    );

    const counted =
      register.closing_amount ?? report.cash_counted;

    return `
      <div class="sb-report-section">
        <h4>Contrôle de la caisse</h4>

        <div class="sb-report-line">
          <span>Fond initial</span>
          <strong>${money(opening)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Ventes en espèces</span>
          <strong>${money(salesCash)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Dépenses en espèces</span>
          <strong>${money(expensesCash)}</strong>
        </div>

        <div class="sb-report-total">
          <span>Solde théorique</span>
          <strong>${money(expected)}</strong>
        </div>

        ${counted != null ? `
          <div class="sb-report-line">
            <span>Montant réellement compté</span>
            <strong>${money(counted)}</strong>
          </div>
        ` : ""}

        <div class="sb-report-line">
          <span>Écart de caisse</span>
          <strong>${money(difference)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Statut</span>
          <strong class="sb-report-status">Caisse clôturée</strong>
        </div>
      </div>
    `;
  }

  function renderGeneralResult(report, payments) {
    const sales = Number(payments.salesTotal || 0);
    const expenses = Number(payments.expensesTotal || 0);

    const profit = report.net_profit != null
      ? Number(report.net_profit)
      : sales - expenses;

    return `
      <div class="sb-report-section">
        <h4>Résumé financier</h4>

        <div class="sb-report-highlight">
          <span>Chiffre d'affaires</span>
          <strong>${money(sales)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Ventes en espèces</span>
          <strong>${money(payments.salesCash)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Ventes électroniques</span>
          <strong>${money(payments.salesElectronic)}</strong>
        </div>

        <div class="sb-report-line">
          <span>Dépenses totales</span>
          <strong>${money(expenses)}</strong>
        </div>

        <div class="sb-report-highlight sb-report-profit">
          <span>Bénéfice net estimé</span>
          <strong>${money(profit)}</strong>
        </div>
      </div>
    `;
  }

  function buildReportText(report) {
    const payments = report.paymentTotals || {
      sales: emptyPaymentTotals(),
      expenses: emptyPaymentTotals(),
      salesTotal: Number(report.sales_total || 0),
      expensesTotal: Number(report.expenses_total || 0),
      salesCash: 0,
      expensesCash: 0,
      salesElectronic: 0,
      expensesElectronic: 0
    };

    const register = report.cashRegister || {};

    const opening = Number(register.opening_amount || 0);
    const expected = Number(register.expected_amount || 0);
    const counted = register.closing_amount ?? report.cash_counted;
    const difference = Number(
      register.difference ??
      report.cash_difference ??
      0
    );

    const sales = Number(payments.salesTotal || 0);
    const expenses = Number(payments.expensesTotal || 0);

    const profit = report.net_profit != null
      ? Number(report.net_profit)
      : sales - expenses;

    const date = formatReportDate(report.business_date);

    return [
      "SAMA BUSINESS",
      "RAPPORT JOURNALIER DE CAISSE",
      "--------------------------------",
      "Date : " + date,
      "Statut : CAISSE CLÔTURÉE",
      "",
      "RÉSUMÉ FINANCIER",
      "Chiffre d'affaires : " + money(sales),
      "Dépenses totales : " + money(expenses),
      "Bénéfice net estimé : " + money(profit),
      "",
      "DÉTAIL DES VENTES",
      "Espèces : " + money(payments.sales.cash),
      "Wave : " + money(payments.sales.wave),
      "Orange Money : " + money(payments.sales.orange_money),
      "Autres : " + money(payments.sales.other),
      "",
      "DÉTAIL DES DÉPENSES",
      "Espèces : " + money(payments.expenses.cash),
      "Wave : " + money(payments.expenses.wave),
      "Orange Money : " + money(payments.expenses.orange_money),
      "Autres : " + money(payments.expenses.other),
      "",
      "CONTRÔLE DE CAISSE",
      "Fond initial : " + money(opening),
      "Solde théorique : " + money(expected),
      "Montant compté : " +
        (counted != null ? money(counted) : "Non renseigné"),
      "Écart : " + money(difference),
      "",
      "Rapport généré par SAMA BUSINESS.",
      "Votre commerce, mieux organisé."
    ].join("\n");
  }

  // ==========================================================
  // RENVOI MANUEL D'UN RAPPORT PAR EMAIL
  // ==========================================================

  async function resendReportEmail(reportId, button) {
    if (!isOwner()) {
      alert("Seul le propriétaire peut renvoyer un rapport.");
      return;
    }

    if (!reportId) {
      alert("Identifiant du rapport introuvable.");
      return;
    }

    if (!currentBusinessId) {
      alert("Entreprise non identifiée.");
      return;
    }

    if (button) {
      button.disabled = true;
      button.textContent = "Envoi en cours...";
    }

    const message = $f("reportsMessage");

    try {
      if (message) {
        message.textContent = "Envoi du rapport par email...";
      }

      const { data, error } =
        await supabaseClient.functions.invoke(
          "send-cash-report",
          {
            body: {
              report_id: reportId
            }
          }
        );

            if (error) throw error;

      if (data?.skipped) {
        throw new Error(
          data.reason || "L'envoi du rapport a été ignoré."
        );
      }

      if (!data || data.success !== true) {
        throw new Error(
          data?.error || "L'envoi du rapport n'a pas été confirmé."
        );
      }

      await loadReports();
      if (message) {
        message.textContent =
          "Rapport envoyé avec succès par email.";
      }

    } catch (error) {
      console.error(
        "Erreur de renvoi du rapport :",
        error
      );

      await loadReports();

      if (message) {
        message.textContent =
          "Échec du renvoi : " +
          (error.message || "Erreur inconnue") +
          ". Vous pouvez réessayer.";
      }

    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Renvoyer par email";
      }
    }
  }

  // ==========================================================
  // AFFICHAGE DES RAPPORTS
  // ==========================================================

  function renderReports(reports) {
    const container = $f("reportsList");

    if (!container) return;

    if (!reports.length) {
      container.innerHTML =
        "<p>Aucun rapport enregistré pour le moment.</p>";
      return;
    }

    container.innerHTML = `
      <style>
        .sb-report-card {
          background: #ffffff;
          color: #24332e;
          border: 1px solid #e1e9e5;
          border-radius: 16px;
          padding: 18px;
          margin: 16px 0;
          box-shadow: 0 4px 16px rgba(18,60,50,.06);
          font-family: Arial, sans-serif;
        }

        .sb-report-header {
          background: #123c32;
          color: white;
          padding: 20px;
          margin: -18px -18px 18px;
          border-radius: 15px 15px 0 0;
        }

        .sb-report-brand {
          font-size: 22px;
          font-weight: 800;
          letter-spacing: 1px;
        }

        .sb-report-subtitle {
          font-size: 12px;
          opacity: .85;
          margin-top: 5px;
        }

        .sb-report-date {
          margin-top: 14px;
          font-size: 14px;
        }

        .sb-report-badge {
          display: inline-block;
          margin-top: 10px;
          padding: 6px 10px;
          background: #d9f4e5;
          color: #17623e;
          border-radius: 20px;
          font-size: 11px;
          font-weight: bold;
        }

        .sb-report-section {
          border: 1px solid #e8eeeb;
          border-radius: 11px;
          padding: 13px;
          margin: 13px 0;
        }

        .sb-report-section h4 {
          color: #123c32;
          font-size: 14px;
          margin: 0 0 12px;
        }

        .sb-report-line,
        .sb-report-total {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 8px 0;
          border-bottom: 1px solid #edf1ef;
          font-size: 13px;
        }

        .sb-report-line:last-child {
          border-bottom: none;
        }

        .sb-report-line strong,
        .sb-report-total strong {
          text-align: right;
        }

        .sb-report-total {
          margin-top: 7px;
          padding-top: 12px;
          border-top: 1px solid #dce7e1;
          border-bottom: none;
          font-weight: bold;
        }

        .sb-report-highlight {
          background: #f0f7f3;
          border-radius: 9px;
          padding: 13px;
          margin: 8px 0;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          font-size: 13px;
        }

        .sb-report-highlight strong {
          text-align: right;
        }

        .sb-report-profit {
          background: #123c32;
          color: #ffffff;
        }

        .sb-report-status {
          color: #18834e;
        }

        .sb-report-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 9px;
          margin-top: 17px;
        }

        .sb-report-actions a {
          flex: 1;
          min-width: 120px;
          box-sizing: border-box;
          text-align: center;
          text-decoration: none;
          padding: 12px 10px;
          border-radius: 9px;
          font-size: 13px;
          font-weight: bold;
        }

        .sb-report-whatsapp {
          background: #168b52;
          color: white;
        }

        .sb-report-email {
          background: #123c32;
          color: white;
        }

        .sb-report-resend {
          width: 100%;
          box-sizing: border-box;
          border: none;
          border-radius: 9px;
          padding: 13px 12px;
          background: #b45309;
          color: white;
          font-size: 13px;
          font-weight: bold;
          cursor: pointer;
          margin-top: 10px;
        }

        .sb-report-resend:disabled {
          opacity: .6;
          cursor: wait;
        }

        .sb-report-email-status {
          margin-top: 12px;
          padding: 10px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: bold;
        }

        .sb-report-email-failed {
          background: #fff2e8;
          color: #a34212;
        }

        .sb-report-email-sent {
          background: #e5f6ec;
          color: #17623e;
        }

        .sb-report-footer {
          text-align: center;
          color: #77847e;
          font-size: 11px;
          margin-top: 17px;
          border-top: 1px solid #e8eeeb;
          padding-top: 12px;
        }
      </style>

      ${reports.map(function (report) {
        const date = formatReportDate(report.business_date);

        const payments = report.paymentTotals || {
          sales: emptyPaymentTotals(),
          expenses: emptyPaymentTotals(),
          salesTotal: Number(report.sales_total || 0),
          expensesTotal: Number(report.expenses_total || 0),
          salesCash: 0,
          expensesCash: 0,
          salesElectronic: 0,
          expensesElectronic: 0
        };

        const shareText = buildReportText(report);

        const whatsappUrl =
          "https://wa.me/?text=" + encodeURIComponent(shareText);

        const emailSubject =
          "Rapport journalier de caisse - " + date;

        const emailUrl =
          "mailto:?subject=" +
          encodeURIComponent(emailSubject) +
          "&body=" +
          encodeURIComponent(shareText);

        const emailStatus = report.email_status || null;

        const failed = emailStatus === "failed";
        const sent = emailStatus === "sent";

        const resendButton =
          failed && isOwner()
            ? `
              <button
                type="button"
                class="sb-report-resend"
                data-resend-report="${escapeHTML(report.id)}"
              >
                Renvoyer par email
              </button>
            `
            : "";

        const emailStatusHTML = failed
          ? `
            <div class="sb-report-email-status sb-report-email-failed">
              Échec de l'envoi automatique par email.
              ${report.email_error
                ? "<br>" + escapeHTML(report.email_error)
                : ""}
            </div>
          `
          : sent
            ? `
              <div class="sb-report-email-status sb-report-email-sent">
                Email envoyé avec succès.
                ${report.email_sent_at
                  ? "<br>Envoyé le " +
                    escapeHTML(
                      new Date(report.email_sent_at).toLocaleString("fr-FR")
                    )
                  : ""}
              </div>
            `
            : "";

        return `
          <article class="sb-report-card">

            <div class="sb-report-header">
              <div class="sb-report-brand">SAMA BUSINESS</div>

              <div class="sb-report-subtitle">
                RAPPORT JOURNALIER DE CAISSE
              </div>

              <div class="sb-report-date">
                Journée du <strong>${escapeHTML(date)}</strong>
              </div>

              <span class="sb-report-badge">
                CAISSE CLÔTURÉE
              </span>
            </div>

            ${renderGeneralResult(report, payments)}

            ${renderPaymentDetails(
              "Détail des ventes par moyen de paiement",
              payments.sales
            )}

            ${renderPaymentDetails(
              "Détail des dépenses par moyen de paiement",
              payments.expenses
            )}

            ${renderCashDetails(report, payments)}

            ${emailStatusHTML}

            <div class="sb-report-actions">
              <a
                class="sb-report-whatsapp"
                href="${whatsappUrl}"
                target="_blank"
                rel="noopener noreferrer"
              >
                Partager WhatsApp
              </a>

              <a
                class="sb-report-email"
                href="${emailUrl}"
              >
                Envoyer par e-mail
              </a>
            </div>

            ${resendButton}

            <div class="sb-report-footer">
              Document généré par SAMA BUSINESS<br>
              Votre commerce, mieux organisé.
            </div>

          </article>
        `;
      }).join("")}
    `;

    // Un seul écouteur pour tous les boutons de renvoi.
    if (!container.dataset.resendListenerAttached) {
      container.addEventListener("click", function (event) {
        const button = event.target.closest(
          "[data-resend-report]"
        );

        if (!button) return;

        const reportId = button.getAttribute(
          "data-resend-report"
        );

        resendReportEmail(reportId, button);
      });

      container.dataset.resendListenerAttached = "true";
    }
  }

  // ==========================================================
  // CHARGEMENT ET RECONSTRUCTION DES RAPPORTS
  // ==========================================================

  async function loadReports() {
    const message = $f("reportsMessage");

    try {
      if (message) {
        message.textContent = "Chargement des rapports...";
      }

      const reports = await getDailyReports();

      const enrichedReports = reports.map(function (report) {
        const snapshot = report.snapshot || {};

        const storedSales =
          report.payment_totals ||
          snapshot.payment_totals ||
          {};

        const storedExpenses =
          report.expense_payment_totals ||
          snapshot.expense_payment_totals ||
          {};

        const sales = {
          ...emptyPaymentTotals(),
          cash: Number(storedSales.cash || 0),
          wave: Number(storedSales.wave || 0),
          orange_money: Number(storedSales.orange_money || 0),
          other: Number(storedSales.other || 0)
        };

        const expenses = {
          ...emptyPaymentTotals(),
          cash: Number(storedExpenses.cash || 0),
          wave: Number(storedExpenses.wave || 0),
          orange_money: Number(storedExpenses.orange_money || 0),
          other: Number(storedExpenses.other || 0)
        };

        const paymentTotals = {
          sales,
          expenses,
          salesTotal: Number(
            report.sales_total ?? snapshot.sales_total ?? 0
          ),
          expensesTotal: Number(
            report.expenses_total ?? snapshot.expenses_total ?? 0
          ),
          salesCash: sales.cash,
          expensesCash: expenses.cash,
          salesElectronic: electronicTotal(sales),
          expensesElectronic: electronicTotal(expenses)
        };

        const cashRegister = {
          opening_amount: Number(
            report.opening_amount ??
            snapshot.opening_amount ??
            0
          ),

          expected_amount: Number(
            report.cash_expected ??
            snapshot.cash_expected ??
            0
          ),

          closing_amount:
            report.cash_counted ??
            snapshot.cash_counted ??
            null,

          difference: Number(
            report.cash_difference ??
            snapshot.cash_difference ??
            0
          ),

          status: "closed"
        };

        return {
          ...report,
          paymentTotals,
          cashRegister
        };
      });

      renderReports(enrichedReports);

      if (message) {
        message.textContent = "";
      }

    } catch (error) {
      console.error("Erreur de chargement des rapports :", error);

      if (message) {
        message.textContent =
          "Impossible de charger les rapports : " + error.message;
      }
    }
  }

  // ==========================================================
  // FONCTIONS ACCESSIBLES DEPUIS APP.JS
  // ==========================================================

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
  app.resendReportEmail = resendReportEmail;

})(window.SamaFeatures);
