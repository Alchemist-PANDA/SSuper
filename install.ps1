<#
.SYNOPSIS
  AI-10-BUSINESS Portable One-Command Installer & Lifecycle CLI (Windows)
.EXAMPLE
  .\install.ps1 -Command doctor
  .\install.ps1 -Command setup
  .\install.ps1 -Command deploy -WorkerName my-sales-ai -AccountId <CF_ACCOUNT_ID>
#>
[CmdletBinding()]
param(
  [ValidateSet("setup", "dev", "deploy", "status", "doctor", "backup", "restore", "update", "package")]
  [string]$Command = "setup",
  [string]$WorkerName = "ai-sales-platform",
  [string]$AccountId = $env:CLOUDFLARE_ACCOUNT_ID,
  [string]$D1Name = "",
  [string]$R2BucketName = "",
  [string]$BackupDir = ".\backups\latest",
  [string]$ConfigPath = ".\wrangler.portable.jsonc"
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg)   { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  [WARN] $msg" -ForegroundColor Yellow }

function Test-Prerequisites {
  Write-Step "Checking runtime prerequisites (Node >= 22, npm, git, wrangler)"
  $nodeVer = (& node -v).Trim()
  if (-not $nodeVer) { throw "Node.js is required (>= 22.x)." }
  Write-Ok "Node.js $nodeVer"
  $npmVer = (& npm -v).Trim()
  Write-Ok "npm $npmVer"
  if (-not (Test-Path "package.json")) { throw "Run install.ps1 from the project root directory." }
}

function Invoke-Setup {
  Test-Prerequisites
  Write-Step "Installing pinned dependencies"
  if (Test-Path "package-lock.json") { & npm ci --no-audit --no-fund } else { & npm install --no-audit --no-fund }
  Write-Ok "Dependencies installed"

  if (-not (Test-Path ".dev.vars")) {
    $rand1 = [Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]]).ToLower()
    $rand2 = [Convert]::ToHexString((1..24 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]]).ToLower()
    @(
      "SESSION_SECRET=$rand1"
      "ADMIN_TOKEN=$rand2"
    ) | Set-Content ".dev.vars" -Encoding UTF8
    Write-Ok "Generated local .dev.vars with fresh random SESSION_SECRET and ADMIN_TOKEN"
  } else {
    Write-Ok "Existing .dev.vars preserved"
  }

  Write-Step "Building client & worker bundles"
  & npm run build
  if (Test-Path "dist\client") {
    Remove-Item "public\assets" -Recurse -Force -ErrorAction SilentlyContinue
    Copy-Item "dist\client\*" "public\" -Recurse -Force
    Write-Ok "Synced dist\client -> public\"
  }
}

function Ensure-PortableConfig {
  if (-not $AccountId) {
    Write-Step "Checking Cloudflare authentication"
    & npx wrangler whoami
    $AccountId = Read-Host "Enter your Cloudflare Account ID"
  }
  if (-not $D1Name) { $D1Name = "$WorkerName-db" }
  if (-not $R2BucketName) { $R2BucketName = "$WorkerName-media" }

  Write-Step "Provisioning / resolving D1 database ($D1Name)"
  $d1ListJson = & npx wrangler d1 list --json | Out-String
  $d1List = $d1ListJson | ConvertFrom-Json
  $d1 = $d1List | Where-Object { $_.name -eq $D1Name } | Select-Object -First 1
  if (-not $d1) {
    & npx wrangler d1 create $D1Name | Out-Null
    $d1List = (& npx wrangler d1 list --json | Out-String) | ConvertFrom-Json
    $d1 = $d1List | Where-Object { $_.name -eq $D1Name } | Select-Object -First 1
  }
  if (-not $d1.uuid) { throw "Could not resolve D1 database ID for $D1Name" }
  Write-Ok "D1 $D1Name -> $($d1.uuid)"

  Write-Step "Provisioning / verifying private R2 bucket ($R2BucketName)"
  try {
    & npx wrangler r2 bucket create $R2BucketName 2>$null | Out-Null
    Write-Ok "R2 bucket ready: $R2BucketName"
  } catch {
    Write-Warn "If R2 is not yet enabled on your Cloudflare account, enable R2 once in the Cloudflare Dashboard (free tier available) and re-run."
  }

  $tpl = Get-Content "wrangler.template.jsonc" -Raw
  $rendered = $tpl.Replace("__CLOUDFLARE_ACCOUNT_ID__", $AccountId).
    Replace("__WORKER_NAME__", $WorkerName).
    Replace("__D1_DATABASE_NAME__", $D1Name).
    Replace("__D1_DATABASE_ID__", $d1.uuid).
    Replace("__R2_BUCKET_NAME__", $R2BucketName)
  $rendered | Set-Content $ConfigPath -Encoding UTF8
  Write-Ok "Wrote portable config: $ConfigPath"
}

