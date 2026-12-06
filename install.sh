#!/usr/bin/env bash
set -euo pipefail

# AI-10-BUSINESS Permanent One-Command Installer (Linux / macOS)
# Permanent URL:
#   curl -fsSL https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.sh | bash

MODE="${1:-install}"
CHANNEL="${AI10_CHANNEL:-stable}"
WORKER_NAME="${AI10_WORKER_NAME:-ai10-sales-platform}"
INSTALL_HOME="${AI10_HOME:-$HOME/.ai10-business}"
REPO="Alchemist-PANDA/SSuper"
PUBKEY_PEM='-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAcebRCg6GZd4/T5iK6FROUahbfezg3R2Q2o52yOTuhjI=
-----END PUBLIC KEY-----'

step() { printf "\n==> %s\n" "$1"; }
ok()   { printf "  [OK] %s\n" "$1"; }

if [ "$MODE" = "update-cloud" ]; then
  step "Cloud Auto-Updater: checking $CHANNEL release from $REPO"
  BASE_URL="https://github.com/$REPO/releases/latest/download"
  [ "$CHANNEL" = "beta" ] && BASE_URL="https://github.com/$REPO/releases/download/beta"
  TMP_DIR="$(mktemp -d)"
  curl -fsSL "$BASE_URL/release-manifest.json" -o "$TMP_DIR/release-manifest.json"
  curl -fsSL "$BASE_URL/release-manifest.sig" -o "$TMP_DIR/release-manifest.sig"
  AI10_PUBKEY="$PUBKEY_PEM" node -e '
    const crypto = require("node:crypto"), fs = require("node:fs");
    const m = fs.readFileSync(process.argv[1], "utf8");
    const s = fs.readFileSync(process.argv[2], "utf8").trim();
    if (!crypto.verify(null, Buffer.from(m, "utf8"), process.env.AI10_PUBKEY, Buffer.from(s, "base64"))) process.exit(1);
  ' "$TMP_DIR/release-manifest.json" "$TMP_DIR/release-manifest.sig"
  PKG_URL="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).packageUrl)' "$TMP_DIR/release-manifest.json")"
  PKG_SHA="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).packageSha256)' "$TMP_DIR/release-manifest.json")"
  curl -fsSL "$PKG_URL" -o "$TMP_DIR/pkg.tar.gz"
  node -e '
    const crypto = require("node:crypto"), fs = require("node:fs");
    const h = crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex");
    if (h.toLowerCase() !== process.argv[2].toLowerCase()) process.exit(1);
  ' "$TMP_DIR/pkg.tar.gz" "$PKG_SHA"
  mkdir -p "$TMP_DIR/ext"
  tar -xzf "$TMP_DIR/pkg.tar.gz" -C "$TMP_DIR/ext"
  cp -R "$TMP_DIR/ext/"* .
  npm ci --no-audit --no-fund
  npm run build
  rm -rf public/assets && mkdir -p public
  if [ -d dist/client ]; then cp -R dist/client/* public/; elif [ -d dist/assets ]; then cp -R dist/assets public/ && [ -f dist/index.html ] && cp dist/index.html public/; fi
  npx wrangler deploy -c "${AI10_CONFIG_FILE:-wrangler.customer.jsonc}"
  ok "Cloud auto-update completed."
  exit 0
fi

step "1. Checking Linux/macOS prerequisites"
OS_NAME="$(uname -s)"
ARCH_NAME="$(uname -m)"
command -v node >/dev/null 2>&1 || { echo "Node.js >= 22 is required. Install from https://nodejs.org/ and re-run."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required."; exit 1; }
NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
[ "$NODE_MAJOR" -ge 22 ] || { echo "Node.js >= 22 is required (found $(node -v))."; exit 1; }
ok "OS: $OS_NAME ($ARCH_NAME) | Node $(node -v)"

APP_DIR="$INSTALL_HOME/app"
BIN_DIR="$INSTALL_HOME/bin"
STAGE_DIR="$INSTALL_HOME/staging"
mkdir -p "$APP_DIR" "$BIN_DIR" "$STAGE_DIR"

step "2. Fetching & verifying signed $CHANNEL release manifest from $REPO"
BASE_URL="https://github.com/$REPO/releases/latest/download"
[ "$CHANNEL" = "beta" ] && BASE_URL="https://github.com/$REPO/releases/download/beta"
curl -fsSL "$BASE_URL/release-manifest.json" -o "$STAGE_DIR/release-manifest.json"
curl -fsSL "$BASE_URL/release-manifest.sig" -o "$STAGE_DIR/release-manifest.sig"

AI10_PUBKEY="$PUBKEY_PEM" node -e '
  const crypto = require("node:crypto"), fs = require("node:fs");
  const m = fs.readFileSync(process.argv[1], "utf8");
  const s = fs.readFileSync(process.argv[2], "utf8").trim();
  if (!crypto.verify(null, Buffer.from(m, "utf8"), process.env.AI10_PUBKEY, Buffer.from(s, "base64"))) {
    console.error("Ed25519 signature verification FAILED");
    process.exit(1);
  }
' "$STAGE_DIR/release-manifest.json" "$STAGE_DIR/release-manifest.sig"
PKG_URL="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).packageUrl)' "$STAGE_DIR/release-manifest.json")"
PKG_SHA="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).packageSha256)' "$STAGE_DIR/release-manifest.json")"
PKG_VER="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version)' "$STAGE_DIR/release-manifest.json")"
ok "Verified signed release v$PKG_VER"

step "3. Downloading & verifying SHA-256 package"
curl -fsSL "$PKG_URL" -o "$STAGE_DIR/package.tar.gz"
node -e '
  const crypto = require("node:crypto"), fs = require("node:fs");
  const h = crypto.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex");
  if (h.toLowerCase() !== process.argv[2].toLowerCase()) { console.error("SHA-256 mismatch"); process.exit(1); }
' "$STAGE_DIR/package.tar.gz" "$PKG_SHA"
ok "SHA-256 verified"

step "4. Extracting safely into $APP_DIR"
rm -rf "$STAGE_DIR/extracted" && mkdir -p "$STAGE_DIR/extracted"
tar -tzf "$STAGE_DIR/package.tar.gz" | grep -E '(^/|^\.\.|\.\./)' && { echo "Unsafe archive path blocked"; exit 1; } || true
tar -xzf "$STAGE_DIR/package.tar.gz" -C "$STAGE_DIR/extracted"
cp -R "$STAGE_DIR/extracted/"* "$APP_DIR/"

step "5. Registering global 'ai10' command in $BIN_DIR"
printf '#!/usr/bin/env bash\nexec node "%s/bin/ai10.mjs" "$@"\n' "$APP_DIR" > "$BIN_DIR/ai10"
chmod +x "$BIN_DIR/ai10" "$APP_DIR/bin/ai10.mjs"
ok "Add $BIN_DIR to PATH if not present: export PATH=\"\$HOME/.ai10-business/bin:\$PATH\""

cd "$APP_DIR"
npm ci --no-audit --no-fund
if [ "${AI10_NO_DEPLOY:-0}" != "1" ]; then
  node "$APP_DIR/bin/ai10.mjs" install --dir "$APP_DIR" --worker "$WORKER_NAME" --channel "$CHANNEL"
else
  ok "Downloaded & verified v$PKG_VER. Run 'ai10 install' to deploy to Cloudflare."
fi
