# Ubah → push → otomatis terdeploy (NTD)

Diatur 29 November 2026. Berlaku untuk **web** dan **backend**. **Admin tetap deploy manual** (kodenya tidak ada di repo).

## Peta sambungan

| Bagian | Repo / folder | Platform | Pemicu | Pengaturan penting |
|---|---|---|---|---|
| Web (https://ntd-web.vercel.app) | `Frontend/` | Vercel `ntd-web` | push ke `main` | Root Directory = `Frontend`, "Include files outside root" aktif (lockfile ada di akar repo), `NEXT_PUBLIC_API_URL` tersimpan di Vercel |
| API (https://ntd-api-production.up.railway.app) | `Backend/` | Railway `ntd-api` | push ke `main` | Dockerfile = `/deploy/Backend.Dockerfile` (dibangun dari akar repo), Watch Paths = `/Backend/**` dan `/deploy/Backend.Dockerfile*` |
| Admin (https://ntd-admin-five.vercel.app) | `RPL\admin` (di luar repo) | Vercel `ntd-admin` | manual | `vercel --prod` dari `paket-deploy\admin` |

Railway hanya membangun ulang backend bila ada perubahan di `Backend/` atau Dockerfile-nya. Perubahan di `Frontend/`, `docs/`, dst. hanya memicu Vercel.

## Alur harian (web atau backend)

1. Ubah kode di `Frontend\` atau `Backend\` pada repo lokal, uji di localhost (`jalankan-dev.bat`). Backend: `npm test` dan `npm run typecheck`.
2. Komit di branch lokal `MajorFixBeta`.
3. Kirim ke GitHub `main`. Aturan terkini: hanya `main`, tanpa branch/PR lain. Dari terminal:
   ```powershell
   git fetch origin
   git merge origin/main        # pastikan MajorFixBeta tidak tertinggal dari main
   git push origin MajorFixBeta:main
   ```
   Jangan `--force`. Jika ditolak karena bukan fast-forward, jalankan `git merge origin/main` dulu.
4. Tunggu 1–3 menit. Vercel dan Railway membangun sendiri dari `main`.
5. Cek hasil:
   - Vercel: dasbor proyek `ntd-web` → Deployments (status Ready).
   - Railway: proyek `ntd` → `ntd-api` → Deployments (Deployment successful).
   - Cepat: https://ntd-api-production.up.railway.app/health harus `{"status":"ok"}`; muat ulang keras web.
6. Opsional: `deploy\smoke-test.ps1 -Api https://ntd-api-production.up.railway.app -Web https://ntd-web.vercel.app -Admin https://ntd-admin-five.vercel.app`.

Jika build gagal, versi produksi lama tetap berjalan (Vercel dan Railway tidak mengganti deploy yang aktif sampai build baru sukses). Perbaiki kode lalu push lagi.

## Admin (manual)

Admin ada di `RPL\admin`, bukan di repo. Untuk memperbarui:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\siapkan-paket.ps1 -Clean   # dari folder repo
cd C:\Users\PASHA\OneDrive\Dokumen\RPL\paket-deploy\admin
vercel --prod
```
Jika web dan backend berubah bersamaan dengan admin: backend dulu, lalu web, lalu admin.

## Kembali ke versi sebelumnya

- Vercel: tab Deployments → pilih deploy lama → Promote to Production / Instant Rollback.
- Railway: tab Deployments → pilih deploy lama → Rollback / Redeploy.
- Atau `git revert` komit bermasalah lalu push ke `main`.

## Hal yang perlu diwaspadai

- Konten (stasiun, rute, hub, pengumuman) ada di basis data Neon, diubah lewat admin produksi dan **tidak** tergantung deploy kode.
- Jangan ganti `ADMIN_TOKEN_SECRET`, `CORS_ORIGINS`, `ADMIN_ORIGINS` di Railway tanpa alasan; mengubah variabel memicu deploy ulang.
- Jangan masukkan `.env`, dump basis data, atau `backup-db` ke repo (repo ini **publik**). `.gitignore` sudah menolak `.env`, `.env.local`, `node_modules`, `dist`, `.next`.
- Vercel `ntd-web` kini punya Root Directory `Frontend`; `vercel --prod` dari `paket-deploy\frontend` **tidak lagi dipakai** (akan gagal). Backend juga tidak perlu lagi `railway up`.
- Akses GitHub untuk Railway (GitHub App "Railway App") harus tetap mencakup repo NTD agar deploy otomatis jalan; jangan dicabut.
- Peta SVG dan map-stops di admin disalin manual dari Frontend bila berubah.