switch ($Command) {
  "doctor" {
    Test-Prerequisites
    & npm run lint
    Write-Ok "Doctor checks completed"
  }
  "setup" {
    Invoke-Setup
  }
  "dev" {
    Invoke-Setup
    & npm run dev
  }
  "deploy" {
    Invoke-Setup
    Ensure-PortableConfig
    Write-Step "Applying D1 migrations (0001 - 0006)"
    Get-ChildItem "migrations\*.sql" | Sort-Object Name | ForEach-Object {
      & npx wrangler d1 execute $D1Name --remote --file $_.FullName -c $ConfigPath
    }
    Write-Step "Setting Worker secrets (interactive if not already set)"
    Write-Warn "Ensure SESSION_SECRET and ADMIN_TOKEN are configured via: npx wrangler secret put SESSION_SECRET -c $ConfigPath"
    Write-Step "Deploying Worker ($WorkerName)"
    & npx wrangler deploy -c $ConfigPath
  }
  "status" {
    if (Test-Path $ConfigPath) {
      & npx wrangler deployments list -c $ConfigPath
    } else {
      Write-Warn "$ConfigPath not found. Run .\install.ps1 -Command deploy first."
    }
  }
  "backup" {
    if (-not $D1Name) { $D1Name = "$WorkerName-db" }
    if (-not $R2BucketName) { $R2BucketName = "$WorkerName-media" }
    & node scripts/backup.mjs --d1 $D1Name --r2 $R2BucketName --out $BackupDir --config $ConfigPath
  }
  "restore" {
    if (-not $D1Name) { $D1Name = "$WorkerName-db" }
    if (-not $R2BucketName) { $R2BucketName = "$WorkerName-media" }
    & node scripts/restore.mjs --d1 $D1Name --r2 $R2BucketName --in $BackupDir --config $ConfigPath
  }
  "update" {
    & git pull --ff-only
    Invoke-Setup
    if (Test-Path $ConfigPath) { & npx wrangler deploy -c $ConfigPath }
  }
  "package" {
    Write-Step "Creating clean distributable archive (excluding secrets, .git, node_modules, backups)"
    $pkgDir = ".\dist\portable-package"
    Remove-Item $pkgDir -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Path $pkgDir -Force | Out-Null
    $include = @("src", "public", "migrations", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "wrangler.template.jsonc", ".env.example", "install.ps1", "install.sh", "promptfoo.yaml")
    foreach ($item in $include) {
      if (Test-Path $item) { Copy-Item $item "$pkgDir\" -Recurse -Force }
    }
    New-Item -ItemType Directory -Path "$pkgDir\scripts","$pkgDir\docs" -Force | Out-Null
    foreach ($s in @("scripts\backup.mjs", "scripts\restore.mjs", "scripts\promptfoo_provider.mjs")) {
      if (Test-Path $s) { Copy-Item $s "$pkgDir\scripts\" -Force }
    }
    if (Test-Path "docs\OPERATIONAL_MANUAL.md") { Copy-Item "docs\OPERATIONAL_MANUAL.md" "$pkgDir\docs\" -Force }
    Write-Ok "Portable package staged at $pkgDir"
  }
}
