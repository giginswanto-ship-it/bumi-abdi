/**
 * Table QR Code Generator & Tent Card Stand Manager
 * Allows previewing, testing, downloading PNG, and printing individual & batch QR cards
 */

class QRGeneratorController {
  constructor() {
    this.selectedTable = 'Meja 01';
    this.defaultBaseUrl = '';
    this.init();
  }

  init() {
    // IMPORTANT: detectBaseUrl MUST run before initTableList (which triggers preview)
    this.detectBaseUrl();
    this.initTableList();
    this.loadLanIpFromServer();

    if (window.store && typeof store.subscribe === 'function') {
      store.subscribe((type) => {
        if (type === 'SETTINGS_UPDATED' || type === 'DATABASE_SYNCED') {
          this.initTableList();
        }
      });
    }
  }

  detectBaseUrl() {
    const loc = window.location;
    if (loc.protocol === 'http:' || loc.protocol === 'https:') {
      this.defaultBaseUrl = `${loc.origin}/menu`;
    } else {
      // Fallback for file:// mode
      let path = loc.pathname || '';
      if (path.endsWith('index.html')) {
        path = path.replace('index.html', 'order.html');
      } else if (path.endsWith('/')) {
        path = path + 'order.html';
      } else {
        const parts = path.split('/');
        parts.pop();
        path = parts.join('/') + '/order.html';
      }
      this.defaultBaseUrl = `${loc.protocol}//${loc.host}${path}`;
    }

    const urlInput = document.getElementById('qr-base-url-input');
    if (urlInput && !urlInput.value.trim()) {
      urlInput.value = this.defaultBaseUrl;
    }
  }

  async loadLanIpFromServer() {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    try {
      const res = await fetch('/api/server-info', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.baseUrl) {
        const lanMenuUrl = `${data.baseUrl}/menu`;
        const urlInput = document.getElementById('qr-base-url-input');
        // Replace localhost/127.0.0.1 automatically with LAN Wi-Fi IP so phones can scan it
        if (urlInput && (!urlInput.value.trim() || /localhost|127\.0\.0\.1/i.test(urlInput.value))) {
          this.defaultBaseUrl = lanMenuUrl;
          urlInput.value = lanMenuUrl;
          this.generateSinglePreview();
        }
      }
    } catch {}
  }

  initTableList() {
    const select = document.getElementById('qr-table-select');
    if (!select) return;

    const settings = store.getSettings();
    const count = settings.totalTables || 20;

    let html = '';
    for (let i = 1; i <= count; i++) {
      const num = String(i).padStart(2, '0');
      html += `<option value="Meja ${num}">Meja ${num}</option>`;
    }
    html += '<option value="VIP 01">VIP 01 (AC)</option>';
    html += '<option value="VIP 02">VIP 02 (AC)</option>';
    html += '<option value="Lesehan 01">Lesehan 01</option>';
    html += '<option value="Lesehan 02">Lesehan 02</option>';
    html += '<option value="Lesehan 03">Lesehan 03</option>';
    html += '<option value="Takeaway / Bungkus">Takeaway / Bungkus</option>';

    select.innerHTML = html;
    select.value = this.selectedTable;

    if (!select.dataset.bound) {
      select.dataset.bound = '1';
      select.addEventListener('change', (e) => {
        this.selectedTable = e.target.value;
        this.generateSinglePreview();
      });
    }

    this.generateSinglePreview();
  }

  getQrUrlForTable(table) {
    const inputEl = document.getElementById('qr-base-url-input');
    const customUrl = inputEl ? inputEl.value.trim() : '';
    const baseUrl = customUrl || this.defaultBaseUrl || `${window.location.origin}/menu`;

    // Extract clean parameter for /menu?meja=01 vs legacy order.html?table=Meja%2001
    const isNewMenuRoute = /\/menu(\?|$)/i.test(baseUrl);
    if (isNewMenuRoute) {
      const mejaMatch = String(table).match(/^Meja\s+(\d+)$/i);
      const paramVal = mejaMatch ? mejaMatch[1].padStart(2, '0') : encodeURIComponent(table);
      return baseUrl.includes('?') ? `${baseUrl}&meja=${paramVal}` : `${baseUrl}?meja=${paramVal}`;
    }

    const cleanTable = encodeURIComponent(table);
    return baseUrl.includes('?') ? `${baseUrl}&table=${cleanTable}` : `${baseUrl}?table=${cleanTable}`;
  }

