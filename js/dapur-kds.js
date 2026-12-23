/**
 * Kitchen Display System (KDS) Controller (/dapur)
 * High-contrast landscape real-time monitor with audio alerts & elapsed timers
 */

class DapurKDS {
  constructor() {
    this.orders = [];
    this.filter = 'all';
    this.soundEnabled = true;
    this.knownOrderIds = new Set();
    this.highlightedIds = new Set();
    this.initialLoaded = false;

    this.init();
  }

  async init() {
    this.startClock();
    await this.loadRestaurantInfo();
    await this.fetchOrders();
    this.connectSSE();
    setInterval(() => this.fetchOrders(), 4000);
    setInterval(() => this.updateTimers(), 1000);
  }

  async loadRestaurantInfo() {
    try {
      const res = await fetch('/api/server-info', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const r = data.restaurant || {};
        const name = r.name || r.restoName;
        if (name) document.title = `Layar Dapur (KDS) - ${name}`;
      }
    } catch {}
  }

  startClock() {
    const tick = () => {
      const now = new Date();
      const clock = document.getElementById('kds-clock');
      const date = document.getElementById('kds-date');
      if (clock) clock.textContent = now.toLocaleTimeString('id-ID');
      if (date) date.textContent = now.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    };
    tick();
    setInterval(tick, 1000);
  }

