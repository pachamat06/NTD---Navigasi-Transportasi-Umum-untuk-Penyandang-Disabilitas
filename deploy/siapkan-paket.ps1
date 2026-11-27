<#
  siapkan-paket.ps1 - Menyusun tiga folder bersih (backend, frontend, admin) untuk deploy lewat CLI TANPA GitHub.
  Hanya menyalin berkas sumber yang dibutuhkan; .env, node_modules, dist, .next, coverage tidak ikut, sehingga rahasia lokal
  tidak ikut terunggah. Tidak mengubah apa pun di repositori atau folder admin; hanya menulis ke folder tujuan.

  Pemakaian:
    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\siapkan-paket.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\siapkan-paket.ps1 -Out D:\paket-ntd -Clean

  Hasil (bawaan RPL\paket-deploy): backend\ (dengan Dockerfile), frontend\, admin\.
#>
[CmdletBinding()]
param(
  [string]$Out,
  [string]$AdminDir,
  [switch]$Clean
)
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Out) { $Out = Join-Path (Split-Path $Repo -Parent) 'paket-deploy' }
if (-not $AdminDir) { $AdminDir = Join-Path (Split-Path $Repo -Parent) 'admin' }
if (-not (Test-Path $AdminDir)) { throw "Folder admin tidak ditemukan: $AdminDir (isi -AdminDir)" }

if (Test-Path $Out) {
  if (-not $Clean) { throw "Folder tujuan sudah ada: $Out. Pakai -Clean untuk menimpanya (hanya folder ini yang dihapus)." }
  if ((Split-Path $Out -Leaf) -notmatch 'paket') { throw "Nama folder tujuan harus memuat 'paket' sebagai pengaman penghapusan: $Out" }
}
# Tautan proyek Vercel (.vercel\project.json, bukan rahasia) dipertahankan agar deploy berikutnya tidak perlu menautkan ulang.
$links = @{}
if (Test-Path $Out) {
  foreach ($d in 'backend', 'frontend', 'admin') {
    $pj = Join-Path $Out "$d\.vercel\project.json"
    if (Test-Path $pj) { $links[$d] = [System.IO.File]::ReadAllText($pj) }
  }
  Remove-Item -LiteralPath $Out -Recurse -Force
}
New-Item -ItemType Directory -Path $Out | Out-Null

function Copy-Items([string]$From, [string]$To, [string[]]$Items) {
  New-Item -ItemType Directory -Path $To -Force | Out-Null
  foreach ($i in $Items) {
    $p = Join-Path $From $i
    if (Test-Path $p) { Copy-Item -LiteralPath $p -Destination $To -Recurse -Force } else { Write-Host "  (lewati, tidak ada: $i)" }
  }
}

Copy-Items (Join-Path $Repo 'Backend')  (Join-Path $Out 'backend')  @('src', 'migrations', 'package.json', 'package-lock.json', 'tsconfig.json')
Copy-Items (Join-Path $Repo 'Frontend') (Join-Path $Out 'frontend') @('src', 'public', 'package.json', 'package-lock.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs', 'next-env.d.ts')
Copy-Items $AdminDir                    (Join-Path $Out 'admin')    @('src', 'public', 'index.html', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts')

# Dockerfile untuk konteks folder backend saja (awalan "Backend/" dihapus).
$df = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Backend.Dockerfile') -Raw) -replace 'Backend/', ''
[System.IO.File]::WriteAllText((Join-Path $Out 'backend\Dockerfile'), $df)
[System.IO.File]::WriteAllText((Join-Path $Out 'backend\.dockerignore'), "node_modules`ndist`n.env`n.env.*`ncoverage`n")

foreach ($d in $links.Keys) {
  $vd = Join-Path $Out "$d\.vercel"
  New-Item -ItemType Directory -Path $vd -Force | Out-Null
  [System.IO.File]::WriteAllText((Join-Path $vd 'project.json'), $links[$d])
}

# Pengaman: tidak boleh ada berkas rahasia di paket.
$bad = Get-ChildItem -LiteralPath $Out -Recurse -Force -File | Where-Object { $_.Name -match '^\.env(\..+)?$' -and $_.Name -ne '.env.example' }
if ($bad) { $bad | ForEach-Object { Write-Host "RAHASIA TERSALIN: $($_.FullName)" }; throw 'Ada berkas .env di paket; dibatalkan.' }

foreach ($d in 'backend', 'frontend', 'admin') {
  $dir = Join-Path $Out $d
  $n = (Get-ChildItem -LiteralPath $dir -Recurse -File | Measure-Object).Count
  $mb = [math]::Round(((Get-ChildItem -LiteralPath $dir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
  Write-Host ("{0,-9} {1,5} berkas, {2} MB" -f $d, $n, $mb)
}
Write-Host "Paket siap di: $Out"
