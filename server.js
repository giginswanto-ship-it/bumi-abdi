const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const DB_DIR = path.join(__dirname, 'database');
const DB_FILE = path.join(DB_DIR, 'database.json');

// Ensure database directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

// Connected SSE clients for real-time updates (Customer, KDS, Kasir, Admin)
const sseClients = [];

function broadcastSSE(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (let i = sseClients.length - 1; i >= 0; i--) {
    try {
      sseClients[i].res.write(payload);
    } catch (e) {
      sseClients.splice(i, 1);
    }
  }
}

// Keep SSE connections alive through proxies/idle browsers
setInterval(() => {
  for (let i = sseClients.length - 1; i >= 0; i--) {
    try {
      sseClients[i].res.write(': heartbeat\n\n');
    } catch (e) {
      sseClients.splice(i, 1);
    }
  }
}, 25000);

function getTodayDateString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getLocalDateString(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function readDatabase() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed.restaurant) parsed.restaurant = {};
      if (parsed.restaurant.restoName && !parsed.restaurant.name) parsed.restaurant.name = parsed.restaurant.restoName;
      if (parsed.restaurant.name && !parsed.restaurant.restoName) parsed.restaurant.restoName = parsed.restaurant.name;
      if (!Array.isArray(parsed.categories)) parsed.categories = [];
      if (!Array.isArray(parsed.menu)) parsed.menu = [];
      if (!Array.isArray(parsed.orders)) parsed.orders = [];
      if (!Array.isArray(parsed.expenses)) parsed.expenses = [];
      if (!parsed.queueState) {
        parsed.queueState = { date: getTodayDateString(), lastNumber: 0 };
      }
      return parsed;
    }
  } catch (err) {
    console.error('Error reading database file:', err);
  }
  return {
    restaurant: { name: 'AYAM GORENG KAMPUNG BUMI ABDI', tagline: 'Asli. Gurih. Berkah.', taxRate: 0, serviceRate: 0, totalTables: 20 },
    categories: [],
    menu: [],
    orders: [],
    expenses: [],
    queueState: { date: getTodayDateString(), lastNumber: 0 }
  };
}

function writeDatabase(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Error writing to database file:', err);
    return false;
  }
}

function assignNextQueueNumber(db) {
  const today = getTodayDateString();
  if (!db.queueState || db.queueState.date !== today) {
    db.queueState = { date: today, lastNumber: 0 };
  }
  db.queueState.lastNumber += 1;
  return `A-${String(db.queueState.lastNumber).padStart(3, '0')}`;
}

function formatTableNumber(raw) {
  const cleaned = String(raw || '01').trim();
  if (!cleaned) return 'Meja 01';
  if (/^(meja|vip|lesehan)/i.test(cleaned)) return cleaned;
  const padded = /^\d+$/.test(cleaned) ? cleaned.padStart(2, '0') : cleaned;
  return `Meja ${padded}`;
}

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload terlalu besar'));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function confirmOrderPayment(db, orderIdOrCode, opts = {}) {
  const order = db.orders.find(
    (o) => o.id === orderIdOrCode || o.orderCode === orderIdOrCode
  );
  if (!order) {
    return { error: 'Pesanan tidak ditemukan', statusCode: 404 };
  }
  if (order.orderStatus === 'CANCELLED' || order.status === 'cancelled') {
    return { error: 'Pesanan sudah dibatalkan', statusCode: 400 };
  }

  // Idempotent: if already confirmed & paid, return existing order without re-issuing queue number
  if (order.orderStatus === 'CONFIRMED' && order.paymentStatus === 'paid' && order.queueNumber) {
    return { order, alreadyConfirmed: true };
  }

  const queueNumber = assignNextQueueNumber(db);
  const nowIso = new Date().toISOString();
  const method = opts.paymentMethod || order.paymentMethod || 'qris';
  const paidAmount = Number(opts.paidAmount) > 0 ? Number(opts.paidAmount) : order.total;
  const changeAmount = Math.max(0, paidAmount - order.total);

  order.queueNumber = queueNumber;
  order.orderStatus = 'CONFIRMED';
  order.paymentStatus = 'paid';
  order.paymentMethod = method;
  order.kitchenStatus = 'waiting';
  order.status = 'pending'; // Masuk ke "Semua Antrian Aktif" menunggu Chef kerjakan
  order.paidAmount = paidAmount;
  order.changeAmount = changeAmount;
  order.confirmedAt = nowIso;
  order.cashier = opts.cashier || (method === 'qris' ? 'QRIS Otomatis' : 'Kasir');
  if (opts.transactionRef) {
    order.transactionRef = opts.transactionRef;
  }

  writeDatabase(db);
  broadcastSSE('ORDER_CONFIRMED', order);
  broadcastSSE('ORDER_RECEIVED', order); // Legacy POS/KDS listeners
  broadcastSSE('DATABASE_UPDATED', db);

  return { order, alreadyConfirmed: false };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.sql': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

