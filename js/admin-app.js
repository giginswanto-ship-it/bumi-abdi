/**
 * Panel Admin Controller (/admin)
 * CRUD Menu, Table QR Code Generator (Download PNG & Print), Daily Sales Report & Transaction History
 */

class AdminApp {
  constructor() {
    this.categories = [];
    this.menu = [];
    this.restaurant = {};
    this.searchQuery = '';
    this.categoryFilter = 'all';
    this.editingId = null;
    this.serverBaseUrl = window.location.origin;

    this.init();
  }

  async init() {
    const today = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    document.getElementById('report-date').value = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

    document.getElementById('admin-menu-search').addEventListener('input', (e) => {
      this.searchQuery = e.target.value.trim().toLowerCase();
      this.renderMenuTable();
    });

    document.getElementById('admin-menu-cat-filter').addEventListener('change', (e) => {
      this.categoryFilter = e.target.value;
      this.renderMenuTable();
    });

    await this.loadServerInfo();
    await this.loadMenu();
    this.connectSSE();
  }

  async loadServerInfo() {
    try {
      const res = await fetch('/api/server-info', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        this.serverBaseUrl = data.baseUrl || window.location.origin;
        this.restaurant = data.restaurant || {};
        document.getElementById('qr-base-url').value = this.serverBaseUrl;
        if (this.restaurant.totalTables) {
          document.getElementById('qr-table-count').value = Math.min(20, this.restaurant.totalTables);
        }
      }
    } catch {
      document.getElementById('qr-base-url').value = window.location.origin;
    }
  }

