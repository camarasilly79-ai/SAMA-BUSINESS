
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
    return `
      <div class="report-payment-details">
        <strong>${title}</strong>

        ${PAYMENT_METHODS.map(method => `
          <p>
            ${PAYMENT_LABELS[method]} :
            ${money(totals[method] || 0)}
          </p>
        `).join("")}

        <p>
          <strong>Total : ${money(paymentTotal(totals))}</strong>
        </p>
      </div>
    `;
  }

  function renderElectronicDetails(title, totals) {
    return `
      <div class="report-payment-details">
        <strong>${title}</strong>

        <p>Wave : ${money(totals.wave)}</p>
        <p>Orange Money : ${money(totals.orange_money)}</p>
        <p>Autres : ${money(totals.other)}</p>

        <p>
          <strong>Total électronique :
          ${money(electronicTotal(totals))}</strong>
        </p>
      </div>
    `;
  }

  function renderCashDetails(report, payments) {
    const register = report.cashRegister;

    const opening = Number(register?.opening_amount || 0);
    const salesCash = Number(payments.salesCash || 0);
    const expensesCash = Number(payments.expensesCash || 0);

    const calculatedExpected = opening + salesCash - expensesCash;

    const expected = register?.expected_amount != null
      ? Number(register.expected_amount)
      : calculatedExpected;

    const difference = Number(
      register?.difference ??
      report.cash_difference ??
      0
    );

    const counted = register?.closing_amount ?? report.cash_counted;

    return `
      <div class="report-payment-details">
        <strong>Situation de la caisse en espèces</strong>

        <p>Fond initial : ${money(opening)}</p>
        <p>Ventes en espèces : ${money(salesCash)}</p>
        <p>Dépenses en espèces : ${money(expensesCash)}</p>

        <p>
          <strong>Solde théorique disponible :
          ${money(expected)}</strong>
        </p>

        ${counted != null ? `
          <p>Montant réellement compté : ${money(counted)}</p>
        ` : ""}

        <p>Écart de caisse : ${money(difference)}</p>

        <p>
          Statut :
          ${escapeHTML(register?.status || "Non renseigné")}
        </p>
      </div>
    `;
  }

  function renderGeneralResult(report, payments) {
    const sales = payments.salesTotal;
    const expenses = payments.expensesTotal;

    const profit = report.net_profit != null
      ? Number(report.net_profit)
      : sales - expenses;

    return `
      <div class="report-payment-details">
        <strong>Résultat général de la journée</strong>

        <p>Ventes en espèces : ${money(payments.salesCash)}</p>
        <p>Ventes électroniques : ${money(payments.salesElectronic)}</p>

        <p><strong>Chiffre d'affaires total : ${money(sales)}</strong></p>

        <p>Dépenses en espèces : ${money(payments.expensesCash)}</p>
        <p>Dépenses électroniques : ${money(payments.expensesElectronic)}</p>

        <p><strong>Dépenses totales : ${money(expenses)}</strong></p>

        <p><strong>Bénéfice net estimé : ${money(profit)}</strong></p>
      </div>
    `;
  }

  
