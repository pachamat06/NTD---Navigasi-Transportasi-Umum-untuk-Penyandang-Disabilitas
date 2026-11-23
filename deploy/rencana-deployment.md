# Rencana Deployment NTD (web, backend, admin)

Revisi 23 November 2026, menggantikan draf 8 November. Dasarnya kode cabang lokal `MajorFixBeta` (komit `3d2a78e`). **Tidak ada yang di-push ke GitHub dan tidak ada deploy sungguhan yang dilakukan**; semua pengujian di bawah berjalan di PC camat. Harga dan batas paket hosting berasal dari pencarian 8 November dan **harus dicek ulang di halaman resmi saat mendaftar**.

## 1. Yang berubah sejak draf 8 November

| Hal | Dulu | Sekarang | Akibat |
|---|---|---|---|
| Migrasi basis data | 001 sampai 006 | **001 sampai 011** (hub, status stasiun, dataset overlay, informasi layanan, tautan transfer) | Otomatis saat backend start. Teruji pada basis data kosong. |
| Konten admin | Dianggap diisi ulang lewat admin | **Basis data lokal memuat 1.343 item konten (versi 72)**: fasilitas, pintu, peron, concourse, rute dan peta, hub, tautan transfer | Produksi kosong bila tidak disalin. Pakai `deploy/salin-konten.mjs` (bagian 6.5). |
| Mode LLM | Hanya notifikasi LLM opsional | Mode LLM dua agent (navigasi + pembaca X + antrean persetujuan admin) | Kunci diisi dari admin, tersimpan **terenkripsi** dengan kunci turunan `ADMIN_TOKEN_SECRET`. Mati secara bawaan. |
| `ADMIN_TOKEN_SECRET` | Hanya untuk sesi admin | Juga kunci enkripsi kunci LLM dan token X | **Jangan diganti** setelah kunci diisi (kunci tersimpan jadi tidak terbaca). Jangan memakai nilai `.env` lokal. |
| Pembaca X | Tidak ada | Penjadwal berjalan **di dalam proses** backend, berbayar per postingan | Hanya satu instans dan tidak boleh tertidur (Render gratis tidak cocok). Bawaan mati. |
| Frontend | Satu variabel | Tetap satu variabel (`NEXT_PUBLIC_API_URL`); kini ada pemilih pipeline default/LLM | Pemilih hanya muncul bila admin menyalakan mode LLM dan klien LLM tersedia. |
| Admin | Ditaruh di folder terpisah | `RPL\admin` (bukan repo git), Vite, `VITE_API_URL`; berkas peta SVG ikut di `public/` | Situs statis biasa. |
| Jalur GitHub | Render/Vercel mengimpor repositori | **Dilarang oleh camat** | Jalur utama kini lewat CLI/image (bagian 4). `render.yaml` hanya cadangan. |

Diuji pada 23 November: build backend (tsc) dan admin (tsc + vite) lulus; build frontend Next 16.3.8 lulus baik di monorepo maupun berdiri sendiri (`npm ci` dari `Frontend/package-lock.json`); backend hasil build berjalan dengan `NODE_ENV=production` terhadap PostgreSQL 18 (skema kosong terpisah, sudah dihapus): 11 migrasi terpasang, admin awal dibuat, `smoke-test.mjs` lulus, kunci LLM terenkripsi tersimpan dan terbaca; hasil rute dan daftar hub dari salinan konten sama dengan basis data lokal. **Belum diuji:** image Docker (Docker Desktop tidak sedang berjalan), layanan hosting sungguhan, dan perilaku `req.ip` di belakang proxy hosting (Risiko 5).

## 2. Keputusan yang diminta dari camat

1. **Platform backend dan basis data** (lihat bagian 4). Rekomendasi: **Neon** (PostgreSQL) + **Railway** (backend, lewat `railway up`, tanpa GitHub, tidak tidur).
2. **Platform web dan admin.** Rekomendasi: **Vercel lewat CLI** (`vercel --prod` dari folder lokal, daftar dengan email, bukan GitHub). Admin boleh di tempat yang sama (proyek kedua) atau Cloudflare Pages.
3. **LLM saat go-live:** rekomendasi `none` (pipeline default, tanpa biaya); dinyalakan belakangan dari halaman admin.
4. **Domain sendiri:** rekomendasi tidak perlu; subdomain bawaan cukup dan tidak butuh DNS.
5. **Siapa memegang akun hosting** (akun milik satu orang tepercaya; anggota lain diundang).

