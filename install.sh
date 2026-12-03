#!/usr/bin/env bash
set -euo pipefail

# AI-10-BUSINESS Portable One-Command Installer & Lifecycle CLI (Linux/macOS)
# Usage: bash install.sh [setup|dev|deploy|status|doctor|backup|restore|update|package]

CMD="${1:-setup}"
WORKER_NAME="${WORKER_NAME:-ai-sales-platform}"
ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-}"
D1_NAME="${D1_NAME:-${WORKER_NAME}-db}"
R2_BUCKET="${R2_BUCKET_NAME:-${WORKER_NAME}-media}"
BACKUP_DIR="${BACKUP_DIR:-./backups/latest}"
CONFIG_PATH="${CONFIG_PATH:-./wrangler.portable.jsonc}"

log()  { printf "\n==> %s\n" "$1"; }
ok()   { printf "  [OK] %s\n" "$1"; }
warn() { printf "  [WARN] %s\n" "$1"; }

check_prereqs() {
  log "Checking prerequisites (node >= 22, npm)"
  command -v node >/dev/null 2>&1 || { echo "Node.js >= 22 is required"; exit 1; }
  command -v npm >/dev/null 2>&1 || { echo "npm is required"; exit 1; }
  ok "Node $(node -v), npm $(npm -v)"
  [ -f package.json ] || { echo "Run install.sh from project root"; exit 1; }
}

do_setup() {
  check_prereqs
  log "Installing pinned dependencies"
  if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
  ok "Dependencies installed"

  if [ ! -f .dev.vars ]; then
    S1="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
    S2="$(node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))')"
    printf "SESSION_SECRET=%s\nADMIN_TOKEN=%s\n" "$S1" "$S2" > .dev.vars
    ok "Generated local .dev.vars"
  else
    ok "Existing .dev.vars preserved"
  fi

  log "Building bundles"
  npm run build
  if [ -d dist/client ]; then
    rm -rf public/assets
    cp -R dist/client/* public/
    ok "Synced dist/client -> public/"
  fi
}

ensure_config() {
  if [ -z "$ACCOUNT_ID" ]; then
    npx wrangler whoami || true
    read -r -p "Enter your Cloudflare Account ID: " ACCOUNT_ID
  fi
  [ -n "$ACCOUNT_ID" ] || { echo "Cloudflare Account ID is required"; exit 1; }

  log "Provisioning D1 database ($D1_NAME)"
  D1_ID="$(npx wrangler d1 list --json | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); const m=d.find(x=>x.name===process.argv[1]); console.log(m?m.uuid:"")' "$D1_NAME")"
  if [ -z "$D1_ID" ]; then
    npx wrangler d1 create "$D1_NAME" >/dev/null
    D1_ID="$(npx wrangler d1 list --json | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); const m=d.find(x=>x.name===process.argv[1]); console.log(m?m.uuid:"")' "$D1_NAME")"
  fi
  [ -n "$D1_ID" ] || { echo "Failed to resolve D1 ID"; exit 1; }
  ok "D1 $D1_NAME -> $D1_ID"

  log "Provisioning private R2 bucket ($R2_BUCKET)"
  if npx wrangler r2 bucket create "$R2_BUCKET" >/dev/null 2>&1; then
    ok "R2 bucket ready: $R2_BUCKET"
  else
    warn "If R2 is not activated yet on your Cloudflare account, enable R2 in the dashboard first."
  fi

  node -e '
    const fs = require("fs");
    let tpl = fs.readFileSync("wrangler.template.jsonc", "utf8");
    tpl = tpl
      .replace("__CLOUDFLARE_ACCOUNT_ID__", process.argv[1])
      .replace("__WORKER_NAME__", process.argv[2])
      .replace("__D1_DATABASE_NAME__", process.argv[3])
      .replace("__D1_DATABASE_ID__", process.argv[4])
      .replace("__R2_BUCKET_NAME__", process.argv[5]);
    fs.writeFileSync(process.argv[6], tpl);
  ' "$ACCOUNT_ID" "$WORKER_NAME" "$D1_NAME" "$D1_ID" "$R2_BUCKET" "$CONFIG_PATH"
  ok "Wrote $CONFIG_PATH"
}

case "$CMD" in
  doctor)
    check_prereqs
    npm run lint
    ok "Doctor checks completed"
    ;;
  setup)
    do_setup
    ;;
  dev)
    do_setup
    npm run dev
    ;;
  deploy)
    do_setup
    ensure_config
    log "Running D1 migrations"
    for f in migrations/*.sql; do
      npx wrangler d1 execute "$D1_NAME" --remote --file "$f" -c "$CONFIG_PATH"
    done
    warn "Ensure SESSION_SECRET & ADMIN_TOKEN secrets are set via: npx wrangler secret put SESSION_SECRET -c $CONFIG_PATH"
    npx wrangler deploy -c "$CONFIG_PATH"
    ;;
  status)
    npx wrangler deployments list -c "$CONFIG_PATH"
    ;;
  backup)
    node scripts/backup.mjs --d1 "$D1_NAME" --r2 "$R2_BUCKET" --out "$BACKUP_DIR" --config "$CONFIG_PATH"
    ;;
  restore)
    node scripts/restore.mjs --d1 "$D1_NAME" --r2 "$R2_BUCKET" --in "$BACKUP_DIR" --config "$CONFIG_PATH"
    ;;
  update)
    git pull --ff-only
    do_setup
    [ -f "$CONFIG_PATH" ] && npx wrangler deploy -c "$CONFIG_PATH"
    ;;
  package)
    rm -rf dist/portable-package
    mkdir -p dist/portable-package/scripts dist/portable-package/docs
    cp -R src public migrations package.json package-lock.json tsconfig.json vite.config.ts wrangler.template.jsonc .env.example install.ps1 install.sh promptfoo.yaml dist/portable-package/
    cp scripts/backup.mjs scripts/restore.mjs scripts/promptfoo_provider.mjs dist/portable-package/scripts/
    cp docs/OPERATIONAL_MANUAL.md dist/portable-package/docs/
    ok "Portable package staged at dist/portable-package"
    ;;
  *)
    echo "Unknown command: $CMD"
    exit 1
    ;;
esac
