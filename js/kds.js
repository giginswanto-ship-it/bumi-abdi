/**
 * Kitchen Display System (KDS) & Order Tracker for BUMI ABDI RESTO
 * Workflow:
 *  1. Order masuk dari customer -> status 'pending' (tampil di "Semua Antrian Aktif")
 *  2. Chef kerjakan order -> status 'kitchen' (pindah ke "Sedang Dimasak")
 *  3. Chef selesai masak & klik "Siap Saji" -> status 'ready' (pindah ke "Siap Saji")
 *  4. Waitress ambil & antar ke meja customer, klik "Siap Saji" -> status 'completed' (masuk "Riwayat Hari Ini")
 */

class KDSController {
  constructor() {
    this.filterStatus = 'active'; // 'active', 'kitchen', 'ready', 'all' (Riwayat Hari Ini)
    this.timerInterval = null;
    this.highlightedEarlierId = null;
    this.pendingWarningState = null;
    this.init();
  }

  init() {
    this.renderKDSOrders();
    this.startTimerUpdater();

    store.subscribe((type) => {
      if (type === 'ORDERS_UPDATED' || type === 'DATABASE_SYNCED') {
        this.renderKDSOrders();
        this.updateHeaderBadge();
      }
    });

    this.updateHeaderBadge();
  }

  setFilter(status) {
    this.filterStatus = status;
    document.querySelectorAll('.kds-filter-btn').forEach((btn) => {
      const isSelected = btn.dataset.status === status;
      btn.classList.toggle('active', isSelected);
      btn.classList.toggle('bg-emerald-800', isSelected);
      btn.classList.toggle('text-white', isSelected);
      btn.classList.toggle('bg-gray-100', !isSelected);
      btn.classList.toggle('text-gray-700', !isSelected);
    });
    this.renderKDSOrders();
  }

  getLocalDayKey(isoStr) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return 'unknown';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  getTodayKey() {
    return this.getLocalDayKey(new Date().toISOString());
  }

  normalizeOrderStage(o) {
    if (o.status === 'cancelled' || o.orderStatus === 'CANCELLED') return 'cancelled';
    if (o.status === 'completed' || o.kitchenStatus === 'completed' || o.orderStatus === 'COMPLETED') return 'completed';
    if (o.status === 'ready' || o.kitchenStatus === 'ready') return 'ready';
    if (o.kitchenStatus === 'cooking' || o.status === 'kitchen') return 'kitchen';
    return 'pending';
  }

  updateHeaderBadge() {
    const orders = store.getOrders();
    const todayKey = this.getTodayKey();

    let activeCount = 0;
    let kitchenCount = 0;
    let readyCount = 0;
    let historyTodayCount = 0;

    orders.forEach((o) => {
      const st = this.normalizeOrderStage(o);
      if (st === 'cancelled') return;
      if (st === 'pending' || st === 'kitchen' || st === 'ready') {
        activeCount += 1;
        if (st === 'kitchen') kitchenCount += 1;
        if (st === 'ready') readyCount += 1;
      } else if (st === 'completed') {
        const refDate = o.completedAt || o.createdAt;
        if (this.getLocalDayKey(refDate) === todayKey) {
          historyTodayCount += 1;
        }
      }
    });

    const badge = document.getElementById('kds-active-badge');
    if (badge) {
      badge.innerText = `${activeCount} Aktif`;
      badge.classList.toggle('hidden', activeCount === 0);
    }

    const cActive = document.getElementById('kds-count-active');
    const cKitchen = document.getElementById('kds-count-kitchen');
    const cReady = document.getElementById('kds-count-ready');
    const cHistory = document.getElementById('kds-count-history');
    if (cActive) cActive.innerText = String(activeCount);
    if (cKitchen) cKitchen.innerText = String(kitchenCount);
    if (cReady) cReady.innerText = String(readyCount);
    if (cHistory) cHistory.innerText = String(historyTodayCount);
  }

