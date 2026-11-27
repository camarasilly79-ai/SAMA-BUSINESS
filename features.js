

/* SAMA BUSINESS V1 - MODULE CAISSE ET RAPPORTS */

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

  function showMessage(id, message, error = false) {
    const element = $f(id);
    if (!element) return;

    element.textContent = message;
    element.style.color = error ? "#b42318" : "#1d765d";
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
      expensesCash: expenses.cash
    };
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
    return `
      <div class="report-payment-details">
        <strong>${title}</strong>
        ${PAYMENT_METHODS.map(method => `
          <p>
            ${PAYMENT_LABELS[method]} :
            ${money(totals[method] || 0)}
          </p>
        `).join("")}
        <p><strong>Total : ${money(paymentTotal(totals))}</strong></p>
      </div>
    `;
  }

  function renderReports(reports) {
    const container = $f("reportsList");
    if (!container) return;

    if (!reports.length) {
      container.innerHTML =
        "<p>Aucun rapport enregistré pour le moment.</p>";
      return;
    }

    container.innerHTML = reports.map(function (report) {
      const date = escapeHTML(report.business_date);

      const sales = report.paymentTotals
        ? report.paymentTotals.salesTotal
        : Number(report.sales_total || 0);

      const expenses = report.paymentTotals
        ? report.paymentTotals.expensesTotal
        : Number(report.expenses_total || 0);

      const profit = Number(report.net_profit || 0);
      const difference = Number(report.cash_difference || 0);

      const paymentDetails = report.paymentTotals
        ? `
          ${renderPaymentDetails(
            "Détail des ventes",
            report.paymentTotals.sales
          )}
          ${renderPaymentDetails(
            "Détail des dépenses",
            report.paymentTotals.expenses
          )}
        `
        : "";

      return `
        <div class="record">
          <strong>Journée du ${date}</strong>

          ${paymentDetails}

          <p>Chiffre d'affaires total : ${money(sales)}</p>
          <p>Total des dépenses : ${money(expenses)}</p>
          <p>Bénéfice net estimé : ${money(profit)}</p>
          <p>Écart de caisse : ${money(difference)}</p>
        </div>
      `;
    }).join("");
  }

  async function loadReports() {
    const message = $f("reportsMessage");

    try {
      if (message) {
        message.textContent = "Chargement des rapports...";
      }

      const reports = await getDailyReports();

      const enrichedReports = await Promise.all(
        reports.map(async function (report) {
          try {
            const paymentTotals = await getDailyPaymentTotals(
              report.business_date
            );

            return {
              ...report,
              paymentTotals
            };
          } catch (error) {
            console.error(
              "Erreur de détail du rapport :",
              report.business_date,
              error
            );

            return report;
          }
        })
      );

      renderReports(enrichedReports);

      if (message) message.textContent = "";
    } catch (error) {
      if (message) {
        message.textContent =
          "Impossible de charger les rapports : " + error.message;
      }
    }
  }

  app.money = money;
  app.businessDate = businessDate;
  app.getTodayRegister = getTodayRegister;
  app.getDailyReports = getDailyReports;
  app.getCashTotals = getCashTotals;
  app.getDailyPaymentTotals = getDailyPaymentTotals;
  app.openRegister = openRegister;
  app.closeRegister = closeRegister;
  app.refreshRegister = refreshRegister;
  app.renderReports = renderReports;
  app.loadReports = loadReports;

})(window.SamaFeatures);
