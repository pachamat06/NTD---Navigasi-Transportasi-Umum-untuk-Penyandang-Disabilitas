<#
  salin-konten.ps1 - Pembungkus aman untuk salin-konten.mjs. String koneksi produksi diketik/ditempel pada prompt
  tersembunyi, jadi tidak masuk riwayat shell atau obrolan. Sumber diambil dari DATABASE_URL di Backend\.env.
  Selalu dry-run dulu, lalu minta konfirmasi. -Replace menimpa konten tujuan (ambil dump tujuan dulu).

  Pemakaian (dari akar repositori, setelah backend produksi hidup sekali):
    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\salin-konten.ps1
#>
[CmdletBinding()]
param([switch]$Replace)
$ErrorActionPreference = 'Stop'

$envFile = Join-Path $PSScriptRoot '..\Backend\.env'
if (-not (Test-Path $envFile)) { throw "Tidak ditemukan: $envFile" }
$m = Select-String -Path $envFile -Pattern '^\s*DATABASE_URL\s*=\s*(.+?)\s*$' | Select-Object -First 1
if (-not $m) { throw 'DATABASE_URL tidak ada di Backend\.env' }
$source = $m.Matches[0].Groups[1].Value.Trim('"', "'")

Write-Host 'Tempel string koneksi LANGSUNG basis data produksi (Neon, tanpa -pooler), lalu Enter.'
Write-Host 'Isinya tidak ditampilkan. Bila Ctrl+V tidak bekerja, pakai klik kanan.'
$sec = Read-Host -AsSecureString 'Koneksi produksi'
$target = ([System.Net.NetworkCredential]::new('', $sec)).Password.Trim().Trim('"', "'")
if ($target -notmatch '^postgres(ql)?://') { throw 'Harus diawali postgresql:// (salin hanya string koneksinya, tanpa kata psql).' }
if ($target -match '-pooler\.') { throw 'Ini koneksi pooler. Salin koneksi langsung (matikan "Connection pooling" di dasbor Neon).' }

$script = Join-Path $PSScriptRoot 'salin-konten.mjs'
$extra = @()
if ($Replace) { $extra += '--replace' }
try {
  $env:SOURCE_DATABASE_URL = $source
  $env:TARGET_DATABASE_URL = $target
  & node $script --dry-run @extra
  if ($LASTEXITCODE -ne 0) { throw 'Dry-run gagal; tidak ada yang disalin.' }
  $ans = Read-Host 'Ketik SALIN (huruf besar) untuk menyalin ke produksi'
  if ($ans -cne 'SALIN') { Write-Host 'Dibatalkan; tidak ada yang ditulis.'; return }
  & node $script @extra
  if ($LASTEXITCODE -ne 0) { throw 'Penyalinan gagal; transaksi dibatalkan.' }
  Write-Host 'Selanjutnya: restart backend produksi.'
} finally {
  Remove-Item Env:SOURCE_DATABASE_URL, Env:TARGET_DATABASE_URL -ErrorAction SilentlyContinue
}
