#!/usr/bin/env node
// Smoke test pasca-deploy NTD (backend, frontend, admin). Hanya permintaan baca, kecuali login admin (opsional)
// dan POST /api/plan (membaca saja, tidak mengubah data). Tanpa dependensi; butuh Node 22.
//
//   API_URL=https://ntd-api.onrender.com \
//   WEB_URL=https://ntd-web.vercel.app \
//   ADMIN_URL=https://ntd-admin.vercel.app \
//   [ADMIN_EMAIL=... ADMIN_PASSWORD=...] \
//   node smoke-test.mjs
//
// Kode keluar 0 bila semua pemeriksaan wajib lulus, 1 bila ada yang gagal. Peringatan (⚠) tidak menggagalkan.
// Jangan menaruh kata sandi di riwayat shell bersama; pakai variabel lingkungan sesi saja.

import http from "node:http";
import https from "node:https";

const strip = (u) => u?.replace(/\/+$/, "");
const API = strip(process.env.API_URL);
const WEB = strip(process.env.WEB_URL);
const ADMIN = strip(process.env.ADMIN_URL);
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
const SLOW_MS = Number(process.env.SLOW_MS) || 5000; // KPI PM Plan Tabel 2.19: respons < 5 detik pada cache hangat

if (!API) {
  console.error("Isi API_URL (mis. https://ntd-api.onrender.com). WEB_URL, ADMIN_URL, ADMIN_EMAIL, ADMIN_PASSWORD opsional.");
  process.exit(2);
}

let failed = 0;
let warned = 0;
const ok = (m) => console.log(`✅ ${m}`);
const bad = (m) => {
  failed++;
  console.log(`❌ ${m}`);
};
const warn = (m) => {
  warned++;
  console.log(`⚠  ${m}`);
};
const check = (cond, pass, fail) => (cond ? ok(pass) : bad(fail));

/** Permintaan HTTP dengan header bebas (fetch bawaan Node melarang beberapa header, termasuk Origin). */
function req(url, { method = "GET", headers = {}, body, timeoutMs = 90_000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const t0 = Date.now();
    const lib = u.protocol === "https:" ? https : http;
    const r = lib.request(
      u,
      { method, headers: { accept: "*/*", "user-agent": "ntd-smoke-test/1.0", ...headers }, timeout: timeoutMs },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json, ms: Date.now() - t0 });
        });
      },
    );
    r.on("timeout", () => r.destroy(new Error(`timeout ${timeoutMs} ms`)));
    r.on("error", reject);
    if (body !== undefined) r.write(typeof body === "string" ? body : JSON.stringify(body));
    r.end();
  });
}
const jsonPost = (url, body, headers = {}) => req(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });

console.log(`NTD smoke test\n  API   : ${API}\n  Web   : ${WEB ?? "(dilewati)"}\n  Admin : ${ADMIN ?? "(dilewati)"}\n`);

// 1. Backend hidup. Permintaan pertama bisa lambat bila hosting gratis sedang tidur (cold start).
console.log("— Backend");
let r;
try {
  r = await req(`${API}/health`);
  check(r.status === 200 && r.json?.status === "ok", `GET /health 200 (${r.ms} ms)`, `GET /health gagal: ${r.status} ${r.text.slice(0, 120)}`);
  if (r.ms > 15_000) warn(`Respons pertama ${Math.round(r.ms / 1000)} detik: kemungkinan cold start hosting gratis. Pasang pinger (UptimeRobot) atau pakai paket berbayar sebelum UAT.`);
} catch (e) {
  bad(`API tidak terjangkau: ${e.message}`);
  console.log("\nAPI tidak dapat dihubungi; pemeriksaan lain dihentikan.");
  process.exit(1);
}

// 2. Data stasiun
r = await req(`${API}/api/stations?q=sudirman`);
check(r.status === 200 && r.json?.status === "ok" && r.json.data?.length > 0, `GET /api/stations?q=sudirman → ${r.json?.data?.length ?? 0} hasil (${r.ms} ms)`, `Pencarian stasiun gagal: ${r.status} ${r.text.slice(0, 160)}`);
const all = await req(`${API}/api/stations`);
const n = all.json?.data?.length ?? 0;
check(all.status === 200 && n > 0, `GET /api/stations → ${n} stasiun/halte (${all.ms} ms)`, `Daftar stasiun gagal: ${all.status}`);
if (n > 0 && n < 100) warn(`Hanya ${n} stasiun: kemungkinan COMMUTE_SOURCE masih "fixture". Produksi seharusnya "http" (±370 stasiun/halte).`);

