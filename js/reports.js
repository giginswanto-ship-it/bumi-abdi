/**
 * Sales Reports, Analytics, Transaction History & Simple Profit/Loss (Laba Rugi) Controller
 */

const EXPENSE_CATEGORIES = {
  bahan_baku: { label: 'Belanja Bahan Tambahan', icon: 'fa-basket-shopping', badge: 'bg-amber-100 text-amber-800' },
  gaji: { label: 'Gaji & Uang Makan Karyawan', icon: 'fa-users', badge: 'bg-blue-100 text-blue-800' },
  listrik_air_gas: { label: 'Listrik, Air & Gas LPG', icon: 'fa-bolt', badge: 'bg-orange-100 text-orange-800' },
  sewa: { label: 'Sewa Tempat', icon: 'fa-store', badge: 'bg-purple-100 text-purple-800' },
  kemasan: { label: 'Kemasan & Perlengkapan', icon: 'fa-box-open', badge: 'bg-teal-100 text-teal-800' },
  pemasaran: { label: 'Promosi & Pemasaran', icon: 'fa-bullhorn', badge: 'bg-pink-100 text-pink-800' },
  lainnya: { label: 'Biaya Operasional Lainnya', icon: 'fa-receipt', badge: 'bg-gray-100 text-gray-700' }
};

class ReportsController {
  constructor() {
    this.salesChart = null;
    this.plChart = null;
    this.activeSubTab = 'omset'; // 'omset' | 'laba-rugi'
    this.dateFilter = 'today'; // 'today', '7days', 'month', 'custom', 'all'
    this.customStartDate = this.getTodayStr();
    this.customEndDate = this.getTodayStr();
    this.expenseCategoryFilter = 'all';
    this.editingExpenseId = null;
    this.init();
  }

