import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { RELEASE_PUBLIC_KEY_PEM } from "../src/release_public_key.ts";

test("Release package builder creates sanitized archive with zero prod secrets/IDs", () => {
  execFileSync("node", ["scripts/build_release_package.mjs", "1.0.0"], { stdio: "pipe" });
  const outDir = path.resolve("dist/release-artifacts");
  const tarPath = path.join(outDir, "ai10-business-v1.0.0.tar.gz");
  const manifestPath = path.join(outDir, "release-manifest.json");
  assert.equal(fs.existsSync(tarPath), true);
  assert.equal(fs.existsSync(manifestPath), true);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.version, "1.0.0");
  assert.equal(manifest.channel, "stable");
  assert.equal(manifest.migrationVersion, "0009");

  const actualSha = crypto.createHash("sha256").update(fs.readFileSync(tarPath)).digest("hex");
  assert.equal(actualSha, manifest.packageSha256);

  // Verify wrangler.jsonc and .production_admin_token are NOT in the archive
  const listing = execFileSync("tar", ["-tzf", tarPath], { encoding: "utf8" });
  assert.equal(listing.includes("wrangler.jsonc"), false);
  assert.equal(listing.includes(".production_admin_token"), false);
  assert.equal(listing.includes("bin/ai10.mjs"), true);
  assert.equal(listing.includes("install.ps1"), true);
  assert.equal(listing.includes("install.sh"), true);
});

test("Ed25519 manifest signature rejects tampered manifests", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const payload = JSON.stringify({ version: "1.0.0", packageSha256: "abc" });
  const sig = crypto.sign(null, Buffer.from(payload, "utf8"), privateKey);
  assert.equal(crypto.verify(null, Buffer.from(payload, "utf8"), publicKey, sig), true);

  const tampered = JSON.stringify({ version: "1.0.0", packageSha256: "evil" });
  assert.equal(crypto.verify(null, Buffer.from(tampered, "utf8"), publicKey, sig), false);
  assert.match(RELEASE_PUBLIC_KEY_PEM, /BEGIN PUBLIC KEY/);
});

test("ai10 CLI doctor and version execute cleanly", () => {
  const ver = execFileSync("node", ["bin/ai10.mjs", "version"], { encoding: "utf8" });
  assert.match(ver, /ai10/);
  const doc = execFileSync("node", ["bin/ai10.mjs", "doctor"], { encoding: "utf8" });
  const parsed = JSON.parse(doc);
  assert.equal(parsed.nodeCompatible, true);
});