// 3. Perencana rute: panggilan pertama (cache dingin) dan kedua (cache hangat)
const plan = (originId, destinationId) => jsonPost(`${API}/api/plan`, { originId, destinationId });
r = await plan("sudirman", "manggarai");
check(r.status === 200 && r.json?.status === "ok" && r.json.data?.route?.legs?.length > 0, `POST /api/plan sudirman → manggarai (pertama, ${r.ms} ms)`, `Rute gagal: ${r.status} ${r.text.slice(0, 200)}`);
const warm = await plan("sudirman", "manggarai");
check(warm.status === 200 && warm.ms < SLOW_MS, `POST /api/plan ulangan (hangat) ${warm.ms} ms, batas ${SLOW_MS} ms`, `Rute hangat lambat/gagal: ${warm.status} ${warm.ms} ms`);
const same = await plan("sudirman", "sudirman");
check(same.json?.status === "error" && same.json?.code === "INVALID", "Asal sama dengan tujuan ditolak (INVALID)", `Validasi asal=tujuan tidak sesuai: ${same.status} ${same.text.slice(0, 120)}`);
const stale = r.json?.data?.stale ?? r.json?.stale;
if (stale) warn("Respons menandai data basi (stale): Commute Data API tidak terjangkau dari server dan cache lama dipakai.");

// 3b. Konten admin yang terbit, mode LLM, informasi layanan, tautan transfer
console.log("\n— Konten dan fitur");
const meta = await req(`${API}/api/meta`);
const pipelines = meta.json?.data?.llm?.pipelines;
check(meta.status === 200 && Array.isArray(pipelines) && pipelines.includes("default"), `GET /api/meta → pipeline tersedia: ${pipelines?.join(", ") ?? "?"}`, `GET /api/meta gagal atau tanpa pipeline default: ${meta.status}`);
if (pipelines?.includes("llm")) warn("Mode LLM aktif untuk pengguna (pipeline llm tersedia): setiap permintaan pipeline itu memakai kuota/biaya penyedia LLM. Pastikan memang disengaja.");
const hubs = await req(`${API}/api/hubs`);
const adminHubs = (hubs.json?.data ?? []).filter((h) => h.source === "admin").length;
check(hubs.status === 200 && (hubs.json?.data?.length ?? 0) > 0, `GET /api/hubs → ${hubs.json?.data?.length ?? 0} hub (${adminHubs} dari admin)`, `GET /api/hubs gagal: ${hubs.status}`);
if (hubs.status === 200 && adminHubs === 0) warn("Tidak ada hub buatan admin yang terbit: konten admin kemungkinan belum disalin dari lokal (deploy/salin-konten.mjs) atau belum dipublikasikan.");
const links = await req(`${API}/api/station-links`);
check(links.status === 200 && links.json?.status === "ok", `GET /api/station-links → ${links.json?.data?.length ?? 0} tautan transfer`, `GET /api/station-links gagal: ${links.status}`);
const info = await req(`${API}/api/service-info`);
check(info.status === 200 && info.json?.status === "ok", `GET /api/service-info → ${info.json?.data?.length ?? 0} informasi layanan`, `GET /api/service-info gagal: ${info.status}`);
const notices = await req(`${API}/api/notices`);
check(notices.status === 200, `GET /api/notices → ${notices.json?.data?.length ?? 0} pengumuman`, `GET /api/notices gagal: ${notices.status}`);

// 4. Header keamanan dan pembatasan laju
check(!r.headers["x-powered-by"], "X-Powered-By tidak dikirim", "X-Powered-By masih dikirim");
check(r.headers["x-content-type-options"] === "nosniff", "X-Content-Type-Options: nosniff ada", "X-Content-Type-Options tidak ada");
if (r.headers["ratelimit-limit"]) {
  ok(`Pembatasan laju aktif (limit ${r.headers["ratelimit-limit"]}, sisa ${r.headers["ratelimit-remaining"]})`);
  if (Number(r.headers["ratelimit-limit"]) <= 60) warn("RATE_LIMIT_MAX masih 60/menit/IP. Bila hosting berada di belakang beberapa proxy, semua pengguna bisa berbagi satu IP; naikkan sementara selama UAT dan periksa (lihat rencana-deployment.md, Risiko 5).");
}

// 5. CORS: origin web dan admin harus diizinkan, origin asing tidak
console.log("\n— CORS");
const cors = async (origin, path) => (await req(`${API}${path}`, { headers: { origin } })).headers["access-control-allow-origin"];
if (WEB) {
  const a = await cors(WEB, "/api/stations?q=su");
  check(a === WEB, `Origin web diizinkan: ${WEB}`, `CORS_ORIGINS belum memuat ${WEB} (header: ${a ?? "tidak ada"}). Origin harus persis, tanpa garis miring akhir.`);
}
if (ADMIN) {
  const a = await cors(ADMIN, "/api/admin/auth/me");
  check(a === ADMIN, `Origin admin diizinkan: ${ADMIN}`, `ADMIN_ORIGINS belum memuat ${ADMIN} (header: ${a ?? "tidak ada"}).`);
}
const evil = await cors("https://evil.example", "/api/stations?q=su");
check(!evil, "Origin asing ditolak", `Origin asing diizinkan (${evil})`);
if (WEB) {
  const adminFromWeb = await cors(WEB, "/api/admin/auth/me");
  check(!adminFromWeb || adminFromWeb !== WEB, "Origin web tidak boleh memanggil /api/admin", "Origin web bisa memanggil /api/admin; periksa pemisahan ADMIN_ORIGINS");
}

