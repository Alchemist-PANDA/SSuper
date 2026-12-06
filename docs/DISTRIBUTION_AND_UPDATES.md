# AI-10-Business — Installation, Distribution & Automatic Update Guide

## 1. Permanent One-Command Installation

### Windows 10 / 11 (PowerShell)
```powershell
irm https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.ps1 | iex
```
Download-and-inspect first:
```powershell
Invoke-WebRequest -Uri https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.ps1 -OutFile install.ps1
Get-Content .\install.ps1
.\install.ps1
```

### Linux & macOS (Intel / Apple Silicon)
```bash
curl -fsSL https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.sh | bash
```
Download-and-inspect first:
```bash
curl -fsSL https://github.com/Alchemist-PANDA/SSuper/releases/latest/download/install.sh -o install.sh
less install.sh
bash install.sh
```

## 2. System Requirements & Zero-Cost Infrastructure
- **Operating Systems**: Windows 10/11, Linux (x64/arm64), macOS (Intel/Apple Silicon).
- **Runtime**: Node.js `>= 22.0.0`, `npm`, `tar`, and internet access.
- **Privileges**: Installs user-level under `~/.ai10-business` (`%USERPROFILE%\.ai10-business` on Windows) without administrator privileges.
- **Cloudflare Free Tier**: Dedicated Worker, D1 Database, R2 Private Bucket (requires one-time free R2 activation in Cloudflare Dashboard if never enabled), and Workers AI (`@cf/zai-org/glm-4.7-flash`).

## 3. Cloudflare Authorization & First Admin Setup
1. During installation, `ai10` runs `wrangler login` (official browser OAuth) or uses `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` for non-interactive CI.
2. Your Cloudflare credentials remain strictly on your machine or in your own private GitHub Actions secrets — never sent to our servers.
3. `ai10` generates unique high-entropy `SESSION_SECRET`, `ADMIN_TOKEN`, and `OPENROUTER_ENCRYPTION_SECRET` for your installation.
4. After deployment, open `https://<your-worker>.workers.dev/admin` to initialize your first Platform Owner account.
5. Configure your own OpenRouter contributor keys inside **Control Center → AI Policies** (strict free-only protection enabled by default).

## 4. Global `ai10` Management Commands
- `ai10 install` — Provision/verify Cloudflare resources, apply migrations, deploy
- `ai10 update` — Verify Ed25519 signature & SHA-256, back up D1, apply new migrations, deploy
- `ai10 status` — Show installed version, commit, Worker URL, D1/R2 IDs, health status
- `ai10 doctor` — Verify Node, npm, Wrangler, and installation health
- `ai10 backup` / `ai10 restore --file <sql>` — Export or restore D1 database
- `ai10 rollback` — Safely revert Worker code when schema migration version is compatible
- `ai10 schedule --enable | --disable` — Enable/disable daily Windows Task Scheduler updater
- `ai10 logs` — Tail live Worker logs
- `ai10 uninstall` — Remove local `~/.ai10-business` files (preserves cloud D1/R2 data)

## 5. Automatic Cloud Updates (PC Switched Off)
Copy `.github/workflows/customer-cloud-updater.yml` into your own private GitHub repository and add two repository secrets:
- `CLOUDFLARE_API_TOKEN` (Workers, D1, R2 edit permissions)
- `CLOUDFLARE_ACCOUNT_ID`
The workflow checks `release-manifest.json` daily at `03:00 UTC`, verifies the Ed25519 signature and SHA-256 checksum, and deploys updates automatically.

## 6. Developer Release Guide (Propagating Master Changes)
1. Make and test changes locally (`npm run lint && npm test && npm run build`).
2. Bump `APP_VERSION` in `src/release_public_key.ts` and `package.json`.
3. Commit and push to `origin main`, then push a semantic tag:
   ```bash
   git tag v1.1.0
   git push origin main --tags
   ```
4. `.github/workflows/release.yml` automatically runs lint, regression, multi-tenant security, media, AI routing, and Employee Studio tests, scans for leaked credentials/prod IDs, builds & signs `release-manifest.json` with `AI10_RELEASE_SIGNING_KEY`, and publishes the immutable GitHub Release.
5. **Security & Key Rotation**: To rotate `AI10_RELEASE_SIGNING_KEY`, generate a new Ed25519 keypair, update `RELEASE_PUBLIC_KEY_PEM` in `src/release_public_key.ts`, `install.ps1`, and `install.sh`, publish a transition release signed by the old key, then update `AI10_RELEASE_SIGNING_KEY` in GitHub Secrets.
