# Rencana Deployment NTD (web, backend, admin)

Revisi 28 November 2026 (revisi sebelumnya 23 November, draf awal 8 November). Dasarnya kode cabang lokal `MajorFixBeta` (komit `3d2a78e`). **Tidak ada yang di-push ke GitHub.** Pengujian di bawah berjalan di PC camat sebelum deploy. Batas paket Neon dicek di neon.com/pricing pada 28 November (Free: 1 GB per proyek, 100 CU-jam, 5 GB transfer, tidur setelah 5 menit); harga Railway dari hasil pencarian halaman resmi (Hobby US$5/bulan termasuk pemakaian US$5; uji coba US$5 selama 30 hari). Cek ulang saat mendaftar.

## Status deploy (28 November 2026)

**Produksi aktif.** Langkah 6.1 sampai 6.7, CORS, dan salin konten (1.343 item, versi 72) sudah dijalankan; smoke test publik lulus 0 gagal 0 peringatan.

| Bagian | Alamat | Tempat |
|---|---|---|
| Web | https://ntd-web.vercel.app | Vercel, proyek `ntd-web` |
| Admin | https://ntd-admin-five.vercel.app | Vercel, proyek `ntd-admin` |
| API | https://ntd-api-production.up.railway.app | Railway, proyek `ntd`, layanan `ntd-api`, Singapura |
| Basis data | (rahasia, di pengelola kata sandi) | Neon, Singapura |

Admin sudah login dan `ADMIN_BOOTSTRAP_*` sudah dihapus. Sisa langkah 6.8: matikan sakelar mode LLM, interval pembaca 240 menit, smoke test dengan login admin (`-Seed`), UptimeRobot, cadangan berkala.

Deploy ulang setelah kode berubah: `siapkan-paket.ps1 -Clean`, lalu `railway link` ke proyek `ntd` bila diminta dan `railway up --service ntd-api` (folder `paket-deployackend`), atau `vercel --prod` (folder `frontend` / `admin`). Dari PC camat, CLI Railway kadang gagal `connection reset` (jalur IPv6); ulangi perintahnya. **Jangan** jalankan `salin-konten` dengan `-Replace` tanpa dump produksi: sejak sekarang konten diedit di admin produksi.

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

## 2. Keputusan (disetujui camat 28 November: semua rekomendasi)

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

Pilihan sudah disetujui camat (28 November): Neon + Railway + Vercel CLI, mode LLM mati saat go-live, akun milik camat dan rahasia diisi sendiri oleh camat. Perintah Railway dan Vercel di bawah dicocokkan dengan dokumentasi resmi pada 28 November, tetapi **belum pernah dijalankan** (belum ada akun). Perintah dijalankan di PowerShell.

Singkatan: `<repo>` = `C:\Users\PASHA\OneDrive\Dokumen\RPL\NTD---Navigasi-Transportasi-Umum-untuk-Penyandang-Disabilitas`, `<paket>` = `C:\Users\PASHA\OneDrive\Dokumen\RPL\paket-deploy`.

### 6.1 Paket bersih dan cadangan (sudah dikerjakan 28 November)
- Paket: `<paket>\{backend,frontend,admin}`. Ketiganya sudah dicoba `npm ci` lalu `npm run build`. Setelah kode berubah, susun ulang: `powershell -NoProfile -ExecutionPolicy Bypass -File deploy\siapkan-paket.ps1 -Clean`.
- Cadangan lokal: `RPL\backup-db\dumps\ntd_20261128_050742_pra-deploy.dump` (1.343 item konten, 11 migrasi).

### 6.2 Akun dan alat (camat)
Daftar dengan email (bukan GitHub) di neon.com, railway.com, dan vercel.com. Lalu:
```powershell
npm i -g @railway/cli vercel
```
```powershell
railway login
```
```powershell
vercel login
```

### 6.3 Basis data (Neon)
1. New project, wilayah **AWS Asia Pacific (Singapore)** (`aws-ap-southeast-1`); wilayah tidak bisa diubah setelah dibuat.
2. Di dialog Connect, matikan **Connection pooling**, salin string koneksi (host tanpa `-pooler`, berakhiran `sslmode=require`) ke pengelola kata sandi. Hanya string `postgresql://...`, tanpa kata `psql`.

