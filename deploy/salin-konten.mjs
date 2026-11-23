#!/usr/bin/env node
// Menyalin KONTEN ADMIN (tabel content_items + nomor versi content_meta) dari basis data lokal ke basis data produksi.
// Konten itu = fasilitas, pintu, peron, concourse, rute/pola, peta, hub, tautan transfer, info stasiun, pengaturan,
// berikut drafnya. Tabel lain SENGAJA tidak ikut: admins (akun lokal tidak boleh ke produksi), audit_log, cache_entries,
// server_config (kunci LLM/token X terenkripsi dengan ADMIN_TOKEN_SECRET lokal, tidak terbaca di produksi),
// service_advisories, dan api_test_*.
//
// Urutan: (1) backend produksi sudah jalan sekali sehingga migrasi 001-011 terpasang di basis data tujuan,
// (2) jalankan skrip ini, (3) restart backend produksi (snapshot konten disimpan di memori proses).
//
//   SOURCE_DATABASE_URL=postgres://...lokal... TARGET_DATABASE_URL="postgresql://...neon...?sslmode=require" \
//     node deploy/salin-konten.mjs --dry-run
//   ... node deploy/salin-konten.mjs            # menyalin; menolak bila tujuan sudah berisi konten
//   ... node deploy/salin-konten.mjs --replace  # mengosongkan content_items tujuan dulu (tanyakan dulu, ini menimpa)
//
// Aman: berjalan dalam satu transaksi; sumber hanya dibaca; kredensial tidak pernah dicetak. Butuh `npm ci` di Backend
// (memakai paket `pg` dari sana).

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "..", "Backend", "package.json"));
const { Client } = require("pg");

const SRC = process.env.SOURCE_DATABASE_URL;
const DST = process.env.TARGET_DATABASE_URL;
const dry = process.argv.includes("--dry-run");
const replace = process.argv.includes("--replace");

if (!SRC || !DST) {
  console.error("Isi SOURCE_DATABASE_URL dan TARGET_DATABASE_URL.");
  process.exit(2);
}
const label = (u) => {
  const x = new URL(u);
  return `${x.host}${x.pathname}${x.searchParams.get("options") ? ` (${x.searchParams.get("options")})` : ""}`;
};
if (label(SRC) === label(DST)) {
  console.error("Sumber dan tujuan sama. Dibatalkan.");
  process.exit(2);
}

const src = new Client({ connectionString: SRC });
const dst = new Client({ connectionString: DST });
await src.connect();
await dst.connect();

try {
  console.log(`Sumber : ${label(SRC)}\nTujuan : ${label(DST)}${dry ? "\n(dry-run: tidak ada yang ditulis)" : ""}\n`);

  const count = async (c, sql) => Number((await c.query(sql)).rows[0].n);
  const srcMig = await count(src, "SELECT count(*) AS n FROM schema_migrations");
  const dstMig = await count(dst, "SELECT count(*) AS n FROM schema_migrations").catch(() => 0);
  if (dstMig !== srcMig) {
    throw new Error(`Migrasi tujuan (${dstMig}) tidak sama dengan sumber (${srcMig}). Jalankan backend produksi sekali agar migrasi terpasang, atau samakan versi kode.`);
  }

  const { rows } = await src.query("SELECT * FROM content_items ORDER BY id");
  const srcVersion = (await src.query("SELECT version FROM content_meta")).rows[0].version;
  const dstHas = await count(dst, "SELECT count(*) AS n FROM content_items");
  const dstVersion = (await dst.query("SELECT version FROM content_meta")).rows[0].version;

  const byKind = {};
  let drafts = 0;
  for (const r of rows) {
    byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
    if (r.draft !== null && JSON.stringify(r.draft) !== JSON.stringify(r.published)) drafts++;
  }
  console.log(`Sumber: ${rows.length} item konten, versi ${srcVersion}; ${drafts} item punya draf yang belum sama dengan yang terbit.`);
  console.log("Per jenis: " + Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "));
  console.log(`Tujuan: ${dstHas} item konten, versi ${dstVersion}.\n`);

  if (dstHas > 0 && !replace) throw new Error("Tujuan sudah berisi konten. Pakai --replace hanya bila memang ingin menimpa (ambil pg_dump dulu).");

  const dstCols = new Set((await dst.query("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'content_items'")).rows.map((r) => r.column_name));
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const missing = cols.filter((c) => !dstCols.has(c));
  if (missing.length) throw new Error(`Kolom tidak ada di tujuan: ${missing.join(", ")}`);

  if (dry) {
    console.log("Dry-run selesai.");
  } else {
    await dst.query("BEGIN");
    if (replace) await dst.query("DELETE FROM content_items");
    const jsonCols = new Set(["draft", "published"]);
    const BATCH = 100;
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const params = [];
      const values = chunk.map((r) => {
        const ph = cols.map((c) => {
          params.push(jsonCols.has(c) && r[c] !== null ? JSON.stringify(r[c]) : r[c]);
          return jsonCols.has(c) ? `$${params.length}::jsonb` : `$${params.length}`;
        });
        return `(${ph.join(", ")})`;
      });
      await dst.query(`INSERT INTO content_items (${cols.map((c) => `"${c}"`).join(", ")}) VALUES ${values.join(", ")}`, params);
    }
    await dst.query("UPDATE content_meta SET version = $1", [srcVersion]);
    const after = await count(dst, "SELECT count(*) AS n FROM content_items");
    if (after !== rows.length) throw new Error(`Jumlah setelah salin (${after}) berbeda dari sumber (${rows.length}); dibatalkan.`);
    await dst.query("COMMIT");
    console.log(`Selesai: ${after} item konten disalin, versi tujuan ${srcVersion}. Restart backend produksi agar snapshot konten dimuat ulang.`);
  }
} catch (e) {
  await dst.query("ROLLBACK").catch(() => {});
  console.error(`GAGAL: ${e.message}`);
  process.exitCode = 1;
} finally {
  await src.end();
  await dst.end();
}
