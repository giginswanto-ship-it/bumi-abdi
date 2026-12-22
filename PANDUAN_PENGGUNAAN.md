# Sistem Full-Stack Self-Order QR Meja, KDS Dapur, Kasir & Admin
## Rumah Makan Ayam Goreng Kampung BUMI ABDI
*Tagline: Asli. Gurih. Berkah.*

---

## 1. Arsitektur & Tech Stack
- **Frontend:** HTML5, Tailwind CSS, Vanilla JavaScript (Mobile-first untuk Customer, High-Contrast Landscape untuk Dapur/KDS).
- **Backend:** Node.js HTTP Server + REST API + Server-Sent Events (SSE) real-time (`server.js`, tanpa dependensi eksternal — langsung jalan dengan Node.js).
- **Database:**
  - Penyimpanan aktif persisten: `database/database.json`
  - Skema relasional lengkap (kompatibel PostgreSQL & SQLite): `database/schema.sql`

---

## 2. Alur Kerja Utama (End-to-End Flow)
1. **Scan QR Meja (`/menu?meja=05`):** Nomor meja otomatis terdeteksi dan terikat ke sesi pesanan tanpa login.
2. **Pilih Menu & Keranjang:** Pelanggan melihat menu aktif yang dikelola admin (termasuk seed data *Tahu Susu*, *Sayuran Jukut Goreng*, dan *Es Cendol Gula Aren*), mengatur jumlah, dan menulis catatan khusus (mis. *"pedas"*, *"tanpa es"*).
3. **Konfirmasi Total & Pembayaran (Tombol BAYAR):**
   - **Validasi Harga Backend:** Client hanya mengirim `menuId` dan `qty`; backend mengambil harga resmi dari database dan menghitung total di server.
   - **Bayar Langsung via QRIS:** Menampilkan QRIS + countdown 15 menit. Setelah konfirmasi ("Saya Sudah Bayar" / `POST /api/webhooks/qris`), status menjadi `CONFIRMED / PAID`.
   - **Bayar di Kasir:** Membuat pesanan `MENUNGGU_BAYAR`. Setelah kasir menekan **"Konfirmasi Bayar"** di `/kasir`, status berubah menjadi `CONFIRMED / PAID`.
4. **Nomor Antrean Otomatis (Reset Harian `A-001`):**
   - Begitu order berstatus `CONFIRMED`, backend menerbitkan nomor antrean (`A-001`, `A-002`, ...) yang otomatis reset ke `001` setiap pergantian hari.
   - Layar pelanggan otomatis menampilkan Nomor Antrean besar beserta progres dapur secara real-time.
5. **Layar Dapur / KDS (`/dapur`):**
   - Hanya pesanan `CONFIRMED` yang masuk ke KDS secara real-time (SSE + polling fallback 4 detik) lengkap dengan alarm suara, timer berjalan, nomor antrean, nomor meja, dan catatan khusus.
   - Koki mengubah status: `Menunggu` → `Sedang Dimasak` → `Selesai / Siap Saji` → `Diantar`.

---

## 3. Cara Menjalankan Secara Lokal

### Opsi A (Windows — Klik Ganda)
Klik ganda **`Buka_Aplikasi_Dinamis.bat`** atau jalankan lewat terminal:
```bash
node server.js
```

### URL Halaman Aplikasi (Default Port `8080`)
| Modul | URL Lokal | Keterangan |
|---|---|---|
| **Customer Self-Order** | `http://localhost:8080/menu?meja=05` | Desain mobile-first, ganti `meja=01..20` |
| **Layar Dapur (KDS)** | `http://localhost:8080/dapur` | Layar landscape kontras tinggi + alarm suara |
| **Panel Kasir** | `http://localhost:8080/kasir` | Konfirmasi order `MENUNGGU_BAYAR` + cetak struk |
| **Panel Admin** | `http://localhost:8080/admin` | CRUD Menu, Generator QR Meja, Laporan Harian |
| **POS Manual (Legacy)** | `http://localhost:8080/` | Mode POS kasir meja lengkap |

> Untuk akses dari HP/Tablet di Wi-Fi yang sama, ganti `localhost` dengan IP lokal yang ditampilkan saat server berjalan (contoh `http://192.168.0.121:8080/menu?meja=05`).

---

## 4. Ringkasan REST API Backend
- `GET /api/menu` — Ambil daftar kategori & menu
- `POST /api/menu` | `PUT /api/menu/:id` | `DELETE /api/menu/:id` — CRUD Menu & toggle stok
- `POST /api/orders` — Buat order baru (validasi harga & stok di backend)
- `GET /api/orders?scope=kds|kasir` — Daftar order untuk KDS / Kasir
- `GET /api/orders/:id` — Status order & nomor antrean pelanggan
- `POST /api/orders/:id/confirm-payment` — Konfirmasi bayar di kasir (menerbitkan Nomor Antrean & kirim ke KDS)
- `POST /api/webhooks/qris` — Simulasi webhook pembayaran QRIS
- `PATCH /api/orders/:id/kitchen-status` — Update status dapur (`waiting` → `cooking` → `ready` → `completed`)
- `GET /api/reports/daily?date=YYYY-MM-DD` — Ringkasan penjualan & riwayat transaksi harian
- `GET /api/events` — Stream SSE real-time