### 6.4 Backend (Railway)
```powershell
cd C:\Users\PASHA\OneDrive\Dokumen\RPL\paket-deploy\backend
```
```powershell
railway init --name ntd
```
```powershell
railway add --service ntd-api
```
Variabel yang bukan rahasia:
```powershell
railway variable set NODE_ENV=production COMMUTE_SOURCE=http LLM_PROVIDER=none AI_VISION_PROVIDER=none SERVICE_INFO_SOURCE=none RATE_LIMIT_MAX=300 CORS_ORIGINS=https://example.invalid ADMIN_ORIGINS=https://example.invalid --service ntd-api --skip-deploys
```
Rahasia, diisi camat di dasbor Railway (layanan `ntd-api` → Variables): `DATABASE_URL`, `ADMIN_TOKEN_SECRET`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` (kata sandi panjang dan baru). Membuat nilai `ADMIN_TOKEN_SECRET` langsung ke clipboard (simpan juga di pengelola kata sandi):
```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
```
Di Settings layanan, bila tersedia: wilayah Singapura, dan Healthcheck Path `/health` (letak kedua isian ini belum saya cocokkan dengan dokumentasi). Lalu unggah dan buat domain:
```powershell
railway up --service ntd-api
```
```powershell
railway domain --service ntd-api
```
Log harus memuat `Using detected Dockerfile!`, `migrasi diterapkan: 001_init.sql` sampai `011_station_links.sql`, `admin awal dibuat: ...`, dan `API running on ...`. Buka `<url-api>/health`.

### 6.5 Salin konten admin (wajib, sekali)
Backend harus sudah hidup sekali. Skrip meminta string koneksi Neon pada prompt tersembunyi, melakukan dry-run, lalu menunggu ketikan `SALIN`.
```powershell
cd C:\Users\PASHA\OneDrive\Dokumen\RPL\NTD---Navigasi-Transportasi-Umum-untuk-Penyandang-Disabilitas
```
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\salin-konten.ps1
```
Hanya `content_items` dan nomor versinya yang disalin. Akun admin lokal, log audit, cache, pengaturan server (kunci terenkripsi dengan rahasia lokal), dan antrean informasi layanan **tidak** ikut. Setelah selesai, restart layanan dari dasbor Railway.

### 6.6 Web (Vercel)
```powershell
cd C:\Users\PASHA\OneDrive\Dokumen\RPL\paket-deploy\frontend
```
```powershell
vercel link
```
(buat proyek baru bernama `ntd-web`, direktori `./`)
```powershell
vercel env add NEXT_PUBLIC_API_URL production --no-sensitive
```
(isi URL backend, `https://...`, tanpa garis miring akhir)
```powershell
vercel --prod
```

### 6.7 Admin (Vercel, proyek kedua)
```powershell
cd C:\Users\PASHA\OneDrive\Dokumen\RPL\paket-deploy\admin
```
```powershell
vercel link
```
(proyek baru bernama `ntd-admin`; framework Vite terdeteksi, output `dist`)
```powershell
vercel env add VITE_API_URL production --no-sensitive
```
```powershell
vercel --prod
```
Pakai URL produksi tiap proyek (domain proyek), bukan URL per deployment.

### 6.8 Sambungkan CORS, uji, bersihkan
1. Ganti dua alamat di bawah dengan URL asli (persis, tanpa garis miring akhir). Perintah ini memicu deploy ulang backend.
```powershell
railway variable set CORS_ORIGINS=https://<web> ADMIN_ORIGINS=https://<admin> --service ntd-api
```
2. Smoke test dan kasus uji (dari folder `<repo>`; email dan kata sandi diminta di prompt; `-Seed` menulis 7 kasus uji ke produksi dan memanaskan cache):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\smoke-test.ps1 -Api https://<api> -Web https://<web> -Admin https://<admin> -Seed
```
3. Login admin, ganti kata sandi, lalu **hapus `ADMIN_BOOTSTRAP_EMAIL` dan `ADMIN_BOOTSTRAP_PASSWORD`** di Railway. Tambah akun anggota lewat halaman Pengguna.
4. Admin → Pengaturan → Pembaca informasi layanan: ubah **interval menjadi 240 menit** selama pembaca tidak dipakai (hemat jatah komputasi Neon, bagian 8 Risiko 14).
5. Admin → Pengaturan: **matikan sakelar mode LLM lalu terbitkan** (keputusan go-live; pengaturan yang tersalin dari lokal menyala, walau tanpa kunci pilihan LLM tidak muncul).
6. UptimeRobot: monitor `<url-api>/health` tiap 5 menit, plus URL web.
7. Cadangan: `pg_dump "<koneksi Neon>" -Fc` mingguan dan sebelum perubahan besar.

### 6.9 Menyalakan mode LLM (nanti, bila camat setuju)
Admin → Pengaturan: isi penyedia, model (pertimbangkan model kecil), kunci, uji koneksi, lalu nyalakan mode LLM dan terbitkan. Atur batas anggaran di sisi penyedia. Pembaca X: isi token, akun, dan anggaran bulanan. Smoke test memberi peringatan bila pipeline LLM tersedia untuk pengguna.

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
| 14 | Jatah komputasi Neon habis, basis data dihentikan sampai bulan berikutnya. Penjadwal pembaca menyentuh basis data tiap 15 menit walau mati: perkiraan sekitar 60 dari 100 CU-jam per bulan hanya untuk itu | Set interval pembaca 240 menit (perkiraan sekitar 4 CU-jam); pantau pemakaian di dasbor Neon, terutama selama UAT |

## 9. Cadangan dan pemulihan

- Sebelum perubahan besar: `pg_dump "$DATABASE_URL" -Fc -f ntd-AAAA-BB-HH.dump`; pulihkan dengan `pg_restore`.
- Kembali ke versi sebelumnya: simpan paket lama (`paket-deploy-AAAAMMDD`) dan deploy ulang dari sana.
- Konten admin selalu bisa disalin ulang dari lokal dengan `--replace` (ambil dump tujuan dulu).

## Sumber

- Render, batas paket gratis: <https://render.com/docs/free>
- Neon, batas paket gratis: <https://neon.com/faqs/free-plan-limits-and-quotas>
- Railway, paket dan harga: <https://docs.railway.com/reference/pricing/plans>
- Vercel, paket Hobby: <https://vercel.com/docs/plans/hobby-plan>
