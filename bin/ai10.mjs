#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { execFileSync, spawnSync } from "node:child_process";

const REPO = process.env.AI10_REPO || "Alchemist-PANDA/SSuper";
const AI10_HOME = path.resolve(process.env.AI10_HOME || path.join(os.homedir(), ".ai10-business"));
const REGISTRY_PATH = path.join(AI10_HOME, "registry.json");
const LOCK_PATH = path.join(AI10_HOME, "update.lock");
const LOG_PATH = path.join(AI10_HOME, "ai10.log");
const RELEASES_DIR = path.join(AI10_HOME, "releases");
const BACKUPS_DIR = path.join(AI10_HOME, "backups");

// Ed25519 public key (matches src/release_public_key.ts)
function getPublicKeyPem() {
  const localKeyFile = path.join(getInstallDirFallback(), "src", "release_public_key.ts");
  if (fs.existsSync(localKeyFile)) {
    const raw = fs.readFileSync(localKeyFile, "utf8");
    const m = raw.match(/RELEASE_PUBLIC_KEY_PEM\s*=\s*(".*?");/s);
    if (m) return JSON.parse(m[1]);
  }
  return process.env.AI10_PUBLIC_KEY_PEM || "";
}

function getInstallDirFallback() {
  if (fs.existsSync(REGISTRY_PATH)) {
    try {
      const reg = JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
      if (reg.installDir && fs.existsSync(reg.installDir)) return reg.installDir;
    } catch { /* ignore */ }
  }
  return process.cwd();
}

function logLine(msg) {
  fs.mkdirSync(AI10_HOME, { recursive: true });
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(LOG_PATH, line, "utf8");
  console.log(msg);
}

function readRegistry() {
  if (!fs.existsSync(REGISTRY_PATH)) return null;
  return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
}

function writeRegistry(reg) {
  fs.mkdirSync(AI10_HOME, { recursive: true });
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2), "utf8");
}