## 3. Arsitektur

```
Peramban pengguna ──► Frontend (Next, statis)   NEXT_PUBLIC_API_URL ─┐
Peramban admin    ──► Admin (Vite, statis)      VITE_API_URL ────────┤
                                                                     ▼
                                              Backend API (Express, satu instans) ──► Commute Data API (tanpa kunci)
                                                         │                      ──► LLM / X API (opsional, dari admin)
                                                         ▼
                                              PostgreSQL (koneksi langsung, bukan pooler)
```

Peramban memanggil backend langsung, jadi CORS berlaku dan alamat API tertanam di dua bundel saat build (mengubahnya berarti build ulang). Pilih wilayah Singapura bila ada.

## 4. Pilihan platform tanpa GitHub

Aturan keras: tidak ada push, cabang, atau PR di GitHub. Semua platform di bawah bisa dipakai **tanpa** menghubungkan repositori.

| Peran | Pilihan | Cara deploy tanpa GitHub | Catatan |
|---|---|---|---|
| Basis data | **Neon** (rekomendasi) | Daftar dengan email; salin string koneksi **langsung** (tanpa `-pooler`) | Free: 1 GB. Advisory lock migrasi tidak aman lewat pooler. |
| Basis data | Railway Postgres | Satu penyedia dengan backend | Pantau penyimpanan dan cadangan sendiri. |
| Backend | **Railway** (rekomendasi) | `railway up` dari folder `paket-deploy\backend` (berisi Dockerfile) | Hobby sekitar US$5/bulan (cek). Tidak tidur. |
| Backend | Fly.io | `fly deploy` dari folder yang sama (membangun Dockerfile) | Berbayar sejak awal. |
| Backend | Render | Image Docker dari registri (Docker Hub) lewat "Deploy an existing image"; tidak ada deploy folder lokal | Registri bukan GitHub. Starter sekitar US$7/bulan (cek); paket gratis tidur. |
| Frontend | **Vercel CLI** (rekomendasi) | `vercel --prod` dari `paket-deploy\frontend` | Hobby gratis untuk non-komersial. |
| Admin | Vercel CLI (proyek kedua) atau Cloudflare Pages | `vercel --prod` dari `paket-deploy\admin`, atau `wrangler pages deploy dist` setelah `npm run build` | Rute pakai hash, tanpa aturan rewrite. Folder admin **bukan** repo; jangan dijadikan publik. |
| Pemantau | UptimeRobot Free | Ping `/health` | Jangan memantau `/api/plan` (memicu Commute API). |

**Satu hal yang wajib:** unggah hanya folder hasil `deploy/siapkan-paket.ps1` (bagian 6.1), bukan folder kerja. Folder kerja berisi `.env` dengan kunci asli dan CLI tidak selalu menghormati `.gitignore`.

## 5. Variabel lingkungan dan rahasia

Daftar lengkap berkomentar ada di `env.production.example`. Ringkasnya:

| Aplikasi | Variabel | Rahasia? | Diisi oleh |
|---|---|---|---|
| Backend | `NODE_ENV=production`, `NODE_VERSION=22`, `COMMUTE_SOURCE=http`, `LLM_PROVIDER=none`, `AI_VISION_PROVIDER=none`, `SERVICE_INFO_SOURCE=none`, `RATE_LIMIT_MAX=300` | Tidak | Sudah ada di panduan |
| Backend | `DATABASE_URL` | **Ya** | Camat, dari Neon/Railway |
| Backend | `ADMIN_TOKEN_SECRET` | **Ya**, jangan diganti kemudian | Camat (`openssl rand -hex 32`), simpan di pengelola kata sandi |
| Backend | `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` | **Ya** | Camat, sekali; hapus setelah login |
| Backend | `CORS_ORIGINS`, `ADMIN_ORIGINS` | Tidak | Camat, setelah URL web dan admin ada |
| Backend | Kunci LLM, kunci pembaca denah, token X | **Ya** | **Lewat halaman admin**, bukan variabel lingkungan |
| Frontend | `NEXT_PUBLIC_API_URL` | Tidak (publik) | Camat |
| Admin | `VITE_API_URL` | Tidak (publik) | Camat |

Aturan: rahasia hanya di dasbor hosting atau halaman admin, tidak pernah di Git, di variabel berawalan `NEXT_PUBLIC_` atau `VITE_`, atau di obrolan. **Jangan menyalin `.env` lokal ke produksi.** Berkas `RPL\_snapshot-ntd-untuk-claude.tgz` memuat salinan `.env` lokal; hapus manual, dan bila pernah dibagikan anggap kuncinya bocor dan ganti.

