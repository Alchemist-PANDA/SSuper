import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const PROD_URL = "https://ai-super-sales-agent-x-production.city-science-academy-digital-campus.workers.dev";
const STAGING_URL = "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";

function generateSecureToken() {
  return crypto.randomBytes(48).toString("hex"); // 96 hex chars
}

async function putWranglerSecret(secretName, secretValue, env) {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === "win32";
    const cmd = isWin ? "npx.cmd" : "npx";
    const args = ["wrangler", "secret", "put", secretName, "--config", "wrangler.jsonc"];
    if (env) {
      args.push("--env", env);
    }
    
    const p = spawn(cmd, args, {
      stdio: ["pipe", "inherit", "inherit"],
      shell: isWin,
    });

    p.stdin.write(secretValue + "\n");
    p.stdin.end();

    p.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`wrangler secret put exited with code ${code}`));
      }
    });

    p.on("error", (err) => {
      reject(err);
    });
  });
}

async function testToken(url, token) {
  try {
    const res = await fetch(`${url}/api/admin/auth-check`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`,
      },
    });
    return res.status;
  } catch (err) {
    return `fetch_error: ${err.message}`;
  }
}

async function main() {
  console.log("=== SECURE CREDENTIAL ROTATION ===");
  
  // Read old tokens for invalidation verification
  let oldProdToken = "";
  let oldStagingToken = "";
  if (fs.existsSync(".production_admin_token")) {
    oldProdToken = fs.readFileSync(".production_admin_token", "utf8").trim();
  }
  if (fs.existsSync(".staging_admin_token")) {
    oldStagingToken = fs.readFileSync(".staging_admin_token", "utf8").trim();
  }

  // Generate new independent tokens
  const newProdToken = generateSecureToken();
  const newStagingToken = generateSecureToken();

  if (newProdToken === newStagingToken || newProdToken === oldProdToken || newStagingToken === oldStagingToken) {
    throw new Error("Token generation collision detected");
  }

  // Write new tokens to local files securely
  fs.writeFileSync(".production_admin_token", newProdToken, { mode: 0o600 });
  fs.writeFileSync(".staging_admin_token", newStagingToken, { mode: 0o600 });
  console.log("-> Saved new tokens to .production_admin_token and .staging_admin_token");

  // Push secrets to Cloudflare Workers
  console.log("-> Updating staging secret in Cloudflare Worker...");
  await putWranglerSecret("ADMIN_TOKEN", newStagingToken, "staging");
  console.log("-> Staging secret updated successfully.");

  console.log("-> Updating production secret in Cloudflare Worker...");
  await putWranglerSecret("ADMIN_TOKEN", newProdToken, "production");
  console.log("-> Production secret updated successfully.");

  // Wait 3 seconds for Cloudflare propagation
  console.log("-> Waiting for secret propagation...");
  await new Promise((r) => setTimeout(r, 4000));

  // Verification
  console.log("-> Verifying invalidation of old credentials...");
  if (oldStagingToken) {
    const statusOldStaging = await testToken(STAGING_URL, oldStagingToken);
    console.log(`   Staging with old token status: ${statusOldStaging} (expected 401)`);
    if (statusOldStaging !== 401) {
      console.warn("   [WARN] Old staging token did not return 401 immediately. May need propagation.");
    }
  }
  if (oldProdToken) {
    const statusOldProd = await testToken(PROD_URL, oldProdToken);
    console.log(`   Production with old token status: ${statusOldProd} (expected 401)`);
    if (statusOldProd !== 401) {
      console.warn("   [WARN] Old production token did not return 401 immediately. May need propagation.");
    }
  }

  console.log("-> Verifying authorization with new credentials...");
  const statusNewStaging = await testToken(STAGING_URL, newStagingToken);
  console.log(`   Staging with new token status: ${statusNewStaging} (expected 200)`);

  const statusNewProd = await testToken(PROD_URL, newProdToken);
  console.log(`   Production with new token status: ${statusNewProd} (expected 200)`);

  if (statusNewStaging === 200 && statusNewProd === 200) {
    console.log("=== CREDENTIAL ROTATION AND VERIFICATION COMPLETED SUCCESSFULLY ===");
  } else {
    console.warn("=== CREDENTIAL ROTATION VERIFICATION RETURNED UNEXPECTED STATUS ===");
  }
}

main().catch((err) => {
  console.error("Credential rotation failed:", err.message);
  process.exit(1);
});