function parseSemver(v) {
  const clean = String(v || "0.0.0").replace(/^v/, "").split("-")[0];
  const [a = 0, b = 0, c = 0] = clean.split(".").map((n) => Number(n) || 0);
  return [a, b, c];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function acquireLock() {
  fs.mkdirSync(AI10_HOME, { recursive: true });
  if (fs.existsSync(LOCK_PATH)) {
    const ageMs = Date.now() - fs.statSync(LOCK_PATH).mtimeMs;
    if (ageMs < 15 * 60 * 1000) {
      throw new Error(`Another ai10 update/install is in progress (lock: ${LOCK_PATH}).`);
    }
  }
  fs.writeFileSync(LOCK_PATH, `${process.pid}\n${new Date().toISOString()}\n`, "utf8");
}

function releaseLock() {
  fs.rmSync(LOCK_PATH, { force: true });
}

function runCmd(cmd, args, opts = {}) {
  const useShell = process.platform === "win32" && (cmd === "npm" || cmd === "npx");
  const res = spawnSync(cmd, args, {
    stdio: opts.capture ? "pipe" : "inherit",
    encoding: "utf8",
    shell: useShell,
    cwd: opts.cwd || process.cwd(),
    env: { ...process.env, ...(opts.env || {}) },
    input: opts.input,
  });
  if (res.status !== 0 && !opts.allowFail) {
    throw new Error(`Command failed (${cmd} ${args.join(" ")}): ${res.stderr || res.stdout || res.status}`);
  }
  return res;
}

async function promptText(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

async function fetchManifest(channel = "stable") {
  const base =
    channel === "beta"
      ? `https://github.com/${REPO}/releases/download/beta`
      : `https://github.com/${REPO}/releases/latest/download`;
  const [mRes, sRes] = await Promise.all([
    fetch(`${base}/release-manifest.json`),
    fetch(`${base}/release-manifest.sig`),
  ]);
  if (!mRes.ok) throw new Error(`Failed to fetch release-manifest.json (${mRes.status})`);
  const manifestText = await mRes.text();
  const manifest = JSON.parse(manifestText);
  const pubPem = getPublicKeyPem();
  if (pubPem && sRes.ok) {
    const sigB64 = (await sRes.text()).trim();
    const ok = crypto.verify(null, Buffer.from(manifestText, "utf8"), pubPem, Buffer.from(sigB64, "base64"));
    if (!ok) {
      throw new Error("SECURITY ERROR: Ed25519 signature verification failed for release-manifest.json!");
    }
  } else if (pubPem && !sRes.ok) {
    throw new Error(`Missing release-manifest.sig (${sRes.status}); refusing unsigned release.`);
  }
  return manifest;
}

async function downloadAndVerifyPackage(manifest, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const tarPath = path.join(destDir, manifest.packageFile);
  const res = await fetch(manifest.packageUrl);
  if (!res.ok) throw new Error(`Failed to download ${manifest.packageUrl} (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actualSha = crypto.createHash("sha256").update(buf).digest("hex");
  if (actualSha.toLowerCase() !== String(manifest.packageSha256).toLowerCase()) {
    throw new Error(`SHA-256 mismatch! Expected ${manifest.packageSha256}, got ${actualSha}`);
  }
  fs.writeFileSync(tarPath, buf);

  // Path-traversal check before extraction
  const listRes = execFileSync("tar", ["-tzf", tarPath], { encoding: "utf8" });
  for (const entry of listRes.split(/\r?\n/)) {
    if (!entry) continue;
    if (entry.startsWith("/") || entry.includes("..")) {
      throw new Error(`Unsafe archive entry rejected: ${entry}`);
    }
  }
  const extractDir = path.join(destDir, "extracted");
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  execFileSync("tar", ["-xzf", tarPath, "-C", extractDir], { stdio: "inherit" });
  return extractDir;
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) flags[k] = true;
      else {
        flags[k] = next;
        i++;
      }
    }
  }
  return flags;
}

async function cmdDoctor() {
  const nodeVer = process.version;
  const nodeMajor = Number(nodeVer.replace(/^v/, "").split(".")[0]);
  const npmRes = runCmd("npm", ["-v"], { capture: true, allowFail: true });
  const wranglerRes = runCmd("npx", ["wrangler", "--version"], { capture: true, allowFail: true });
  const reg = readRegistry();
  const report = {
    os: `${process.platform} (${process.arch})`,
    node: nodeVer,
    nodeCompatible: nodeMajor >= 22,
    npm: (npmRes.stdout || "").trim() || "missing",
    wrangler: (wranglerRes.stdout || "").trim() || "not_installed_locally",
    ai10Home: AI10_HOME,
    installed: Boolean(reg),
    installedVersion: reg?.version || null,
    workerName: reg?.workerName || null,
    lastHealthStatus: reg?.lastHealthStatus || null,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.nodeCompatible) process.exit(1);
}

async function cmdInstall(flags) {
  acquireLock();
  try {
    const installDir = path.resolve(String(flags.dir || getInstallDirFallback() || path.join(AI10_HOME, "app")));
    const workerName = String(flags.worker || "ai10-sales-platform");
    let accountId = String(flags.account || process.env.CLOUDFLARE_ACCOUNT_ID || "");
    const channel = String(flags.channel || "stable");
    const policy = String(flags.policy || (channel === "beta" ? "beta" : "stable_manual"));
    const nonInteractive = Boolean(flags["non-interactive"] || process.env.CI);

    logLine(`Installing AI-10-Business (${workerName}) in ${installDir}`);
    if (!fs.existsSync(path.join(installDir, "package.json"))) {
      throw new Error(`No package.json in ${installDir}. Run the bootstrap installer or pass --dir.`);
    }

    if (!fs.existsSync(path.join(installDir, "node_modules"))) {
      logLine("Installing locked dependencies (npm ci)...");
      runCmd("npm", ["ci", "--no-audit", "--no-fund"], { cwd: installDir });
    }

    if (!accountId) {
      const who = runCmd("npx", ["wrangler", "whoami"], { cwd: installDir, capture: true, allowFail: true });
      if (who.status !== 0 && !nonInteractive) {
        logLine("Authenticating with Cloudflare via browser (wrangler login)...");
        runCmd("npx", ["wrangler", "login"], { cwd: installDir });
      }
      const who2 = runCmd("npx", ["wrangler", "whoami"], { cwd: installDir, capture: true, allowFail: true });
      const ids = [...(who2.stdout || "").matchAll(/([a-f0-9]{32})/gi)].map((m) => m[1]);
      if (ids.length === 1) {
        accountId = ids[0];
      } else if (!nonInteractive) {
        console.log(who2.stdout || "");
        accountId = await promptText("Enter your Cloudflare Account ID: ");
      }
    }
    if (!accountId) throw new Error("Cloudflare Account ID is required (--account or CLOUDFLARE_ACCOUNT_ID).");

    const d1Name = String(flags.d1 || `${workerName}-db`);
    const r2Name = String(flags.r2 || `${workerName}-media`);

    logLine(`Provisioning/resolving D1 database: ${d1Name}`);
    const d1ListRes = runCmd("npx", ["wrangler", "d1", "list", "--json"], { cwd: installDir, capture: true });
    let d1List = JSON.parse(d1ListRes.stdout || "[]");
    let d1 = d1List.find((x) => x.name === d1Name);
    if (!d1) {
      runCmd("npx", ["wrangler", "d1", "create", d1Name], { cwd: installDir });
      const d1ListRes2 = runCmd("npx", ["wrangler", "d1", "list", "--json"], { cwd: installDir, capture: true });
      d1List = JSON.parse(d1ListRes2.stdout || "[]");
      d1 = d1List.find((x) => x.name === d1Name);
    }
    if (!d1?.uuid) throw new Error(`Failed to resolve D1 UUID for ${d1Name}`);

    logLine(`Provisioning/verifying R2 bucket: ${r2Name}`);
    runCmd("npx", ["wrangler", "r2", "bucket", "create", r2Name], { cwd: installDir, allowFail: true });

    const metaPath = path.join(installDir, "RELEASE_METADATA.json");
    const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, "utf8")) : { version: "1.0.0", commit: "local", migrationVersion: "0009" };

    const tpl = fs.readFileSync(path.join(installDir, "wrangler.template.jsonc"), "utf8");
    const rendered = tpl
      .replace("__CLOUDFLARE_ACCOUNT_ID__", accountId)
      .replace("__WORKER_NAME__", workerName)
      .replace("__D1_DATABASE_NAME__", d1Name)
      .replace("__D1_DATABASE_ID__", d1.uuid)
      .replace("__R2_BUCKET_NAME__", r2Name);
    const parsedCfg = JSON.parse(rendered);
    parsedCfg.vars = {
      ...(parsedCfg.vars || {}),
      APP_VERSION: meta.version,
      APP_COMMIT: meta.commit,
      RELEASE_CHANNEL: channel,
      UPDATE_POLICY: policy,
    };
    const customerCfgPath = path.join(installDir, "wrangler.customer.jsonc");
    fs.writeFileSync(customerCfgPath, JSON.stringify(parsedCfg, null, 2), "utf8");

    // Generate high-entropy independent secrets if not yet initialized
    const reg = readRegistry();
    if (!reg?.secretsInitialized) {
      const s1 = crypto.randomBytes(32).toString("hex");
      const s2 = crypto.randomBytes(24).toString("hex");
      const s3 = crypto.randomBytes(32).toString("hex");
      for (const [k, v] of [
        ["SESSION_SECRET", s1],
        ["ADMIN_TOKEN", s2],
        ["OPENROUTER_ENCRYPTION_SECRET", s3],
      ]) {
        runCmd("npx", ["wrangler", "secret", "put", k, "-c", customerCfgPath], { cwd: installDir, input: `${v}\n`, allowFail: true });
      }
      fs.writeFileSync(
        path.join(installDir, ".dev.vars"),
        `SESSION_SECRET=${s1}\nADMIN_TOKEN=${s2}\nOPENROUTER_ENCRYPTION_SECRET=${s3}\n`,
        "utf8",
      );
      logLine("Generated independent high-entropy secrets (pushed to Cloudflare Worker Secrets & local .dev.vars).");
    }

    // Apply all additive D1 migrations cleanly
    const migDir = path.join(installDir, "migrations");
    const migFiles = fs.readdirSync(migDir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
    for (const mf of migFiles) {
      logLine(`Applying D1 migration ${mf}...`);
      runCmd("npx", ["wrangler", "d1", "execute", d1Name, "--remote", "--file", path.join(migDir, mf), "-c", customerCfgPath], {
        cwd: installDir,
        allowFail: true,
      });
    }

    logLine("Building & deploying Worker...");
    runCmd("npm", ["run", "build"], { cwd: installDir });
    const distClient = path.join(installDir, "dist", "client");
    const distRootAssets = path.join(installDir, "dist", "assets");
    const pubDir = path.join(installDir, "public");
    fs.mkdirSync(pubDir, { recursive: true });
    if (fs.existsSync(distClient)) {
      fs.rmSync(path.join(pubDir, "assets"), { recursive: true, force: true });
      fs.cpSync(distClient, pubDir, { recursive: true });
    } else if (fs.existsSync(distRootAssets)) {
      fs.rmSync(path.join(pubDir, "assets"), { recursive: true, force: true });
      fs.cpSync(distRootAssets, path.join(pubDir, "assets"), { recursive: true });
      const idx = path.join(installDir, "dist", "index.html");
      if (fs.existsSync(idx)) fs.copyFileSync(idx, path.join(pubDir, "index.html"));
    }
    const depRes = runCmd("npx", ["wrangler", "deploy", "-c", customerCfgPath], { cwd: installDir, capture: true });
    console.log(depRes.stdout || "");
    const urlMatch = (depRes.stdout || "").match(/https:\/\/[^\s]+\.workers\.dev/);
    const deployedUrl = urlMatch ? urlMatch[0] : reg?.workerUrl || "";

    let healthStatus = "unverified";
    if (deployedUrl) {
      const hc = await fetch(`${deployedUrl}/api/admin/auth-check`).catch(() => null);
      healthStatus = hc && hc.ok ? "healthy" : `http_${hc?.status || "err"}`;
    }

    const nextReg = {
      installationId: reg?.installationId || `inst_${crypto.randomUUID().slice(0, 12)}`,
      version: meta.version,
      channel,
      updatePolicy: policy,
      pinnedVersion: reg?.pinnedVersion || null,
      commit: meta.commit,
      accountId,
      workerName,
      workerUrl: deployedUrl,
      d1Name,
      d1Id: d1.uuid,
      r2BucketName: r2Name,
      installDir,
      configPath: customerCfgPath,
      migrationVersion: meta.migrationVersion || "0009",
      secretsInitialized: true,
      lastDeployedAt: new Date().toISOString(),
      lastHealthCheckAt: new Date().toISOString(),
      lastHealthStatus: healthStatus,
      previousRelease: reg?.previousRelease || null,
    };
    writeRegistry(nextReg);
    logLine(`Installation complete! URL: ${deployedUrl || "(see wrangler output)"} | Health: ${healthStatus}`);
    logLine(`Open ${deployedUrl}/admin to initialize your first Platform Owner account.`);
  } finally {
    releaseLock();
  }
}

async function cmdUpdate(flags) {
  const reg = readRegistry();
  if (!reg) throw new Error("No AI-10-Business installation found in registry. Run `ai10 install` first.");
  if (reg.updatePolicy === "pinned" && !flags.force) {
    logLine(`Update policy is PINNED at v${reg.version}. Pass --force or change policy to upgrade.`);
    return;
  }

  acquireLock();
  try {
    const channel = String(flags.channel || reg.channel || "stable");
    logLine(`Checking ${channel} release manifest from ${REPO}...`);
    const manifest = await fetchManifest(channel);
    if (compareSemver(manifest.version, reg.version) <= 0 && !flags.force) {
      logLine(`Already up to date (installed v${reg.version}, latest ${channel} v${manifest.version}).`);
      return;
    }

    logLine(`Downloading & verifying v${manifest.version} (SHA-256 + Ed25519)...`);
    const stageRoot = path.join(RELEASES_DIR, `stage-v${manifest.version}`);
    const extracted = await downloadAndVerifyPackage(manifest, stageRoot);

    // Backup D1 before applying upgrade
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const backupFile = path.join(BACKUPS_DIR, `d1-${reg.d1Name}-pre-v${manifest.version}-${Date.now()}.sql`);
    logLine(`Backing up D1 database ${reg.d1Name} -> ${backupFile}`);
    runCmd("npx", ["wrangler", "d1", "export", reg.d1Name, "--remote", "--output", backupFile, "-c", reg.configPath], {
      cwd: reg.installDir,
      allowFail: true,
    });

    // Preserve customer config & .dev.vars while updating app source/migrations/public/bin
    const prevBackupDir = path.join(RELEASES_DIR, `v${reg.version}`);
    fs.rmSync(prevBackupDir, { recursive: true, force: true });
    fs.mkdirSync(prevBackupDir, { recursive: true });
    for (const item of ["src", "migrations", "public", "bin", "package.json", "RELEASE_METADATA.json"]) {
      const p = path.join(reg.installDir, item);
      if (fs.existsSync(p)) fs.cpSync(p, path.join(prevBackupDir, item), { recursive: true });
    }

    for (const item of ["src", "migrations", "public", "scripts", "docs", "bin", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "wrangler.template.jsonc", "install.ps1", "install.sh", "RELEASE_METADATA.json"]) {
      const srcItem = path.join(extracted, item);
      const dstItem = path.join(reg.installDir, item);
      if (fs.existsSync(srcItem)) {
        fs.rmSync(dstItem, { recursive: true, force: true });
        fs.cpSync(srcItem, dstItem, { recursive: true });
      }
    }

    runCmd("npm", ["ci", "--no-audit", "--no-fund"], { cwd: reg.installDir });

    // Update APP_VERSION / APP_COMMIT in preserved wrangler.customer.jsonc
    const cfg = JSON.parse(fs.readFileSync(reg.configPath, "utf8"));
    cfg.vars = { ...(cfg.vars || {}), APP_VERSION: manifest.version, APP_COMMIT: manifest.commit, RELEASE_CHANNEL: channel };
    fs.writeFileSync(reg.configPath, JSON.stringify(cfg, null, 2), "utf8");

    // Apply only migrations newer than reg.migrationVersion
    const migDir = path.join(reg.installDir, "migrations");
    const migFiles = fs.readdirSync(migDir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
    for (const mf of migFiles) {
      const num = mf.slice(0, 4);
      if (num > String(reg.migrationVersion || "0000")) {
        logLine(`Applying new D1 migration ${mf}...`);
        runCmd("npx", ["wrangler", "d1", "execute", reg.d1Name, "--remote", "--file", path.join(migDir, mf), "-c", reg.configPath], {
          cwd: reg.installDir,
        });
      }
    }

    runCmd("npm", ["run", "build"], { cwd: reg.installDir });
    const distClient = path.join(reg.installDir, "dist", "client");
    const distRootAssets = path.join(reg.installDir, "dist", "assets");
    const pubDir = path.join(reg.installDir, "public");
    fs.mkdirSync(pubDir, { recursive: true });
    if (fs.existsSync(distClient)) {
      fs.rmSync(path.join(pubDir, "assets"), { recursive: true, force: true });
      fs.cpSync(distClient, pubDir, { recursive: true });
    } else if (fs.existsSync(distRootAssets)) {
      fs.rmSync(path.join(pubDir, "assets"), { recursive: true, force: true });
      fs.cpSync(distRootAssets, path.join(pubDir, "assets"), { recursive: true });
      const idx = path.join(reg.installDir, "dist", "index.html");
      if (fs.existsSync(idx)) fs.copyFileSync(idx, path.join(pubDir, "index.html"));
    }
    runCmd("npx", ["wrangler", "deploy", "-c", reg.configPath], { cwd: reg.installDir });

    let healthStatus = "unverified";
    if (reg.workerUrl) {
      const hc = await fetch(`${reg.workerUrl}/api/admin/auth-check`).catch(() => null);
      healthStatus = hc && hc.ok ? "healthy" : `http_${hc?.status || "err"}`;
    }

    reg.previousRelease = {
      version: reg.version,
      commit: reg.commit,
      migrationVersion: reg.migrationVersion,
      path: prevBackupDir,
      backupSql: backupFile,
    };
    reg.version = manifest.version;
    reg.commit = manifest.commit;
    reg.migrationVersion = manifest.migrationVersion;
    reg.lastDeployedAt = new Date().toISOString();
    reg.lastHealthCheckAt = new Date().toISOString();
    reg.lastHealthStatus = healthStatus;
    writeRegistry(reg);
    logLine(`Upgraded successfully to v${manifest.version} (Health: ${healthStatus}).`);
  } finally {
    releaseLock();
  }
}

async function cmdRollback() {
  const reg = readRegistry();
  if (!reg?.previousRelease?.path || !fs.existsSync(reg.previousRelease.path)) {
    throw new Error("No previous release snapshot available for rollback.");
  }
  if (String(reg.migrationVersion) !== String(reg.previousRelease.migrationVersion)) {
    throw new Error(
      `Unsafe rollback blocked: current DB schema (${reg.migrationVersion}) differs from previous release (${reg.previousRelease.migrationVersion}). Restore backup SQL ${reg.previousRelease.backupSql} first before rolling back code.`,
    );
  }
  for (const item of ["src", "migrations", "public", "bin", "package.json", "RELEASE_METADATA.json"]) {
    const srcItem = path.join(reg.previousRelease.path, item);
    const dstItem = path.join(reg.installDir, item);
    if (fs.existsSync(srcItem)) {
      fs.rmSync(dstItem, { recursive: true, force: true });
      fs.cpSync(srcItem, dstItem, { recursive: true });
    }
  }
  runCmd("npm", ["run", "build"], { cwd: reg.installDir });
  runCmd("npx", ["wrangler", "deploy", "-c", reg.configPath], { cwd: reg.installDir });
  reg.version = reg.previousRelease.version;
  reg.commit = reg.previousRelease.commit;
  reg.lastDeployedAt = new Date().toISOString();
  writeRegistry(reg);
  logLine(`Rolled back Worker to v${reg.version}.`);
}

async function cmdSchedule(flags) {
  const disable = Boolean(flags.disable);
  if (process.platform === "win32") {
    const taskName = "AI10BusinessAutoUpdate";
    if (disable) {
      runCmd("schtasks", ["/Delete", "/TN", taskName, "/F"], { allowFail: true });
      logLine("Disabled Windows scheduled updater.");
    } else {
      runCmd("schtasks", ["/Create", "/TN", taskName, "/TR", "ai10 update", "/SC", "DAILY", "/ST", "03:00", "/F"]);
      logLine("Registered Windows Task Scheduler daily auto-update (03:00).");
    }
  } else {
    logLine(disable ? "Remove `ai10 update` from crontab / systemd user timer." : "Add `0 3 * * * ai10 update` to `crontab -e` for daily user-level updates.");
  }
}

const [, , subcmd = "status", ...rest] = process.argv;
const flags = parseFlags(rest);

try {
  if (subcmd === "version") {
    const reg = readRegistry();
    console.log(reg ? `ai10 v${reg.version} (${reg.commit})` : "ai10 not installed yet (package v1.0.0)");
  } else if (subcmd === "status") {
    console.log(JSON.stringify(readRegistry() || { installed: false, registryPath: REGISTRY_PATH }, null, 2));
  } else if (subcmd === "doctor") {
    await cmdDoctor();
  } else if (subcmd === "install") {
    await cmdInstall(flags);
  } else if (subcmd === "update") {
    await cmdUpdate(flags);
  } else if (subcmd === "rollback") {
    await cmdRollback();
  } else if (subcmd === "backup") {
    const reg = readRegistry();
    if (!reg) throw new Error("Not installed.");
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const out = path.join(BACKUPS_DIR, `d1-${reg.d1Name}-${Date.now()}.sql`);
    runCmd("npx", ["wrangler", "d1", "export", reg.d1Name, "--remote", "--output", out, "-c", reg.configPath], { cwd: reg.installDir });
    logLine(`Backup saved to ${out}`);
  } else if (subcmd === "restore") {
    const reg = readRegistry();
    if (!reg || !flags.file) throw new Error("Usage: ai10 restore --file <backup.sql>");
    runCmd("npx", ["wrangler", "d1", "execute", reg.d1Name, "--remote", "--file", String(flags.file), "-c", reg.configPath], { cwd: reg.installDir });
    logLine(`Restored D1 ${reg.d1Name} from ${flags.file}`);
  } else if (subcmd === "logs") {
    const reg = readRegistry();
    if (flags.local && fs.existsSync(LOG_PATH)) console.log(fs.readFileSync(LOG_PATH, "utf8"));
    else if (reg) runCmd("npx", ["wrangler", "tail", "-c", reg.configPath], { cwd: reg.installDir });
  } else if (subcmd === "schedule") {
    await cmdSchedule(flags);
  } else if (subcmd === "uninstall") {
    await cmdSchedule({ disable: true });
    fs.rmSync(AI10_HOME, { recursive: true, force: true });
    logLine(`Removed local AI-10-Business installation at ${AI10_HOME}. Cloud D1/R2 resources preserved.`);
  } else {
    console.log("Usage: ai10 <install|update|status|version|doctor|backup|restore|rollback|logs|schedule|uninstall>");
  }
} catch (err) {
  console.error("ai10 error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
}
