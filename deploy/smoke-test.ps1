<#
  smoke-test.ps1 - Pembungkus smoke-test.mjs untuk PowerShell. Kata sandi admin diminta pada prompt tersembunyi.
  Email kosong = pemeriksaan admin dilewati. -Seed juga mengisi dan menjalankan kasus uji bawaan
  (RPL\ntd-pengujian\seed-test-cases.mjs); ini MENULIS kasus uji ke basis data backend tersebut.

    powershell -NoProfile -ExecutionPolicy Bypass -File deploy\smoke-test.ps1 -Api https://<api> -Web https://<web> -Admin https://<admin>
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Api,
  [string]$Web,
  [string]$Admin,
  [switch]$Seed
)
$ErrorActionPreference = 'Stop'
$email = Read-Host 'Email admin produksi (Enter untuk melewati)'
try {
  $env:API_URL = $Api
  if ($Web) { $env:WEB_URL = $Web }
  if ($Admin) { $env:ADMIN_URL = $Admin }
  if ($email) {
    $sec = Read-Host -AsSecureString 'Kata sandi admin'
    $env:ADMIN_EMAIL = $email
    $env:ADMIN_PASSWORD = ([System.Net.NetworkCredential]::new('', $sec)).Password
  }
  if ($Seed) {
    $seedScript = Join-Path $PSScriptRoot '..\..\ntd-pengujian\seed-test-cases.mjs'
    if (-not $email) { throw '-Seed butuh login admin.' }
    if (-not (Test-Path $seedScript)) { throw "Tidak ditemukan: $seedScript" }
    & node $seedScript --run
  }
  & node (Join-Path $PSScriptRoot 'smoke-test.mjs')
  $code = $LASTEXITCODE
} finally {
  Remove-Item Env:API_URL, Env:WEB_URL, Env:ADMIN_URL, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
}
exit $code