## 6. Langkah deploy (urutan harus begini)

### 6.1 Siapkan paket bersih (di PC, aman, tanpa akun)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\siapkan-paket.ps1
```
Menghasilkan `RPL\paket-deploy\{backend,frontend,admin}` berisi sumber saja (tanpa `.env`, `node_modules`, `dist`). Skrip berhenti bila ada berkas `.env` yang ikut.

### 6.2 Cadangkan basis data lokal
Jalankan `RPL\backup-db\backup.bat` (hanya membaca). Simpan dump di luar repositori.

### 6.3 Basis data (Neon)
1. Daftar di neon.com, buat proyek, wilayah Singapura, basis data `ntd`.
2. Salin string koneksi **Direct connection** (tanpa `-pooler`, berakhiran `?sslmode=require`) ke pengelola kata sandi.

### 6.4 Backend
1. Buat layanan di platform pilihan dari folder `paket-deploy\backend` (Railway: `railway login`, `railway init`, `railway up`). Port diisi otomatis. Health check: `/health`.
2. Isi variabel bagian 5. Saat ini `CORS_ORIGINS` dan `ADMIN_ORIGINS` boleh sementara `https://example.invalid`.
3. Log harus memuat `migrasi diterapkan: 001_init.sql` sampai `011_station_links.sql`, `admin awal dibuat: ...`, dan `API running on ...`.
4. Buka `<url-api>/health`.

### 6.5 Salin konten admin dari lokal (wajib, sekali)
Setelah backend hidup sekali (migrasi terpasang), dari PC camat:
```powershell
$env:SOURCE_DATABASE_URL = "<DATABASE_URL dari Backend\.env lokal>"
$env:TARGET_DATABASE_URL = "<string koneksi langsung Neon>"
node deploy\salin-konten.mjs --dry-run
node deploy\salin-konten.mjs
```
Hanya tabel `content_items` dan nomor versinya yang disalin. **Tidak ikut:** akun admin (di lokal ada `admin@ntd.local` dan `claude@claude.ai` yang tidak boleh ke produksi), log audit, cache, pengaturan server (kunci terenkripsi dengan rahasia lokal), antrean informasi layanan. Skrip menolak bila tujuan sudah berisi konten (tanpa `--replace`) dan berjalan dalam satu transaksi. **Restart backend** setelahnya. Isi kunci LLM nanti lewat admin produksi.

### 6.6 Frontend
Dari `paket-deploy\frontend`: `npm i -g vercel`, `vercel login`, `vercel env add NEXT_PUBLIC_API_URL production` (isi URL backend tanpa garis miring akhir), lalu `vercel --prod`. Salin URL produksinya (`https://<proyek>.vercel.app`, bukan URL pratinjau).

### 6.7 Admin
Dari `paket-deploy\admin`: sama seperti frontend dengan `VITE_API_URL` = URL backend; framework Vite, build `npm run build`, output `dist`. Catat URL.

### 6.8 Sambungkan CORS, uji, bersihkan
1. Ubah di backend: `CORS_ORIGINS` = URL web, `ADMIN_ORIGINS` = URL admin (persis). Restart.
2. Smoke test:
```powershell
$env:API_URL="https://<api>"; $env:WEB_URL="https://<web>"; $env:ADMIN_URL="https://<admin>"
$env:ADMIN_EMAIL="..."; $env:ADMIN_PASSWORD="..."; node deploy\smoke-test.mjs
```
3. Login admin, ganti kata sandi, lalu **hapus `ADMIN_BOOTSTRAP_EMAIL` dan `ADMIN_BOOTSTRAP_PASSWORD`** dari backend.
4. Tambah akun admin pribadi lewat halaman Pengguna bila perlu; pastikan tidak ada akun sisa.
5. Isi kasus uji: `ADMIN_EMAIL=... ADMIN_PASSWORD=... API_URL=<api> node ..\ntd-pengujian\seed-test-cases.mjs --run` (skrip ada di `RPL\ntd-pengujian`, bukan di repositori). Ini juga memanaskan cache Commute.
6. Pemantau: UptimeRobot ke `<url-api>/health` tiap 5 menit, plus URL web.
7. Cadangan: `pg_dump "$DATABASE_URL" -Fc` mingguan dan sebelum perubahan besar.

