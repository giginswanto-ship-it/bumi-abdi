-- =========================================================================
-- SKEMA DATABASE FULL-STACK SELF-ORDER QR, KDS, KASIR & ADMIN
-- Rumah Makan Ayam Goreng Kampung BUMI ABDI
-- Kompatibel dengan PostgreSQL & SQLite
-- =========================================================================

-- 1. Tabel Pengaturan Restoran
CREATE TABLE IF NOT EXISTS restaurant_settings (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'default',
    name VARCHAR(150) NOT NULL,
    tagline VARCHAR(150),
    address TEXT,
    phone VARCHAR(50),
    tax_rate NUMERIC(5,2) DEFAULT 0,
    service_rate NUMERIC(5,2) DEFAULT 0,
    total_tables INTEGER DEFAULT 20,
    qris_merchant VARCHAR(100) DEFAULT 'BUMI ABDI RESTO',
    qris_nmid VARCHAR(100) DEFAULT 'ID1029384756',
    footer_receipt TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tabel Kategori Menu
CREATE TABLE IF NOT EXISTS categories (
    id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    icon VARCHAR(50) DEFAULT 'fa-utensils',
    sort_order INTEGER DEFAULT 0
);

-- 3. Tabel Master Menu (Harga & Ketersediaan Dikelola Admin, Divalidasi Backend)
CREATE TABLE IF NOT EXISTS menu_items (
    id VARCHAR(50) PRIMARY KEY,
    code VARCHAR(30) UNIQUE,
    name VARCHAR(150) NOT NULL,
    category_id VARCHAR(50) NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0),
    cost INTEGER DEFAULT 0,
    description TEXT,
    image_url TEXT,
    variants_json TEXT DEFAULT '[]',
    is_best_seller BOOLEAN DEFAULT FALSE,
    status VARCHAR(20) DEFAULT 'available' CHECK (status IN ('available', 'out_of_stock')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(id)
);

-- 4. Tabel Counter Nomor Antrean Harian (Reset Otomatis Mulai 001 Setiap Hari)
CREATE TABLE IF NOT EXISTS queue_counters (
    queue_date DATE PRIMARY KEY,
    prefix VARCHAR(10) DEFAULT 'A',
    last_number INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Tabel Transaksi Pesanan (Orders)
-- Alur Status:
--   order_status   : MENUNGGU_BAYAR -> CONFIRMED -> COMPLETED | CANCELLED
--   payment_status : unpaid -> paid | expired | refunded
--   kitchen_status : null (sebelum bayar) -> waiting -> cooking -> ready -> completed
CREATE TABLE IF NOT EXISTS orders (
    id VARCHAR(50) PRIMARY KEY,
    order_code VARCHAR(30) UNIQUE NOT NULL,
    queue_number VARCHAR(20), -- Contoh: A-001 (terbit otomatis saat CONFIRMED)
    table_number VARCHAR(30) NOT NULL,
    customer_name VARCHAR(100) DEFAULT 'Pelanggan',
    order_type VARCHAR(20) DEFAULT 'dine_in',
    order_status VARCHAR(30) NOT NULL DEFAULT 'MENUNGGU_BAYAR'
        CHECK (order_status IN ('MENUNGGU_BAYAR', 'CONFIRMED', 'COMPLETED', 'CANCELLED')),
    payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
        CHECK (payment_status IN ('unpaid', 'paid', 'expired', 'refunded')),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'qris'
        CHECK (payment_method IN ('qris', 'cashier', 'cash', 'transfer', 'edc')),
    kitchen_status VARCHAR(20)
        CHECK (kitchen_status IN ('waiting', 'cooking', 'ready', 'completed')),
    subtotal INTEGER NOT NULL DEFAULT 0,
    discount INTEGER NOT NULL DEFAULT 0,
    tax INTEGER NOT NULL DEFAULT 0,
    service INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    paid_amount INTEGER DEFAULT 0,
    change_amount INTEGER DEFAULT 0,
    cashier_name VARCHAR(100),
    origin VARCHAR(30) DEFAULT 'customer_qr',
    notes TEXT,
    qris_expires_at TIMESTAMP,
    confirmed_at TIMESTAMP,
    cooking_at TIMESTAMP,
    ready_at TIMESTAMP,
    completed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. Tabel Rincian Item Pesanan (Snapshot Harga Tervalidasi Backend)
CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id VARCHAR(50) NOT NULL,
    menu_item_id VARCHAR(50) NOT NULL,
    menu_name VARCHAR(150) NOT NULL,
    unit_price INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    subtotal INTEGER NOT NULL,
    variant VARCHAR(100),
    notes TEXT,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
);

CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status, kitchen_status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);

-- 7. Tabel Catatan Pengeluaran / Beban Operasional (Untuk Laporan Laba Rugi)
CREATE TABLE IF NOT EXISTS expenses (
    id VARCHAR(50) PRIMARY KEY,
    expense_date DATE NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'lainnya',
    description VARCHAR(200) NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(30) DEFAULT 'cash',
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);

-- =========================================================================
-- SEED DATA AWAL
-- =========================================================================

INSERT INTO restaurant_settings (id, name, tagline, address, phone, tax_rate, total_tables, footer_receipt)
VALUES (
    'default',
    'AYAM GORENG KAMPUNG BUMI ABDI',
    'Asli. Gurih. Berkah.',
    'Jl. Raya Utama No. 88, Resto Bumi Abdi',
    '0812-3456-7890',
    0,
    20,
    'Terima kasih telah berkunjung ke BUMI ABDI.\nSemoga berkah & selamat menikmati hidangan!'
);

INSERT INTO categories (id, name, icon, sort_order) VALUES
('camilan', 'Camilan', 'fa-cookie-bite', 1),
('ayam', 'Ayam Goreng', 'fa-drumstick-bite', 2),
('paket', 'Paket Komplit', 'fa-box-open', 3),
('bebek_ikan', 'Bebek & Ikan', 'fa-fish', 4),
('sayur_sup', 'Sayur & Sup', 'fa-bowl-rice', 5),
('sambal', 'Aneka Sambal Khas', 'fa-pepper-hot', 6),
('sate', 'Sate', 'fa-fire', 7),
('pelengkap', 'Nasi dan Pelengkap', 'fa-cheese', 8),
('minuman', 'Minuman', 'fa-glass-water', 9);

INSERT INTO menu_items (id, code, name, category_id, price, cost, description, is_best_seller, status) VALUES
('m_seed_tahu_susu', 'CML-01', 'Tahu Susu', 'camilan', 15000, 7000, 'Renyah di luar, super lembut & creamy di dalam, tanpa pengawet.', TRUE, 'available'),
('m_seed_jukut_goreng', 'SYR-00', 'Sayuran Jukut Goreng', 'sayur_sup', 14000, 6000, 'Selada air segar yang digoreng garing krispi dan gurih.', TRUE, 'available'),
('m_seed_es_cendol', 'MNM-00', 'Es Cendol Gula Aren', 'minuman', 14000, 5500, 'Cendol pandan kenyal dengan santan segar dan gula aren asli.', TRUE, 'available'),
('m1', 'AGK-01', 'Ayam Goreng Kampung (Paha/Dada)', 'ayam', 28000, 18000, 'Ayam kampung asli diungkep rempah bumbu kuning rahasia BUMI ABDI, digoreng garing renyah di luar juicy di dalam.', TRUE, 'available'),
('m5', 'PKT-01', 'Paket Berkah 1 (Ayam + Nasi + Sayur Asem + Es Teh)', 'paket', 38000, 23000, 'Ayam Kampung Goreng, Nasi Putih Pulen Wangi, Sayur Asem Segar, Lalapan, Sambal Dadak & Es Teh Manis.', TRUE, 'available'),
('m14', 'SBL-01', 'Sambal Terasi Dadak Bumi Abdi', 'sambal', 6000, 2000, 'Sambal terasi segar diulek mendadak dengan jeruk limau wangi. Pedas segar nendang!', TRUE, 'available');