  async loadMenu() {
    try {
      const res = await fetch('/api/menu', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      this.categories = Array.isArray(data.categories) ? data.categories : [];
      this.menu = Array.isArray(data.menu) ? data.menu : [];
      this.restaurant = data.restaurant || this.restaurant;

      this.populateCategorySelects();
      this.renderMenuTable();
    } catch {}
  }

  connectSSE() {
    if (!('EventSource' in window)) return;
    try {
      const es = new EventSource('/api/events');
      es.addEventListener('MENU_UPDATED', () => this.loadMenu());
      ['ORDER_CREATED', 'ORDER_CONFIRMED', 'KITCHEN_STATUS_UPDATED'].forEach((ev) => {
        es.addEventListener(ev, () => {
          if (!document.getElementById('tab-reports').classList.contains('hidden')) {
            this.loadDailyReport();
          }
        });
      });
    } catch {}
  }

  switchTab(tab) {
    ['menu', 'qr', 'reports'].forEach((t) => {
      const sec = document.getElementById(`tab-${t}`);
      const btn = document.getElementById(`tab-btn-${t}`);
      if (t === tab) {
        sec.classList.remove('hidden');
        btn.className = 'admin-tab px-3.5 py-2 rounded-xl text-xs font-extrabold bg-emerald-900 text-white shadow-sm';
      } else {
        sec.classList.add('hidden');
        btn.className = 'admin-tab px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-white';
      }
    });

    if (tab === 'qr') this.renderQrGrid();
    if (tab === 'reports') this.loadDailyReport();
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

  getCatName(catId) {
    const found = this.categories.find((c) => c.id === catId);
    return found ? found.name : catId;
  }

  populateCategorySelects() {
    const nonAll = this.categories.filter((c) => c.id !== 'all');
    const filterEl = document.getElementById('admin-menu-cat-filter');
    const currentFilter = this.categoryFilter;
    filterEl.innerHTML = `<option value="all">Semua Kategori</option>` + nonAll.map((c) =>
      `<option value="${this.escapeHtml(c.id)}">${this.escapeHtml(c.name)}</option>`
    ).join('');
    filterEl.value = currentFilter;

    const formEl = document.getElementById('f-category');
    formEl.innerHTML = nonAll.map((c) =>
      `<option value="${this.escapeHtml(c.id)}">${this.escapeHtml(c.name)}</option>`
    ).join('');
  }

  renderMenuTable() {
    const tbody = document.getElementById('admin-menu-tbody');
    const list = this.menu.filter((m) => {
      const matchCat = this.categoryFilter === 'all' || m.category === this.categoryFilter;
      const matchQ = !this.searchQuery ||
        m.name.toLowerCase().includes(this.searchQuery) ||
        (m.code || '').toLowerCase().includes(this.searchQuery);
      return matchCat && matchQ;
    });

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">Tidak ada menu yang cocok.</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map((m, idx) => {
      const available = m.status !== 'out_of_stock';
      return `
        <tr class="border-b border-stone-100 hover:bg-stone-50">
          <td class="px-4 py-3 text-center font-mono text-slate-400">${idx + 1}</td>
          <td class="px-4 py-3">
            <div class="flex items-center gap-3">
              <img src="${this.escapeHtml(m.image || 'assets/logo.png')}" alt="" class="w-12 h-12 rounded-xl object-cover border border-stone-200 flex-shrink-0" onerror="this.src='assets/logo.png'">
              <div class="min-w-0">
                <div class="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <span>${this.escapeHtml(m.name)}</span>
                  ${m.isBestSeller ? '<span class="text-[9px] bg-amber-100 text-amber-800 font-black px-1.5 py-0.5 rounded">Favorit</span>' : ''}
                </div>
                <p class="text-[11px] text-slate-500 line-clamp-1">${this.escapeHtml(m.description || '')}</p>
                <span class="font-mono text-[10px] text-slate-400">${this.escapeHtml(m.code || '-')}</span>
              </div>
            </div>
          </td>
          <td class="px-4 py-3">
            <span class="px-2.5 py-1 bg-stone-100 text-slate-700 font-bold rounded-lg">${this.escapeHtml(this.getCatName(m.category))}</span>
          </td>
          <td class="px-4 py-3 font-black text-emerald-900 whitespace-nowrap">${this.formatRupiah(m.price)}</td>
          <td class="px-4 py-3 text-center">
            <button onclick="admin.toggleStock('${m.id}', '${available ? 'out_of_stock' : 'available'}')"
              class="px-3 py-1 rounded-full font-extrabold text-[11px] transition ${available ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200' : 'bg-rose-100 text-rose-700 hover:bg-rose-200'}">
              <i class="fa-solid ${available ? 'fa-check' : 'fa-ban'} mr-1"></i>${available ? 'Tersedia' : 'Habis'}
            </button>
          </td>
          <td class="px-4 py-3 text-right whitespace-nowrap">
            <button onclick="admin.openMenuModal('${m.id}')" class="p-2 text-blue-600 hover:bg-blue-50 rounded-lg" title="Edit">
              <i class="fa-regular fa-pen-to-square"></i>
            </button>
            <button onclick="admin.deleteMenu('${m.id}', '${this.escapeHtml(m.name).replace(/'/g, "\\'")}')" class="p-2 text-rose-600 hover:bg-rose-50 rounded-lg" title="Hapus">
              <i class="fa-regular fa-trash-can"></i>
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  openMenuModal(editId = null) {
    this.editingId = editId;
    const form = document.getElementById('admin-menu-form');
    form.reset();

    if (editId) {
      const m = this.menu.find((x) => x.id === editId);
      if (!m) return;
      document.getElementById('menu-modal-heading').textContent = 'Edit Menu';
      document.getElementById('f-name').value = m.name || '';
      document.getElementById('f-code').value = m.code || '';
      document.getElementById('f-category').value = m.category || 'camilan';
      document.getElementById('f-price').value = m.price || 0;
      document.getElementById('f-desc').value = m.description || '';
      document.getElementById('f-image').value = m.image || '';
      document.getElementById('f-variants').value = (m.variants || []).join(', ');
      document.getElementById('f-bestseller').checked = Boolean(m.isBestSeller);
      document.getElementById('f-status').value = m.status === 'out_of_stock' ? 'out_of_stock' : 'available';
      this.updatePhotoPreview(m.image || '');
    } else {
      document.getElementById('menu-modal-heading').textContent = 'Tambah Menu Baru';
      document.getElementById('f-code').value = 'MNU-' + Math.floor(100 + Math.random() * 900);
      document.getElementById('f-status').value = 'available';
      this.updatePhotoPreview('');
    }

    const modal = document.getElementById('admin-menu-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  closeMenuModal() {
    const modal = document.getElementById('admin-menu-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  updatePhotoPreview(url) {
    const wrap = document.getElementById('admin-photo-preview-wrap');
    const img = document.getElementById('admin-photo-preview');
    const empty = document.getElementById('admin-photo-empty');
    if (!wrap || !img || !empty) return;
    const cleaned = (url || '').trim();
    if (cleaned && cleaned !== 'assets/logo.png') {
      img.src = cleaned;
      wrap.classList.remove('hidden');
      empty.classList.add('hidden');
    } else {
      img.src = 'assets/logo.png';
      wrap.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }

  clearPhoto() {
    document.getElementById('f-image').value = '';
    document.getElementById('f-image-file').value = '';
    this.updatePhotoPreview('');
  }

  async uploadImageFile(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('File bukan gambar valid'));
        img.onload = () => {
          const maxDim = 800;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    const res = await fetch('/api/upload-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl })
    });
    if (res.ok) {
      const result = await res.json();
      if (result.success && result.url) return result.url;
    }
    return dataUrl;
  }

  async handleImageUpload(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const url = await this.uploadImageFile(file);
      document.getElementById('f-image').value = url;
      this.updatePhotoPreview(url);
      this.showToast('Foto produk berhasil diunggah!');
    } catch (err) {
      alert(err.message || 'Gagal mengunggah foto');
    }
  }

  async handlePhotoDrop(e) {
    e.preventDefault();
    const dz = document.getElementById('admin-photo-dropzone');
    if (dz) dz.classList.remove('border-emerald-700', 'bg-emerald-50');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    try {
      const url = await this.uploadImageFile(file);
      document.getElementById('f-image').value = url;
      this.updatePhotoPreview(url);
      this.showToast('Foto produk berhasil diunggah!');
    } catch (err) {
      alert(err.message || 'Gagal mengunggah foto');
    }
  }

  async saveMenu(e) {
    e.preventDefault();
    const payload = {
      name: document.getElementById('f-name').value.trim(),
      code: document.getElementById('f-code').value.trim(),
      category: document.getElementById('f-category').value,
      price: Number(document.getElementById('f-price').value) || 0,
      description: document.getElementById('f-desc').value.trim(),
      image: document.getElementById('f-image').value.trim() || 'assets/logo.png',
      variants: document.getElementById('f-variants').value.split(',').map((s) => s.trim()).filter(Boolean),
      isBestSeller: document.getElementById('f-bestseller').checked,
      status: document.getElementById('f-status').value
    };

    try {
      const url = this.editingId ? `/api/menu/${encodeURIComponent(this.editingId)}` : '/api/menu';
      const method = this.editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Gagal menyimpan menu');

      this.closeMenuModal();
      await this.loadMenu();
      this.showToast('Menu berhasil disimpan & tersinkronisasi!');
    } catch (err) {
      alert(err.message || 'Gagal menyimpan menu');
    }
  }

  async toggleStock(id, nextStatus) {
    try {
      const res = await fetch(`/api/menu/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      if (res.ok) {
        await this.loadMenu();
        this.showToast(nextStatus === 'available' ? 'Stok diubah menjadi Tersedia' : 'Stok diubah menjadi Habis');
      }
    } catch {}
  }

  async deleteMenu(id, name) {
    if (!confirm(`Hapus menu "${name}"?`)) return;
    try {
      const res = await fetch(`/api/menu/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        await this.loadMenu();
        this.showToast(`Menu "${name}" dihapus.`);
      }
    } catch {}
  }

  // =========================================================================
  // TAB 2: GENERATOR QR CODE PER MEJA
  // =========================================================================
  renderQrGrid() {
    const base = (document.getElementById('qr-base-url').value || window.location.origin).trim().replace(/\/+$/, '');
    const count = Math.max(1, Math.min(50, Number(document.getElementById('qr-table-count').value) || 12));
    const grid = document.getElementById('qr-print-area');

    let html = '';
    for (let i = 1; i <= count; i++) {
      const num = String(i).padStart(2, '0');
      const targetUrl = `${base}/menu?meja=${num}`;
      html += `
        <div class="qr-card-print bg-white rounded-3xl border-2 border-emerald-900/20 p-5 text-center shadow-sm flex flex-col items-center justify-between gap-3">
          <div>
            <p class="text-[10px] font-black uppercase tracking-widest text-amber-700">${this.escapeHtml(this.restaurant.name || 'BUMI ABDI RESTO')}</p>
            <h3 class="font-black text-2xl text-emerald-950 mt-0.5">MEJA ${num}</h3>
            <p class="text-[11px] text-slate-500">Scan QR untuk Pesan & Bayar</p>
          </div>
          <div id="qr-box-${num}" class="p-3 bg-white border border-stone-200 rounded-2xl"></div>
          <p class="font-mono text-[10px] text-slate-400 break-all">${this.escapeHtml(targetUrl)}</p>
          <div class="flex gap-2 w-full print:hidden">
            <a href="/menu?meja=${num}" target="_blank" class="flex-1 py-2 bg-stone-100 hover:bg-stone-200 text-slate-700 font-bold text-[11px] rounded-xl">
              <i class="fa-solid fa-arrow-up-right-from-square mr-1"></i> Uji
            </a>
            <button onclick="admin.downloadQrPng('${num}')" class="flex-1 py-2 bg-emerald-900 hover:bg-emerald-800 text-white font-extrabold text-[11px] rounded-xl">
              <i class="fa-solid fa-download mr-1"></i> PNG
            </button>
          </div>
        </div>
      `;
    }
    grid.innerHTML = html;

    if (window.QRCode) {
      for (let i = 1; i <= count; i++) {
        const num = String(i).padStart(2, '0');
        const targetUrl = `${base}/menu?meja=${num}`;
        const box = document.getElementById(`qr-box-${num}`);
        if (box) {
          new QRCode(box, {
            text: targetUrl,
            width: 150,
            height: 150,
            colorDark: '#064e3b',
            colorLight: '#ffffff'
          });
        }
      }
    }
  }

  downloadQrPng(num) {
    const box = document.getElementById(`qr-box-${num}`);
    if (!box) return;
    const canvas = box.querySelector('canvas');
    const img = box.querySelector('img');
    const dataUrl = canvas ? canvas.toDataURL('image/png') : (img ? img.src : null);
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `QR_Meja_${num}_BumiAbdi.png`;
    a.click();
  }

  // =========================================================================
  // TAB 3: LAPORAN PENJUALAN & RIWAYAT TRANSAKSI HARIAN
  // =========================================================================
  async loadDailyReport() {
    const date = document.getElementById('report-date').value;
    try {
      const res = await fetch(`/api/reports/daily?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const s = data.summary || {};

      document.getElementById('rep-revenue').textContent = this.formatRupiah(s.totalRevenue || 0);
      document.getElementById('rep-paid').textContent = String(s.paidCount || 0);
      document.getElementById('rep-pending').textContent = String(s.pendingCount || 0);
      document.getElementById('rep-avg').textContent = this.formatRupiah(s.avgOrderValue || 0);

      const m = s.byMethod || {};
      document.getElementById('rep-methods').innerHTML = `
        <div class="flex justify-between p-2.5 bg-stone-50 rounded-xl"><span class="font-bold">QRIS</span><span class="font-black text-emerald-900">${this.formatRupiah(m.qris || 0)}</span></div>
        <div class="flex justify-between p-2.5 bg-stone-50 rounded-xl"><span class="font-bold">Tunai (Cash)</span><span class="font-black text-emerald-900">${this.formatRupiah(m.cash || 0)}</span></div>
        <div class="flex justify-between p-2.5 bg-stone-50 rounded-xl"><span class="font-bold">EDC / Transfer</span><span class="font-black text-emerald-900">${this.formatRupiah(m.edc || 0)}</span></div>
      `;

      const topEl = document.getElementById('rep-top-items');
      const top = data.topItems || [];
      topEl.innerHTML = top.length === 0
        ? '<p class="text-slate-400">Belum ada penjualan pada tanggal ini.</p>'
        : top.map((it, i) => `
            <div class="flex items-center justify-between p-2.5 bg-stone-50 rounded-xl">
              <div class="flex items-center gap-2.5">
                <span class="w-6 h-6 rounded-lg bg-emerald-900 text-amber-300 font-black text-[11px] flex items-center justify-center">${i + 1}</span>
                <span class="font-extrabold text-slate-800">${this.escapeHtml(it.name)}</span>
              </div>
              <div class="text-right">
                <span class="font-black text-emerald-900">${it.qty} porsi</span>
                <span class="text-slate-400 ml-2">${this.formatRupiah(it.revenue)}</span>
              </div>
            </div>
          `).join('');

      const tbody = document.getElementById('rep-tx-tbody');
      const txs = data.transactions || [];
      tbody.innerHTML = txs.length === 0
        ? '<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi pada tanggal ini.</td></tr>'
        : txs.map((o) => {
            const st = o.orderStatus || (o.paymentStatus === 'paid' ? 'CONFIRMED' : 'MENUNGGU_BAYAR');
            const badge =
              st === 'COMPLETED' ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">Selesai</span>' :
              st === 'CONFIRMED' ? '<span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">Confirmed</span>' :
              st === 'CANCELLED' ? '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold">Batal</span>' :
              '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">Menunggu Bayar</span>';

            return `
              <tr class="border-b border-stone-100 hover:bg-stone-50">
                <td class="px-4 py-3 font-mono text-slate-500">${new Date(o.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</td>
                <td class="px-4 py-3 font-mono font-black text-emerald-900">${this.escapeHtml(o.queueNumber || '-')}</td>
                <td class="px-4 py-3">
                  <div class="font-mono font-bold text-slate-800">${this.escapeHtml(o.orderCode || o.id)}</div>
                  <div class="text-[11px] text-slate-500">${this.escapeHtml(o.tableNumber)} • ${this.escapeHtml(o.customerName || '-')}</div>
                </td>
                <td class="px-4 py-3 text-slate-700 max-w-xs">${(o.items || []).map((i) => `${i.qty}x ${this.escapeHtml(i.name)}`).join(', ')}</td>
                <td class="px-4 py-3 uppercase font-bold text-[11px]">${this.escapeHtml(o.paymentMethod || '-')}</td>
                <td class="px-4 py-3">${badge}</td>
                <td class="px-4 py-3 text-right font-black text-emerald-900 whitespace-nowrap">${this.formatRupiah(o.total)}</td>
              </tr>
            `;
          }).join('');
    } catch {}
  }

  showToast(msg) {
    const t = document.getElementById('admin-toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  }
}

window.admin = new AdminApp();
