/**
 * Customer Self-Order Application (/menu?meja={id})
 * Mobile-first, no-login QR Table ordering with real-time QRIS/Cashier payment & KDS tracking
 */

class SelfOrderApp {
  constructor() {
    this.tableRaw = '01';
    this.tableNumber = 'Meja 01';
    this.restaurant = {};
    this.categories = [];
    this.menu = [];
    this.selectedCategory = 'all';
    this.searchQuery = '';
    this.cart = [];
    this.modalItem = null;
    this.modalQty = 1;
    this.activeOrder = null;
    this.notifiedEvents = new Set();
    this.qrisTimerInterval = null;
    this.pollInterval = null;
    this.sse = null;

    this.init();
  }

  async init() {
    this.detectTableFromUrl();
    this.bindEvents();
    await this.loadMenu();
    await this.restoreActiveOrder();
    this.connectSSE();
    this.startPollingFallback();
  }

  detectTableFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('meja') || params.get('table') || '01';
    const cleaned = decodeURIComponent(raw).trim();
    this.tableRaw = cleaned || '01';

    if (/^(meja|vip|lesehan)/i.test(this.tableRaw)) {
      this.tableNumber = this.tableRaw;
    } else if (/^\d+$/.test(this.tableRaw)) {
      this.tableNumber = `Meja ${this.tableRaw.padStart(2, '0')}`;
    } else {
      this.tableNumber = `Meja ${this.tableRaw}`;
    }

