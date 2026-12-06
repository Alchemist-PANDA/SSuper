<#
.SYNOPSIS
  AI-10-BUSINESS Permanent One-Command Installer (Windows 10/11)
.DESCRIPTION
  Permanent URL:
    irm https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.ps1 | iex
  Supports clean installation without pre-existing repository, verifies Ed25519 signature + SHA-256,
  installs user-level without admin privileges, and registers the global `ai10` command.
#>
[CmdletBinding()]
param(
  [string]$Channel = $(if ($env:AI10_CHANNEL) { $env:AI10_CHANNEL } else { "stable" }),
  [string]$WorkerName = $(if ($env:AI10_WORKER_NAME) { $env:AI10_WORKER_NAME } else { "ai10-sales-platform" }),
  [string]$AccountId = $env:CLOUDFLARE_ACCOUNT_ID,
  [string]$InstallHome = $(if ($env:AI10_HOME) { $env:AI10_HOME } else { Join-Path $env:USERPROFILE ".ai10-business" }),
  [switch]$NoDeploy
)

$ErrorActionPreference = "Stop"
$Repo = "Alchemist-PANDA/SSuper"
$PubKeyPem = @"
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcebRCg6GZd4/T5iK6FROUahbfezg3R2Q2o52yOTuhjI=
-----END PUBLIC KEY-----
"@

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "  [OK] $m" -ForegroundColor Green }

Step "1. Checking Windows environment & prerequisites"
$osArch = $env:PROCESSOR_ARCHITECTURE
$drive = (Get-Item $env:USERPROFILE).PSDrive
if ($drive -and $drive.Free -lt 500MB) {
  throw "At least 500 MB free disk space is required under $env:USERPROFILE."
}
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "Node.js 22+ not found. Attempting user-level install via winget..." -ForegroundColor Yellow
  $wg = Get-Command winget -ErrorAction SilentlyContinue
  if ($wg) {
    & winget install --id OpenJS.NodeJS.LTS --scope user --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
  } else {
    throw "Node.js >= 22 is required. Install from https://nodejs.org/ and re-run."
  }
}
$nodeVer = (& node -v).Trim()
$major = [int]($nodeVer.TrimStart('v').Split('.')[0])
if ($major -lt 22) { throw "Node.js >= 22 is required (found $nodeVer)." }
Ok "OS: Windows ($osArch) | Node $nodeVer"

$AppDir = Join-Path $InstallHome "app"
$BinDir = Join-Path $InstallHome "bin"
New-Item -ItemType Directory -Force -Path $InstallHome, $AppDir, $BinDir | Out-Null

Step "2. Resolving & verifying signed $Channel release manifest from $Repo"
$BaseUrl = if ($Channel -eq "beta") {
  "https://github.com/$Repo/releases/download/beta"
} else {
  "https://github.com/$Repo/releases/latest/download"
}
$StageDir = Join-Path $InstallHome "staging"
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
$ManifestPath = Join-Path $StageDir "release-manifest.json"
$SigPath = Join-Path $StageDir "release-manifest.sig"

Invoke-WebRequest -Uri "$BaseUrl/release-manifest.json" -OutFile $ManifestPath -UseBasicParsing
Invoke-WebRequest -Uri "$BaseUrl/release-manifest.sig" -OutFile $SigPath -UseBasicParsing

$env:AI10_PUBKEY = $PubKeyPem
node -e "
  const crypto = require('node:crypto');
  const fs = require('node:fs');
  const m = fs.readFileSync(process.argv[1], 'utf8');
  const s = fs.readFileSync(process.argv[2], 'utf8').trim();
  const ok = crypto.verify(null, Buffer.from(m, 'utf8'), process.env.AI10_PUBKEY, Buffer.from(s, 'base64'));
  if (!ok) { console.error('Ed25519 signature verification FAILED'); process.exit(1); }
" $ManifestPath $SigPath
if ($LASTEXITCODE -ne 0) { throw "Release manifest signature verification failed." }
$Manifest = (Get-Content $ManifestPath -Raw | ConvertFrom-Json)
Ok "Verified signed release v$($Manifest.version) ($($Manifest.commit))"

Step "3. Downloading & verifying SHA-256 package ($($Manifest.packageFile))"
$TarPath = Join-Path $StageDir $Manifest.packageFile
Invoke-WebRequest -Uri $Manifest.packageUrl -OutFile $TarPath -UseBasicParsing
$ActualHash = (Get-FileHash -Path $TarPath -Algorithm SHA256).Hash.ToLower()
if ($ActualHash -ne $Manifest.packageSha256.ToLower()) {
  throw "Package SHA-256 mismatch! Expected $($Manifest.packageSha256), got $ActualHash"
}
Ok "SHA-256 verified: $ActualHash"

Step "4. Extracting safely into $AppDir"
$ExtractDir = Join-Path $StageDir "extracted"
if (Test-Path $ExtractDir) { Remove-Item $ExtractDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $ExtractDir | Out-Null
$tarList = & tar -tzf $TarPath
foreach ($entry in $tarList) {
  if ($entry -match "^\.\." -or $entry -match "^/" -or $entry -match "\.\./") {
    throw "Unsafe archive path blocked: $entry"
  }
}
& tar -xzf $TarPath -C $ExtractDir
# Preserve existing customer config & .dev.vars on re-install
$Preserve = @("wrangler.customer.jsonc", ".dev.vars")
Get-ChildItem $ExtractDir -Force | ForEach-Object {
  if ($Preserve -contains $_.Name -and (Test-Path (Join-Path $AppDir $_.Name))) { return }
  Copy-Item $_.FullName -Destination $AppDir -Recurse -Force
}
Ok "Application files staged in $AppDir"

Step "5. Registering global 'ai10' CLI shim in $BinDir"
"@echo off`r`nnode `"$AppDir\bin\ai10.mjs`" %*" | Set-Content (Join-Path $BinDir "ai10.cmd") -Encoding ASCII
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$BinDir", "User")
  $env:Path = "$env:Path;$BinDir"
}
Ok "Global command 'ai10' ready"

Step "6. Installing dependencies & running platform deployment"
Push-Location $AppDir
try {
  & npm ci --no-audit --no-fund
  if (-not $NoDeploy) {
    $argsList = @("$AppDir\bin\ai10.mjs", "install", "--dir", $AppDir, "--worker", $WorkerName, "--channel", $Channel)
    if ($AccountId) { $argsList += @("--account", $AccountId) }
    & node @argsList
  } else {
    Ok "Downloaded & verified v$($Manifest.version). Run 'ai10 install' when ready to deploy to Cloudflare."
  }
} finally {
  Pop-Location
}