  getTodayStr() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  getLocalDateStr(isoOrDateStr) {
    if (!isoOrDateStr) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(isoOrDateStr).trim())) {
      return String(isoOrDateStr).trim();
    }
    const d = new Date(isoOrDateStr);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  formatDateId(dateStr) {
    if (!dateStr) return '-';
    const parts = String(dateStr).slice(0, 10).split('-');
    if (parts.length !== 3) return dateStr;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  formatSignedRupiah(amount) {
    const num = Math.round(Number(amount) || 0);
    if (num < 0) return `-Rp ${Math.abs(num).toLocaleString('id-ID')}`;
    return `Rp ${num.toLocaleString('id-ID')}`;
  }

  init() {
    const startInput = document.getElementById('report-start-date');
    const endInput = document.getElementById('report-end-date');
    if (startInput) startInput.value = this.customStartDate;
    if (endInput) endInput.value = this.customEndDate;

    this.initEventListeners();
    this.renderReports();

    store.subscribe((type) => {
      if (['ORDERS_UPDATED', 'MENU_UPDATED', 'EXPENSES_UPDATED', 'SETTINGS_UPDATED', 'DATABASE_SYNCED'].includes(type)) {
        this.renderReports();
      }
    });
  }

  initEventListeners() {
    const filterSelect = document.getElementById('report-date-filter');
    const startInput = document.getElementById('report-start-date');
    const endInput = document.getElementById('report-end-date');

    if (filterSelect) {
      filterSelect.addEventListener('change', (e) => {
        this.dateFilter = e.target.value;
        this.syncDateInputsWithPeriod();
        this.renderReports();
      });
    }

    if (startInput) {
      startInput.addEventListener('change', (e) => {
        this.customStartDate = e.target.value || this.getTodayStr();
        if (this.customEndDate < this.customStartDate) {
          this.customEndDate = this.customStartDate;
          if (endInput) endInput.value = this.customEndDate;
        }
        this.dateFilter = 'custom';
        if (filterSelect) filterSelect.value = 'custom';
        this.renderReports();
      });
    }

    if (endInput) {
      endInput.addEventListener('change', (e) => {
        this.customEndDate = e.target.value || this.getTodayStr();
        if (this.customStartDate > this.customEndDate) {
          this.customStartDate = this.customEndDate;
          if (startInput) startInput.value = this.customStartDate;
        }
        this.dateFilter = 'custom';
        if (filterSelect) filterSelect.value = 'custom';
        this.renderReports();
      });
    }
  }

  syncDateInputsWithPeriod() {
    const startInput = document.getElementById('report-start-date');
    const endInput = document.getElementById('report-end-date');
    const today = this.getTodayStr();
    if (this.dateFilter === 'today') {
      this.customStartDate = today;
      this.customEndDate = today;
    } else if (this.dateFilter === '7days') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      this.customStartDate = this.getLocalDateStr(d.toISOString());
      this.customEndDate = today;
    } else if (this.dateFilter === 'month') {
      this.customStartDate = today.slice(0, 7) + '-01';
      this.customEndDate = today;
    }
    if (startInput && this.dateFilter !== 'all') startInput.value = this.customStartDate;
    if (endInput && this.dateFilter !== 'all') endInput.value = this.customEndDate;
  }

  setTodayFilter() {
    const today = this.getTodayStr();
    this.dateFilter = 'today';
    this.customStartDate = today;
    this.customEndDate = today;
    const filterSelect = document.getElementById('report-date-filter');
    const startInput = document.getElementById('report-start-date');
    const endInput = document.getElementById('report-end-date');
    if (filterSelect) filterSelect.value = 'today';
    if (startInput) startInput.value = today;
    if (endInput) endInput.value = today;
    this.renderReports();
  }

  setSubTab(subtab) {
    this.activeSubTab = subtab === 'laba-rugi' ? 'laba-rugi' : 'omset';

    const panelOmset = document.getElementById('report-panel-omset');
    const panelPL = document.getElementById('report-panel-laba-rugi');
    const tabOmset = document.getElementById('report-subtab-omset');
    const tabPL = document.getElementById('report-subtab-laba-rugi');
    const navSubOmset = document.getElementById('nav-sub-omset');
    const navSubPL = document.getElementById('nav-sub-laba-rugi');

    const isPL = this.activeSubTab === 'laba-rugi';

    if (panelOmset) panelOmset.classList.toggle('hidden', isPL);
    if (panelPL) panelPL.classList.toggle('hidden', !isPL);

    if (tabOmset) {
      tabOmset.className = isPL
        ? 'flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 text-gray-600 hover:text-gray-900 hover:bg-white'
        : 'flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-2 bg-emerald-800 text-white shadow-sm';
    }
    if (tabPL) {
      tabPL.className = isPL
        ? 'flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-2 bg-emerald-800 text-white shadow-sm'
        : 'flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 text-gray-600 hover:text-gray-900 hover:bg-white';
    }

    if (navSubOmset) {
      navSubOmset.classList.toggle('bg-emerald-50', !isPL);
      navSubOmset.classList.toggle('text-emerald-900', !isPL);
    }
    if (navSubPL) {
      navSubPL.classList.toggle('bg-emerald-50', isPL);
      navSubPL.classList.toggle('text-emerald-900', isPL);
    }

    this.renderReports();
  }

  setExpenseCategoryFilter(cat) {
    this.expenseCategoryFilter = cat || 'all';
    this.renderProfitLoss();
  }

  getPeriodBounds() {
    const today = this.getTodayStr();
    if (this.dateFilter === 'today') {
      return { start: today, end: today, label: `Hari Ini (${this.formatDateId(today)})` };
    }
    if (this.dateFilter === '7days') {
      const d = new Date();
      d.setDate(d.getDate() - 6);
      const start = this.getLocalDateStr(d.toISOString());
      return { start, end: today, label: `7 Hari Terakhir (${this.formatDateId(start)} - ${this.formatDateId(today)})` };
    }
    if (this.dateFilter === 'month') {
      const start = today.slice(0, 7) + '-01';
      const now = new Date();
      const monthName = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      return { start, end: today, label: `Bulan ${monthName}` };
    }
    if (this.dateFilter === 'custom') {
      const start = this.customStartDate || today;
      const end = this.customEndDate || today;
      return {
        start: start <= end ? start : end,
        end: start <= end ? end : start,
        label: start === end ? this.formatDateId(start) : `${this.formatDateId(start)} - ${this.formatDateId(end)}`
      };
    }
    return { start: '0000-01-01', end: '9999-12-31', label: 'Semua Waktu' };
  }

  isDateInPeriod(dateStr) {
    if (this.dateFilter === 'all') return true;
    const normalized = this.getLocalDateStr(dateStr);
    if (!normalized) return false;
    const { start, end } = this.getPeriodBounds();
    return normalized >= start && normalized <= end;
  }

  getFilteredOrders() {
    const orders = store.getOrders();
    return orders.filter((order) => this.isDateInPeriod(order.createdAt));
  }

  getFilteredExpenses() {
    const expenses = store.getExpenses();
    return expenses
      .filter((exp) => this.isDateInPeriod(exp.date || exp.createdAt))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  renderReports() {
    const orders = this.getFilteredOrders();
    const paidOrders = orders.filter((o) => o.paymentStatus === 'paid' && o.status !== 'cancelled' && o.orderStatus !== 'CANCELLED');

    // KPI Calculations (Ringkasan Omset)
    const totalRevenue = paidOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    const totalTransactions = paidOrders.length;
    const totalItemsSold = paidOrders.reduce((sum, o) => sum + (o.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0), 0);
    const aov = totalTransactions > 0 ? Math.round(totalRevenue / totalTransactions) : 0;

    const kpiRev = document.getElementById('kpi-total-revenue');
    const kpiTx = document.getElementById('kpi-total-tx');
    const kpiItems = document.getElementById('kpi-total-items');
    const kpiAov = document.getElementById('kpi-aov');
    const omsetPeriodBadge = document.getElementById('omset-period-badge');

    if (kpiRev) kpiRev.innerText = Utils.formatRupiah(totalRevenue);
    if (kpiTx) kpiTx.innerText = `${totalTransactions} Transaksi`;
    if (kpiItems) kpiItems.innerText = `${totalItemsSold} Porsi`;
    if (kpiAov) kpiAov.innerText = Utils.formatRupiah(aov);
    if (omsetPeriodBadge) omsetPeriodBadge.innerText = this.getPeriodBounds().label;

    this.renderTransactionsTable(orders);
    this.renderTopSellingItems(paidOrders);

    if (this.activeSubTab === 'omset') {
      this.renderSalesChart(paidOrders);
    }

    // Always keep Profit & Loss calculations & DOM fresh
    this.renderProfitLoss(paidOrders);
  }

  // =========================================================================
  // SUB-MENU 2: LAPORAN KEUANGAN LABA RUGI SEDERHANA
  // =========================================================================
  computeProfitLossData(paidOrdersInput = null) {
    const orders = paidOrdersInput || this.getFilteredOrders().filter(
      (o) => o.paymentStatus === 'paid' && o.status !== 'cancelled' && o.orderStatus !== 'CANCELLED'
    );
    const menu = store.getMenu();
    const menuById = new Map(menu.map((m) => [m.id, m]));
    const menuByName = new Map(menu.map((m) => [(m.name || '').toLowerCase(), m]));

    let grossSales = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let totalService = 0;
    let totalCogs = 0;
    let missingCostItemsCount = 0;
    const itemBreakdown = {};

    orders.forEach((o) => {
      const itemsSubtotal = (o.items || []).reduce((s, it) => s + ((Number(it.price) || 0) * (Number(it.qty) || 0)), 0);
      grossSales += Number(o.subtotal) > 0 ? Number(o.subtotal) : itemsSubtotal;
      totalDiscount += Number(o.discount) || 0;
      totalTax += Number(o.tax) || 0;
      totalService += Number(o.service) || 0;

      (o.items || []).forEach((it) => {
        const qty = Number(it.qty) || 0;
        const unitPrice = Number(it.price) || 0;
        const menuRef = menuById.get(it.menuId || it.id) || menuByName.get((it.name || '').toLowerCase());
        const snapshotCost = Number(it.cost) || 0;
        const catalogCost = menuRef ? (Number(menuRef.cost) || 0) : 0;
        const unitCost = snapshotCost > 0 ? snapshotCost : catalogCost;

        const lineRev = unitPrice * qty;
        const lineCogs = unitCost * qty;
        totalCogs += lineCogs;

        const key = it.name || it.id || 'Menu';
        if (!itemBreakdown[key]) {
          itemBreakdown[key] = { name: key, qty: 0, revenue: 0, cogs: 0, profit: 0, missingCost: false };
        }
        itemBreakdown[key].qty += qty;
        itemBreakdown[key].revenue += lineRev;
        itemBreakdown[key].cogs += lineCogs;
        itemBreakdown[key].profit += (lineRev - lineCogs);
        if (unitCost === 0) itemBreakdown[key].missingCost = true;
      });
    });

    const itemsList = Object.values(itemBreakdown).sort((a, b) => b.revenue - a.revenue);
    missingCostItemsCount = itemsList.filter((i) => i.missingCost).length;

    const netRevenue = Math.max(0, grossSales - totalDiscount);
    const totalCashIn = netRevenue + totalTax + totalService;
    const grossProfit = netRevenue - totalCogs;
    const grossMarginPct = netRevenue > 0 ? Number(((grossProfit / netRevenue) * 100).toFixed(1)) : 0;
    const cogsRatioPct = netRevenue > 0 ? Number(((totalCogs / netRevenue) * 100).toFixed(1)) : 0;

    const expenses = this.getFilteredExpenses();
    const expenseByCategory = {};
    let totalExpenses = 0;

    expenses.forEach((exp) => {
      const amt = Number(exp.amount) || 0;
      totalExpenses += amt;
      const cat = EXPENSE_CATEGORIES[exp.category] ? exp.category : 'lainnya';
      expenseByCategory[cat] = (expenseByCategory[cat] || 0) + amt;
    });

    const netProfit = grossProfit - totalExpenses;
    const netMarginPct = netRevenue > 0 ? Number(((netProfit / netRevenue) * 100).toFixed(1)) : 0;

    return {
      period: this.getPeriodBounds(),
      paidOrderCount: orders.length,
      grossSales,
      totalDiscount,
      netRevenue,
      totalTax,
      totalService,
      totalCashIn,
      totalCogs,
      cogsRatioPct,
      grossProfit,
      grossMarginPct,
      expenses,
      expenseByCategory,
      totalExpenses,
      netProfit,
      netMarginPct,
      items: itemsList,
      missingCostItemsCount
    };
  }

  renderProfitLoss(paidOrdersInput = null) {
    const data = this.computeProfitLossData(paidOrdersInput);
    const settings = store.getSettings();

    // Update header badges
    const periodBadge = document.getElementById('pl-period-badge');
    const stmtSubtitle = document.getElementById('pl-statement-subtitle');
    if (periodBadge) periodBadge.innerText = data.period.label;
    if (stmtSubtitle) stmtSubtitle.innerText = `${settings.restoName || settings.name || 'AYAM GORENG KAMPUNG BUMI ABDI'} • Periode: ${data.period.label}`;

    // Update 4 KPI Cards
    const elNetRev = document.getElementById('pl-kpi-net-revenue');
    const elRevSub = document.getElementById('pl-kpi-revenue-sub');
    const elCogs = document.getElementById('pl-kpi-cogs');
    const elCogsSub = document.getElementById('pl-kpi-cogs-sub');
    const elExp = document.getElementById('pl-kpi-expenses');
    const elExpSub = document.getElementById('pl-kpi-expenses-sub');
    const elNetProfit = document.getElementById('pl-kpi-net-profit');
    const elNetCard = document.getElementById('pl-kpi-net-card');
    const elNetLabel = document.getElementById('pl-kpi-net-label');
    const elMarginBadge = document.getElementById('pl-kpi-margin-badge');
    const elNetSub = document.getElementById('pl-kpi-net-sub');

    if (elNetRev) elNetRev.innerText = Utils.formatRupiah(data.netRevenue);
    if (elRevSub) {
      elRevSub.innerText = data.totalDiscount > 0
        ? `Kotor ${Utils.formatRupiah(data.grossSales)} - Diskon ${Utils.formatRupiah(data.totalDiscount)}`
        : `${data.paidOrderCount} transaksi lunas`;
    }

    if (elCogs) elCogs.innerText = Utils.formatRupiah(data.totalCogs);
    if (elCogsSub) {
      elCogsSub.innerText = data.missingCostItemsCount > 0
        ? `${data.cogsRatioPct}% omset (${data.missingCostItemsCount} menu belum ada HPP)`
        : `${data.cogsRatioPct}% dari pendapatan bersih`;
    }

    if (elExp) elExp.innerText = Utils.formatRupiah(data.totalExpenses);
    if (elExpSub) elExpSub.innerText = `${data.expenses.length} catatan pengeluaran`;

    const isProfit = data.netProfit >= 0;
    if (elNetProfit) elNetProfit.innerText = this.formatSignedRupiah(data.netProfit);
    if (elNetLabel) elNetLabel.innerText = isProfit ? 'Laba Bersih' : 'Rugi Bersih';
    if (elMarginBadge) elMarginBadge.innerText = `Margin ${data.netMarginPct}%`;
    if (elNetSub) elNetSub.innerText = `Laba Kotor ${this.formatSignedRupiah(data.grossProfit)} (${data.grossMarginPct}%)`;

    if (elNetCard) {
      elNetCard.className = isProfit
        ? 'bg-emerald-50 p-4 rounded-2xl border-2 border-emerald-200 shadow-sm flex flex-col justify-between'
        : 'bg-rose-50 p-4 rounded-2xl border-2 border-rose-200 shadow-sm flex flex-col justify-between';
    }
    if (elNetLabel) {
      elNetLabel.className = isProfit
        ? 'text-xs font-extrabold text-emerald-800 uppercase tracking-wider'
        : 'text-xs font-extrabold text-rose-800 uppercase tracking-wider';
    }
    if (elNetProfit) {
      elNetProfit.className = isProfit
        ? 'font-extrabold text-xl sm:text-2xl text-emerald-900 mt-2'
        : 'font-extrabold text-xl sm:text-2xl text-rose-800 mt-2';
    }
    if (elMarginBadge) {
      elMarginBadge.className = isProfit
        ? 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900'
        : 'text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-200 text-rose-900';
    }
    if (elNetSub) {
      elNetSub.className = isProfit ? 'text-[10px] text-emerald-700 mt-1' : 'text-[10px] text-rose-700 mt-1';
    }

    this.renderProfitLossStatement(data);
    this.renderItemMarginList(data);
    this.renderExpensesTable(data.expenses);

    if (this.activeSubTab === 'laba-rugi') {
      this.renderProfitLossChart(data);
    }
  }

  renderProfitLossStatement(data) {
    const container = document.getElementById('pl-statement-body');
    if (!container) return;

    const expenseRows = Object.entries(EXPENSE_CATEGORIES)
      .filter(([key]) => (data.expenseByCategory[key] || 0) > 0)
      .map(([key, meta]) => `
        <div class="flex items-center justify-between py-1.5 pl-3 border-b border-dashed border-gray-100">
          <span class="text-gray-600 flex items-center gap-2">
            <i class="fa-solid ${meta.icon} text-gray-400 w-3.5 text-center"></i>
            ${meta.label}
          </span>
          <span class="font-semibold text-rose-700">(${Utils.formatRupiah(data.expenseByCategory[key])})</span>
        </div>
      `).join('');

    const isProfit = data.netProfit >= 0;

    container.innerHTML = `
      <!-- A. PENDAPATAN USAHA -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between font-extrabold text-emerald-950 bg-emerald-50/70 px-3 py-2 rounded-xl border border-emerald-100">
          <span>A. PENDAPATAN USAHA (OMSET)</span>
          <span class="text-[10px] font-bold text-emerald-700">${data.paidOrderCount} Nota Lunas</span>
        </div>
        <div class="flex items-center justify-between py-1.5 pl-3 border-b border-dashed border-gray-100">
          <span class="text-gray-600">Penjualan Kotor (Omset Menu)</span>
          <span class="font-bold text-gray-800">${Utils.formatRupiah(data.grossSales)}</span>
        </div>
        <div class="flex items-center justify-between py-1.5 pl-3 border-b border-dashed border-gray-100">
          <span class="text-gray-600">Potongan / Diskon Penjualan</span>
          <span class="font-semibold ${data.totalDiscount > 0 ? 'text-rose-600' : 'text-gray-400'}">
            ${data.totalDiscount > 0 ? `(${Utils.formatRupiah(data.totalDiscount)})` : 'Rp 0'}
          </span>
        </div>
        <div class="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-xl font-extrabold text-gray-900">
          <span>Total Pendapatan Bersih</span>
          <span class="text-emerald-800 text-sm">${Utils.formatRupiah(data.netRevenue)}</span>
        </div>
        ${(data.totalTax > 0 || data.totalService > 0) ? `
          <div class="text-[11px] text-gray-500 px-3 pt-0.5 flex justify-between">
            <span><i class="fa-solid fa-circle-info mr-1 text-blue-500"></i>Titipan Pajak PB1 & Service (di luar omset bersih):</span>
            <span class="font-semibold">${Utils.formatRupiah(data.totalTax + data.totalService)}</span>
          </div>
        ` : ''}
      </div>

      <!-- B. HARGA POKOK PENJUALAN (HPP) -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between font-extrabold text-amber-950 bg-amber-50/70 px-3 py-2 rounded-xl border border-amber-100">
          <span>B. HARGA POKOK PENJUALAN (HPP)</span>
          <span class="text-[10px] font-bold text-amber-700">${data.cogsRatioPct}% dari Pendapatan</span>
        </div>
        <div class="flex items-center justify-between py-1.5 pl-3 border-b border-dashed border-gray-100">
          <span class="text-gray-600">Total Modal / HPP Bahan Menu Terjual</span>
          <span class="font-bold text-orange-700">${data.totalCogs > 0 ? `(${Utils.formatRupiah(data.totalCogs)})` : 'Rp 0'}</span>
        </div>
        <div class="flex items-center justify-between py-2.5 px-3 bg-amber-50/50 border border-amber-200/70 rounded-xl font-extrabold text-gray-900">
          <div>
            <span>LABA KOTOR (Gross Profit)</span>
            <span class="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Margin ${data.grossMarginPct}%</span>
          </div>
          <span class="text-sm ${data.grossProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'}">${this.formatSignedRupiah(data.grossProfit)}</span>
        </div>
      </div>

      <!-- C. BEBAN / BIAYA OPERASIONAL -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between font-extrabold text-rose-950 bg-rose-50/70 px-3 py-2 rounded-xl border border-rose-100">
          <span>C. BEBAN / BIAYA OPERASIONAL</span>
          <span class="text-[10px] font-bold text-rose-700">${data.expenses.length} Item Pengeluaran</span>
        </div>
        ${expenseRows || `
          <div class="py-3 px-3 text-center text-gray-400 italic bg-gray-50/70 rounded-xl border border-dashed border-gray-200">
            Belum ada beban operasional dicatat pada periode ini.
            <button type="button" onclick="reports.openExpenseModal()" class="ml-1 text-emerald-800 font-bold hover:underline not-italic">+ Catat sekarang</button>
          </div>
        `}
        <div class="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-xl font-extrabold text-gray-900">
          <span>Total Beban Operasional</span>
          <span class="text-rose-700 text-sm">${data.totalExpenses > 0 ? `(${Utils.formatRupiah(data.totalExpenses)})` : 'Rp 0'}</span>
        </div>
      </div>

      <!-- D. LABA / RUGI BERSIH -->
      <div class="pt-2">
        <div class="p-4 rounded-2xl border-2 ${isProfit ? 'bg-emerald-900 border-emerald-950 text-white' : 'bg-rose-700 border-rose-900 text-white'} flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-md">
          <div>
            <p class="text-[10px] uppercase tracking-wider font-bold ${isProfit ? 'text-emerald-200' : 'text-rose-200'}">
              D. HASIL AKHIR PERIODE (${this.escapeHtml(data.period.label)})
            </p>
            <h4 class="font-extrabold text-base mt-0.5">
              ${isProfit ? 'LABA BERSIH (NET PROFIT)' : 'RUGI BERSIH (NET LOSS)'}
            </h4>
          </div>
          <div class="text-left sm:text-right">
            <p class="font-black text-2xl leading-tight ${isProfit ? 'text-amber-300' : 'text-white'}">${this.formatSignedRupiah(data.netProfit)}</p>
            <span class="inline-block mt-1 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-white/15">
              Net Profit Margin: ${data.netMarginPct}%
            </span>
          </div>
        </div>
      </div>

      ${data.missingCostItemsCount > 0 ? `
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-[11px] text-amber-900">
          <i class="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5"></i>
          <div>
            <strong>Tips Akurasi HPP:</strong> Terdapat <strong>${data.missingCostItemsCount} menu</strong> terjual yang harga modalnya (HPP) masih Rp 0.
            Lengkapi kolom <em>Harga Modal / HPP</em> di tab <button type="button" onclick="switchView('menu')" class="underline font-bold">Kelola Menu</button> agar perhitungan Laba Kotor semakin akurat.
          </div>
        </div>
      ` : ''}
    `;
  }

  renderProfitLossChart(data) {
    const canvas = document.getElementById('pl-chart-canvas');
    if (!canvas || !window.Chart) return;

    if (this.plChart) {
      this.plChart.destroy();
    }

    const ctx = canvas.getContext('2d');
    const netColor = data.netProfit >= 0 ? '#15803d' : '#be123c';

    this.plChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Pendapatan', 'HPP (Modal)', 'Beban Ops', data.netProfit >= 0 ? 'Laba Bersih' : 'Rugi Bersih'],
        datasets: [{
          label: 'Nominal (Rp)',
          data: [data.netRevenue, data.totalCogs, data.totalExpenses, data.netProfit],
          backgroundColor: ['#2C4E1A', '#ea580c', '#e11d48', netColor],
          borderRadius: 8,
          maxBarThickness: 46
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctxItem) => this.formatSignedRupiah(ctxItem.raw)
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (value) => {
                const abs = Math.abs(value);
                const sign = value < 0 ? '-' : '';
                if (abs >= 1000000) return `${sign}Rp ${(abs / 1000000).toFixed(1)}jt`;
                if (abs >= 1000) return `${sign}Rp ${Math.round(abs / 1000)}rb`;
                return `${sign}Rp ${abs}`;
              }
            }
          }
        }
      }
    });
  }

  renderItemMarginList(data) {
    const container = document.getElementById('pl-item-margin-list');
    if (!container) return;

    if (!data.items || data.items.length === 0) {
      container.innerHTML = '<p class="text-xs text-gray-400 py-6 text-center">Belum ada penjualan menu pada periode ini.</p>';
      return;
    }

    container.innerHTML = data.items.map((it) => {
      const marginPct = it.revenue > 0 ? Math.round((it.profit / it.revenue) * 100) : 0;
      return `
        <div class="p-2.5 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between gap-2 text-xs">
          <div class="min-w-0">
            <p class="font-bold text-gray-800 truncate">${this.escapeHtml(it.name)}</p>
            <div class="flex flex-wrap items-center gap-2 text-[10px] text-gray-500 mt-0.5">
              <span>${it.qty} porsi</span>
              <span>• Omset ${Utils.formatRupiah(it.revenue)}</span>
              <span>• HPP ${Utils.formatRupiah(it.cogs)}</span>
              ${it.missingCost ? '<span class="text-amber-700 font-bold bg-amber-100 px-1.5 rounded">HPP Rp 0</span>' : ''}
            </div>
          </div>
          <div class="text-right flex-shrink-0">
            <p class="font-extrabold ${it.profit >= 0 ? 'text-emerald-800' : 'text-rose-700'}">${this.formatSignedRupiah(it.profit)}</p>
            <span class="text-[10px] font-bold text-gray-400">Margin ${marginPct}%</span>
          </div>
        </div>
      `;
    }).join('');
  }

  renderExpensesTable(expensesList) {
    const tbody = document.getElementById('pl-expenses-table-body');
    if (!tbody) return;

    const filtered = this.expenseCategoryFilter === 'all'
      ? expensesList
      : expensesList.filter((e) => (e.category || 'lainnya') === this.expenseCategoryFilter);

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="py-8 text-center text-gray-400 text-xs">
            Belum ada catatan pengeluaran pada periode & kategori ini.
          </td>
        </tr>
      `;
      return;
    }

    const methodLabels = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS' };

    tbody.innerHTML = filtered.map((exp) => {
      const cat = EXPENSE_CATEGORIES[exp.category] || EXPENSE_CATEGORIES.lainnya;
      return `
        <tr class="hover:bg-gray-50 border-b border-gray-100 text-xs">
          <td class="px-4 py-3 font-mono font-semibold text-gray-600 whitespace-nowrap">${this.formatDateId(exp.date || exp.createdAt)}</td>
          <td class="px-4 py-3 whitespace-nowrap">
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${cat.badge}">
              <i class="fa-solid ${cat.icon} text-[10px]"></i>
              ${cat.label}
            </span>
          </td>
          <td class="px-4 py-3">
            <p class="font-bold text-gray-800">${this.escapeHtml(exp.description)}</p>
            ${exp.notes ? `<p class="text-[11px] text-gray-400 mt-0.5">${this.escapeHtml(exp.notes)}</p>` : ''}
          </td>
          <td class="px-4 py-3 text-gray-600 font-semibold whitespace-nowrap">${methodLabels[exp.paymentMethod] || this.escapeHtml(exp.paymentMethod || 'Tunai')}</td>
          <td class="px-4 py-3 font-extrabold text-rose-700 text-right whitespace-nowrap">${Utils.formatRupiah(exp.amount)}</td>
          <td class="px-4 py-3 text-center whitespace-nowrap">
            <div class="flex items-center justify-center gap-1">
              <button type="button" onclick="reports.openExpenseModal('${exp.id}')" class="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg" title="Edit Pengeluaran">
                <i class="fa-regular fa-pen-to-square"></i>
              </button>
              <button type="button" onclick="reports.deleteExpense('${exp.id}')" class="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg" title="Hapus Pengeluaran">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  openExpenseModal(editId = null) {
    this.editingExpenseId = editId;
    const modal = document.getElementById('expense-modal');
    const form = document.getElementById('expense-form');
    const titleEl = document.getElementById('expense-modal-title');
    if (!modal || !form) return;

    form.reset();

    if (editId) {
      const exp = store.getExpenses().find((e) => e.id === editId);
      if (!exp) return;
      if (titleEl) titleEl.innerText = 'Edit Catatan Pengeluaran';
      document.getElementById('expense-form-date').value = this.getLocalDateStr(exp.date || exp.createdAt) || this.getTodayStr();
      document.getElementById('expense-form-method').value = exp.paymentMethod || 'cash';
      document.getElementById('expense-form-category').value = exp.category || 'lainnya';
      document.getElementById('expense-form-desc').value = exp.description || '';
      document.getElementById('expense-form-amount').value = exp.amount || '';
      document.getElementById('expense-form-notes').value = exp.notes || '';
    } else {
      if (titleEl) titleEl.innerText = 'Catat Pengeluaran Operasional';
      document.getElementById('expense-form-date').value = this.getTodayStr();
      document.getElementById('expense-form-method').value = 'cash';
      document.getElementById('expense-form-category').value = 'bahan_baku';
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    setTimeout(() => {
      const descEl = document.getElementById('expense-form-desc');
      if (descEl) descEl.focus();
    }, 50);
  }

  closeExpenseModal() {
    const modal = document.getElementById('expense-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    this.editingExpenseId = null;
  }

  saveExpense(e) {
    e.preventDefault();
    const date = document.getElementById('expense-form-date').value || this.getTodayStr();
    const paymentMethod = document.getElementById('expense-form-method').value || 'cash';
    const category = document.getElementById('expense-form-category').value || 'lainnya';
    const description = document.getElementById('expense-form-desc').value.trim();
    const amount = Math.round(Number(document.getElementById('expense-form-amount').value) || 0);
    const notes = document.getElementById('expense-form-notes').value.trim();

    if (!description || amount <= 0) {
      alert('Mohon isi keterangan dan nominal pengeluaran yang valid!');
      return;
    }

    const payload = { date, paymentMethod, category, description, amount, notes };
    if (this.editingExpenseId) {
      store.updateExpense(this.editingExpenseId, payload);
      if (window.pos && pos.showToast) pos.showToast('Catatan pengeluaran berhasil diperbarui!', 'success');
    } else {
      store.addExpense(payload);
      if (window.pos && pos.showToast) pos.showToast('Pengeluaran berhasil dicatat ke Laba Rugi!', 'success');
    }

    this.closeExpenseModal();
    this.renderReports();
  }

  deleteExpense(id) {
    const exp = store.getExpenses().find((e) => e.id === id);
    if (!exp) return;
    if (confirm(`Hapus catatan pengeluaran "${exp.description}" senilai ${Utils.formatRupiah(exp.amount)}?`)) {
      store.deleteExpense(id);
      if (window.pos && pos.showToast) pos.showToast('Catatan pengeluaran dihapus.', 'default');
      this.renderReports();
    }
  }

  exportProfitLossCSV() {
    const data = this.computeProfitLossData();
    const settings = store.getSettings();
    const restoName = settings.restoName || settings.name || 'AYAM GORENG KAMPUNG BUMI ABDI';

    const rows = [
      ['LAPORAN KEUANGAN LABA RUGI SEDERHANA'],
      ['Usaha', `"${restoName}"`],
      ['Periode', `"${data.period.label}"`],
      ['Tanggal Cetak', `"${new Date().toLocaleString('id-ID')}"`],
      [],
      ['Komponen Keuangan', 'Keterangan', 'Nominal (Rp)'],
      ['A. PENDAPATAN USAHA', '', ''],
      ['Penjualan Kotor (Omset Menu)', `${data.paidOrderCount} Transaksi Lunas`, data.grossSales],
      ['Potongan / Diskon Penjualan', '', -data.totalDiscount],
      ['Total Pendapatan Bersih', '', data.netRevenue],
      [],
      ['B. HARGA POKOK PENJUALAN (HPP)', '', ''],
      ['Total Modal / HPP Bahan Menu Terjual', `${data.cogsRatioPct}% dari Pendapatan`, -data.totalCogs],
      ['LABA KOTOR (Gross Profit)', `Margin ${data.grossMarginPct}%`, data.grossProfit],
      [],
      ['C. BEBAN / BIAYA OPERASIONAL', '', '']
    ];

    Object.entries(EXPENSE_CATEGORIES).forEach(([key, meta]) => {
      const val = data.expenseByCategory[key] || 0;
      if (val > 0) {
        rows.push([`"${meta.label}"`, '', -val]);
      }
    });

    rows.push(['Total Beban Operasional', `${data.expenses.length} Catatan`, -data.totalExpenses]);
    rows.push([]);
    rows.push([
      data.netProfit >= 0 ? 'D. LABA BERSIH (NET PROFIT)' : 'D. RUGI BERSIH (NET LOSS)',
      `Net Margin ${data.netMarginPct}%`,
      data.netProfit
    ]);

    if (data.expenses.length > 0) {
      rows.push([]);
      rows.push(['RINCIAN CATATAN PENGELUARAN OPERASIONAL']);
      rows.push(['Tanggal', 'Kategori', 'Keterangan', 'Metode', 'Nominal (Rp)', 'Catatan']);
      data.expenses.forEach((exp) => {
        const cat = (EXPENSE_CATEGORIES[exp.category] || EXPENSE_CATEGORIES.lainnya).label;
        rows.push([
          exp.date || this.getLocalDateStr(exp.createdAt),
          `"${cat}"`,
          `"${(exp.description || '').replace(/"/g, '""')}"`,
          exp.paymentMethod || 'cash',
          exp.amount || 0,
          `"${(exp.notes || '').replace(/"/g, '""')}"`
        ]);
      });
    }

    const csvString = '\uFEFF' + rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_Laba_Rugi_Bumi_Abdi_${this.getTodayStr()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  printProfitLossReport() {
    const data = this.computeProfitLossData();
    const settings = store.getSettings();
    const restoName = settings.restoName || settings.name || 'AYAM GORENG KAMPUNG BUMI ABDI';
    const isProfit = data.netProfit >= 0;

    const reportMarkup = `
      <div class="a4-sheet">
        <div class="header">
          <h2>${this.escapeHtml(restoName)}</h2>
          ${settings.address ? `<p class="sub">${this.escapeHtml(settings.address)}${settings.phone ? ' • Telp: ' + this.escapeHtml(settings.phone) : ''}</p>` : ''}
          <h3>LAPORAN KEUANGAN LABA RUGI SEDERHANA</h3>
          <p class="meta">Periode: <strong>${this.escapeHtml(data.period.label)}</strong> &nbsp;•&nbsp; Dicetak: ${new Date().toLocaleString('id-ID')}</p>
        </div>

        <table class="pl-table">
          <tbody>
            <tr class="sec-a">
              <td colspan="2">A. PENDAPATAN USAHA (${data.paidOrderCount} Transaksi Lunas)</td>
            </tr>
            <tr class="row-item">
              <td class="indent">Penjualan Kotor (Omset Menu)</td>
              <td class="amt bold">${Utils.formatRupiah(data.grossSales)}</td>
            </tr>
            <tr class="row-item">
              <td class="indent">Potongan / Diskon Penjualan</td>
              <td class="amt red">${data.totalDiscount > 0 ? `(${Utils.formatRupiah(data.totalDiscount)})` : 'Rp 0'}</td>
            </tr>
            <tr class="row-sub">
              <td>Total Pendapatan Bersih</td>
              <td class="amt green">${Utils.formatRupiah(data.netRevenue)}</td>
            </tr>

            <tr class="sec-b">
              <td colspan="2">B. HARGA POKOK PENJUALAN (HPP)</td>
            </tr>
            <tr class="row-item">
              <td class="indent">Total Modal / HPP Menu Terjual (${data.cogsRatioPct}%)</td>
              <td class="amt orange">${data.totalCogs > 0 ? `(${Utils.formatRupiah(data.totalCogs)})` : 'Rp 0'}</td>
            </tr>
            <tr class="row-gross">
              <td>LABA KOTOR (Gross Profit • Margin ${data.grossMarginPct}%)</td>
              <td class="amt">${this.formatSignedRupiah(data.grossProfit)}</td>
            </tr>

            <tr class="sec-c">
              <td>C. TOTAL BEBAN / BIAYA OPERASIONAL</td>
              <td class="amt red">${data.totalExpenses > 0 ? `(${Utils.formatRupiah(data.totalExpenses)})` : 'Rp 0'}</td>
            </tr>

            <tr class="row-final ${isProfit ? 'profit' : 'loss'}">
              <td>D. ${isProfit ? 'LABA SEBELUM PAJAK' : 'RUGI SEBELUM PAJAK'} • Margin ${data.netMarginPct}%</td>
              <td class="amt">${this.formatSignedRupiah(data.netProfit)}</td>
            </tr>
          </tbody>
        </table>

        <div class="signatures">
          <div class="sig-box">
            <p>Disusun Oleh,</p>
            <div class="sig-space"></div>
            <p class="sig-line">Kasir / Admin Keuangan</p>
          </div>
          <div class="sig-box">
            <p>Mengetahui,</p>
            <div class="sig-space"></div>
            <p class="sig-line">Pemilik / Pimpinan Resto</p>
          </div>
        </div>
      </div>
    `;

    const fullDoc = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Laporan Laba Rugi - ${this.escapeHtml(restoName)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #111827;
      font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif;
      font-size: 12pt;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .a4-sheet {
      width: 100%;
      max-width: 180mm;
      margin: 0 auto;
    }
    .header {
      text-align: center;
      border-bottom: 2.5px solid #064e3b;
      padding-bottom: 12px;
      margin-bottom: 20px;
    }
    .header h2 {
      margin: 0;
      font-size: 17pt;
      font-weight: 800;
      color: #064e3b;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .header .sub {
      margin: 4px 0 0;
      font-size: 9.5pt;
      color: #4b5563;
    }
    .header h3 {
      margin: 12px 0 4px;
      font-size: 13.5pt;
      font-weight: 800;
      letter-spacing: 0.6px;
      color: #111827;
    }
    .header .meta {
      margin: 0;
      font-size: 10pt;
      color: #374151;
    }
    .pl-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 32px;
      font-size: 11pt;
    }
    .pl-table td {
      padding: 9px 12px;
    }
    .pl-table .indent {
      padding-left: 28px;
    }
    .pl-table .amt {
      text-align: right;
      white-space: nowrap;
    }
    .pl-table .bold { font-weight: 600; }
    .pl-table .green { color: #065f46; }
    .pl-table .red { color: #b91c1c; }
    .pl-table .orange { color: #c2410c; }
    .pl-table .sec-a td {
      background: #ecfdf5;
      color: #065f46;
      font-weight: 800;
      padding-top: 10px;
      padding-bottom: 10px;
    }
    .pl-table .sec-b td {
      background: #fffbeb;
      color: #92400e;
      font-weight: 800;
      padding-top: 10px;
      padding-bottom: 10px;
    }
    .pl-table .sec-c td {
      background: #fff1f2;
      color: #9f1239;
      font-weight: 800;
      border-bottom: 1px solid #d1d5db;
      padding-top: 11px;
      padding-bottom: 11px;
    }
    .pl-table .row-item td {
      border-bottom: 1px dashed #e5e7eb;
    }
    .pl-table .row-sub td {
      background: #f9fafb;
      font-weight: 800;
      border-bottom: 1px solid #d1d5db;
    }
    .pl-table .row-gross td {
      background: #fef3c7;
      font-weight: 800;
      border-bottom: 1px solid #d1d5db;
    }
    .pl-table .row-final td {
      color: #ffffff;
      font-weight: 900;
      font-size: 12.5pt;
      padding: 13px 12px;
    }
    .pl-table .row-final.profit td { background: #064e3b; }
    .pl-table .row-final.loss td { background: #9f1239; }
    .signatures {
      display: flex;
      justify-content: space-between;
      margin-top: 44px;
      font-size: 10.5pt;
      text-align: center;
      page-break-inside: avoid;
    }
    .sig-box { width: 65mm; }
    .sig-box p { margin: 0; }
    .sig-space { height: 22mm; }
    .sig-line {
      border-top: 1px solid #374151;
      padding-top: 5px;
      font-weight: 700;
    }
  </style>
</head>
<body>${reportMarkup}</body>
</html>`;

    // Print via dedicated isolated A4 iframe so thermal 58mm/80mm settings never interfere
    const oldFrame = document.getElementById('a4-pl-print-frame');
    if (oldFrame) oldFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'a4-pl-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow.document;
    frameDoc.open();
    frameDoc.write(fullDoc);
    frameDoc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch {
        window.print();
      }
      setTimeout(() => iframe.remove(), 1500);
    }, 150);
  }

  // =========================================================================
  // SUB-MENU 1: RINGKASAN OMSET & RIWAYAT TRANSAKSI (EXISTING)
  // =========================================================================
  renderTransactionsTable(orders) {
    const tableBody = document.getElementById('report-transactions-table-body');
    if (!tableBody) return;

    if (orders.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-gray-400">Tidak ada riwayat transaksi pada periode ini.</td></tr>`;
      return;
    }

    tableBody.innerHTML = orders.map((order) => `
      <tr class="hover:bg-gray-50 border-b border-gray-100 text-xs">
        <td class="px-4 py-3 font-mono font-bold text-gray-800">${this.escapeHtml(order.id)}</td>
        <td class="px-4 py-3 text-gray-500">${Utils.formatDateTime(order.createdAt)}</td>
        <td class="px-4 py-3 font-semibold text-gray-800">${this.escapeHtml(order.tableNumber)} <span class="text-gray-400">(${this.escapeHtml(order.customerName)})</span></td>
        <td class="px-4 py-3">${Utils.getStatusBadge(order.status)}</td>
        <td class="px-4 py-3">${Utils.getPaymentBadge(order.paymentStatus, order.paymentMethod)}</td>
        <td class="px-4 py-3 font-extrabold text-emerald-800 text-right">${Utils.formatRupiah(order.total)}</td>
        <td class="px-4 py-3 text-center">
          <div class="flex items-center justify-center gap-1.5">
            <button onclick="pos.showReceiptModal(store.getOrders().find(o => o.id === '${order.id}'))" class="p-1.5 text-gray-600 hover:text-emerald-800 hover:bg-emerald-50 rounded" title="Lihat Struk">
              <i class="fa-solid fa-receipt"></i>
            </button>
            ${order.paymentStatus === 'unpaid' ? `
              <button onclick="reports.markPaidModal('${order.id}')" class="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[10px] font-bold">
                Lunasi
              </button>
            ` : ''}
            ${order.status !== 'cancelled' ? `
              <button onclick="reports.voidOrder('${order.id}')" class="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded" title="Batalkan / Void Transaksi">
                <i class="fa-solid fa-ban"></i>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `).join('');
  }

  voidOrder(orderId) {
    if (confirm(`Apakah Anda yakin ingin membatalkan (VOID) nota ${orderId}? Data omset akan otomatis disesuaikan.`)) {
      store.updateOrderStatus(orderId, 'cancelled');
      pos.showToast(`Nota ${orderId} telah dibatalkan (VOID)`, 'default');
      this.renderReports();
    }
  }

  renderTopSellingItems(paidOrders) {
    const container = document.getElementById('top-selling-items-container');
    if (!container) return;

    const itemCounts = {};
    paidOrders.forEach((o) => {
      (o.items || []).forEach((item) => {
        if (!itemCounts[item.name]) {
          itemCounts[item.name] = { qty: 0, revenue: 0, image: item.image };
        }
        itemCounts[item.name].qty += item.qty;
        itemCounts[item.name].revenue += item.price * item.qty;
      });
    });

    const sorted = Object.entries(itemCounts)
      .sort((a, b) => b[1].qty - a[1].qty)
      .slice(0, 5);

    if (sorted.length === 0) {
      container.innerHTML = '<p class="text-xs text-gray-400 py-4 text-center">Belum ada penjualan tercatat</p>';
      return;
    }

    container.innerHTML = sorted.map(([name, data], idx) => `
      <div class="flex items-center justify-between p-2.5 bg-gray-50 rounded-xl">
        <div class="flex items-center gap-3">
          <span class="w-6 h-6 rounded-full ${idx === 0 ? 'bg-amber-400 text-emerald-950' : 'bg-gray-200 text-gray-700'} font-black text-xs flex items-center justify-center">
            ${idx + 1}
          </span>
          <div>
            <p class="font-bold text-gray-800 text-xs">${this.escapeHtml(name)}</p>
            <p class="text-[10px] text-gray-500">${data.qty} Porsi terjual</p>
          </div>
        </div>
        <span class="font-bold text-xs text-emerald-800">${Utils.formatRupiah(data.revenue)}</span>
      </div>
    `).join('');
  }

  renderSalesChart(paidOrders) {
    const canvas = document.getElementById('sales-chart-canvas');
    if (!canvas || !window.Chart) return;

    const labels = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'];
    const dataPoints = [0, 0, 0, 0, 0, 0, 0, 0];

    paidOrders.forEach((order) => {
      const h = new Date(order.createdAt).getHours();
      if (h < 10) dataPoints[0] += order.total;
      else if (h < 12) dataPoints[1] += order.total;
      else if (h < 14) dataPoints[2] += order.total;
      else if (h < 16) dataPoints[3] += order.total;
      else if (h < 18) dataPoints[4] += order.total;
      else if (h < 20) dataPoints[5] += order.total;
      else if (h < 22) dataPoints[6] += order.total;
      else dataPoints[7] += order.total;
    });

    if (this.salesChart) {
      this.salesChart.destroy();
    }

    const ctx = canvas.getContext('2d');
    this.salesChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Omset Penjualan (Rp)',
          data: dataPoints,
          borderColor: '#2C4E1A',
          backgroundColor: 'rgba(44, 78, 26, 0.12)',
          fill: true,
          tension: 0.35,
          pointBackgroundColor: '#C5882B',
          pointRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: {
              callback: (value) => 'Rp ' + (value >= 1000 ? (value / 1000) + 'k' : value)
            }
          }
        }
      }
    });
  }

  markPaidModal(orderId) {
    const orders = store.getOrders();
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;

    if (confirm(`Pelunasan untuk ${order.tableNumber} senilai ${Utils.formatRupiah(order.total)}?`)) {
      store.updateOrderPayment(orderId, 'cash', order.total, 0);
      pos.showToast(`Pesanan ${order.id} berhasil dilunasi!`, 'success');
      this.renderReports();
    }
  }

  exportCSV() {
    const orders = this.getFilteredOrders();
    if (orders.length === 0) {
      alert('Tidak ada data untuk diekspor.');
      return;
    }

    let csvContent = '\uFEFFID Transaksi,Waktu,Meja,Pelanggan,Tipe,Status,Metode Bayar,Subtotal,Diskon,Pajak,Total\n';

    orders.forEach((o) => {
      const row = [
        o.id,
        Utils.formatDateTime(o.createdAt),
        `"${o.tableNumber}"`,
        `"${o.customerName}"`,
        o.orderType,
        o.status,
        o.paymentMethod,
        o.subtotal,
        o.discount,
        o.tax,
        o.total
      ];
      csvContent += row.join(',') + '\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Laporan_Penjualan_Bumi_Abdi_${this.getTodayStr()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  printDailyClosingReport() {
    const orders = this.getFilteredOrders();
    const paidOrders = orders.filter((o) => o.paymentStatus === 'paid' && o.status !== 'cancelled');
    const settings = store.getSettings();

    const totalCash = paidOrders.filter((o) => o.paymentMethod === 'cash').reduce((s, o) => s + o.total, 0);
    const totalQRIS = paidOrders.filter((o) => o.paymentMethod === 'qris').reduce((s, o) => s + o.total, 0);
    const totalDebit = paidOrders.filter((o) => o.paymentMethod === 'debit' || o.paymentMethod === 'transfer').reduce((s, o) => s + o.total, 0);
    const grandTotal = paidOrders.reduce((s, o) => s + o.total, 0);

    const reportHtml = `
      <div id="receipt-container" class="receipt-80mm">
        <div class="text-center pb-2">
          <h3 class="font-extrabold text-base uppercase">${this.escapeHtml(settings.restoName || settings.name || 'BUMI ABDI')}</h3>
          <p class="text-xs font-bold">LAPORAN REKAP TUTUP KASIR (Z-REPORT)</p>
          <p class="text-[10px] text-gray-500">Tanggal: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}</p>
          <p class="text-[10px] text-gray-500">Waktu Cetak: ${new Date().toLocaleTimeString('id-ID')}</p>
        </div>

        <div class="receipt-double-divider"></div>

        <div class="text-xs space-y-1.5">
          <div class="flex justify-between"><span>Total Transaksi:</span><strong>${paidOrders.length} Nota</strong></div>
          <div class="flex justify-between"><span>Kas Masuk (Cash):</span><span>${Utils.formatRupiah(totalCash)}</span></div>
          <div class="flex justify-between"><span>Non-Tunai QRIS:</span><span>${Utils.formatRupiah(totalQRIS)}</span></div>
          <div class="flex justify-between"><span>Debit / Transfer:</span><span>${Utils.formatRupiah(totalDebit)}</span></div>
          
          <div class="receipt-divider"></div>
          <div class="flex justify-between font-extrabold text-sm">
            <span>TOTAL OMSET:</span>
            <span>${Utils.formatRupiah(grandTotal)}</span>
          </div>
        </div>

        <div class="receipt-divider"></div>
        <div class="text-center text-[10px] text-gray-500 pt-3">
          <p>Tanda Tangan Kasir / Supervisor</p>
          <br><br>
          <p>( _______________________ )</p>
        </div>
      </div>
    `;

    const printArea = document.getElementById('printable-receipt-area');
    if (printArea) {
      printArea.innerHTML = reportHtml;
      document.body.classList.add('printing-receipt');
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-receipt');
      }, 1000);
    }
  }
}

window.reports = new ReportsController();