  async fetchOrders() {
    try {
      const res = await fetch('/api/orders?scope=kds', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const incoming = Array.isArray(data.orders) ? data.orders : [];

      // Sort oldest incoming customer order first (strict FIFO order)
      incoming.sort((a, b) => new Date(a.createdAt || a.confirmedAt) - new Date(b.createdAt || b.confirmedAt));

      let hasNewOrder = false;
      if (this.initialLoaded) {
        for (const o of incoming) {
          if (!this.knownOrderIds.has(o.id)) {
            hasNewOrder = true;
            this.highlightedIds.add(o.id);
            setTimeout(() => this.highlightedIds.delete(o.id), 5000);
          }
        }
      }

      this.knownOrderIds = new Set(incoming.map((o) => o.id));
      this.orders = incoming;
      this.initialLoaded = true;

      this.render();
      if (hasNewOrder) {
        this.playAlarm();
        this.showToast('Pesanan baru masuk ke Dapur!');
      }
    } catch {}
  }

  connectSSE() {
    if (!('EventSource' in window)) return;
    try {
      const es = new EventSource('/api/events');
      const indicator = document.getElementById('sse-indicator');

      es.addEventListener('CONNECTED', () => {
        if (indicator) {
          indicator.className = 'inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
          indicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span> REAL-TIME';
        }
      });

      es.onerror = () => {
        if (indicator) {
          indicator.className = 'inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40';
          indicator.innerHTML = '<span class="w-2 h-2 rounded-full bg-amber-400"></span> POLLING 4s';
        }
      };

      es.addEventListener('ORDER_CONFIRMED', (e) => {
        try {
          const order = JSON.parse(e.data);
          this.showToast(`ORDER BARU: ${order.queueNumber || ''} (${order.tableNumber})`);
        } catch {}
        this.fetchOrders();
      });

      es.addEventListener('KITCHEN_STATUS_UPDATED', () => this.fetchOrders());
      es.addEventListener('ORDER_CANCELLED', () => this.fetchOrders());
      es.addEventListener('SETTINGS_UPDATED', (e) => {
        try {
          const r = JSON.parse(e.data);
          const name = r && (r.name || r.restoName);
          if (name) document.title = `Layar Dapur (KDS) - ${name}`;
        } catch {}
      });
    } catch {}
  }

  setFilter(f) {
    this.filter = f;
    document.querySelectorAll('.kds-filter').forEach((btn) => {
      btn.className = 'kds-filter px-3.5 py-1.5 rounded-xl text-xs font-extrabold text-slate-300 hover:bg-slate-800';
    });
    const active = document.getElementById(`filter-${f}`);
    if (active) {
      active.className = 'kds-filter px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 shadow';
    }
    this.render();
  }

  getKitchenStatus(o) {
    return o.kitchenStatus || (o.status === 'ready' ? 'ready' : 'waiting');
  }

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  formatElapsed(isoStr) {
    const start = new Date(isoStr).getTime();
    if (!Number.isFinite(start)) return { text: '00:00', mins: 0 };
    const sec = Math.max(0, Math.floor((Date.now() - start) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return { text: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`, mins: m };
  }

  render() {
    const waiting = this.orders.filter((o) => this.getKitchenStatus(o) === 'waiting');
    const cooking = this.orders.filter((o) => this.getKitchenStatus(o) === 'cooking');
    const ready = this.orders.filter((o) => this.getKitchenStatus(o) === 'ready');

    document.getElementById('count-all').textContent = String(this.orders.length);
    document.getElementById('count-waiting').textContent = String(waiting.length);
    document.getElementById('count-cooking').textContent = String(cooking.length);
    document.getElementById('count-ready').textContent = String(ready.length);

    const list = this.filter === 'all'
      ? this.orders
      : this.orders.filter((o) => this.getKitchenStatus(o) === this.filter);

    const grid = document.getElementById('kds-grid');
    if (list.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full py-28 text-center">
          <div class="w-20 h-20 rounded-full bg-slate-900 border border-slate-800 text-emerald-400 mx-auto flex items-center justify-center text-4xl mb-4">
            <i class="fa-solid fa-check-double"></i>
          </div>
          <h2 class="font-black text-xl text-white">Semua Pesanan Selesai!</h2>
          <p class="text-sm text-slate-400 mt-1">Menunggu pesanan baru yang sudah terkonfirmasi (CONFIRMED) masuk secara real-time.</p>
        </div>
      `;
      return;
    }

    const queueRankById = new Map(this.orders.map((ord, i) => [ord.id, i + 1]));

    grid.innerHTML = list.map((o) => {
      const ks = this.getKitchenStatus(o);
      const startIso = o.confirmedAt || o.createdAt;
      const elapsed = this.formatElapsed(startIso);
      const isHighlight = this.highlightedIds.has(o.id);
      const activeRank = queueRankById.get(o.id) || 1;
      const displayQueue = o.queueNumber || `A-${String(activeRank).padStart(3, '0')}`;

      const headerStyle =
        ks === 'waiting' ? 'bg-amber-500 text-slate-950' :
        ks === 'cooking' ? 'bg-orange-600 text-white' :
        'bg-emerald-600 text-white';

      const statusLabel =
        ks === 'waiting' ? 'MENUNGGU' :
        ks === 'cooking' ? 'SEDANG DIMASAK' :
        'SIAP SAJI';

      const timerClass =
        elapsed.mins >= 20 ? 'bg-rose-600 text-white animate-pulse' :
        elapsed.mins >= 10 ? 'bg-amber-950/40 text-white' :
        'bg-black/25 text-current';

      const actionButtons =
        ks === 'waiting'
          ? `<button onclick="kds.updateStatus('${o.id}', 'cooking')" class="w-full py-3.5 bg-orange-600 hover:bg-orange-500 text-white font-black text-sm rounded-xl shadow-lg active:scale-95 transition flex items-center justify-center gap-2">
               <i class="fa-solid fa-fire"></i> MULAI MASAK
             </button>`
          : ks === 'cooking'
          ? `<button onclick="kds.updateStatus('${o.id}', 'ready')" class="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm rounded-xl shadow-lg active:scale-95 transition flex items-center justify-center gap-2">
               <i class="fa-solid fa-bell-concierge"></i> SIAP SAJI (CHEF)
             </button>`
          : `<button onclick="kds.updateStatus('${o.id}', 'completed')" class="w-full py-3.5 bg-blue-600 hover:bg-blue-500 text-white font-black text-sm rounded-xl shadow-lg active:scale-95 transition flex items-center justify-center gap-2">
               <i class="fa-solid fa-check-double"></i> SIAP SAJI • SELESAI DIANTAR (WAITRESS)
             </button>`;

      return `
        <article class="bg-slate-900 rounded-2xl border-2 ${ks === 'waiting' ? 'border-amber-500/80' : ks === 'cooking' ? 'border-orange-500/80' : 'border-emerald-500/80'} overflow-hidden flex flex-col justify-between shadow-xl ${isHighlight ? 'new-order-flash' : ''}">
          <!-- Card Header -->
          <div class="${headerStyle} px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-black text-3xl tracking-tight leading-none">${this.escapeHtml(displayQueue)}</span>
                <span class="text-[11px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-950/30 border border-white/20">Urutan #${activeRank}</span>
                <span class="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-black/20">${statusLabel}</span>
              </div>
              <div class="font-extrabold text-sm mt-1 flex items-center gap-1.5">
                <i class="fa-solid fa-chair text-xs"></i>
                <span>${this.escapeHtml(o.tableNumber)}</span>
                <span class="opacity-60">•</span>
                <span class="font-semibold text-xs truncate max-w-[140px]">${this.escapeHtml(o.customerName || 'Tamu')}</span>
              </div>
            </div>
            <div class="text-right">
              <div data-timer-start="${this.escapeHtml(startIso)}" class="kds-timer font-mono font-black text-base px-2.5 py-1 rounded-lg ${timerClass}">
                ${elapsed.text}
              </div>
              <p class="text-[10px] font-bold opacity-80 mt-1">${new Date(startIso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
          </div>

          <!-- Items List -->
          <div class="p-4 flex-1 space-y-3">
            ${(o.items || []).map((it) => `
              <div class="bg-slate-800/80 rounded-xl p-3 border border-slate-700/80">
                <div class="flex items-start gap-3">
                  <span class="min-w-[36px] h-9 px-2 rounded-lg bg-amber-400 text-slate-950 font-black text-lg flex items-center justify-center flex-shrink-0">
                    ${it.qty}x
                  </span>
                  <div class="flex-1 min-w-0">
                    <h3 class="font-extrabold text-base text-white leading-snug">${this.escapeHtml(it.name)}</h3>
                    ${it.variant ? `<p class="text-xs font-bold text-sky-300 mt-0.5">Varian: ${this.escapeHtml(it.variant)}</p>` : ''}
                    ${it.notes ? `
                      <div class="mt-1.5 bg-amber-400/20 border border-amber-400/60 text-amber-200 text-xs font-extrabold px-2.5 py-1.5 rounded-lg flex items-start gap-1.5">
                        <i class="fa-solid fa-triangle-exclamation text-amber-400 mt-0.5"></i>
                        <span>CATATAN: ${this.escapeHtml(it.notes)}</span>
                      </div>
                    ` : ''}
                  </div>
                </div>
              </div>
            `).join('')}

            ${o.notes ? `
              <div class="bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs font-bold px-3 py-2 rounded-xl">
                <i class="fa-regular fa-comment-dots mr-1"></i> Catatan Order: ${this.escapeHtml(o.notes)}
              </div>
            ` : ''}
          </div>

          <!-- Action Footer -->
          <div class="p-3 bg-slate-950/60 border-t border-slate-800">
            ${actionButtons}
          </div>
        </article>
      `;
    }).join('');
  }

  updateTimers() {
    document.querySelectorAll('.kds-timer').forEach((el) => {
      const start = el.getAttribute('data-timer-start');
      const { text, mins } = this.formatElapsed(start);
      el.textContent = text;
      if (mins >= 20) {
        el.className = 'kds-timer font-mono font-black text-base px-2.5 py-1 rounded-lg bg-rose-600 text-white animate-pulse';
      }
    });
  }

  async updateStatus(orderId, kitchenStatus, force = false) {
    if (kitchenStatus === 'cooking' && !force) {
      const target = this.orders.find((o) => o.id === orderId);
      const waitingSorted = this.orders
        .filter((o) => this.getKitchenStatus(o) === 'waiting')
        .sort((a, b) => new Date(a.createdAt || a.confirmedAt) - new Date(b.createdAt || b.confirmedAt));

      if (target && waitingSorted.length > 0 && waitingSorted[0].id !== orderId) {
        const earliest = waitingSorted[0];
        this.pendingQueueWarn = { chosenId: orderId, earliestId: earliest.id };
        this.highlightedIds.add(earliest.id);
        this.render();
        this.playAlarm(true);

        const chosenQ = target.queueNumber || target.tableNumber;
        const earliestQ = earliest.queueNumber || earliest.tableNumber;
        this.showToast(`PERINGATAN: Kerjakan Antrian ${earliestQ} (${earliest.tableNumber}) terlebih dahulu!`);

        const modal = document.getElementById('dapur-queue-warning-modal');
        const chosenEl = document.getElementById('dapur-warn-chosen');
        const earlierEl = document.getElementById('dapur-warn-earlier');
        const btnEl = document.getElementById('dapur-warn-earliest-btn');
        const forceEl = document.getElementById('dapur-warn-force-btn');
        if (chosenEl) chosenEl.textContent = `Antrian ${chosenQ} (${target.tableNumber})`;
        if (earlierEl) {
          earlierEl.textContent = `Antrian ${earliestQ} • ${earliest.tableNumber} (${earliest.customerName || 'Tamu'}) — Masuk ${new Date(earliest.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
        }
        if (btnEl) btnEl.textContent = `Kerjakan Antrian ${earliestQ} (${earliest.tableNumber}) Dulu`;
        if (forceEl) forceEl.textContent = `Tetap kerjakan Antrian ${chosenQ} (prioritas khusus)`;
        if (modal) {
          modal.classList.remove('hidden');
          modal.classList.add('flex');
        }
        return;
      }
    }

    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/kitchen-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kitchenStatus })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal update status');
      await this.fetchOrders();
    } catch (err) {
      this.showToast(err.message || 'Gagal memperbarui status');
    }
  }

  closeQueueWarning() {
    const modal = document.getElementById('dapur-queue-warning-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    }
  }

  cookEarliestFromWarning() {
    const st = this.pendingQueueWarn;
    this.closeQueueWarning();
    if (st && st.earliestId) this.updateStatus(st.earliestId, 'cooking', true);
  }

  forceCookFromWarning() {
    const st = this.pendingQueueWarn;
    this.closeQueueWarning();
    if (st && st.chosenId) this.updateStatus(st.chosenId, 'cooking', true);
  }

  toggleSound() {
    this.soundEnabled = !this.soundEnabled;
    const btn = document.getElementById('btn-sound');
    const icon = document.getElementById('sound-icon');
    const lbl = document.getElementById('sound-label');
    if (this.soundEnabled) {
      btn.className = 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 shadow';
      icon.className = 'fa-solid fa-volume-high';
      lbl.textContent = 'Suara Aktif';
      this.playAlarm(true);
    } else {
      btn.className = 'px-3.5 py-2 rounded-xl text-xs font-extrabold bg-slate-800 hover:bg-slate-700 text-slate-400 flex items-center gap-1.5 border border-slate-700';
      icon.className = 'fa-solid fa-volume-xmark';
      lbl.textContent = 'Suara Mati';
    }
  }

  playAlarm(force = false) {
    if (!this.soundEnabled && !force) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      const notes = [880, 1174.66, 880, 1174.66];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.14);
        gain.gain.setValueAtTime(0.3, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.25);
      });
    } catch {}
  }

  showToast(msg) {
    const t = document.getElementById('kds-toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
  }
}

window.kds = new DapurKDS();