// Clean multi-page route mapping
const PAGE_ROUTES = {
  '/': 'index.html',
  '/menu': 'menu.html',
  '/dapur': 'dapur.html',
  '/kasir': 'kasir.html',
  '/admin': 'admin.html'
};

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

  // CORS headers for multi-device Wi-Fi access
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  try {
    // =========================================================================
    // 1. REAL-TIME SERVER-SENT EVENTS (SSE)
    // =========================================================================
    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('event: CONNECTED\ndata: {"ok":true}\n\n');
      const dbSnapshot = readDatabase();
      res.write(`event: DATABASE_UPDATED\ndata: ${JSON.stringify(dbSnapshot)}\n\n`);
      res.write(`event: MENU_UPDATED\ndata: ${JSON.stringify(dbSnapshot.menu || [])}\n\n`);

      const clientId = Date.now() + Math.random();
      sseClients.push({ id: clientId, res });

      req.on('close', () => {
        const idx = sseClients.findIndex((c) => c.id === clientId);
        if (idx !== -1) sseClients.splice(idx, 1);
      });
      return;
    }

    // =========================================================================
    // 2. SERVER INFO (for QR Code LAN URL generation)
    // =========================================================================
    if (pathname === '/api/server-info' && req.method === 'GET') {
      const db = readDatabase();
      const localIp = getLocalIp();
      return sendJson(res, 200, {
        localIp,
        port: PORT,
        baseUrl: `http://${localIp}:${PORT}`,
        today: getTodayDateString(),
        queueState: db.queueState,
        restaurant: db.restaurant
      });
    }

    // =========================================================================
    // 2B. PRODUCT PHOTO UPLOAD (/api/upload-image)
    // =========================================================================
    if (pathname === '/api/upload-image' && req.method === 'POST') {
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const dataUrl = String(body.dataUrl || '');
      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!match) {
        return sendJson(res, 400, { success: false, error: 'Format gambar harus PNG, JPG, atau WEBP.' });
      }
      const extMap = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif' };
      const ext = extMap[match[1].toLowerCase()] || 'jpg';
      const uploadDir = path.join(__dirname, 'assets', 'uploads');
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }
      const filename = `menu_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}.${ext}`;
      const filePath = path.join(uploadDir, filename);
      fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
      return sendJson(res, 200, { success: true, url: `assets/uploads/${filename}` });
    }

    // =========================================================================
    // 3. MENU CRUD API (/api/menu)
    // =========================================================================
    if (pathname === '/api/menu' && req.method === 'GET') {
      const db = readDatabase();
      return sendJson(res, 200, {
        restaurant: db.restaurant,
        categories: db.categories,
        menu: db.menu
      });
    }

    if (pathname === '/api/menu' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const price = Math.round(Number(body.price));
      const cost = Math.round(Number(body.cost) || 0);
      const category = String(body.category || 'camilan').trim();

      if (!name) return sendJson(res, 400, { success: false, error: 'Nama menu wajib diisi.' });
      if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { success: false, error: 'Harga menu tidak valid.' });

      const db = readDatabase();
      const newItem = {
        id: 'm_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        code: String(body.code || `MNU-${Math.floor(100 + Math.random() * 900)}`).trim(),
        name,
        category,
        price,
        cost,
        description: String(body.description || '').trim(),
        image: String(body.image || 'assets/logo.png').trim() || 'assets/logo.png',
        status: body.status === 'out_of_stock' ? 'out_of_stock' : 'available',
        isBestSeller: Boolean(body.isBestSeller),
        variants: Array.isArray(body.variants)
          ? body.variants.map((v) => String(v).trim()).filter(Boolean)
          : String(body.variants || '').split(',').map((v) => v.trim()).filter(Boolean)
      };

      db.menu.unshift(newItem);
      writeDatabase(db);
      broadcastSSE('MENU_UPDATED', db.menu);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 201, { success: true, item: newItem });
    }

    const menuItemMatch = pathname.match(/^\/api\/menu\/([^/]+)$/);
    if (menuItemMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const itemId = decodeURIComponent(menuItemMatch[1]);
      const body = await readJsonBody(req);
      const db = readDatabase();
      const idx = db.menu.findIndex((m) => m.id === itemId);
      if (idx === -1) return sendJson(res, 404, { success: false, error: 'Menu tidak ditemukan.' });

      const current = db.menu[idx];
      const updated = { ...current };

      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return sendJson(res, 400, { success: false, error: 'Nama menu tidak boleh kosong.' });
        updated.name = name;
      }
      if (body.code !== undefined) updated.code = String(body.code).trim();
      if (body.category !== undefined) updated.category = String(body.category).trim();
      if (body.price !== undefined) {
        const price = Math.round(Number(body.price));
        if (!Number.isFinite(price) || price < 0) return sendJson(res, 400, { success: false, error: 'Harga tidak valid.' });
        updated.price = price;
      }
      if (body.cost !== undefined) updated.cost = Math.round(Number(body.cost) || 0);
      if (body.description !== undefined) updated.description = String(body.description).trim();
      if (body.image !== undefined) updated.image = String(body.image).trim() || 'assets/logo.png';
      if (body.status !== undefined) updated.status = body.status === 'out_of_stock' ? 'out_of_stock' : 'available';
      if (body.isBestSeller !== undefined) updated.isBestSeller = Boolean(body.isBestSeller);
      if (body.variants !== undefined) {
        updated.variants = Array.isArray(body.variants)
          ? body.variants.map((v) => String(v).trim()).filter(Boolean)
          : String(body.variants || '').split(',').map((v) => v.trim()).filter(Boolean);
      }

      db.menu[idx] = updated;
      writeDatabase(db);
      broadcastSSE('MENU_UPDATED', db.menu);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true, item: updated });
    }

    if (menuItemMatch && req.method === 'DELETE') {
      const itemId = decodeURIComponent(menuItemMatch[1]);
      const db = readDatabase();
      const before = db.menu.length;
      db.menu = db.menu.filter((m) => m.id !== itemId);
      if (db.menu.length === before) {
        return sendJson(res, 404, { success: false, error: 'Menu tidak ditemukan.' });
      }
      writeDatabase(db);
      broadcastSSE('MENU_UPDATED', db.menu);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true });
    }

    // =========================================================================
    // 4. ORDERS API WITH STRICT BACKEND PRICE VALIDATION & DAILY QUEUE NUMBER
    // =========================================================================
    if (pathname === '/api/orders' && req.method === 'GET') {
      const db = readDatabase();
      const scope = parsedUrl.searchParams.get('scope');
      const statusFilter = parsedUrl.searchParams.get('status');
      const dateFilter = parsedUrl.searchParams.get('date');

      let orders = [...db.orders];

      if (scope === 'kds') {
        // KDS only shows CONFIRMED orders with active kitchen statuses
        orders = orders.filter((o) => {
          const isConfirmed = o.orderStatus === 'CONFIRMED' || (o.paymentStatus === 'paid' && !o.orderStatus);
          const kStatus = o.kitchenStatus || (o.status === 'ready' ? 'ready' : o.status === 'completed' ? 'completed' : 'waiting');
          return isConfirmed && ['waiting', 'cooking', 'ready'].includes(kStatus);
        });
      } else if (scope === 'kasir') {
        // Kasir shows pending payments + today's confirmed orders
        const today = getTodayDateString();
        orders = orders.filter((o) =>
          o.orderStatus === 'MENUNGGU_BAYAR' ||
          getLocalDateString(o.createdAt) === today
        );
      }

      if (statusFilter) {
        orders = orders.filter((o) => o.orderStatus === statusFilter);
      }

      if (dateFilter) {
        orders = orders.filter((o) => getLocalDateString(o.createdAt) === dateFilter);
      }

      return sendJson(res, 200, {
        orders,
        queueState: db.queueState,
        serverTime: new Date().toISOString()
      });
    }

    // Create Order (STRICT BACKEND PRICE VALIDATION)
    if (pathname === '/api/orders' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const db = readDatabase();

      // Legacy full-order pass-through ONLY for existing Kasir POS direct order creation
      if (body.origin === 'kasir' && body.id && Array.isArray(body.items) && body.items.length > 0 && body.paymentStatus) {
        const existingIdx = db.orders.findIndex((o) => o.id === body.id);
        const orderRecord = { ...body };
        if (!orderRecord.queueNumber && (orderRecord.paymentStatus === 'paid' || orderRecord.status === 'kitchen')) {
          orderRecord.queueNumber = assignNextQueueNumber(db);
        }
        if (orderRecord.paymentStatus === 'paid') {
          orderRecord.orderStatus = orderRecord.orderStatus || 'CONFIRMED';
          orderRecord.kitchenStatus = orderRecord.kitchenStatus || 'waiting';
          orderRecord.confirmedAt = orderRecord.confirmedAt || new Date().toISOString();
        }
        if (existingIdx > -1) {
          db.orders[existingIdx] = orderRecord;
        } else {
          db.orders.unshift(orderRecord);
        }
        writeDatabase(db);
        broadcastSSE('ORDER_RECEIVED', orderRecord);
        if (orderRecord.orderStatus === 'CONFIRMED') {
          broadcastSSE('ORDER_CONFIRMED', orderRecord);
        }
        broadcastSSE('DATABASE_UPDATED', db);
        return sendJson(res, 200, { success: true, order: orderRecord });
      }

      // Standard Self-Order Flow: validate every item & price from backend DB
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return sendJson(res, 400, { success: false, error: 'Keranjang pesanan tidak boleh kosong.' });
      }

      const menuMap = new Map(db.menu.map((m) => [m.id, m]));
      const validatedItems = [];
      let subtotal = 0;

      for (const reqItem of body.items) {
        const menuId = reqItem.menuId || reqItem.id;
        const dbItem = menuMap.get(menuId);
        if (!dbItem) {
          return sendJson(res, 400, {
            success: false,
            error: `Menu tidak ditemukan di database (${menuId}). Silakan muat ulang halaman.`
          });
        }
        if (dbItem.status === 'out_of_stock') {
          return sendJson(res, 400, {
            success: false,
            error: `Maaf, menu "${dbItem.name}" sedang habis.`
          });
        }
        const qty = Math.floor(Number(reqItem.qty || reqItem.quantity));
        if (!Number.isFinite(qty) || qty < 1 || qty > 100) {
          return sendJson(res, 400, {
            success: false,
            error: `Jumlah pesanan untuk "${dbItem.name}" tidak valid.`
          });
        }

        // Price strictly sourced from backend database
        const unitPrice = Math.round(Number(dbItem.price) || 0);
        const unitCost = Math.round(Number(dbItem.cost) || 0);
        const lineSubtotal = unitPrice * qty;
        subtotal += lineSubtotal;

        validatedItems.push({
          id: dbItem.id,
          menuId: dbItem.id,
          code: dbItem.code || '',
          name: dbItem.name,
          category: dbItem.category,
          price: unitPrice,
          cost: unitCost,
          qty,
          subtotal: lineSubtotal,
          variant: String(reqItem.variant || '').trim(),
          notes: String(reqItem.notes || '').trim().slice(0, 200)
        });
      }

      const taxRate = Number(db.restaurant.taxRate) || 0;
      const serviceRate = Number(db.restaurant.serviceRate) || 0;
      const tax = Math.round((subtotal * taxRate) / 100);
      const service = Math.round((subtotal * serviceRate) / 100);
      const total = subtotal + tax + service;

      const tableNumber = formatTableNumber(body.tableNumber || body.meja || '01');
      const paymentMethod = body.paymentMethod === 'cashier' ? 'cashier' : 'qris';
      const now = new Date();
      const todayCompact = getTodayDateString().replace(/-/g, '');
      const randCode = String(Math.floor(1000 + Math.random() * 9000));
      const orderId = `ORD-${todayCompact}-${randCode}`;
      const shortTable = tableNumber.replace(/[^0-9A-Za-z]/g, '').slice(-4).toUpperCase();
      const orderCode = `BA-${shortTable}-${randCode}`;

      const qrisExpiresAt = paymentMethod === 'qris'
        ? new Date(now.getTime() + 15 * 60 * 1000).toISOString()
        : null;

      const merchant = db.restaurant.qrisMerchant || 'BUMI ABDI RESTO';
      const nmid = db.restaurant.qrisNmid || 'ID1029384756';
      const qrisPayload = paymentMethod === 'qris'
        ? `00020101021226610014ID.CO.QRIS.WWW0215${nmid}520458125303360540${total}5802ID5915${merchant.slice(0, 15)}62160112${orderCode}6304BUMI`
        : null;

      const newOrder = {
        id: orderId,
        orderCode,
        queueNumber: null, // Issued ONLY after payment is confirmed (CONFIRMED)
        createdAt: now.toISOString(),
        tableNumber,
        customerName: String(body.customerName || `Tamu ${tableNumber}`).trim().slice(0, 60),
        orderType: 'dine_in',
        orderStatus: 'MENUNGGU_BAYAR',
        paymentStatus: 'unpaid',
        paymentMethod,
        kitchenStatus: null,
        status: 'pending', // Legacy compatibility
        items: validatedItems,
        subtotal,
        discount: 0,
        tax,
        service,
        total,
        paidAmount: 0,
        changeAmount: 0,
        cashier: '',
        notes: String(body.notes || '').trim().slice(0, 250),
        origin: 'customer_qr',
        qrisExpiresAt,
        qrisPayload,
        confirmedAt: null,
        cookingAt: null,
        readyAt: null,
        completedAt: null
      };

      db.orders.unshift(newOrder);
      writeDatabase(db);

      broadcastSSE('ORDER_CREATED', newOrder);
      broadcastSSE('DATABASE_UPDATED', db);

      return sendJson(res, 201, { success: true, order: newOrder });
    }

    // Get Single Order (/api/orders/:id)
    const orderIdMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (orderIdMatch && req.method === 'GET') {
      const id = decodeURIComponent(orderIdMatch[1]);
      const db = readDatabase();
      const order = db.orders.find((o) => o.id === id || o.orderCode === id);
      if (!order) return sendJson(res, 404, { success: false, error: 'Pesanan tidak ditemukan.' });
      return sendJson(res, 200, { success: true, order });
    }

    // Confirm Payment (/api/orders/:id/confirm-payment) -> Issues Daily Queue Number & Sends to KDS
    const confirmPayMatch = pathname.match(/^\/api\/orders\/([^/]+)\/confirm-payment$/);
    if (confirmPayMatch && req.method === 'POST') {
      const id = decodeURIComponent(confirmPayMatch[1]);
      const body = await readJsonBody(req);
      const db = readDatabase();
      const result = confirmOrderPayment(db, id, {
        paymentMethod: body.paymentMethod,
        paidAmount: body.paidAmount,
        cashier: body.cashier,
        transactionRef: body.transactionRef
      });
      if (result.error) {
        return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
      }
      return sendJson(res, 200, { success: true, order: result.order, alreadyConfirmed: result.alreadyConfirmed });
    }

    // Simulated QRIS Payment Gateway Webhook (/api/webhooks/qris)
    if (pathname === '/api/webhooks/qris' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const orderId = body.orderId || body.orderCode;
      if (!orderId) return sendJson(res, 400, { success: false, error: 'orderId wajib diisi.' });
      if (body.status && body.status !== 'PAID') {
        return sendJson(res, 200, { success: true, ignored: true });
      }
      const db = readDatabase();
      const result = confirmOrderPayment(db, orderId, {
        paymentMethod: 'qris',
        cashier: 'QRIS Webhook',
        transactionRef: body.transactionId || `QRIS-${Date.now()}`
      });
      if (result.error) {
        return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
      }
      return sendJson(res, 200, { success: true, order: result.order });
    }

    // Kitchen Status Update (/api/orders/:id/kitchen-status)
    const kitchenMatch = pathname.match(/^\/api\/orders\/([^/]+)\/kitchen-status$/);
    if (kitchenMatch && (req.method === 'PATCH' || req.method === 'POST')) {
      const id = decodeURIComponent(kitchenMatch[1]);
      const body = await readJsonBody(req);
      const nextStatus = body.kitchenStatus;
      const allowed = ['waiting', 'cooking', 'ready', 'completed'];
      if (!allowed.includes(nextStatus)) {
        return sendJson(res, 400, { success: false, error: 'Status dapur tidak valid.' });
      }

      const db = readDatabase();
      const order = db.orders.find((o) => o.id === id || o.orderCode === id);
      if (!order) return sendJson(res, 404, { success: false, error: 'Pesanan tidak ditemukan.' });

      if (order.orderStatus !== 'CONFIRMED' && order.paymentStatus !== 'paid') {
        return sendJson(res, 400, { success: false, error: 'Pesanan belum dikonfirmasi pembayarannya.' });
      }

      const nowIso = new Date().toISOString();
      order.kitchenStatus = nextStatus;
      if (nextStatus === 'cooking') {
        order.status = 'kitchen';
        if (!order.cookingAt) order.cookingAt = nowIso;
      } else if (nextStatus === 'ready') {
        order.status = 'ready';
        if (!order.readyAt) order.readyAt = nowIso;
      } else if (nextStatus === 'completed') {
        order.status = 'completed';
        order.orderStatus = 'COMPLETED';
        if (!order.completedAt) order.completedAt = nowIso;
      } else {
        order.status = 'pending';
      }

      writeDatabase(db);
      broadcastSSE('KITCHEN_STATUS_UPDATED', order);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true, order });
    }

    // Cancel Unpaid Order (/api/orders/:id/cancel)
    const cancelMatch = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/);
    if (cancelMatch && req.method === 'POST') {
      const id = decodeURIComponent(cancelMatch[1]);
      const db = readDatabase();
      const order = db.orders.find((o) => o.id === id || o.orderCode === id);
      if (!order) return sendJson(res, 404, { success: false, error: 'Pesanan tidak ditemukan.' });
      order.orderStatus = 'CANCELLED';
      order.status = 'cancelled';
      writeDatabase(db);
      broadcastSSE('ORDER_CANCELLED', order);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true, order });
    }

    // =========================================================================
    // 5. DAILY SALES REPORT & HISTORY (/api/reports/daily)
    // =========================================================================
    if (pathname === '/api/reports/daily' && req.method === 'GET') {
      const db = readDatabase();
      const targetDate = parsedUrl.searchParams.get('date') || getTodayDateString();
      const dayOrders = db.orders.filter((o) => getLocalDateString(o.createdAt) === targetDate);
      const paidOrders = dayOrders.filter((o) => o.paymentStatus === 'paid' && o.orderStatus !== 'CANCELLED' && o.status !== 'cancelled');
      const pendingOrders = dayOrders.filter((o) => o.orderStatus === 'MENUNGGU_BAYAR');

      let totalRevenue = 0;
      const byMethod = { qris: 0, cash: 0, edc: 0, other: 0 };
      const itemSales = {};

      for (const o of paidOrders) {
        const amt = Number(o.total) || 0;
        totalRevenue += amt;
        const m = (o.paymentMethod || '').toLowerCase();
        if (m === 'qris') byMethod.qris += amt;
        else if (m === 'cash' || m === 'tunai') byMethod.cash += amt;
        else if (m === 'edc' || m === 'transfer') byMethod.edc += amt;
        else byMethod.other += amt;

        for (const item of (o.items || [])) {
          if (!itemSales[item.name]) {
            itemSales[item.name] = { name: item.name, qty: 0, revenue: 0 };
          }
          itemSales[item.name].qty += Number(item.qty) || 0;
          itemSales[item.name].revenue += (Number(item.price) || 0) * (Number(item.qty) || 0);
        }
      }

      const topItems = Object.values(itemSales).sort((a, b) => b.qty - a.qty).slice(0, 10);

      return sendJson(res, 200, {
        date: targetDate,
        queueState: db.queueState,
        summary: {
          totalRevenue,
          paidCount: paidOrders.length,
          pendingCount: pendingOrders.length,
          totalOrders: dayOrders.length,
          avgOrderValue: paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0,
          byMethod
        },
        topItems,
        transactions: dayOrders
      });
    }

    // =========================================================================
    // 5B. EXPENSES CRUD (/api/expenses) & SIMPLE PROFIT/LOSS REPORT (/api/reports/profit-loss)
    // =========================================================================
    if (pathname === '/api/expenses' && req.method === 'GET') {
      const db = readDatabase();
      const startDate = parsedUrl.searchParams.get('startDate');
      const endDate = parsedUrl.searchParams.get('endDate');
      let list = [...(db.expenses || [])];
      if (startDate) list = list.filter((e) => (e.date || getLocalDateString(e.createdAt)) >= startDate);
      if (endDate) list = list.filter((e) => (e.date || getLocalDateString(e.createdAt)) <= endDate);
      list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
      return sendJson(res, 200, { success: true, expenses: list });
    }

    if (pathname === '/api/expenses' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const description = String(body.description || '').trim();
      const amount = Math.round(Number(body.amount));
      if (!description) return sendJson(res, 400, { success: false, error: 'Keterangan pengeluaran wajib diisi.' });
      if (!Number.isFinite(amount) || amount <= 0) return sendJson(res, 400, { success: false, error: 'Nominal pengeluaran harus lebih dari 0.' });

      const db = readDatabase();
      const newExpense = {
        id: 'exp_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        date: String(body.date || getTodayDateString()).slice(0, 10),
        category: String(body.category || 'lainnya').trim(),
        description,
        amount,
        paymentMethod: String(body.paymentMethod || 'cash').trim(),
        notes: String(body.notes || '').trim().slice(0, 250),
        createdAt: new Date().toISOString()
      };

      db.expenses.unshift(newExpense);
      writeDatabase(db);
      broadcastSSE('EXPENSES_UPDATED', db.expenses);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 201, { success: true, expense: newExpense });
    }

    const expenseItemMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
    if (expenseItemMatch && (req.method === 'PUT' || req.method === 'PATCH')) {
      const expId = decodeURIComponent(expenseItemMatch[1]);
      const body = await readJsonBody(req);
      const db = readDatabase();
      const idx = db.expenses.findIndex((e) => e.id === expId);
      if (idx === -1) return sendJson(res, 404, { success: false, error: 'Catatan pengeluaran tidak ditemukan.' });

      const current = db.expenses[idx];
      const updated = { ...current };
      if (body.date !== undefined) updated.date = String(body.date).slice(0, 10);
      if (body.category !== undefined) updated.category = String(body.category).trim();
      if (body.description !== undefined) {
        const desc = String(body.description).trim();
        if (!desc) return sendJson(res, 400, { success: false, error: 'Keterangan pengeluaran wajib diisi.' });
        updated.description = desc;
      }
      if (body.amount !== undefined) {
        const amount = Math.round(Number(body.amount));
        if (!Number.isFinite(amount) || amount <= 0) return sendJson(res, 400, { success: false, error: 'Nominal pengeluaran harus lebih dari 0.' });
        updated.amount = amount;
      }
      if (body.paymentMethod !== undefined) updated.paymentMethod = String(body.paymentMethod).trim();
      if (body.notes !== undefined) updated.notes = String(body.notes).trim().slice(0, 250);

      db.expenses[idx] = updated;
      writeDatabase(db);
      broadcastSSE('EXPENSES_UPDATED', db.expenses);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true, expense: updated });
    }

    if (expenseItemMatch && req.method === 'DELETE') {
      const expId = decodeURIComponent(expenseItemMatch[1]);
      const db = readDatabase();
      const before = db.expenses.length;
      db.expenses = db.expenses.filter((e) => e.id !== expId);
      if (db.expenses.length === before) {
        return sendJson(res, 404, { success: false, error: 'Catatan pengeluaran tidak ditemukan.' });
      }
      writeDatabase(db);
      broadcastSSE('EXPENSES_UPDATED', db.expenses);
      broadcastSSE('DATABASE_UPDATED', db);
      return sendJson(res, 200, { success: true });
    }

    if (pathname === '/api/reports/profit-loss' && req.method === 'GET') {
      const db = readDatabase();
      const period = parsedUrl.searchParams.get('period') || 'today';
      const targetDate = parsedUrl.searchParams.get('date') || getTodayDateString();
      const startParam = parsedUrl.searchParams.get('startDate');
      const endParam = parsedUrl.searchParams.get('endDate');

      let startDate = targetDate;
      let endDate = targetDate;
      if (period === '7days') {
        const d = new Date();
        d.setDate(d.getDate() - 6);
        startDate = getLocalDateString(d.toISOString());
        endDate = getTodayDateString();
      } else if (period === 'month') {
        const today = getTodayDateString();
        startDate = today.slice(0, 7) + '-01';
        endDate = today;
      } else if (period === 'custom' && startParam && endParam) {
        startDate = startParam;
        endDate = endParam;
      } else if (period === 'all') {
        startDate = '0000-01-01';
        endDate = '9999-12-31';
      }

      const inRange = (dateStr) => {
        if (!dateStr) return false;
        return dateStr >= startDate && dateStr <= endDate;
      };

      const paidOrders = (db.orders || []).filter((o) =>
        o.paymentStatus === 'paid' &&
        o.orderStatus !== 'CANCELLED' &&
        o.status !== 'cancelled' &&
        inRange(getLocalDateString(o.createdAt))
      );

      const menuById = new Map((db.menu || []).map((m) => [m.id, m]));
      const menuByName = new Map((db.menu || []).map((m) => [(m.name || '').toLowerCase(), m]));

      let grossSales = 0;
      let totalDiscount = 0;
      let totalTax = 0;
      let totalService = 0;
      let totalCogs = 0;
      const itemBreakdown = {};

      for (const o of paidOrders) {
        const itemsSubtotal = (o.items || []).reduce((s, it) => s + ((Number(it.price) || 0) * (Number(it.qty) || 0)), 0);
        grossSales += Number(o.subtotal) > 0 ? Number(o.subtotal) : itemsSubtotal;
        totalDiscount += Number(o.discount) || 0;
        totalTax += Number(o.tax) || 0;
        totalService += Number(o.service) || 0;

        for (const it of (o.items || [])) {
          const qty = Number(it.qty) || 0;
          const unitPrice = Number(it.price) || 0;
          const menuRef = menuById.get(it.menuId || it.id) || menuByName.get((it.name || '').toLowerCase());
          const unitCost = (it.cost !== undefined && it.cost !== null && Number(it.cost) > 0)
            ? Number(it.cost)
            : (menuRef ? Number(menuRef.cost) || 0 : 0);
          const lineRevenue = unitPrice * qty;
          const lineCogs = unitCost * qty;
          totalCogs += lineCogs;

          const key = it.name || it.id || 'Menu';
          if (!itemBreakdown[key]) {
            itemBreakdown[key] = { name: key, qty: 0, revenue: 0, cogs: 0, profit: 0, missingCost: false };
          }
          itemBreakdown[key].qty += qty;
          itemBreakdown[key].revenue += lineRevenue;
          itemBreakdown[key].cogs += lineCogs;
          itemBreakdown[key].profit += (lineRevenue - lineCogs);
          if (unitCost === 0) itemBreakdown[key].missingCost = true;
        }
      }

      const netRevenue = Math.max(0, grossSales - totalDiscount);
      const grossProfit = netRevenue - totalCogs;
      const grossMarginPct = netRevenue > 0 ? Number(((grossProfit / netRevenue) * 100).toFixed(1)) : 0;

      const periodExpenses = (db.expenses || []).filter((e) => inRange(e.date || getLocalDateString(e.createdAt)));
      const expenseByCategory = {};
      let totalExpenses = 0;
      for (const exp of periodExpenses) {
        const amt = Number(exp.amount) || 0;
        totalExpenses += amt;
        const cat = exp.category || 'lainnya';
        expenseByCategory[cat] = (expenseByCategory[cat] || 0) + amt;
      }

      const netProfit = grossProfit - totalExpenses;
      const netMarginPct = netRevenue > 0 ? Number(((netProfit / netRevenue) * 100).toFixed(1)) : 0;

      return sendJson(res, 200, {
        period,
        startDate,
        endDate,
        summary: {
          paidOrderCount: paidOrders.length,
          grossSales,
          totalDiscount,
          netRevenue,
          totalTax,
          totalService,
          totalCashIn: netRevenue + totalTax + totalService,
          totalCogs,
          grossProfit,
          grossMarginPct,
          totalExpenses,
          expenseCount: periodExpenses.length,
          netProfit,
          netMarginPct
        },
        expenseByCategory,
        expenses: periodExpenses,
        items: Object.values(itemBreakdown).sort((a, b) => b.revenue - a.revenue)
      });
    }

    // =========================================================================
    // 6. BACKWARD-COMPATIBLE ENDPOINTS (Existing POS / Store)
    // =========================================================================
    if (pathname === '/api/database' && req.method === 'GET') {
      return sendJson(res, 200, readDatabase());
    }

    if (pathname === '/api/save-database' && req.method === 'POST') {
      const payload = await readJsonBody(req);
      const current = readDatabase();
      const nextResto = { ...(current.restaurant || {}), ...(payload.restaurant || {}) };
      const syncedName = String(
        (payload.restaurant && (payload.restaurant.restoName || payload.restaurant.name)) ||
        nextResto.restoName ||
        nextResto.name ||
        'AYAM GORENG KAMPUNG BUMI ABDI'
      ).trim();
      nextResto.name = syncedName;
      nextResto.restoName = syncedName;

      const merged = {
        ...current,
        ...payload,
        restaurant: nextResto,
        expenses: Array.isArray(payload.expenses) ? payload.expenses : (current.expenses || []),
        queueState: payload.queueState || current.queueState
      };
      writeDatabase(merged);
      broadcastSSE('SETTINGS_UPDATED', merged.restaurant || {});
      broadcastSSE('MENU_UPDATED', merged.menu || []);
      broadcastSSE('EXPENSES_UPDATED', merged.expenses || []);
      broadcastSSE('DATABASE_UPDATED', merged);
      return sendJson(res, 200, { success: true, message: 'Database saved' });
    }

    if (pathname === '/api/call-waiter' && req.method === 'POST') {
      const data = await readJsonBody(req);
      broadcastSSE('WAITER_CALLED', data);
      return sendJson(res, 200, { success: true });
    }

    if (pathname === '/api/backup-download' && req.method === 'GET') {
      const db = readDatabase();
      const filename = `backup_bumi_abdi_${getTodayDateString()}.json`;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="${filename}"`
      });
      return res.end(JSON.stringify(db, null, 2));
    }

    // =========================================================================
    // 7. STATIC PAGE & ASSET SERVING
    // =========================================================================
    let targetRel = PAGE_ROUTES[pathname] || pathname.replace(/^\/+/, '');
    const filePath = path.resolve(__dirname, targetRel);

    // Prevent directory traversal outside workspace root
    if (!filePath.startsWith(path.resolve(__dirname))) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('403 Forbidden');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('404 Not Found');
        } else {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`500 Server Error: ${err.code}`);
        }
      } else {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        });
        res.end(content);
      }
    });
  } catch (err) {
    console.error('API Error:', err);
    return sendJson(res, 400, { success: false, error: err.message || 'Terjadi kesalahan server' });
  }
});

server.listen(PORT, () => {
  const localIp = getLocalIp();
  console.log('======================================================================');
  console.log('  SISTEM SELF-ORDER QR, KDS, KASIR & ADMIN - BUMI ABDI RESTO');
  console.log('  Tagline: Asli. Gurih. Berkah.');
  console.log('======================================================================');
  console.log(`[*] Database Fisik      : database/database.json`);
  console.log(`[*] Customer Self-Order : http://${localIp}:${PORT}/menu?meja=05`);
  console.log(`[*] Layar Dapur (KDS)   : http://localhost:${PORT}/dapur`);
  console.log(`[*] Panel Kasir         : http://localhost:${PORT}/kasir`);
  console.log(`[*] Panel Admin         : http://localhost:${PORT}/admin`);
  console.log(`[*] POS Utama (Legacy)  : http://localhost:${PORT}/`);
  console.log('======================================================================');
  console.log('Tekan Ctrl + C untuk keluar.\n');

  if (process.env.NO_OPEN !== '1') {
    const isWindows = process.platform === 'win32';
    if (isWindows) {
      exec(`start msedge --app=http://localhost:${PORT}/kasir`, (err) => {
        if (err) {
          exec(`start chrome --app=http://localhost:${PORT}/kasir`, (err2) => {
            if (err2) exec(`start http://localhost:${PORT}/kasir`);
          });
        }
      });
    }
  }
});
