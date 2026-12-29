# Panduan Lengkap Upload RumahHRD ke Cloudflare Pages (Rp0 / Gratis)

Dengan **Cloudflare Pages + Pages Functions**, frontend (`rumahhrd.com`) dan API proxy (`/api/rumahhrd`) berjalan dalam **satu project gratis** tanpa perlu server tambahan.

## 1. Susun Struktur Folder Project
Buat folder baru bernama `rumahhrd-web` di komputer kamu dengan susunan persis seperti ini:

```text
rumahhrd-web/
├── wrangler.toml
├── public/
│   └── index.html          <-- salin dari rumahhrd_portal.html, rename jadi index.html
└── functions/
    └── api/
        └── rumahhrd.js     <-- salin dari cloudflare_worker_rumahhrd.js, rename jadi rumahhrd.js
```

> **Penting:** Pastikan file `index.html` ada di dalam `public/`, dan file `rumahhrd.js` ada di dalam `functions/api/` agar endpoint otomatis aktif di `https://rumahhrd.com/api/rumahhrd`.

## 2. Deploy ke Cloudflare Pages (Pilih Salah Satu Cara)

### Cara A — Lewat GitHub (Paling Mudah & Otomatis)
1. Buat repository baru di GitHub (misal `rumahhrd-web`, boleh *Private*).
2. Upload seluruh isi folder `rumahhrd-web/` ke repository tersebut.
3. Login ke [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → pilih tab **Pages** → **Connect to Git**.
4. Pilih repo `rumahhrd-web`.
5. Isi pengaturan build:
   - **Framework preset**: `None`
   - **Build command**: *(kosongkan)*
   - **Build output directory**: `public`
6. Klik **Save and Deploy**. Dalam ±1 menit kamu akan dapat URL sementara `https://rumahhrd.pages.dev`.

### Cara B — Langsung via Terminal (Wrangler CLI)
Jika kamu sudah memasang Node.js di komputer:
```bash
cd rumahhrd-web
npx wrangler login
npx wrangler pages deploy public --project-name=rumahhrd
```

## 3. Pasang Environment Variables (Secret Wajib)
Buka project `rumahhrd` di Cloudflare Dashboard → **Settings** → **Environment variables** (tambahkan untuk **Production**), lalu klik **Encrypt** untuk nilai rahasia:

| Nama Variable | Nilai |
| :--- | :--- |
| `APPS_SCRIPT_URL` | URL Web App Google Apps Script dari `Code.gs` (`https://script.google.com/macros/s/XXXX/exec`) |
| `API_SECRET` | String acak panjang (**harus sama persis** dengan Script Property `API_SECRET` di Apps Script) |
| `ADMIN_API_KEY` | Token rahasia khusus login **Panel Admin** |
| `ALLOWED_ORIGINS` | `https://rumahhrd.com,https://www.rumahhrd.com` |

Setelah semua variable disimpan, buka tab **Deployments** → klik **Retry deployment** agar env baru langsung aktif.

## 4. Sambungkan Domain `rumahhrd.com` (Hostinger / Niagahoster)
1. Di Cloudflare Dashboard project `rumahhrd` → **Custom domains** → **Set up a custom domain**.
2. Ketik **`rumahhrd.com`** → **Continue**.
3. Jika domain sudah dikelola di DNS Cloudflare, record akan dipasang otomatis. Jika masih di DNS Hostinger/Niagahoster, tambahkan CNAME:
   - `Type`: `CNAME` | `Name`: `@` (atau `www`) | `Target`: `rumahhrd.pages.dev`
4. Tunggu status berubah menjadi **Active** (SSL HTTPS aktif otomatis, pilih mode **Full (strict)**).

## 5. Checklist Uji Akhir (Wajib Dicek)
1. Buka `https://rumahhrd.com/api/rumahhrd?action=health` → harus muncul JSON `{"ok":true,"service":"rumahhrd-gas-api",...}`.
2. Buka `https://rumahhrd.com` → masuk ke **Buat CV** → isi data → klik **Unduh PDF** → centang **UU PDP** → klik **Buat Order & Kirim ke Database**.
3. Cek Google Sheets **Database CV Iki** tab `orders_cv` → baris order baru harus muncul dengan status `LOCKED`.
4. Buka menu **Profil → Panel Admin** → masukkan **Email Admin** & **`ADMIN_API_KEY`** → klik **Unlock** pada order tadi.
5. Pastikan status di tab `orders_cv` berubah menjadi `UNLOCKED` dan tercatat di tab `audit_logs`.
