
/* SAMA BUSINESS V1 - MODULE CAISSE ET RAPPORTS */

window.SamaFeatures = window.SamaFeatures || {};

(function (app) {
  "use strict";

  const $f = (id) => document.getElementById(id);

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

  function dateBoundaries() {
    const date = businessDate();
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

  async function getCashTotals() {
    if (!currentBusinessId) {
      throw new Error("Entreprise non identifiée.");
    }

    const { start, end } = dateBoundaries();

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

    const salesCash = (salesResult.data || [])
      .filter(item => item.payment_method === "cash")
      .reduce((sum, item) => sum + Number(item.total_amount || 0), 0);

    const expensesCash = (expensesResult.data || [])
      .filter(item => item.payment_method === "cash")
      .reduce((sum, item) => sum + Number(item.amount || 0), 0);

    return {
      salesCash,
      expensesCash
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
      const sales = money(report.sales_total);
      const expenses = money(report.expenses_total);
      const profit = money(report.net_profit);
      const difference = Number(report.cash_difference || 0);

      return `
        <div class="record">
          <strong>Journée du ${date}</strong>
          <p>Ventes : ${sales}</p>
          <p>Dépenses : ${expenses}</p>
          <p>Bénéfice net estimé : ${profit}</p>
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

      renderReports(reports);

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
  app.openRegister = openRegister;
  app.closeRegister = closeRegister;
  app.refreshRegister = refreshRegister;
  app.renderReports = renderReports;
  app.loadReports = loadReports;

})(window.SamaFeatures);

