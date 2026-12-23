/**
 * Panel Kasir Controller (/kasir)
 * Real-time confirmation of MENUNGGU_BAYAR orders, daily queue issuance, and thermal receipt printing
 */

class KasirApp {
  constructor() {
    this.orders = [];
    this.restaurant = {};
    this.queueState = null;
    this.searchQuery = '';
    this.selectedOrder = null;
    this.selectedMethod = 'cash';
    this.knownPendingIds = new Set();
    this.initialLoaded = false;

    this.init();
  }

  async init() {
    this.startClock();
    document.getElementById('kasir-search').addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.render();
    });

    await this.loadRestaurantInfo();
    await this.fetchOrders();
    this.connectSSE();
    setInterval(() => this.fetchOrders(), 4000);
  }

  startClock() {
    const tick = () => {
      const now = new Date();
      const dateEl = document.getElementById('kasir-date');
      const clockEl = document.getElementById('kasir-clock');
      if (dateEl) dateEl.textContent = now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
      if (clockEl) clockEl.textContent = now.toLocaleTimeString('id-ID') + ' WIB';
    };
    tick();
    setInterval(tick, 1000);
  }

  applyRestaurantSettings(resto) {
    if (!resto || typeof resto !== 'object') return;
    this.restaurant = resto;
    const name = resto.name || resto.restoName || 'BUMI ABDI RESTO';
    document.title = `Panel Kasir - ${name}`;
    if (resto.printerWidth) {
      localStorage.setItem('bumi_abdi_printer_width', resto.printerWidth);
    }
  }

  async loadRestaurantInfo() {
    try {
      const res = await fetch('/api/server-info', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        this.applyRestaurantSettings(data.restaurant || {});
      }
    } catch {}
  }

  async fetchOrders() {
    try {
      const res = await fetch('/api/orders?scope=kasir', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      this.orders = Array.isArray(data.orders) ? data.orders : [];
      this.queueState = data.queueState || null;

      const pending = this.orders.filter((o) => o.orderStatus === 'MENUNGGU_BAYAR');
      if (this.initialLoaded) {
        for (const p of pending) {
          if (!this.knownPendingIds.has(p.id)) {
            this.playChime();
            this.showToast(`Tagihan baru: ${p.tableNumber} (${p.orderCode || p.id})`);
            break;
          }
        }
      }
      this.knownPendingIds = new Set(pending.map((p) => p.id));
      this.initialLoaded = true;

      this.render();
    } catch {}
  }

  connectSSE() {
    if (!('EventSource' in window)) return;
    try {
      const es = new EventSource('/api/events');
      ['ORDER_CREATED', 'ORDER_CONFIRMED', 'KITCHEN_STATUS_UPDATED', 'ORDER_CANCELLED'].forEach((ev) => {
        es.addEventListener(ev, () => this.fetchOrders());
      });
      es.addEventListener('SETTINGS_UPDATED', (e) => {
        try {
          this.applyRestaurantSettings(JSON.parse(e.data));
        } catch {
          this.loadRestaurantInfo();
        }
      });
      es.addEventListener('WAITER_CALLED', (e) => {
        try {
          const d = JSON.parse(e.data);
          this.playChime();
          this.showToast(`Panggilan Pelayan dari ${d.table || 'Meja'}!`);
        } catch {}
      });
    } catch {}
  }

  formatRupiah(n) {
    return 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  matchesSearch(o) {
    if (!this.searchQuery) return true;
    const q = this.searchQuery;
    return (
      (o.orderCode || '').toLowerCase().includes(q) ||
      (o.id || '').toLowerCase().includes(q) ||
      (o.tableNumber || '').toLowerCase().includes(q) ||
      (o.customerName || '').toLowerCase().includes(q) ||
      (o.queueNumber || '').toLowerCase().includes(q)
    );
  }

  render() {
    const allPending = this.orders.filter((o) => o.orderStatus === 'MENUNGGU_BAYAR');
    const allPaid = this.orders.filter(
      (o) => o.paymentStatus === 'paid' && o.orderStatus !== 'CANCELLED' && o.status !== 'cancelled'
    );

    const revenue = allPaid.reduce((s, o) => s + (Number(o.total) || 0), 0);
    document.getElementById('kpi-pending').textContent = String(allPending.length);
    document.getElementById('kpi-confirmed').textContent = String(allPaid.length);
    document.getElementById('kpi-revenue').textContent = this.formatRupiah(revenue);
    document.getElementById('kpi-queue').textContent =
      this.queueState && this.queueState.lastNumber > 0
        ? `A-${String(this.queueState.lastNumber).padStart(3, '0')}`
        : '-';

    const pending = allPending.filter((o) => this.matchesSearch(o));
    const paid = allPaid.filter((o) => this.matchesSearch(o));

    document.getElementById('pending-count-label').textContent = String(pending.length);
    document.getElementById('paid-count-label').textContent = String(paid.length);

    // Render Pending Payment Cards
    const pendingGrid = document.getElementById('pending-grid');
    if (pending.length === 0) {
      pendingGrid.innerHTML = `
        <div class="col-span-full bg-white rounded-2xl border border-stone-200 p-8 text-center text-slate-400">
          <i class="fa-regular fa-circle-check text-3xl text-emerald-500 mb-2"></i>
          <p class="font-bold text-slate-600 text-sm">Tidak ada pesanan menunggu pembayaran</p>
          <p class="text-xs mt-1">Pesanan pelanggan yang memilih "Bayar di Kasir" akan langsung muncul di sini secara real-time.</p>
        </div>
      `;
    } else {
      pendingGrid.innerHTML = pending.map((o) => `
        <div class="bg-white rounded-2xl border-2 border-amber-300 shadow-sm overflow-hidden flex flex-col justify-between">
          <div class="bg-amber-50 px-4 py-3 border-b border-amber-200 flex items-center justify-between">
            <div>
              <span class="font-mono font-black text-sm text-amber-950">${this.escapeHtml(o.orderCode || o.id)}</span>
              <p class="text-xs font-extrabold text-slate-800 mt-0.5">
                <i class="fa-solid fa-chair text-amber-600 mr-1"></i>${this.escapeHtml(o.tableNumber)} • ${this.escapeHtml(o.customerName || 'Tamu')}
              </p>
            </div>
            <span class="bg-amber-200 text-amber-950 text-[10px] font-black px-2 py-1 rounded-lg uppercase">
              ${o.paymentMethod === 'qris' ? 'QRIS Pending' : 'Bayar di Kasir'}
            </span>
          </div>

          <div class="p-4 flex-1 space-y-2 text-xs">
            ${(o.items || []).map((it) => `
              <div class="flex justify-between gap-2">
                <div>
                  <span class="font-extrabold text-slate-900">${it.qty}x ${this.escapeHtml(it.name)}</span>
                  ${it.variant ? `<span class="text-[10px] text-slate-500"> (${this.escapeHtml(it.variant)})</span>` : ''}
                  ${it.notes ? `<p class="text-[10px] text-amber-700 font-semibold">Catatan: ${this.escapeHtml(it.notes)}</p>` : ''}
                </div>
                <span class="font-bold text-slate-700 whitespace-nowrap">${this.formatRupiah(it.price * it.qty)}</span>
              </div>
            `).join('')}
          </div>

          <div class="p-4 bg-stone-50 border-t border-stone-200 space-y-2.5">
            <div class="flex justify-between items-center">
              <span class="text-xs font-bold text-slate-500">${new Date(o.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
              <span class="font-black text-lg text-emerald-950">${this.formatRupiah(o.total)}</span>
            </div>
            <div class="flex gap-2">
              <button onclick="kasir.cancelOrder('${o.id}')" class="px-3 py-2.5 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold">
                Batalkan
              </button>
              <button onclick="kasir.openConfirmModal('${o.id}')" class="flex-1 py-2.5 bg-emerald-800 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow flex items-center justify-center gap-1.5 active:scale-95 transition">
                <i class="fa-solid fa-check-circle"></i> Konfirmasi Bayar
              </button>
            </div>
          </div>
        </div>
      `).join('');
    }

    // Render Confirmed / Paid Table
    const tbody = document.getElementById('paid-table-body');
    if (paid.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi lunas hari ini.</td></tr>`;
    } else {
      tbody.innerHTML = paid.map((o) => {
        const ks = o.kitchenStatus || o.status || 'waiting';
        const ksBadge =
          ks === 'waiting' ? '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">Menunggu</span>' :
          ks === 'cooking' || ks === 'kitchen' ? '<span class="px-2 py-0.5 rounded-full bg-orange-100 text-orange-800 font-bold">Dimasak</span>' :
          ks === 'ready' ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">Siap Saji</span>' :
          '<span class="px-2 py-0.5 rounded-full bg-stone-200 text-slate-700 font-bold">Selesai</span>';

        return `
          <tr class="border-b border-stone-100 hover:bg-stone-50">
            <td class="px-4 py-3 font-mono font-black text-base text-emerald-900">${this.escapeHtml(o.queueNumber || '-')}</td>
            <td class="px-4 py-3">
              <div class="font-mono font-bold text-slate-800">${this.escapeHtml(o.orderCode || o.id)}</div>
              <div class="text-[11px] text-slate-400">${new Date(o.confirmedAt || o.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</div>
            </td>
            <td class="px-4 py-3">
              <div class="font-bold text-slate-900">${this.escapeHtml(o.tableNumber)}</div>
              <div class="text-[11px] text-slate-500">${this.escapeHtml(o.customerName || '-')}</div>
            </td>
            <td class="px-4 py-3 text-slate-700 max-w-xs">
              ${(o.items || []).map((i) => `${i.qty}x ${this.escapeHtml(i.name)}`).join(', ')}
            </td>
            <td class="px-4 py-3 uppercase font-extrabold text-[11px] text-slate-700">${this.escapeHtml(o.paymentMethod || '-')}</td>
            <td class="px-4 py-3 font-black text-emerald-900 whitespace-nowrap">${this.formatRupiah(o.total)}</td>
            <td class="px-4 py-3">${ksBadge}</td>
            <td class="px-4 py-3 text-right">
              <button onclick="kasir.openReceiptModal('${o.id}')" class="px-3 py-1.5 bg-stone-100 hover:bg-emerald-900 hover:text-white text-slate-700 font-bold rounded-lg transition">
                <i class="fa-solid fa-print mr-1"></i> Struk
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  openConfirmModal(orderId) {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order) return;
    this.selectedOrder = order;
    this.selectedMethod = 'cash';

    document.getElementById('modal-order-meta').textContent = `${order.orderCode || order.id} • ${order.tableNumber} (${order.customerName || 'Tamu'})`;
    document.getElementById('modal-total').textContent = this.formatRupiah(order.total);
    document.getElementById('modal-items-summary').innerHTML = (order.items || []).map((it) => `
      <div class="flex justify-between">
        <span><strong>${it.qty}x</strong> ${this.escapeHtml(it.name)}${it.notes ? ` <em class="text-amber-700">(${this.escapeHtml(it.notes)})</em>` : ''}</span>
        <span class="font-bold">${this.formatRupiah(it.price * it.qty)}</span>
      </div>
    `).join('');

    const paidInput = document.getElementById('paid-amount-input');
    paidInput.value = order.total;

    const presets = [order.total, 20000, 50000, 100000, 200000].filter((v, i, arr) => v >= order.total && arr.indexOf(v) === i);
    document.getElementById('quick-cash-btns').innerHTML = presets.map((v) => `
      <button type="button" onclick="document.getElementById('paid-amount-input').value=${v}; kasir.calcChange()"
        class="px-2.5 py-1 bg-stone-100 hover:bg-emerald-100 text-slate-700 rounded-lg text-[11px] font-bold">
        ${v === order.total ? 'Uang Pas' : this.formatRupiah(v)}
      </button>
    `).join('');

    this.selectMethod('cash');
    this.calcChange();

    const modal = document.getElementById('confirm-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  closeConfirmModal() {
    const modal = document.getElementById('confirm-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    this.selectedOrder = null;
  }

  selectMethod(method) {
    this.selectedMethod = method;
    document.querySelectorAll('.pay-mbtn').forEach((b) => {
      b.className = 'pay-mbtn py-2.5 rounded-xl border-2 border-stone-200 bg-white text-slate-700 font-bold text-xs';
    });
    const active = document.getElementById(`mbtn-${method}`);
    if (active) {
      active.className = 'pay-mbtn py-2.5 rounded-xl border-2 border-emerald-700 bg-emerald-50 text-emerald-950 font-extrabold text-xs';
    }
    const cashWrap = document.getElementById('cash-input-wrap');
    if (method === 'cash') {
      cashWrap.classList.remove('hidden');
    } else {
      cashWrap.classList.add('hidden');
    }
  }

  calcChange() {
    if (!this.selectedOrder) return;
    const paid = Number(document.getElementById('paid-amount-input').value) || 0;
    const change = Math.max(0, paid - this.selectedOrder.total);
    document.getElementById('change-amount-display').textContent = this.formatRupiah(change);
  }

  async submitConfirmPayment() {
    if (!this.selectedOrder) return;
    const total = this.selectedOrder.total;
    const paidAmount = this.selectedMethod === 'cash'
      ? Number(document.getElementById('paid-amount-input').value) || 0
      : total;

    if (this.selectedMethod === 'cash' && paidAmount < total) {
      alert('Nominal uang diterima kurang dari total tagihan!');
      return;
    }

    const btn = document.getElementById('btn-submit-confirm');
    btn.disabled = true;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(this.selectedOrder.id)}/confirm-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: this.selectedMethod,
          paidAmount,
          cashier: 'Kasir Utama'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal konfirmasi');

      const confirmed = data.order;
      this.closeConfirmModal();
      await this.fetchOrders();
      this.showToast(`Pembayaran Lunas! Antrean ${confirmed.queueNumber} dikirim ke Dapur.`);
      this.openReceiptModal(confirmed.id, confirmed);
    } catch (err) {
      alert(err.message || 'Gagal konfirmasi pembayaran');
    } finally {
      btn.disabled = false;
    }
  }

  async cancelOrder(orderId) {
    if (!confirm('Yakin batalkan pesanan yang belum dibayar ini?')) return;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
      if (res.ok) {
        this.showToast('Pesanan dibatalkan.');
        await this.fetchOrders();
      }
    } catch {}
  }

  openReceiptModal(orderId, orderObj = null) {
    const o = orderObj || this.orders.find((x) => x.id === orderId);
    if (!o) return;
    this.receiptOrder = o;
    this.receiptPaperSize = ThermalPrinter.getWidth(this.restaurant);
    this.receiptShowLogo = ThermalPrinter.getShowLogo();

    const logoToggle = document.getElementById('kasir-receipt-logo-toggle');
    if (logoToggle) logoToggle.checked = this.receiptShowLogo;

    this.syncReceiptSizeButtons();
    this.renderReceiptPreview();

    const modal = document.getElementById('receipt-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  setReceiptPaperSize(size) {
    this.receiptPaperSize = ThermalPrinter.setWidth(size);
    this.syncReceiptSizeButtons();
    this.renderReceiptPreview();
  }

  toggleReceiptLogo(show) {
    this.receiptShowLogo = ThermalPrinter.setShowLogo(show);
    this.renderReceiptPreview();
  }

  syncReceiptSizeButtons() {
    const size = this.receiptPaperSize || ThermalPrinter.getWidth(this.restaurant);
    const preset = ThermalPrinter.PRESETS[size] || ThermalPrinter.PRESETS['58mm'];

    ['58mm', '76mm', '80mm'].forEach((k) => {
      const btn = document.getElementById(`kasir-size-${k}`);
      if (!btn) return;
      btn.className = k === size
        ? 'px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-900 text-white shadow-sm'
        : 'px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-white';
    });

    const hint = document.getElementById('kasir-receipt-size-hint');
    if (hint) hint.textContent = `Kertas ${preset.pageWidth} (Area Cetak ${preset.contentWidth})`;
    const btnSize = document.getElementById('kasir-print-btn-size');
    if (btnSize) btnSize.textContent = preset.pageWidth;
  }

  renderReceiptPreview() {
    if (!this.receiptOrder) return;
    const target = document.getElementById('print-receipt-area');
    ThermalPrinter.renderPreview(target, this.receiptOrder, this.restaurant, this.receiptPaperSize, this.receiptShowLogo);
  }

  printReceipt() {
    if (!this.receiptOrder) return;
    ThermalPrinter.print(this.receiptOrder, this.restaurant, this.receiptPaperSize, this.receiptShowLogo);
  }

  closeReceiptModal() {
    const modal = document.getElementById('receipt-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    this.receiptOrder = null;
  }

  playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(784, now);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch {}
  }

  showToast(msg) {
    const t = document.getElementById('kasir-toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
  }
}

window.kasir = new KasirApp();