  renderQrInto(container, text, size = 180) {
    if (!container) return;
    container.innerHTML = '';

    if (typeof QRCode !== 'undefined') {
      try {
        new QRCode(container, {
          text,
          width: size,
          height: size,
          colorDark: '#1E3711',
          colorLight: '#ffffff',
          correctLevel: QRCode.CorrectLevel.M
        });
        return;
      } catch (err) {
        console.error('QRCode render error:', err);
      }
    }

    // Graceful fallback if CDN script failed to load
    container.innerHTML = `
      <div class="w-[180px] h-[180px] flex flex-col items-center justify-center text-center p-3 text-gray-500 text-xs">
        <i class="fa-solid fa-qrcode text-3xl text-emerald-800 mb-2"></i>
        <span>QR siap digunakan saat terhubung internet</span>
      </div>
    `;
  }

  generateSinglePreview() {
    const select = document.getElementById('qr-table-select');
    if (select && select.value) {
      this.selectedTable = select.value;
    }

    const targetUrl = this.getQrUrlForTable(this.selectedTable);
    const container = document.getElementById('single-qr-container');
    const tableBadge = document.getElementById('preview-table-name');
    const targetUrlDisplay = document.getElementById('preview-target-url');

    if (tableBadge) tableBadge.innerText = this.selectedTable;
    if (targetUrlDisplay) targetUrlDisplay.innerText = targetUrl;

    this.renderQrInto(container, targetUrl, 180);
  }