function renderReports(reports) {
  const container = $f("reportsList");
  if (!container) return;

  if (!reports.length) {
    container.innerHTML = `
      <div style="
        padding:28px 18px;
        text-align:center;
        background:#ffffff;
        border:1px solid #e5ebe8;
        border-radius:14px;
        color:#64748b;
      ">
        <strong>Aucun rapport disponible</strong>
        <p>Les rapports apparaîtront ici après chaque fermeture de caisse.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = reports.map(function (report) {
    const date = escapeHTML(report.business_date);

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

    const sales = Number(payments.salesTotal || 0);
    const expenses = Number(payments.expensesTotal || 0);
    const profit = Number(report.net_profit || 0);

    const status = "Clôturée";

    return `
      <div class="record" style="
        background:#ffffff;
        border:1px solid #dfe8e3;
        border-radius:16px;
        padding:18px;
        margin-bottom:20px;
        box-shadow:0 3px 12px rgba(18,60,50,0.06);
        color:#26352f;
        overflow:hidden;
      ">

        <!-- EN-TÊTE -->
        <div style="
          display:flex;
          justify-content:space-between;
          align-items:center;
          gap:10px;
          flex-wrap:wrap;
          margin-bottom:18px;
        ">
          <div>
            <div style="
              font-size:12px;
              color:#718078;
              margin-bottom:5px;
            ">
              RAPPORT JOURNALIER
            </div>

            <div style="
              font-size:19px;
              font-weight:800;
              color:#123c32;
            ">
              Journée du ${date}
            </div>
          </div>

          <span style="
            background:#e6f4ec;
            color:#187044;
            padding:7px 12px;
            border-radius:30px;
            font-size:12px;
            font-weight:700;
          ">
            ✓ ${status}
          </span>
        </div>

        <!-- INDICATEURS FINANCIERS -->
        <div style="
          display:grid;
          grid-template-columns:repeat(auto-fit,minmax(135px,1fr));
          gap:10px;
          margin-bottom:22px;
        ">

          <div style="
            background:#edf6f1;
            padding:14px;
            border-radius:12px;
          ">
            <div style="font-size:12px;color:#527063;">
              Chiffre d'affaires
            </div>
            <div style="
              font-size:19px;
              font-weight:800;
              color:#123c32;
              margin-top:7px;
              overflow-wrap:anywhere;
            ">
              ${money(sales)}
            </div>
          </div>

          <div style="
            background:#fff4ed;
            padding:14px;
            border-radius:12px;
          ">
            <div style="font-size:12px;color:#96634b;">
              Dépenses
            </div>
            <div style="
              font-size:19px;
              font-weight:800;
              color:#a64d22;
              margin-top:7px;
              overflow-wrap:anywhere;
            ">
              ${money(expenses)}
            </div>
          </div>

          <div style="
            background:#eaf1fa;
            padding:14px;
            border-radius:12px;
          ">
            <div style="font-size:12px;color:#526d91;">
              Bénéfice net
            </div>
            <div style="
              font-size:19px;
              font-weight:800;
              color:#24558b;
              margin-top:7px;
              overflow-wrap:anywhere;
            ">
              ${money(profit)}
            </div>
          </div>

        </div>

        <!-- PAIEMENTS ÉLECTRONIQUES -->
        <div style="
          border-top:1px solid #e5ebe8;
          padding-top:16px;
          margin-bottom:18px;
        ">
          <h3 style="
            font-size:16px;
            color:#123c32;
            margin:0 0 12px;
          ">
            Paiements électroniques
          </h3>

          ${renderElectronicDetails(
            "Détail des ventes électroniques",
            payments.sales
          )}

          ${renderElectronicDetails(
            "Détail des dépenses électroniques",
            payments.expenses
          )}
        </div>

        <!-- ESPÈCES -->
        <div style="
          border-top:1px solid #e5ebe8;
          padding-top:16px;
          margin-bottom:18px;
        ">
          <h3 style="
            font-size:16px;
            color:#123c32;
            margin:0 0 12px;
          ">
            Situation de la caisse en espèces
          </h3>

          ${renderCashDetails(report, payments)}
        </div>

        <!-- RÉSULTAT GÉNÉRAL -->
        <div style="
          border-top:1px solid #e5ebe8;
          padding-top:16px;
        ">
          ${renderGeneralResult(report, payments)}
        </div>

        <!-- PIED DE RAPPORT -->
        <div style="
          margin-top:20px;
          padding-top:12px;
          border-top:1px solid #e5ebe8;
          text-align:center;
          color:#87948d;
          font-size:11px;
        ">
          SAMA BUSINESS · Votre commerce, mieux organisé.
        </div>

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

      const salesElectronic =
        sales.wave + sales.orange_money + sales.other;

      const expensesElectronic =
        expenses.wave + expenses.orange_money + expenses.other;

      const paymentTotals = {
        sales,
        expenses,
        salesTotal: Number(report.sales_total || 0),
        expensesTotal: Number(report.expenses_total || 0),
        salesCash: sales.cash,
        expensesCash: expenses.cash,
        salesElectronic,
        expensesElectronic
      };

      const cashRegister = {
        opening_amount: Number(snapshot.opening_amount || 0),
        expected_amount: Number(
          report.cash_expected ?? snapshot.cash_expected ?? 0
        ),
        closing_amount: Number(
          report.cash_counted ?? snapshot.cash_counted ?? 0
        ),
        difference: Number(
          report.cash_difference ?? snapshot.cash_difference ?? 0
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

      renderReports(enrichedReports);

      if (message) message.textContent = "";
    } catch (error) {
      console.error("Erreur de chargement des rapports :", error);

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
  app.getDailyCashRegister = getDailyCashRegister;
  app.openRegister = openRegister;
  app.closeRegister = closeRegister;
  app.refreshRegister = refreshRegister;
  app.renderReports = renderReports;
  app.loadReports = loadReports;

})(window.SamaFeatures);