    document.getElementById('table-badge').textContent = this.tableNumber;
    document.getElementById('banner-table').textContent = this.tableNumber;
    document.getElementById('cart-table-label').textContent = this.tableNumber;
  }

  getActiveOrderStorageKey() {
    return `bumi_abdi_active_order_${this.tableNumber.toLowerCase().replace(/\s+/g, '_')}`;
  }

  bindEvents() {
    const search = document.getElementById('search-input');
    if (search) {
      search.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.trim().toLowerCase();
        this.renderMenu();
      });
    }
  }

  async loadMenu() {
    try {
      const res = await fetch('/api/menu', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat menu');
      const data = await res.json();
      this.restaurant = data.restaurant || {};
      this.categories = Array.isArray(data.categories) ? data.categories : [];
      this.menu = Array.isArray(data.menu) ? data.menu : [];

      const restoName = this.restaurant.name || this.restaurant.restoName;
      if (restoName) {
        document.getElementById('resto-title').textContent = restoName;
        document.title = `Pesan Mandiri QR - ${restoName}`;
      }

      this.renderCategories();
      this.renderMenu();
      this.syncCartWithLatestMenu();
    } catch (err) {
      document.getElementById('menu-list').innerHTML = `
        <div class="bg-white rounded-3xl p-8 text-center border border-rose-200">
          <i class="fa-solid fa-wifi text-3xl text-rose-400 mb-2"></i>
          <p class="font-bold text-sm text-slate-800">Gagal memuat menu dari server</p>
          <button onclick="app.loadMenu()" class="mt-3 px-4 py-2 bg-emerald-800 text-white rounded-xl text-xs font-bold">Coba Lagi</button>
        </div>
      `;
    }
  }

  syncCartWithLatestMenu() {
    const map = new Map(this.menu.map((m) => [m.id, m]));
    this.cart = this.cart
      .filter((c) => {
        const dbItem = map.get(c.menuId);
        return dbItem && dbItem.status !== 'out_of_stock';
      })
      .map((c) => {
        const dbItem = map.get(c.menuId);
        return { ...c, name: dbItem.name, price: dbItem.price, image: dbItem.image };
      });
    this.renderFloatingCart();
  }

  connectSSE() {
    if (!('EventSource' in window)) return;
    try {
      this.sse = new EventSource('/api/events');

      this.sse.addEventListener('MENU_UPDATED', () => {
        this.loadMenu();
      });

      this.sse.addEventListener('SETTINGS_UPDATED', () => {
        this.loadMenu();
      });

      const handleOrderEvent = (e) => {
        try {
          const order = JSON.parse(e.data);
          if (this.activeOrder && (order.id === this.activeOrder.id || order.orderCode === this.activeOrder.orderCode)) {
            this.applyOrderUpdate(order);
          }
        } catch {}
      };

      this.sse.addEventListener('ORDER_CONFIRMED', handleOrderEvent);
      this.sse.addEventListener('KITCHEN_STATUS_UPDATED', handleOrderEvent);
      this.sse.addEventListener('ORDER_CANCELLED', handleOrderEvent);
    } catch {}
  }

  requestPhoneNotificationPermission() {
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch {}
  }

  sendPhoneNotification(title, body) {
    // 1. Vibrate phone if supported (Android)
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate([200, 100, 200, 100, 300]);
      }
    } catch {}

    // 2. Audible chime
    this.playChime();

    // 3. In-app toast banner
    this.showToast(`${title} — ${body}`);

    // 4. Native OS / Browser Notification Banner on HP
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, {
          body,
          icon: 'assets/logo.png',
          badge: 'assets/logo.png',
          vibrate: [200, 100, 200]
        });
      }
    } catch {}
  }

  applyOrderUpdate(newOrder) {
    const prev = this.activeOrder;
    const prevStatus = prev ? prev.orderStatus : null;
    const prevKitchen = prev ? prev.kitchenStatus : null;

    this.activeOrder = newOrder;
    this.renderOrderStatusScreen();
    this.updateActiveOrderBadge();

    const confirmedKey = `confirmed:${newOrder.id}`;
    if (prevStatus !== 'CONFIRMED' && newOrder.orderStatus === 'CONFIRMED' && !this.notifiedEvents.has(confirmedKey)) {
      this.notifiedEvents.add(confirmedKey);
      this.openActiveOrderView();
      this.sendPhoneNotification(
        `Nomor Antrean Anda: ${newOrder.queueNumber}`,
        `Pembayaran lunas (${(newOrder.paymentMethod || 'LUNAS').toUpperCase()})! Pesanan ${newOrder.tableNumber} sedang diproses dapur.`
      );
      return;
    }

    const readyKey = `ready:${newOrder.id}`;
    if (prevKitchen !== 'ready' && newOrder.kitchenStatus === 'ready' && !this.notifiedEvents.has(readyKey)) {
      this.notifiedEvents.add(readyKey);
      this.openActiveOrderView();
      this.sendPhoneNotification(
        `Pesanan ${newOrder.queueNumber} Siap Disajikan!`,
        `Hidangan untuk ${newOrder.tableNumber} sudah matang dan segera diantar.`
      );
    }
  }

  startPollingFallback() {
    this.pollInterval = setInterval(async () => {
      if (this.activeOrder && !['COMPLETED', 'CANCELLED'].includes(this.activeOrder.orderStatus)) {
        await this.refreshActiveOrder();
      }
    }, 4000);
  }

  async restoreActiveOrder() {
    const savedId = localStorage.getItem(this.getActiveOrderStorageKey());
    if (!savedId) return;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(savedId)}`, { cache: 'no-store' });
      if (!res.ok) {
        localStorage.removeItem(this.getActiveOrderStorageKey());
        return;
      }
      const data = await res.json();
      if (data.order && !['COMPLETED', 'CANCELLED'].includes(data.order.orderStatus)) {
        this.activeOrder = data.order;
        this.updateActiveOrderBadge();
      }
    } catch {}
  }

  async refreshActiveOrder() {
    if (!this.activeOrder) return;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(this.activeOrder.id)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.order) {
        const changed =
          data.order.orderStatus !== this.activeOrder.orderStatus ||
          data.order.kitchenStatus !== this.activeOrder.kitchenStatus ||
          data.order.queueNumber !== this.activeOrder.queueNumber;
        if (changed) {
          this.applyOrderUpdate(data.order);
        }
      }
    } catch {}
  }

  updateActiveOrderBadge() {
    const btn = document.getElementById('btn-active-order');
    const lbl = document.getElementById('btn-active-order-label');
    if (!this.activeOrder) {
      btn.classList.add('hidden');
      btn.classList.remove('flex');
      return;
    }
    btn.classList.remove('hidden');
    btn.classList.add('flex');
    if (this.activeOrder.queueNumber) {
      lbl.textContent = `Antrean ${this.activeOrder.queueNumber}`;
    } else if (this.activeOrder.orderStatus === 'MENUNGGU_BAYAR') {
      lbl.textContent = 'Menunggu Bayar';
    } else {
      lbl.textContent = 'Status Order';
    }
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

  renderCategories() {
    const bar = document.getElementById('category-bar');
    const cats = this.categories.length > 0
      ? this.categories
      : [{ id: 'all', name: 'Semua Menu', icon: 'fa-utensils' }];

    bar.innerHTML = cats.map((cat) => {
      const active = this.selectedCategory === cat.id;
      return `
        <button onclick="app.selectCategory('${cat.id}')"
          class="px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition ${active ? 'bg-emerald-900 text-white shadow' : 'bg-white text-slate-700 border border-stone-200 hover:bg-stone-50'}">
          <i class="fa-solid ${cat.icon || 'fa-utensils'} text-[11px]"></i>
          <span>${this.escapeHtml(cat.name)}</span>
        </button>
      `;
    }).join('');
  }

  selectCategory(catId) {
    this.selectedCategory = catId;
    this.renderCategories();
    this.renderMenu();
  }

  getCategoryName(catId) {
    const found = this.categories.find((c) => c.id === catId);
    return found ? found.name : catId;
  }

  getItemQtyInCart(menuId) {
    return this.cart
      .filter((c) => c.menuId === menuId)
      .reduce((sum, c) => sum + c.qty, 0);
  }

  renderMenu() {
    const container = document.getElementById('menu-list');
    const filtered = this.menu.filter((item) => {
      const matchCat = this.selectedCategory === 'all' || item.category === this.selectedCategory;
      const matchQ = !this.searchQuery ||
        item.name.toLowerCase().includes(this.searchQuery) ||
        (item.description && item.description.toLowerCase().includes(this.searchQuery));
      return matchCat && matchQ;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="bg-white rounded-3xl p-10 text-center border border-stone-200 text-slate-400">
          <i class="fa-solid fa-utensils text-3xl mb-2 text-stone-300"></i>
          <p class="font-bold text-slate-600 text-sm">Menu tidak ditemukan</p>
          <p class="text-xs mt-1">Coba pilih kategori lain atau hapus kata pencarian.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map((item) => {
      const isOut = item.status === 'out_of_stock';
      const inCartQty = this.getItemQtyInCart(item.id);
      return `
        <div class="bg-white rounded-2xl border border-stone-200/90 p-3 shadow-sm flex gap-3 ${isOut ? 'opacity-75' : ''}">
          <div class="relative w-24 h-24 rounded-xl overflow-hidden bg-stone-100 flex-shrink-0 cursor-pointer" onclick="${isOut ? '' : `app.openItemModal('${item.id}')`}">
            <img src="${this.escapeHtml(item.image || 'assets/logo.png')}" alt="${this.escapeHtml(item.name)}"
              class="w-full h-full object-cover ${isOut ? 'grayscale brightness-75' : ''}" onerror="this.src='assets/logo.png'">
            ${item.isBestSeller && !isOut ? '<span class="absolute top-1.5 left-1.5 bg-amber-400 text-emerald-950 text-[9px] font-black px-1.5 py-0.5 rounded-md shadow">Favorit</span>' : ''}
            ${isOut
              ? '<div class="absolute inset-0 bg-black/45 flex items-center justify-center"><span class="bg-rose-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full uppercase shadow border border-white/30">Belum Ready</span></div>'
              : '<span class="absolute bottom-1.5 left-1.5 bg-emerald-600/95 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-md shadow flex items-center gap-0.5"><i class="fa-solid fa-circle-check text-[8px]"></i> Ready</span>'
            }
          </div>

          <div class="flex-1 min-w-0 flex flex-col justify-between">
            <div onclick="${isOut ? '' : `app.openItemModal('${item.id}')`}" class="${isOut ? '' : 'cursor-pointer'}">
              <div class="flex items-center gap-1.5">
                <span class="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded">${this.escapeHtml(this.getCategoryName(item.category))}</span>
              </div>
              <h3 class="font-extrabold text-sm text-slate-900 mt-1 leading-snug line-clamp-1">${this.escapeHtml(item.name)}</h3>
              <p class="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-relaxed">${this.escapeHtml(item.description || '')}</p>
            </div>

            <div class="flex items-center justify-between mt-2 pt-1.5 border-t border-stone-100">
              <span class="font-black text-sm text-emerald-900">${this.formatRupiah(item.price)}</span>
              ${isOut
                ? `<span class="text-[11px] font-bold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg">Belum Ready</span>`
                : inCartQty > 0
                  ? `<div class="flex items-center gap-1.5">
                      <button onclick="app.quickDecrement('${item.id}')" class="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 font-black text-slate-700 text-xs">−</button>
                      <span class="w-5 text-center font-extrabold text-xs text-slate-900">${inCartQty}</span>
                      <button onclick="app.openItemModal('${item.id}')" class="w-7 h-7 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white font-black text-xs">+</button>
                    </div>`
                  : `<button onclick="app.openItemModal('${item.id}')" class="px-3 py-1.5 bg-emerald-800 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold shadow-sm active:scale-95 transition flex items-center gap-1">
                      <i class="fa-solid fa-plus text-[10px]"></i> Tambah
                    </button>`
              }
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  openItemModal(menuId) {
    const item = this.menu.find((m) => m.id === menuId);
    if (!item || item.status === 'out_of_stock') return;

    this.modalItem = item;
    this.modalQty = 1;

    document.getElementById('modal-img').src = item.image || 'assets/logo.png';
    document.getElementById('modal-cat').textContent = this.getCategoryName(item.category);
    document.getElementById('modal-name').textContent = item.name;
    document.getElementById('modal-price').textContent = this.formatRupiah(item.price);
    document.getElementById('modal-desc').textContent = item.description || '';
    document.getElementById('modal-notes').value = '';
    document.getElementById('modal-qty').textContent = '1';

    const varWrap = document.getElementById('modal-variants-wrap');
    const varList = document.getElementById('modal-variants');
    if (Array.isArray(item.variants) && item.variants.length > 0) {
      varWrap.classList.remove('hidden');
      varList.innerHTML = item.variants.map((v, i) => `
        <label class="flex items-center gap-2.5 p-2.5 border border-stone-200 rounded-xl cursor-pointer hover:bg-emerald-50/50">
          <input type="radio" name="item-variant" value="${this.escapeHtml(v)}" ${i === 0 ? 'checked' : ''} class="accent-emerald-800 w-4 h-4">
          <span class="text-xs font-bold text-slate-800">${this.escapeHtml(v)}</span>
        </label>
      `).join('');
    } else {
      varWrap.classList.add('hidden');
      varList.innerHTML = '';
    }

    this.updateModalSubtotal();
    const modal = document.getElementById('item-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  closeItemModal() {
    const modal = document.getElementById('item-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  changeModalQty(delta) {
    this.modalQty = Math.max(1, Math.min(50, this.modalQty + delta));
    document.getElementById('modal-qty').textContent = String(this.modalQty);
    this.updateModalSubtotal();
  }

  updateModalSubtotal() {
    if (!this.modalItem) return;
    document.getElementById('modal-btn-subtotal').textContent = this.formatRupiah(this.modalItem.price * this.modalQty);
  }

  confirmAddFromModal() {
    if (!this.modalItem) return;
    const varEl = document.querySelector('input[name="item-variant"]:checked');
    const variant = varEl ? varEl.value : '';
    const notes = document.getElementById('modal-notes').value.trim();

    const existing = this.cart.find(
      (c) => c.menuId === this.modalItem.id && c.variant === variant && c.notes === notes
    );
    if (existing) {
      existing.qty += this.modalQty;
    } else {
      this.cart.push({
        menuId: this.modalItem.id,
        name: this.modalItem.name,
        price: this.modalItem.price,
        image: this.modalItem.image,
        qty: this.modalQty,
        variant,
        notes
      });
    }

    this.closeItemModal();
    this.renderFloatingCart();
    this.renderMenu();
    this.showToast(`+ ${this.modalQty}x ${this.modalItem.name} ditambahkan`);
  }

  quickDecrement(menuId) {
    for (let i = this.cart.length - 1; i >= 0; i--) {
      if (this.cart[i].menuId === menuId) {
        this.cart[i].qty -= 1;
        if (this.cart[i].qty <= 0) this.cart.splice(i, 1);
        break;
      }
    }
    this.renderFloatingCart();
    this.renderMenu();
  }

  getTotals() {
    const subtotal = this.cart.reduce((s, c) => s + c.price * c.qty, 0);
    const taxRate = Number(this.restaurant.taxRate) || 0;
    const tax = Math.round((subtotal * taxRate) / 100);
    const total = subtotal + tax;
    const count = this.cart.reduce((s, c) => s + c.qty, 0);
    return { subtotal, tax, total, count };
  }

  renderFloatingCart() {
    const bar = document.getElementById('floating-cart');
    const { total, count } = this.getTotals();
    if (count === 0) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    document.getElementById('cart-count-badge').textContent = String(count);
    document.getElementById('cart-total-bar').textContent = this.formatRupiah(total);
  }

  openCartModal() {
    if (this.cart.length === 0) return;
    this.renderCartModal();
    const modal = document.getElementById('cart-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  closeCartModal() {
    const modal = document.getElementById('cart-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  renderCartModal() {
    const list = document.getElementById('cart-items-list');
    if (this.cart.length === 0) {
      this.closeCartModal();
      return;
    }

    list.innerHTML = this.cart.map((c, idx) => `
      <div class="bg-stone-50 border border-stone-200 rounded-2xl p-3 flex items-start justify-between gap-2.5">
        <div class="flex-1 min-w-0">
          <h4 class="font-extrabold text-xs text-slate-900">${this.escapeHtml(c.name)}</h4>
          ${c.variant ? `<span class="inline-block text-[10px] font-bold bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded mt-1">${this.escapeHtml(c.variant)}</span>` : ''}
          ${c.notes ? `<p class="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-1.5"><i class="fa-regular fa-note-sticky mr-1"></i>${this.escapeHtml(c.notes)}</p>` : ''}
          <p class="font-black text-xs text-emerald-800 mt-1.5">${this.formatRupiah(c.price * c.qty)}</p>
        </div>
        <div class="flex items-center gap-1.5 flex-shrink-0">
          <button onclick="app.updateCartQty(${idx}, -1)" class="w-7 h-7 rounded-lg bg-white border border-stone-300 font-black text-xs">−</button>
          <span class="w-6 text-center font-extrabold text-xs">${c.qty}</span>
          <button onclick="app.updateCartQty(${idx}, 1)" class="w-7 h-7 rounded-lg bg-emerald-800 text-white font-black text-xs">+</button>
        </div>
      </div>
    `).join('');

    const { subtotal, tax, total } = this.getTotals();
    document.getElementById('cart-subtotal').textContent = this.formatRupiah(subtotal);
    const taxRow = document.getElementById('cart-tax-row');
    if (tax > 0) {
      taxRow.classList.remove('hidden');
      taxRow.classList.add('flex');
      document.getElementById('cart-tax').textContent = this.formatRupiah(tax);
    } else {
      taxRow.classList.add('hidden');
    }
    document.getElementById('cart-grand-total').textContent = this.formatRupiah(total);
  }

  updateCartQty(idx, delta) {
    if (!this.cart[idx]) return;
    this.cart[idx].qty += delta;
    if (this.cart[idx].qty <= 0) this.cart.splice(idx, 1);
    this.renderFloatingCart();
    this.renderMenu();
    this.renderCartModal();
  }

  openPaymentChoice() {
    if (this.cart.length === 0) return;
    this.requestPhoneNotificationPermission();
    const { total } = this.getTotals();
    document.getElementById('pay-choice-total').textContent = this.formatRupiah(total);
    document.getElementById('pay-error-msg').classList.add('hidden');
    this.closeCartModal();
    const modal = document.getElementById('payment-choice-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  closePaymentChoice() {
    const modal = document.getElementById('payment-choice-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async submitOrderFromCart(paymentMethod) {
    if (this.cart.length === 0) return;
    const nameInput = document.getElementById('customer-name-input');
    const nameErr = document.getElementById('cart-name-error');
    const orderErr = document.getElementById('cart-order-error');
    if (nameErr) nameErr.classList.add('hidden');
    if (orderErr) orderErr.classList.add('hidden');

    const customerName = nameInput ? nameInput.value.trim() : '';
    if (!customerName) {
      if (nameErr) nameErr.classList.remove('hidden');
      if (nameInput) nameInput.focus();
      return;
    }

    this.requestPhoneNotificationPermission();
    const btnGw = document.getElementById('btn-cart-gateway');
    const btnCashier = document.getElementById('btn-cart-cashier');
    if (btnGw) btnGw.disabled = true;
    if (btnCashier) btnCashier.disabled = true;

    try {
      await this.submitOrder(paymentMethod);
    } catch (err) {
      if (orderErr) {
        orderErr.textContent = err.message || 'Gagal membuat pesanan.';
        orderErr.classList.remove('hidden');
      }
    } finally {
      if (btnGw) btnGw.disabled = false;
      if (btnCashier) btnCashier.disabled = false;
    }
  }

  async submitOrder(paymentMethod) {
    const errEl = document.getElementById('pay-error-msg');
    const cartErrEl = document.getElementById('cart-order-error');
    if (errEl) errEl.classList.add('hidden');
    if (cartErrEl) cartErrEl.classList.add('hidden');

    const btnQris = document.getElementById('btn-pay-qris');
    const btnCashier = document.getElementById('btn-pay-cashier');
    if (btnQris) btnQris.disabled = true;
    if (btnCashier) btnCashier.disabled = true;

    try {
      const customerName = document.getElementById('customer-name-input').value.trim();
      if (!customerName) {
        throw new Error('Mohon isi Nama Pemesan terlebih dahulu.');
      }
      // Notice: We ONLY send menuId, qty, variant, notes — backend strictly validates & computes price!
      const payload = {
        tableNumber: this.tableNumber,
        customerName,
        paymentMethod,
        items: this.cart.map((c) => ({
          menuId: c.menuId,
          qty: c.qty,
          variant: c.variant,
          notes: c.notes
        }))
      };

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal membuat pesanan.');
      }

      this.activeOrder = data.order;
      localStorage.setItem(this.getActiveOrderStorageKey(), data.order.id);
      this.cart = [];
      this.renderFloatingCart();
      this.renderMenu();
      this.closeCartModal();
      this.closePaymentChoice();
      this.updateActiveOrderBadge();
      this.openActiveOrderView();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message || 'Terjadi kesalahan jaringan.';
        errEl.classList.remove('hidden');
      }
      if (cartErrEl) {
        cartErrEl.textContent = err.message || 'Terjadi kesalahan jaringan.';
        cartErrEl.classList.remove('hidden');
      }
    } finally {
      if (btnQris) btnQris.disabled = false;
      if (btnCashier) btnCashier.disabled = false;
    }
  }

  openActiveOrderView() {
    if (!this.activeOrder) return;
    this.renderOrderStatusScreen();
    const screen = document.getElementById('order-status-screen');
    screen.classList.remove('hidden');
    screen.classList.add('flex');
  }

  closeOrderStatusScreen() {
    const screen = document.getElementById('order-status-screen');
    screen.classList.add('hidden');
    screen.classList.remove('flex');
  }

  renderOrderStatusScreen() {
    const o = this.activeOrder;
    if (!o) return;

    const sQris = document.getElementById('state-qris');
    const sCashier = document.getElementById('state-cashier-wait');
    const sConfirmed = document.getElementById('state-confirmed');
    const sCancelled = document.getElementById('state-cancelled');

    [sQris, sCashier, sConfirmed, sCancelled].forEach((el) => el.classList.add('hidden'));
    if (this.qrisTimerInterval) {
      clearInterval(this.qrisTimerInterval);
      this.qrisTimerInterval = null;
    }

    if (o.orderStatus === 'CANCELLED') {
      sCancelled.classList.remove('hidden');
    } else if (o.orderStatus === 'MENUNGGU_BAYAR' && o.paymentMethod === 'qris') {
      sQris.classList.remove('hidden');
      document.getElementById('qris-order-code').textContent = o.orderCode || o.id;
      document.getElementById('qris-table').textContent = o.tableNumber;
      document.getElementById('qris-total').textContent = this.formatRupiah(o.total);

      const qrEl = document.getElementById('qris-canvas');
      qrEl.innerHTML = '';
      if (window.QRCode) {
        new QRCode(qrEl, {
          text: o.qrisPayload || `QRIS:${o.orderCode}:${o.total}`,
          width: 200,
          height: 200,
          colorDark: '#064e3b',
          colorLight: '#ffffff'
        });
      }
      this.startQrisCountdown(o.qrisExpiresAt);
    } else if (o.orderStatus === 'MENUNGGU_BAYAR') {
      sCashier.classList.remove('hidden');
      document.getElementById('cashier-order-code').textContent = o.orderCode || o.id;
      document.getElementById('cashier-table').textContent = o.tableNumber;
      document.getElementById('cashier-total').textContent = this.formatRupiah(o.total);
    } else {
      // CONFIRMED or COMPLETED -> Display Huge Queue Number + Real-Time KDS Status
      sConfirmed.classList.remove('hidden');
      document.getElementById('confirmed-queue-number').textContent = o.queueNumber || 'A-001';
      document.getElementById('confirmed-table').textContent = o.tableNumber;
      document.getElementById('confirmed-order-code').textContent = o.orderCode || o.id;

      const kStatus = o.kitchenStatus || 'waiting';
      const pill = document.getElementById('live-status-pill');
      const stepWait = document.getElementById('step-waiting');
      const stepCook = document.getElementById('step-cooking');
      const stepReady = document.getElementById('step-ready');

      const activeDone = 'w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center text-sm flex-shrink-0 shadow';
      const activeNow = 'w-9 h-9 rounded-full bg-amber-500 text-white flex items-center justify-center text-sm flex-shrink-0 shadow animate-pulse';
      const inactive = 'w-9 h-9 rounded-full bg-stone-200 text-stone-500 flex items-center justify-center text-sm flex-shrink-0';

      if (kStatus === 'waiting') {
        pill.className = 'text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800';
        pill.textContent = 'Menunggu Diproses Dapur';
        stepWait.className = activeNow;
        stepCook.className = inactive;
        stepReady.className = inactive;
      } else if (kStatus === 'cooking') {
        pill.className = 'text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-orange-100 text-orange-800';
        pill.textContent = 'Sedang Dimasak';
        stepWait.className = activeDone;
        stepCook.className = activeNow;
        stepReady.className = inactive;
      } else {
        pill.className = 'text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800';
        pill.textContent = kStatus === 'completed' ? 'Selesai Disajikan' : 'Siap Disajikan!';
        stepWait.className = activeDone;
        stepCook.className = activeDone;
        stepReady.className = activeDone;
      }
    }

    // Shared items list
    const itemsList = document.getElementById('status-items-list');
    itemsList.innerHTML = (o.items || []).map((it) => `
      <div class="flex justify-between items-start gap-2 pb-2 border-b border-stone-100 last:border-0 last:pb-0">
        <div>
          <p class="font-bold text-slate-800">${it.qty}x ${this.escapeHtml(it.name)}</p>
          ${it.variant ? `<span class="text-[10px] text-slate-500">${this.escapeHtml(it.variant)}</span>` : ''}
          ${it.notes ? `<p class="text-[10px] text-amber-700 font-semibold">Catatan: ${this.escapeHtml(it.notes)}</p>` : ''}
        </div>
        <span class="font-bold text-slate-700 whitespace-nowrap">${this.formatRupiah(it.price * it.qty)}</span>
      </div>
    `).join('');
    document.getElementById('status-total').textContent = this.formatRupiah(o.total);
  }

  startQrisCountdown(expiresIso) {
    const el = document.getElementById('qris-countdown');
    const expireTs = expiresIso ? new Date(expiresIso).getTime() : Date.now() + 15 * 60 * 1000;

    const tick = () => {
      const diff = Math.max(0, Math.floor((expireTs - Date.now()) / 1000));
      const m = String(Math.floor(diff / 60)).padStart(2, '0');
      const s = String(diff % 60).padStart(2, '0');
      el.textContent = `${m}:${s}`;
      if (diff <= 0 && this.qrisTimerInterval) {
        clearInterval(this.qrisTimerInterval);
        el.textContent = 'Kedaluwarsa';
      }
    };
    tick();
    this.qrisTimerInterval = setInterval(tick, 1000);
  }

  async simulateQrisPaid() {
    if (!this.activeOrder) return;
    const btn = document.getElementById('btn-confirm-qris');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memverifikasi Pembayaran...';

    try {
      const res = await fetch('/api/webhooks/qris', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: this.activeOrder.id,
          status: 'PAID',
          transactionId: `QRIS-${Date.now()}`
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Konfirmasi gagal');

      this.applyOrderUpdate(data.order);
    } catch (err) {
      this.showToast(err.message || 'Gagal konfirmasi QRIS');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-circle-check"></i><span>Saya Sudah Bayar (Konfirmasi QRIS)</span>';
    }
  }

  startNewOrder() {
    localStorage.removeItem(this.getActiveOrderStorageKey());
    this.activeOrder = null;
    this.updateActiveOrderBadge();
    this.closeOrderStatusScreen();
  }

  async callWaiter() {
    try {
      await fetch('/api/call-waiter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: this.tableNumber })
      });
      this.showToast(`Pelayan dipanggil ke ${this.tableNumber}`);
    } catch {
      this.showToast('Gagal memanggil pelayan');
    }
  }

  playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      [659.25, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.25, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.45);
      });
    } catch {}
  }

  showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
  }
}

window.app = new SelfOrderApp();