  testCustomerOrderView() {
    const select = document.getElementById('qr-table-select');
    if (select && select.value) this.selectedTable = select.value;

    // When testing from the same computer, open directly via current origin if LAN IP isn't needed
    let url = this.getQrUrlForTable(this.selectedTable);
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      try {
        const parsed = new URL(url);
        url = `${window.location.origin}${parsed.pathname}${parsed.search}`;
      } catch {}
    }
    window.open(url, '_blank');
  }

  downloadSingleQrPng() {
    const container = document.getElementById('single-qr-container');
    if (!container) return;
    const canvas = container.querySelector('canvas');
    const img = container.querySelector('img');
    const dataUrl = canvas ? canvas.toDataURL('image/png') : (img ? img.src : null);
    if (!dataUrl) {
      alert('QR Code belum siap diunduh.');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `QR_${this.selectedTable.replace(/[^a-zA-Z0-9]+/g, '_')}_BumiAbdi.png`;
    a.click();
  }

  buildPrintableCardHTML(table, qrBoxId) {
    const settings = (window.store && typeof store.getSettings === 'function') ? store.getSettings() : {};
    const restoName = settings.restoName || settings.name || 'AYAM GORENG KAMPUNG BUMI ABDI';
    const tagline = settings.tagline || 'Asli. Gurih. Berkah.';
    const phone = settings.phone || '';
    const address = settings.address || '';
    return `
      <div class="flex items-center gap-3 mb-3">
        <img src="assets/logo.png" alt="Logo" class="w-14 h-14 rounded-full border-2 border-emerald-800 object-cover">
        <div class="text-left">
          <h3 class="font-extrabold text-sm text-emerald-950 uppercase tracking-tight leading-snug">${restoName}</h3>
          <p class="text-[10px] text-amber-700 font-semibold italic mt-0.5">${tagline}</p>
        </div>
      </div>

      <div class="w-full bg-emerald-900 text-amber-400 py-1.5 px-4 rounded-xl font-extrabold text-lg uppercase tracking-wider mb-3 shadow-inner">
        ${table}
      </div>

      <div class="p-3 bg-gray-50 border-2 border-dashed border-gray-300 rounded-2xl mb-3 flex items-center justify-center" id="${qrBoxId}">
      </div>

      <div class="space-y-1">
        <p class="font-extrabold text-xs text-emerald-950 uppercase tracking-wide">
          <i class="fa-solid fa-camera mr-1 text-amber-600"></i> SCAN MENU & PESAN DARI MEJA
        </p>
        <p class="text-[10px] text-gray-500 leading-tight">
          Arahkan kamera HP ke QR Code di atas untuk memilih menu & langsung pesan
        </p>
      </div>

      <div class="w-full mt-3 pt-2 border-t border-gray-200 flex justify-between gap-2 text-[9px] text-gray-400">
        <span class="truncate">${address || 'Wi-Fi: BumiAbdi_Resto'}</span>
        <span class="flex-shrink-0">${phone || ''}</span>
      </div>
    `;
  }

  convertCanvasesToImages(rootEl) {
    rootEl.querySelectorAll('canvas').forEach((canvas) => {
      try {
        const img = document.createElement('img');
        img.src = canvas.toDataURL('image/png');
        img.width = canvas.width;
        img.height = canvas.height;
        img.style.display = 'block';
        canvas.parentNode.innerHTML = '';
        canvas.parentNode.appendChild(img);
      } catch {}
    });
  }

  printSingleTentCard() {
    const printArea = document.getElementById('printable-qr-area');
    if (!printArea) return;

    const select = document.getElementById('qr-table-select');
    if (select && select.value) this.selectedTable = select.value;

    const targetUrl = this.getQrUrlForTable(this.selectedTable);
    printArea.innerHTML = '';

    const cardDiv = document.createElement('div');
    cardDiv.className = 'table-tent-card p-6 border-2 border-amber-600 rounded-2xl bg-white shadow-md text-center flex flex-col items-center justify-between';
    cardDiv.style.margin = '0 auto';
    cardDiv.style.pageBreakInside = 'avoid';
    cardDiv.innerHTML = this.buildPrintableCardHTML(this.selectedTable, 'single-print-qr-box');
    printArea.appendChild(cardDiv);

    const qrBox = document.getElementById('single-print-qr-box');
    this.renderQrInto(qrBox, targetUrl, 180);

    setTimeout(() => {
      this.convertCanvasesToImages(printArea);
      document.body.classList.add('printing-qr');
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-qr');
      }, 1000);
    }, 150);
  }

  printAllTentCards() {
    const printArea = document.getElementById('printable-qr-area');
    if (!printArea) return;

    const settings = store.getSettings();
    const totalTables = settings.totalTables || 20;

    const tablesToGenerate = [];
    for (let i = 1; i <= totalTables; i++) {
      tablesToGenerate.push(`Meja ${String(i).padStart(2, '0')}`);
    }
    tablesToGenerate.push('VIP 01', 'VIP 02', 'Lesehan 01', 'Lesehan 02');

    printArea.innerHTML = '';

    tablesToGenerate.forEach((table, idx) => {
      const targetUrl = this.getQrUrlForTable(table);
      const cardDiv = document.createElement('div');
      cardDiv.className = 'table-tent-card p-6 border-2 border-amber-600 rounded-2xl bg-white shadow-md text-center flex flex-col items-center justify-between';
      cardDiv.style.pageBreakInside = 'avoid';
      cardDiv.style.marginBottom = '20px';
      cardDiv.innerHTML = this.buildPrintableCardHTML(table, `batch-qr-${idx}`);
      printArea.appendChild(cardDiv);

      const qrBox = document.getElementById(`batch-qr-${idx}`);
      this.renderQrInto(qrBox, targetUrl, 150);
    });

    setTimeout(() => {
      this.convertCanvasesToImages(printArea);
      document.body.classList.add('printing-qr');
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-qr');
      }, 1000);
    }, 250);
  }
}

window.qrGen = new QRGeneratorController();