  /**
   * Computes chronological daily queue number & active queue position
   * based on exact customer order arrival time (FIFO).
   */
  buildQueueMetaMap(allOrders) {
    const validOrders = allOrders
      .filter((o) => this.normalizeOrderStage(o) !== 'cancelled')
      .slice()
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    const dayCounters = {};
    const metaById = new Map();
    let activeRank = 0;

    validOrders.forEach((o) => {
      const dayKey = this.getLocalDayKey(o.createdAt);
      dayCounters[dayKey] = (dayCounters[dayKey] || 0) + 1;
      const dailySeq = dayCounters[dayKey];
      const queueLabel = o.queueNumber || `A-${String(dailySeq).padStart(3, '0')}`;

      const st = this.normalizeOrderStage(o);
      const isActive = st === 'pending' || st === 'kitchen' || st === 'ready';
      let currentActivePos = null;
      if (isActive) {
        activeRank += 1;
        currentActivePos = activeRank;
      }

      metaById.set(o.id, {
        dailySeq,
        queueLabel,
        activePos: currentActivePos,
        stage: st
      });
    });

    return metaById;
  }

  startTimerUpdater() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => {
      document.querySelectorAll('.order-duration-timer').forEach((el) => {
        const timeStr = el.dataset.time;
        if (timeStr) {
          const elapsed = Math.max(0, Math.floor((Date.now() - new Date(timeStr).getTime()) / 1000));
          const mins = Math.floor(elapsed / 60);
          const secs = elapsed % 60;
          el.innerText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

          if (mins >= 15) {
            el.classList.add('text-rose-200', 'animate-pulse');
          }
        }
      });
    }, 1000);
  }

  renderKDSOrders() {
    const container = document.getElementById('kds-orders-grid');
    if (!container) return;

    this.updateHeaderBadge();

    const orders = store.getOrders();
    const queueMetaMap = this.buildQueueMetaMap(orders);
    const todayKey = this.getTodayKey();

    let filtered = orders.filter((o) => {
      const st = this.normalizeOrderStage(o);
      if (st === 'cancelled') return false;
      if (this.filterStatus === 'active') return st === 'pending' || st === 'kitchen' || st === 'ready';
      if (this.filterStatus === 'kitchen') return st === 'kitchen';
      if (this.filterStatus === 'ready') return st === 'ready';
      if (this.filterStatus === 'all') {
        // "Riwayat Hari Ini" -> orders completed & delivered today
        const refDate = o.completedAt || o.createdAt;
        return st === 'completed' && this.getLocalDayKey(refDate) === todayKey;
      }
      return st === this.filterStatus;
    });

    // Active tabs use strict FIFO (oldest incoming order first); Riwayat Hari Ini shows newest delivered first
    if (this.filterStatus === 'all') {
      filtered.sort((a, b) => new Date(b.completedAt || b.createdAt).getTime() - new Date(a.completedAt || a.createdAt).getTime());
    } else {
      filtered.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }

    if (filtered.length === 0) {
      const emptyMessages = {
        active: { title: 'Tidak ada antrian pesanan aktif', sub: 'Pesanan baru dari Customer / Kasir akan masuk otomatis ke Semua Antrian Aktif' },
        kitchen: { title: 'Belum ada pesanan yang sedang dimasak', sub: 'Klik "Kerjakan / Masak" pada antrian masuk untuk memindahkan ke Sedang Dimasak' },
        ready: { title: 'Belum ada pesanan siap saji', sub: 'Pesanan yang diklik "Siap Saji" oleh Chef akan muncul di sini untuk diambil Waitress' },
        all: { title: 'Belum ada riwayat pesanan selesai hari ini', sub: 'Pesanan yang sudah diantar ke meja customer dan diklik "Siap Saji" oleh Waitress akan tercatat di sini' }
      };
      const msg = emptyMessages[this.filterStatus] || emptyMessages.active;
      container.innerHTML = `
        <div class="col-span-full py-16 text-center text-gray-400">
          <i class="fa-solid fa-utensils text-5xl mb-3 text-emerald-800/20"></i>
          <h4 class="font-bold text-gray-600 text-base">${msg.title}</h4>
          <p class="text-xs text-gray-400 mt-1">${msg.sub}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map((order, idx) => {
      const st = this.normalizeOrderStage(order);
      const meta = queueMetaMap.get(order.id) || {
        dailySeq: idx + 1,
        queueLabel: order.queueNumber || `A-${String(idx + 1).padStart(3, '0')}`,
        activePos: idx + 1
      };
      const elapsedMins = Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 60000);
      const isLate = elapsedMins >= 15 && st !== 'completed';
      const incomingTime = new Date(order.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const completedTime = order.completedAt
        ? new Date(order.completedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        : '';

      let borderClass = 'border-slate-300';
      let headerBg = 'bg-slate-800 text-white';
      let queueBadgeClass = 'bg-amber-400 text-slate-950';
      let stagePill = '<span class="bg-amber-400/20 text-amber-200 border border-amber-300/40 text-[10px] font-black uppercase px-2 py-0.5 rounded-md">Antrian Masuk</span>';

      if (st === 'kitchen') {
        borderClass = isLate ? 'border-rose-500 ring-2 ring-rose-400' : 'border-amber-500';
        headerBg = isLate ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white';
        queueBadgeClass = 'bg-black/30 text-white border border-white/30';
        stagePill = '<span class="bg-black/25 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-md">Sedang Dimasak</span>';
      } else if (st === 'ready') {
        borderClass = 'border-blue-500 ring-1 ring-blue-300';
        headerBg = 'bg-blue-600 text-white';
        queueBadgeClass = 'bg-black/25 text-white border border-white/30';
        stagePill = '<span class="bg-white/20 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-md">Siap Saji • Waitress</span>';
      } else if (st === 'completed') {
        borderClass = 'border-emerald-300';
        headerBg = 'bg-emerald-700 text-white';
        queueBadgeClass = 'bg-black/25 text-amber-200 border border-white/25';
        stagePill = '<span class="bg-white/20 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-md">Selesai Diantar</span>';
      }

      const isEarlierHighlight = this.highlightedEarlierId === order.id;

      return `
        <div data-order-id="${order.id}" class="bg-white rounded-2xl border-2 ${isEarlierHighlight ? 'border-rose-600 ring-4 ring-rose-400/70' : borderClass} shadow-md overflow-hidden flex flex-col justify-between transition-all">
          <div>
            <!-- Card Header with Sequential Queue Number -->
            <div class="${headerBg} px-4 py-3 flex items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="${queueBadgeClass} px-2.5 py-1 rounded-xl text-center leading-none flex-shrink-0 shadow-sm">
                  <span class="block text-[9px] font-bold uppercase tracking-wider opacity-85">Antrian</span>
                  <span class="block font-mono font-black text-base mt-0.5">${meta.queueLabel}</span>
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5 flex-wrap">
                    <span class="font-extrabold text-base tracking-wide truncate">${order.tableNumber}</span>
                    ${order.origin === 'customer_qr' ? `
                      <span class="bg-white/20 text-white text-[10px] uppercase font-bold px-1.5 py-0.5 rounded">QR</span>
                    ` : ''}
                  </div>
                  <div class="mt-0.5 flex items-center gap-1.5 flex-wrap">
                    ${stagePill}
                  </div>
                  <span class="text-[10px] font-bold opacity-85 block mt-0.5">
                    ${meta.activePos ? `Urutan #${meta.activePos}` : `Urutan Harian #${meta.dailySeq}`} • Masuk ${incomingTime}
                  </span>
                </div>
              </div>
              ${st === 'completed' ? `
                <div class="text-right font-mono text-[11px] font-bold bg-black/20 px-2 py-1 rounded-lg flex-shrink-0">
                  <i class="fa-solid fa-check-double text-amber-300 mr-1"></i>${completedTime || incomingTime}
                </div>
              ` : `
                <div class="flex items-center gap-1.5 font-mono text-xs font-bold bg-black/20 px-2 py-1 rounded-lg flex-shrink-0">
                  <i class="fa-regular fa-clock text-[10px]"></i>
                  <span class="order-duration-timer" data-time="${order.createdAt}">00:00</span>
                </div>
              `}
            </div>

            <!-- Customer & Order meta -->
            <div class="px-4 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
              <span class="font-semibold truncate max-w-[160px]"><i class="fa-regular fa-user mr-1 text-gray-400"></i>${order.customerName}</span>
              <span class="font-mono text-[11px] text-gray-400">${order.id}</span>
            </div>

            <!-- Order Items List -->
            <div class="p-4 space-y-2.5 max-h-72 overflow-y-auto">
              ${(order.items || []).map((item) => `
                <div class="flex items-start justify-between gap-2 border-b border-dashed border-gray-100 pb-2">
                  <div class="flex-1">
                    <div class="flex items-baseline gap-2">
                      <span class="w-5 h-5 rounded-full bg-emerald-100 text-emerald-900 font-extrabold text-xs flex items-center justify-center flex-shrink-0">
                        ${item.qty}
                      </span>
                      <span class="font-bold text-gray-800 text-sm leading-snug">${item.name}</span>
                    </div>
                    ${item.variant ? `<p class="text-xs font-medium text-emerald-800 pl-7">Varian: ${item.variant}</p>` : ''}
                    ${item.notes ? `<p class="text-xs font-semibold text-amber-700 bg-amber-50 rounded px-1.5 py-0.5 mt-1 ml-7 inline-block"><i class="fa-solid fa-pencil text-[9px] mr-1"></i>${item.notes}</p>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Bottom Action Buttons (Alur Chef -> Waitress -> Riwayat Hari Ini) -->
          <div class="p-3 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
            ${st === 'pending' ? `
              <button onclick="kds.markKitchen('${order.id}')" 
                class="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs rounded-xl shadow transition-colors flex items-center justify-center gap-1.5 active:scale-95">
                <i class="fa-solid fa-fire"></i> Kerjakan / Masak (Chef)
              </button>
            ` : st === 'kitchen' ? `
              <button onclick="kds.markReady('${order.id}')" 
                class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow transition-colors flex items-center justify-center gap-1.5 active:scale-95">
                <i class="fa-solid fa-bell-concierge"></i> Siap Saji (Chef)
              </button>
            ` : st === 'ready' ? `
              <button onclick="kds.markCompleted('${order.id}')" 
                class="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs rounded-xl shadow transition-colors flex items-center justify-center gap-1.5 active:scale-95">
                <i class="fa-solid fa-check-double"></i> Siap Saji • Antar Selesai (Waitress)
              </button>
            ` : `
              <span class="text-xs text-emerald-700 font-extrabold mx-auto py-1">
                <i class="fa-solid fa-circle-check mr-1"></i>Selesai Diantar ke Meja${completedTime ? ` (${completedTime})` : ''}
              </span>
            `}

            <button onclick="kds.printKitchenTicket('${order.id}')" 
              class="w-9 h-9 bg-white border border-gray-300 text-gray-600 hover:text-emerald-800 rounded-xl flex items-center justify-center text-xs shadow-sm hover:bg-gray-50" title="Cetak Tiket Dapur (KOT)">
              <i class="fa-solid fa-print"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  printKitchenTicket(orderId) {
    const orders = store.getOrders();
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;

    const queueMetaMap = this.buildQueueMetaMap(orders);
    const meta = queueMetaMap.get(order.id);
    const queueLabel = (meta && meta.queueLabel) || order.queueNumber || 'A-001';

    const printArea = document.getElementById('printable-receipt-area');
    if (!printArea) return;

    printArea.innerHTML = `
      <div id="receipt-container" class="receipt-80mm" style="font-family: monospace; font-size: 13px;">
        <div style="text-align: center; border-bottom: 2px dashed #000; padding-bottom: 5px; margin-bottom: 8px;">
          <h2 style="margin: 0; font-size: 16px; font-weight: 900;">TIKET DAPUR / KOKI</h2>
          <div style="margin: 4px 0; font-size: 20px; font-weight: 900; border: 2px solid #000; padding: 2px 6px; display: inline-block;">ANTRIAN ${queueLabel}</div>
          <h3 style="margin: 4px 0 0 0; font-size: 16px; font-weight: 900; background: #000; color: #fff; padding: 2px;">${order.tableNumber}</h3>
        </div>
        <div style="font-size: 11px; margin-bottom: 6px;">
          <div>No. Antrian: <strong>${queueLabel}${meta ? ` (Urutan #${meta.dailySeq})` : ''}</strong></div>
          <div>No. Order: <strong>${order.id}</strong></div>
          <div>Waktu Masuk: ${Utils.formatDateTime(order.createdAt)}</div>
          <div>Pemesan: ${order.customerName || '-'}</div>
        </div>
        <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
        <div style="font-size: 14px; font-weight: bold;">
          ${(order.items || []).map((item) => `
            <div style="margin-bottom: 8px;">
              <div style="display: flex; justify-content: space-between;">
                <span>[ ${item.qty}X ] ${item.name}</span>
              </div>
              ${item.variant ? `<div style="font-size: 12px; padding-left: 20px;">* Varian: ${item.variant}</div>` : ''}
              ${item.notes ? `<div style="font-size: 12px; padding-left: 20px; font-weight: 900; text-decoration: underline;">! Ket: ${item.notes}</div>` : ''}
            </div>
          `).join('')}
        </div>
        <div style="border-top: 2px dashed #000; margin-top: 10px; padding-top: 5px; text-align: center; font-size: 11px;">
          === HARAP DISAJIKAN HANGAT & CEPAT ===
        </div>
      </div>
    `;

    document.body.classList.add('printing-receipt');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-receipt');
    }, 1000);
  }

  playQueueWarningSound() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      [440, 349.23].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + i * 0.16);
        gain.gain.setValueAtTime(0.18, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.22);
      });
    } catch {}
  }

  markKitchen(orderId, force = false) {
    const orders = store.getOrders();
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    if (!force) {
      const queueMetaMap = this.buildQueueMetaMap(orders);
      const targetTime = new Date(targetOrder.createdAt).getTime();

      // Find all waiting ('pending') orders that arrived strictly earlier than the chosen order
      const earlierWaiting = orders
        .filter((o) => o.id !== orderId && this.normalizeOrderStage(o) === 'pending')
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        .filter((o) => new Date(o.createdAt).getTime() <= targetTime);

      if (earlierWaiting.length > 0) {
        const earliest = earlierWaiting[0];
        const chosenMeta = queueMetaMap.get(targetOrder.id);
        const earliestMeta = queueMetaMap.get(earliest.id);
        const chosenLabel = (chosenMeta && chosenMeta.queueLabel) || targetOrder.queueNumber || targetOrder.id;
        const earliestLabel = (earliestMeta && earliestMeta.queueLabel) || earliest.queueNumber || earliest.id;

        this.pendingWarningState = {
          chosenId: targetOrder.id,
          earliestId: earliest.id
        };
        this.highlightedEarlierId = earliest.id;
        this.renderKDSOrders();

        this.playQueueWarningSound();
        if (window.pos && pos.showToast) {
          pos.showToast(`Peringatan: Antrian ${earliestLabel} (${earliest.tableNumber}) masuk lebih dahulu dan harus dikerjakan dulu!`, 'default');
        }

        const chosenEl = document.getElementById('kds-warn-chosen');
        const listEl = document.getElementById('kds-warn-earlier-list');
        const btnLbl = document.getElementById('kds-warn-btn-earliest-label');
        const forceBtn = document.getElementById('kds-warn-btn-force');
        const modal = document.getElementById('kds-queue-warning-modal');

        if (chosenEl) {
          chosenEl.textContent = `Antrian ${chosenLabel} (${targetOrder.tableNumber} - ${targetOrder.customerName || 'Tamu'})`;
        }
        if (listEl) {
          listEl.innerHTML = earlierWaiting.map((eo) => {
            const em = queueMetaMap.get(eo.id);
            const eLabel = (em && em.queueLabel) || eo.queueNumber || eo.id;
            const eTime = new Date(eo.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
            return `
              <div class="p-3 bg-amber-50 border-2 border-amber-300 rounded-xl flex items-center justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-mono font-black text-sm px-2 py-0.5 rounded-lg bg-emerald-900 text-amber-300">${eLabel}</span>
                    <span class="font-extrabold text-gray-900">${eo.tableNumber}</span>
                    <span class="text-gray-500">(${eo.customerName || 'Tamu'})</span>
                  </div>
                  <p class="text-[11px] text-gray-600 mt-1">${(eo.items || []).map((i) => `${i.qty}x ${i.name}`).slice(0, 3).join(', ')}</p>
                </div>
                <span class="font-mono text-[11px] font-bold text-amber-800 flex-shrink-0">Masuk ${eTime}</span>
              </div>
            `;
          }).join('');
        }
        if (btnLbl) {
          btnLbl.textContent = `Kerjakan Antrian ${earliestLabel} (${earliest.tableNumber}) Dulu`;
        }
        if (forceBtn) {
          forceBtn.textContent = `Tetap kerjakan Antrian ${chosenLabel} (prioritas khusus)`;
        }

        if (modal) {
          modal.classList.remove('hidden');
          modal.classList.add('flex');
        }
        return;
      }
    }

    this.highlightedEarlierId = null;
    this.pendingWarningState = null;
    store.updateOrderStatus(orderId, 'kitchen');
    if (window.pos && pos.showToast) pos.showToast('Status dipindahkan ke Sedang Dimasak (Chef)', 'default');
    this.renderKDSOrders();
  }

  closeQueueWarning() {
    const modal = document.getElementById('kds-queue-warning-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    const earliestId = this.highlightedEarlierId;
    if (earliestId) {
      const card = document.querySelector(`[data-order-id="${earliestId}"]`);
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(() => {
        if (this.highlightedEarlierId === earliestId) {
          this.highlightedEarlierId = null;
          this.renderKDSOrders();
        }
      }, 4500);
    }
  }

  cookEarliestFromWarning() {
    const state = this.pendingWarningState;
    const modal = document.getElementById('kds-queue-warning-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    if (state && state.earliestId) {
      this.markKitchen(state.earliestId, true);
    }
  }

  forceCookFromWarning() {
    const state = this.pendingWarningState;
    const modal = document.getElementById('kds-queue-warning-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
    if (state && state.chosenId) {
      this.markKitchen(state.chosenId, true);
    }
  }

  markReady(orderId) {
    store.updateOrderStatus(orderId, 'ready');
    store.playNotificationSound('chime');
    if (window.pos && pos.showToast) pos.showToast('Pesanan Siap Saji — Waitress silakan antar ke meja!', 'success');
    this.renderKDSOrders();
  }

  markCompleted(orderId) {
    store.updateOrderStatus(orderId, 'completed');
    if (window.pos && pos.showToast) pos.showToast('Pesanan selesai diantar & masuk ke Riwayat Hari Ini!', 'success');
    this.renderKDSOrders();
  }
}

window.kds = new KDSController();