// 6. Login admin (opsional)
if (EMAIL && PASSWORD) {
  console.log("\n— Admin API");
  const login = await jsonPost(`${API}/api/admin/auth/login`, { email: EMAIL, password: PASSWORD }, ADMIN ? { origin: ADMIN } : {});
  const token = login.json?.data?.token;
  check(login.status === 200 && !!token, `Login admin berhasil (${login.ms} ms)`, `Login admin gagal: ${login.status} ${login.json?.code ?? ""} ${login.json?.message ?? ""}`);
  if (token) {
    const tests = await req(`${API}/api/admin/tests`, { headers: { authorization: `Bearer ${token}` } });
    check(tests.status === 200, `GET /api/admin/tests → ${tests.json?.data?.length ?? 0} kasus uji`, `Endpoint admin gagal: ${tests.status}`);
    if (tests.status === 200 && !tests.json.data?.length) warn("Belum ada kasus uji: jalankan Backend/scripts/seed-test-cases.mjs --run");
    const sys = await req(`${API}/api/admin/system`, { headers: { authorization: `Bearer ${token}` } });
    check(sys.json?.data?.store?.kind === "postgres" && sys.json.data.store.ok, "Penyimpanan PostgreSQL aktif dan sehat", `Penyimpanan bukan PostgreSQL atau tidak sehat: ${JSON.stringify(sys.json?.data?.store)}`);
    check(sys.json?.data?.commute?.source === "http" && sys.json.data.commute.ok, `Commute Data API terjangkau dari server (${sys.json?.data?.commute?.latencyMs} ms)`, `Commute Data API tidak sehat atau COMMUTE_SOURCE bukan http: ${JSON.stringify(sys.json?.data?.commute)}`);
    if ((sys.json?.data?.admins ?? 0) > 1) warn(`${sys.json.data.admins} akun admin terdaftar: pastikan tidak ada akun sisa dari salinan lokal.`);
    const llm = await req(`${API}/api/admin/ai/llm`, { headers: { authorization: `Bearer ${token}` } });
    check(llm.json?.data?.canStoreKey === true, "Kunci LLM/token X dapat disimpan terenkripsi (ADMIN_TOKEN_SECRET valid)", "canStoreKey=false: ADMIN_TOKEN_SECRET kosong atau kurang dari 32 karakter");
    if (llm.json?.data?.key?.problem) warn(`Kunci LLM tersimpan bermasalah: ${llm.json.data.key.problem}`);
    const unauth = await req(`${API}/api/admin/tests`);
    check(unauth.status === 401 || unauth.status === 403, "Endpoint admin menolak permintaan tanpa token", `Endpoint admin terbuka tanpa token: ${unauth.status}`);
  }
} else {
  console.log("\n— Admin API dilewati (isi ADMIN_EMAIL dan ADMIN_PASSWORD untuk mengujinya)");
}

// 7. Frontend dan admin: halaman termuat dan URL API tertanam benar saat build
async function checkStatic(label, base, kind) {
  console.log(`\n— ${label}`);
  const page = await req(base + "/");
  check(page.status === 200 && /text\/html/.test(page.headers["content-type"] ?? ""), `GET / 200 HTML (${page.ms} ms)`, `Halaman ${label} gagal: ${page.status}`);
  if (page.status !== 200) return;
  const srcs = [...page.text.matchAll(/(?:src|href)="([^"]+\.js[^"]*)"/g)].map((m) => m[1]).slice(0, 40);
  let sawLocal = false;
  let sawApi = false;
  const host = new URL(API).host;
  for (const s of srcs) {
    const js = await req(new URL(s, base + "/").href);
    if (js.status !== 200) continue;
    if (/localhost:4000/.test(js.text)) sawLocal = true;
    if (js.text.includes(host)) sawApi = true;
  }
  if (sawApi) ok(`Bundel ${label} memuat alamat API (${host})`);
  else warn(`Alamat API (${host}) tidak ditemukan di ${srcs.length} berkas JS awal; periksa ${kind} dan build ulang.`);
  check(!sawLocal || sawApi, "Tidak ada alamat localhost:4000 tertanam", `Bundel ${label} masih menunjuk localhost:4000: ${kind} belum diisi saat build. Isi lalu deploy ulang (nilainya tertanam saat build).`);
}
const safeStatic = (label, base, kind) => checkStatic(label, base, kind).catch((e) => bad(`${label} tidak terjangkau (${base}): ${e.message}`));
if (WEB) await safeStatic("Frontend", WEB, "NEXT_PUBLIC_API_URL");
if (ADMIN) await safeStatic("Admin", ADMIN, "VITE_API_URL");

console.log(`\n${failed ? "GAGAL" : "LULUS"}: ${failed} gagal, ${warned} peringatan.`);
process.exit(failed ? 1 : 0);