### 6.9 Menyalakan mode LLM (nanti, bila camat setuju)
Admin → Pengaturan: isi penyedia, model (pertimbangkan model kecil), kunci, uji koneksi, lalu nyalakan mode LLM dan terbitkan. Atur batas anggaran di sisi penyedia. Pembaca X: isi token, akun, dan anggaran bulanan; wajib instans yang tidak tidur. Smoke test memberi peringatan bila pipeline LLM tersedia untuk pengguna.

## 7. Smoke test pasca-deploy

`deploy/smoke-test.mjs` (Node 22, tanpa dependensi). Selain pemeriksaan lama (health, stasiun, rute dingin dan hangat, validasi, header, CORS web/admin/asing, login admin, bundel tidak menunjuk `localhost:4000`), kini memeriksa: `/api/meta` (pipeline), hub (peringatan bila tidak ada hub dari admin, tanda konten belum disalin), `/api/station-links`, `/api/service-info`, `/api/notices`, dan dengan login admin: PostgreSQL aktif, Commute API terjangkau, kunci terenkripsi dapat disimpan, jumlah akun admin. Kode keluar 0 bila lulus.

Pemeriksaan manual (10 menit): cari Sudirman → Manggarai di ponsel dan komputer; rute lintas hub memakai tautan transfer dan gate; admin: ubah fasilitas, lihat diff di Publikasi, terbitkan, pastikan terlihat di web; Uji coba API → Jalankan semua; ulang uji aksesibilitas pada URL produksi.

## 8. Risiko dan mitigasi

| # | Risiko | Mitigasi |
|---|---|---|
| 1 | Hosting gratis tidur; pembaca X tidak jalan saat tidur | Backend pada paket yang tidak tidur sebelum UAT dan demo |
| 2 | Produksi kosong karena konten admin tidak disalin | Langkah 6.5; smoke test memberi peringatan |
| 3 | `ADMIN_TOKEN_SECRET` diganti: kunci LLM/X tersimpan tak terbaca, sesi admin keluar | Simpan di pengelola kata sandi; admin menampilkan "isi ulang kunci" bila terjadi |
| 4 | Rahasia lokal ikut terunggah | Unggah hanya folder `paket-deploy`; skrip memblokir `.env` |
| 5 | Batas laju 60/menit memakai satu IP bersama di belakang proxy (`trust proxy` = 1) | `RATE_LIMIT_MAX=300` selama UAT; uji dari dua jaringan. **Belum terverifikasi di hosting sungguhan.** |
| 6 | `NEXT_PUBLIC_API_URL` / `VITE_API_URL` kosong saat build | Smoke test mendeteksi `localhost:4000`; mengubahnya berarti build ulang |
| 7 | CORS tidak persis (garis miring akhir, `http`/`https`, URL pratinjau) | Selalu pakai URL produksi; smoke test memeriksa tiap origin |
| 8 | Biaya LLM/X membengkak | Mode LLM mati saat go-live; batas anggaran di penyedia; anggaran bulanan pembaca X |
| 9 | Commute Data API membatasi (429) | Cache di PostgreSQL (basi sampai 7 hari); pemantau hanya `/health` |
| 10 | Halaman admin terbuka di internet | Login, token 8 jam, `noindex`, CORS khusus admin; kata sandi panjang; opsional Cloudflare Access |
| 11 | Kode produksi tanpa tinjauan (tanpa PR/CI karena larangan GitHub) | Deploy manual dari komit lokal yang dicatat; jalankan `npm test` di Backend sebelum paket |
| 12 | Peta SVG 3,9 MB lambat di ponsel | Ukur ulang di produksi; opsi perkecil SVG |
| 13 | Hanya satu orang memegang akun | Undang anggota tim di tiap platform |

## 9. Cadangan dan pemulihan

- Sebelum perubahan besar: `pg_dump "$DATABASE_URL" -Fc -f ntd-AAAA-BB-HH.dump`; pulihkan dengan `pg_restore`.
- Kembali ke versi sebelumnya: simpan paket lama (`paket-deploy-AAAAMMDD`) dan deploy ulang dari sana.
- Konten admin selalu bisa disalin ulang dari lokal dengan `--replace` (ambil dump tujuan dulu).

## Sumber

- Render, batas paket gratis: <https://render.com/docs/free>
- Neon, batas paket gratis: <https://neon.com/faqs/free-plan-limits-and-quotas>
- Railway, paket dan harga: <https://docs.railway.com/reference/pricing/plans>
- Vercel, paket Hobby: <https://vercel.com/docs/plans/hobby-plan>
