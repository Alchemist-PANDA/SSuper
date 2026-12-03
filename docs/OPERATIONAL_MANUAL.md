# AI-10-BUSINESS — Operational Manual & Portable Deployment Guide

## 1. Install the Platform
- **Prerequisites:** Node.js `>= 22.x`, npm, Git, and a Cloudflare account (Free tier supported; R2 requires one-time activation in the Cloudflare Dashboard).
- **Windows:**
  ```powershell
  .\install.ps1 -Command doctor
  .\install.ps1 -Command setup
  .\install.ps1 -Command deploy -WorkerName my-ai-sales -AccountId <YOUR_CLOUDFLARE_ACCOUNT_ID>
  ```
- **Linux / macOS:**
  ```bash
  bash install.sh doctor
  bash install.sh setup
  CLOUDFLARE_ACCOUNT_ID=<YOUR_CLOUDFLARE_ACCOUNT_ID> WORKER_NAME=my-ai-sales bash install.sh deploy
  ```
- **Configure Secrets (required before public use):**
  ```bash
  npx wrangler secret put SESSION_SECRET -c wrangler.portable.jsonc
  npx wrangler secret put ADMIN_TOKEN -c wrangler.portable.jsonc
  ```

## 2. Create a Business
1. Open `/admin` and sign in with your `ADMIN_TOKEN` (or Platform Owner credentials).
2. Click **Create Business**, choose the industry template (e.g., `real_estate`), and enter the business name, tagline, description, and contact details.

## 3. Customize Its Customer-Facing URL
- In `/admin` -> Business Editor, set the **Public URL Alias** (e.g., `my-agency`) so customers can visit `/my-agency` directly (as well as `/b/my-agency`).

## 4. Provision CRM Users
- In `/admin` -> **CRM Access**, create an invitation or provision a `business_admin` / `sales_rep` user for that business. Users are strictly scoped to their assigned `businessId`.

## 5. Add Properties
- Sign in to `/crm`, open the **Properties** tab, and click **New Property**.
- Fill in title, property type, location, structured price, currency, bedrooms, bathrooms, area (sq ft), amenities, and set publish status to **Published**.

## 6. Upload Property Media
- Select a property in `/crm` -> **Properties** -> **Manage Media**.
- Upload photos (adaptive WebP compression up to 30 MiB source), videos (streaming up to 15 MiB or R2 multipart up to 100 MiB), or PDF brochures (up to 30 MiB).
- Optionally toggle **AI Auto-Tag Photos (On-Device)** to run browser-side `Xenova/clip-vit-base-patch32` classification with zero Workers AI neuron cost, then confirm or edit tags.

## 7. Configure Business Information
- Edit business name, tagline, description, human advisor email/phone, and sales policies in `/admin` (never leaving placeholder demo packages active).

## 8. Configure Appointment Links
- Set the business `bookingUrl` (e.g., Google Calendar Appointment Schedule or Cal.com link) in `/admin`. When empty, the agent collects preferred day/time and consented contact info and creates a CRM follow-up task without claiming an instant confirmation.

## 9. Select the AI Model
- Default: Cloudflare Workers AI (`@cf/zai-org/glm-4.7-flash`).
- In `/admin` -> **Global AI Settings**, the Platform Owner can switch to OpenAI, Gemini, DeepSeek, Groq, OpenRouter, or an approved HTTPS OpenAI-compatible endpoint, test connectivity, and restore Cloudflare default anytime. API keys are AES-256-GCM encrypted in D1 and never exposed to chat or CRM clients.

## 10. Monitor Leads
- Business admins view captured leads, working-memory preferences, objections, conversation transcripts, and follow-up tasks in `/crm`.

## 11. Monitor Resources
- `/admin` displays daily Resource Governor utilization: AI neuron consumption (default 9,000-neuron daily platform cap), messages, D1 rows read/written, and R2 storage quotas (800 MiB/business, 8 GiB platform default).

## 12. Back Up the Platform
- **Windows:** `.\install.ps1 -Command backup -WorkerName my-ai-sales -BackupDir .\backups\2026-12-04`
- **Linux/macOS:** `WORKER_NAME=my-ai-sales BACKUP_DIR=./backups/2026-12-04 bash install.sh backup`
- Produces `d1_export.sql`, `r2_objects/`, and `manifest.json` with SHA-256 checksums.

## 13. Update or Migrate the Installation
- **Update:** `.\install.ps1 -Command update` (or `bash install.sh update`).
- **Restore to a new environment:** `.\install.ps1 -Command restore -WorkerName my-ai-sales-new -BackupDir .\backups\2026-12-04`.
- **Migration limitation:** Remote R2 buckets are private; bulk R2 object export/import uses authenticated `wrangler r2 object get/put` per key from `property_media` rather than public URLs.

## Troubleshooting
- **R2 bucket creation fails:** Ensure R2 is activated in the Cloudflare Dashboard for the selected Account ID.
- **Accidental staging deploy:** Always deploy production using `-c wrangler.jsonc --env production` (or `-c wrangler.portable.jsonc`), never bare `wrangler deploy` when `.wrangler/deploy/config.json` points to staging.
- **Customer chat returns 429:** Daily Resource Governor message cap reached; deterministic fallback continues working within safe limits until `00:00 UTC`.

## Dependency Licenses
- `ai` (`^6.0.233`, Apache-2.0)
- `workers-ai-provider` (`^3.2.1`, MIT)
- `zod` (`^4.4.3`, MIT)
- `minisearch` (`7.2.0`, MIT)
- `@huggingface/transformers` (`4.3.2`, Apache-2.0)
- `promptfoo` (`0.127.0`, MIT, dev/eval only)
- `react` / `react-dom` (`^19.2.7`, MIT)
- `@cloudflare/agents` / `@cloudflare/ai-chat` (MIT / Apache-2.0)

## Release Notes (AI-10-BUSINESS Commercial Release)
- Unified intelligence pipeline with Zod-validated working memory in D1, multi-intent & price-objection handling, per-tenant `MiniSearch` fuzzy retrieval, and grounded URL/property validation.
- Optional on-device Web Worker image tagging (`Xenova/clip-vit-base-patch32`) with model-loading progress, per-image status, and zero server neuron cost.
- Portable one-command installer (`install.ps1`, `install.sh`), SHA-256 verified backup/restore (`scripts/backup.mjs`, `scripts/restore.mjs`), and operational manual.
