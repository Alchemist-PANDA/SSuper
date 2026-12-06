import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const version = (process.env.RELEASE_VERSION || process.argv[2] || "1.0.0").replace(/^v/, "");
const channel = process.env.RELEASE_CHANNEL || (version.includes("-") ? "beta" : "stable");
const repo = process.env.RELEASE_REPO || "Alchemist-PANDA/SSuper";
const commit =
  process.env.GITHUB_SHA ||
  execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const releaseNotes =
  process.env.RELEASE_NOTES ||
  `AI-10-Business ${version} (${channel}) — Multi-tenant SaaS, Native CRM, R2 Media, Two-Source AI Routing, AI Employee Studio & QA Suite.`;

const OUT_DIR = path.resolve("dist/release-artifacts");
const STAGE_DIR = path.join(OUT_DIR, "package-root");
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(STAGE_DIR, { recursive: true });

const INCLUDE_DIRS = ["src", "migrations", "public", "scripts", "docs", "bin"];
const INCLUDE_FILES = [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "wrangler.template.jsonc",
  ".env.example",
  "install.ps1",
  "install.sh",
];

for (const dir of INCLUDE_DIRS) {
  const srcPath = path.resolve(dir);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, path.join(STAGE_DIR, dir), { recursive: true });
  }
}
for (const file of INCLUDE_FILES) {
  const srcPath = path.resolve(file);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(STAGE_DIR, file));
  }
}

// Copy customer cloud updater template
const cloudUpdaterSrc = path.resolve(".github/workflows/customer-cloud-updater.yml");
if (fs.existsSync(cloudUpdaterSrc)) {
  fs.mkdirSync(path.join(STAGE_DIR, ".github/workflows"), { recursive: true });
  fs.copyFileSync(cloudUpdaterSrc, path.join(STAGE_DIR, ".github/workflows/customer-cloud-updater.yml"));
}

// Remove any non-distributable files if accidentally copied
for (const forbiddenRel of [
  "wrangler.jsonc",
  ".production_admin_token",
  ".dev.vars",
  ".env",
  "scripts/verify_prod_safe.mjs",
  "scripts/rotate_admin_tokens.mjs",
  "scripts/build_release_package.mjs",
]) {
  fs.rmSync(path.join(STAGE_DIR, forbiddenRel), { force: true });
}

// Determine latest migration number
const migrationFiles = fs
  .readdirSync(path.join(STAGE_DIR, "migrations"))
  .filter((f) => /^\d+_.*\.sql$/.test(f))
  .sort();
const latestMigration = migrationFiles[migrationFiles.length - 1]?.slice(0, 4) || "0009";

// Security & privacy scan across staged release
const FORBIDDEN_PATTERNS = [
  { label: "OpenRouter API Key", rx: new RegExp(["sk", "or", "v1", "[a-zA-Z0-9]{16,}"].join("-")) },
  { label: "Production D1 UUID", rx: new RegExp(["b4dd012f", "a180", "4d1e", "a294", "7ec2b97cf6d8"].join("-")) },
  { label: "Production D1 Name", rx: new RegExp(["ai-sales", "registry", "production"].join("-")) },
  { label: "Production R2 Name", rx: new RegExp(["ai-sales", "property-media", "production"].join("-")) },
  { label: "GitHub Token", rx: new RegExp("gh[po]_[a-zA-Z0-9]{20,}") },
  { label: "AWS Access Key", rx: new RegExp("AKIA[0-9A-Z]{16}") },
];

const scanHits = [];
function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full);
    } else if (/\.(ts|tsx|js|mjs|json|jsonc|sql|sh|ps1|md|yml|yaml|example)$/.test(entry.name)) {
      const content = fs.readFileSync(full, "utf8");
      for (const p of FORBIDDEN_PATTERNS) {
        if (p.rx.test(content)) {
          scanHits.push({ file: path.relative(STAGE_DIR, full), issue: p.label });
        }
      }
    }
  }
}
scanDir(STAGE_DIR);
if (scanHits.length > 0) {
  console.error("RELEASE SECURITY SCAN FAILED:", JSON.stringify(scanHits, null, 2));
  process.exit(1);
}

const metadata = {
  version,
  channel,
  commit,
  builtAt: new Date().toISOString(),
  migrationVersion: latestMigration,
  repo,
};
fs.writeFileSync(path.join(STAGE_DIR, "RELEASE_METADATA.json"), JSON.stringify(metadata, null, 2), "utf8");

const tarName = `ai10-business-v${version}.tar.gz`;
const tarPath = path.join(OUT_DIR, tarName);
execFileSync("tar", ["-czf", tarPath, "-C", STAGE_DIR, "."], { stdio: "inherit" });

const tarBytes = fs.readFileSync(tarPath);
const sha256 = crypto.createHash("sha256").update(tarBytes).digest("hex");
fs.writeFileSync(path.join(OUT_DIR, `${tarName}.sha256`), `${sha256}  ${tarName}\n`, "utf8");

const tag = `v${version}`;
const packageUrl = `https://github.com/${repo}/releases/download/${tag}/${tarName}`;
const manifest = {
  schemaVersion: 1,
  version,
  channel,
  commit,
  publishedAt: new Date().toISOString(),
  supportedOs: ["win32", "linux", "darwin"],
  supportedArch: ["x64", "arm64"],
  minNodeVersion: "22.0.0",
  minInstallerVersion: "1.0.0",
  minAppVersion: "1.0.0",
  packageFile: tarName,
  packageUrl,
  packageSha256: sha256,
  migrationVersion: latestMigration,
  compatibility: {
    backwardCompatibleMigrations: true,
    safeRollbackMinVersion: "1.0.0",
  },
  releaseNotes,
  requiredActions: ["npm ci --omit=dev", "apply additive D1 migrations", "wrangler deploy"],
};

const manifestJson = JSON.stringify(manifest, null, 2) + "\n";
fs.writeFileSync(path.join(OUT_DIR, "release-manifest.json"), manifestJson, "utf8");

// Copy root installers into release-artifacts so GitHub Release hosts them at /releases/latest/download/
for (const installer of ["install.ps1", "install.sh"]) {
  if (fs.existsSync(path.resolve(installer))) {
    fs.copyFileSync(path.resolve(installer), path.join(OUT_DIR, installer));
  }
}

const signingKeyPem = process.env.AI10_RELEASE_SIGNING_KEY || "";
if (signingKeyPem.trim()) {
  const sig = crypto.sign(null, Buffer.from(manifestJson, "utf8"), signingKeyPem);
  fs.writeFileSync(path.join(OUT_DIR, "release-manifest.sig"), sig.toString("base64") + "\n", "utf8");
  console.log("Signed release-manifest.json with Ed25519 -> release-manifest.sig");
} else {
  console.log("AI10_RELEASE_SIGNING_KEY not set; skipping signature generation (local dry-run).");
}

console.log(JSON.stringify({ tarName, sha256, latestMigration, scanHits: [] }, null, 2));
