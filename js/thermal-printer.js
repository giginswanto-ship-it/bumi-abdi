/**
 * Thermal Receipt Printer Engine (58mm / 76mm / 80mm)
 * High-contrast ESC/POS-style HTML layout & zero-margin iframe print engine
 */

const ThermalPrinter = {
  STORAGE_WIDTH_KEY: 'bumi_abdi_printer_width',
  STORAGE_LOGO_KEY: 'bumi_abdi_printer_logo',

  PRESETS: {
    '58mm': {
      key: '58mm',
      label: '58mm (Kecil)',
      pageWidth: '58mm',
      contentWidth: '48mm',
      previewWidthPx: 224,
      fontSize: '10px',
      smallSize: '9px',
      titleSize: '12px',
      totalSize: '12px',
      queueSize: '18px',
      logoSize: 42,
      padding: '2mm 2mm 8mm 2mm'
    },
    '76mm': {
      key: '76mm',
      label: '76mm (Sedang)',
      pageWidth: '76mm',
      contentWidth: '68mm',
      previewWidthPx: 284,
      fontSize: '11px',
      smallSize: '10px',
      titleSize: '13px',
      totalSize: '13px',
      queueSize: '21px',
      logoSize: 50,
      padding: '2.5mm 3mm 8mm 3mm'
    },
    '80mm': {
      key: '80mm',
      label: '80mm (Standar)',
      pageWidth: '80mm',
      contentWidth: '72mm',
      previewWidthPx: 316,
      fontSize: '12px',
      smallSize: '10.5px',
      titleSize: '14px',
      totalSize: '14px',
      queueSize: '24px',
      logoSize: 56,
      padding: '3mm 3.5mm 9mm 3.5mm'
    }
  },

  getWidth(settings = null) {
    const saved = localStorage.getItem(this.STORAGE_WIDTH_KEY);
    const fromSettings = settings && settings.printerWidth;
    const candidate = saved || fromSettings || '58mm';
    return this.PRESETS[candidate] ? candidate : '58mm';
  },

  setWidth(widthKey) {
    if (!this.PRESETS[widthKey]) return '58mm';
    localStorage.setItem(this.STORAGE_WIDTH_KEY, widthKey);
    if (window.store && typeof store.getSettings === 'function' && typeof store.saveSettings === 'function') {
      const s = store.getSettings();
      if (s.printerWidth !== widthKey) {
        store.saveSettings({ ...s, printerWidth: widthKey });
      }
    }
    return widthKey;
  },

  getShowLogo() {
    const raw = localStorage.getItem(this.STORAGE_LOGO_KEY);
    return raw === null ? true : raw === '1';
  },

  setShowLogo(val) {
    localStorage.setItem(this.STORAGE_LOGO_KEY, val ? '1' : '0');
    return Boolean(val);
  },

  formatRupiah(n) {
    return 'Rp ' + (Number(n) || 0).toLocaleString('id-ID');
  },

  formatDateTime(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '-';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },

  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  buildReceiptCSS(preset) {
    return `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      @page {
        size: ${preset.pageWidth} auto;
        margin: 0mm;
      }
      html, body {
        width: ${preset.pageWidth};
        margin: 0;
        padding: 0;
        background: #ffffff;
        color: #000000;
        font-family: 'Courier New', Courier, 'Lucida Console', monospace;
        font-size: ${preset.fontSize};
        line-height: 1.3;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .tp-sheet {
        width: ${preset.contentWidth};
        max-width: 100%;
        margin: 0 auto;
        padding: ${preset.padding};
        color: #000000;
        background: #ffffff;
      }
      .tp-center { text-align: center; }
      .tp-right { text-align: right; }
      .tp-bold { font-weight: 700; }
      .tp-logo {
        width: ${preset.logoSize}px;
        height: ${preset.logoSize}px;
        object-fit: cover;
        border-radius: 50%;
        margin: 0 auto 4px auto;
        display: block;
        filter: grayscale(100%) contrast(130%);
        border: 1px solid #000;
      }
      .tp-title {
        font-size: ${preset.titleSize};
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        line-height: 1.2;
      }
      .tp-small { font-size: ${preset.smallSize}; }
      .tp-divider {
        border-top: 1px dashed #000000;
        margin: 5px 0;
      }
      .tp-double {
        border-top: 2px dashed #000000;
        margin: 5px 0;
      }
      .tp-queue-box {
        border: 1.5px solid #000000;
        padding: 4px 6px;
        margin: 5px 0;
        text-align: center;
      }
      .tp-queue-num {
        font-size: ${preset.queueSize};
        font-weight: 900;
        letter-spacing: 1px;
        line-height: 1.1;
      }
      .tp-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 6px;
        margin: 2px 0;
      }
      .tp-row > span:first-child { flex: 1; min-width: 0; word-break: break-word; }
      .tp-row > span:last-child { flex-shrink: 0; text-align: right; white-space: nowrap; }
      .tp-item { margin: 4px 0; }
      .tp-item-name { font-weight: 700; word-break: break-word; }
      .tp-item-sub {
        font-size: ${preset.smallSize};
        padding-left: 6px;
      }
      .tp-total {
        font-size: ${preset.totalSize};
        font-weight: 800;
      }
      .tp-footer {
        margin-top: 6px;
        text-align: center;
        font-size: ${preset.smallSize};
        white-space: pre-line;
      }
    `;
  },

  buildReceiptInnerHTML(order, settings = {}, widthKey = null, showLogo = null) {
    const preset = this.PRESETS[widthKey || this.getWidth(settings)] || this.PRESETS['58mm'];
    const includeLogo = showLogo !== null ? showLogo : this.getShowLogo();
    const restoName = settings.restoName || settings.name || 'AYAM GORENG KAMPUNG BUMI ABDI';
    const tagline = settings.tagline || 'Asli. Gurih. Berkah.';
    const address = settings.address || '';
    const phone = settings.phone || '';
    const footer = settings.footerReceipt || 'Terima kasih atas kunjungan Anda!';

    const orderNo = order.orderCode || order.id || '-';
    const orderTime = this.formatDateTime(order.confirmedAt || order.createdAt);
    const items = Array.isArray(order.items) ? order.items : [];
    const paymentMethod = (order.paymentMethod || 'CASH').toUpperCase();
    const paidAmount = Number(order.paidAmount) > 0 ? Number(order.paidAmount) : Number(order.total) || 0;
    const changeAmount = Number(order.changeAmount) || Math.max(0, paidAmount - (Number(order.total) || 0));
    const orderTypeLabel = order.orderType === 'take_away' ? 'Bungkus' : order.orderType === 'delivery' ? 'Delivery' : 'Dine In';

    return `
      <div class="tp-sheet" style="width:${preset.contentWidth};font-family:'Courier New',Courier,monospace;font-size:${preset.fontSize};line-height:1.3;color:#000;background:#fff;">
        <div class="tp-center">
          ${includeLogo ? `<img src="assets/logo.png" alt="Logo" class="tp-logo" style="width:${preset.logoSize}px;height:${preset.logoSize}px;border-radius:50%;object-fit:cover;margin:0 auto 4px auto;display:block;border:1px solid #000;filter:grayscale(100%) contrast(130%);" onerror="this.style.display='none'">` : ''}
          <div class="tp-title">${this.escapeHtml(restoName)}</div>
          ${tagline ? `<div class="tp-small">${this.escapeHtml(tagline)}</div>` : ''}
          ${address ? `<div class="tp-small">${this.escapeHtml(address)}</div>` : ''}
          ${phone ? `<div class="tp-small">Telp: ${this.escapeHtml(phone)}</div>` : ''}
        </div>

        ${order.queueNumber ? `
          <div class="tp-queue-box">
            <div class="tp-small tp-bold">NOMOR ANTREAN</div>
            <div class="tp-queue-num">${this.escapeHtml(order.queueNumber)}</div>
          </div>
        ` : ''}

        <div class="tp-divider"></div>

        <div class="tp-small">
          <div class="tp-row"><span>No: <strong>${this.escapeHtml(orderNo)}</strong></span><span><strong>${this.escapeHtml(order.tableNumber || '-')}</strong></span></div>
          <div class="tp-row"><span>Tgl: ${this.escapeHtml(orderTime)}</span><span>${this.escapeHtml(orderTypeLabel)}</span></div>
          <div class="tp-row"><span>Tamu: ${this.escapeHtml(order.customerName || '-')}</span><span>Kasir: ${this.escapeHtml(order.cashier || 'Kasir')}</span></div>
        </div>

        <div class="tp-divider"></div>

        <div>
          ${items.map((item) => {
            const qty = Number(item.qty) || 1;
            const price = Number(item.price) || 0;
            return `
              <div class="tp-item">
                <div class="tp-item-name">${this.escapeHtml(item.name)}</div>
                ${item.variant ? `<div class="tp-item-sub">Varian: ${this.escapeHtml(item.variant)}</div>` : ''}
                ${item.notes ? `<div class="tp-item-sub">Ket: ${this.escapeHtml(item.notes)}</div>` : ''}
                <div class="tp-row tp-item-sub">
                  <span>${qty} x ${this.formatRupiah(price)}</span>
                  <span class="tp-bold">${this.formatRupiah(price * qty)}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="tp-divider"></div>

        <div>
          <div class="tp-row"><span>Subtotal</span><span>${this.formatRupiah(order.subtotal || order.total)}</span></div>
          ${Number(order.discount) > 0 ? `<div class="tp-row"><span>Diskon</span><span>-${this.formatRupiah(order.discount)}</span></div>` : ''}
          ${Number(order.tax) > 0 ? `<div class="tp-row"><span>Pajak PB1</span><span>${this.formatRupiah(order.tax)}</span></div>` : ''}
          ${Number(order.service) > 0 ? `<div class="tp-row"><span>Service</span><span>${this.formatRupiah(order.service)}</span></div>` : ''}
          <div class="tp-double"></div>
          <div class="tp-row tp-total"><span>TOTAL</span><span>${this.formatRupiah(order.total)}</span></div>
          <div class="tp-divider"></div>
          <div class="tp-row tp-small"><span>Bayar (${this.escapeHtml(paymentMethod)})</span><span>${this.formatRupiah(paidAmount)}</span></div>
          <div class="tp-row tp-small"><span>Kembalian</span><span>${this.formatRupiah(changeAmount)}</span></div>
          <div class="tp-row tp-small"><span>Status</span><span class="tp-bold">${order.paymentStatus === 'paid' ? 'LUNAS' : 'BELUM LUNAS'}</span></div>
        </div>

        <div class="tp-divider"></div>

        <div class="tp-footer">
          <div>${this.escapeHtml(footer)}</div>
          <div style="margin-top:4px;">*** ${this.escapeHtml(preset.pageWidth)} Thermal ***</div>
        </div>
      </div>
    `;
  },

  renderPreview(containerEl, order, settings = {}, widthKey = null, showLogo = null) {
    if (!containerEl || !order) return;
    const key = widthKey || this.getWidth(settings);
    const preset = this.PRESETS[key] || this.PRESETS['58mm'];

    // Ensure scoped preview styles are injected once
    let styleTag = document.getElementById('thermal-preview-dynamic-style');
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = 'thermal-preview-dynamic-style';
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = `
      .tp-preview-box { color:#000; font-family:'Courier New',Courier,monospace; background:#fff; }
      .tp-preview-box .tp-center { text-align:center; }
      .tp-preview-box .tp-bold { font-weight:700; }
      .tp-preview-box .tp-title { font-size:${preset.titleSize}; font-weight:800; text-transform:uppercase; line-height:1.2; }
      .tp-preview-box .tp-small { font-size:${preset.smallSize}; }
      .tp-preview-box .tp-divider { border-top:1px dashed #000; margin:5px 0; }
      .tp-preview-box .tp-double { border-top:2px dashed #000; margin:5px 0; }
      .tp-preview-box .tp-queue-box { border:1.5px solid #000; padding:4px 6px; margin:5px 0; text-align:center; }
      .tp-preview-box .tp-queue-num { font-size:${preset.queueSize}; font-weight:900; line-height:1.1; }
      .tp-preview-box .tp-row { display:flex; justify-content:space-between; align-items:baseline; gap:6px; margin:2px 0; }
      .tp-preview-box .tp-row > span:first-child { flex:1; min-width:0; word-break:break-word; }
      .tp-preview-box .tp-row > span:last-child { flex-shrink:0; text-align:right; white-space:nowrap; }
      .tp-preview-box .tp-item { margin:4px 0; }
      .tp-preview-box .tp-item-name { font-weight:700; word-break:break-word; }
      .tp-preview-box .tp-item-sub { font-size:${preset.smallSize}; padding-left:6px; }
      .tp-preview-box .tp-total { font-size:${preset.totalSize}; font-weight:800; }
      .tp-preview-box .tp-footer { margin-top:6px; text-align:center; font-size:${preset.smallSize}; white-space:pre-line; }
    `;

    containerEl.style.width = `${preset.previewWidthPx}px`;
    containerEl.className = 'tp-preview-box bg-white shadow-md rounded-lg border border-gray-200 mx-auto p-3 transition-all duration-200';
    containerEl.innerHTML = this.buildReceiptInnerHTML(order, settings, key, showLogo)
      .replace(`width:${preset.contentWidth};`, 'width:100%;');
  },

  print(order, settings = {}, widthKey = null, showLogo = null) {
    if (!order) return;
    const key = widthKey || this.getWidth(settings);
    const preset = this.PRESETS[key] || this.PRESETS['58mm'];
    const baseHref = window.location.href.replace(/[^/]*$/, '');
    const inner = this.buildReceiptInnerHTML(order, settings, key, showLogo);

    const htmlDoc = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <base href="${baseHref}">
  <title>Struk ${this.escapeHtml(order.orderCode || order.id || '')} (${preset.pageWidth})</title>
  <style>${this.buildReceiptCSS(preset)}</style>
</head>
<body>${inner}</body>
</html>`;

    // Remove previous hidden print iframe if present
    const oldFrame = document.getElementById('thermal-print-iframe');
    if (oldFrame) oldFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'thermal-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(htmlDoc);
    doc.close();

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) {
        console.error('Thermal print error:', e);
      }
      setTimeout(() => {
        if (iframe.parentNode) iframe.remove();
      }, 2000);
    };

    const img = doc.querySelector('img');
    if (img && !img.complete) {
      img.onload = triggerPrint;
      img.onerror = triggerPrint;
      setTimeout(triggerPrint, 350);
    } else {
      setTimeout(triggerPrint, 120);
    }
  }
};

window.ThermalPrinter = ThermalPrinter;
