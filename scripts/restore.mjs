import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      args[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
    }
  }
  return args;
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function main() {
  const args = parseArgs(process.argv);
  const inDir = args.in || "./backups/latest";
  const manifestPath = join(inDir, "manifest.json");
  if (!existsSync(manifestPath)) throw new Error(`Missing manifest.json in ${inDir}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  const sqlPath = join(inDir, manifest.d1File);
  if (!existsSync(sqlPath)) throw new Error(`Missing ${manifest.d1File} in ${inDir}`);
  const actualD1Hash = sha256File(sqlPath);
  if (actualD1Hash !== manifest.d1Sha256) {
    throw new Error(`D1 backup checksum mismatch! expected=${manifest.d1Sha256} actual=${actualD1Hash}`);
  }

  // Verify every R2 object checksum before restoring anything
  for (const obj of manifest.r2Objects || []) {
    const objPath = join(inDir, "r2_objects", obj.key);
    if (!existsSync(objPath)) throw new Error(`Missing R2 backup object: ${obj.key}`);
    const actualHash = sha256File(objPath);
    if (actualHash !== obj.sha256) {
      throw new Error(`R2 object checksum mismatch for ${obj.key}`);
    }
  }

  if (args["local-sqlite"]) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(args["local-sqlite"]);
    db.exec(readFileSync(sqlPath, "utf8"));

    let verifiedMediaRows = 0;
    if (args["local-r2-dir"]) {
      mkdirSync(args["local-r2-dir"], { recursive: true });
      for (const obj of manifest.r2Objects || []) {
        const src = join(inDir, "r2_objects", obj.key);
        const dest = join(args["local-r2-dir"], obj.key);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(src, dest);
      }
      const mediaRows = db
        .prepare("SELECT r2_object_key FROM property_media WHERE storage_kind = 'r2' AND r2_object_key IS NOT NULL")
        .all();
      for (const row of mediaRows) {
        const expected = join(args["local-r2-dir"], row.r2_object_key);
        if (!existsSync(expected)) throw new Error(`Metadata consistency check failed: missing ${row.r2_object_key}`);
        verifiedMediaRows += 1;
      }
    }
    db.close();
    console.log(`[restore] Local restore & consistency verified (R2 objects=${manifest.r2Objects.length}, D1 media rows=${verifiedMediaRows})`);
  } else {
    const d1Name = args.d1;
    const configFlag = args.config && existsSync(args.config) ? ["-c", args.config] : [];
    if (!d1Name) throw new Error("--d1 <database_name> is required");

    execFileSync("npx", ["wrangler", "d1", "execute", d1Name, "--remote", "--file", sqlPath, ...configFlag], {
      stdio: "inherit",
      shell: process.platform === "win32",
    });

    const r2Bucket = args.r2;
    if (r2Bucket) {
      for (const obj of manifest.r2Objects || []) {
        const objPath = join(inDir, "r2_objects", obj.key);
        execFileSync("npx", ["wrangler", "r2", "object", "put", `${r2Bucket}/${obj.key}`, "--file", objPath, ...configFlag], {
          stdio: "inherit",
          shell: process.platform === "win32",
        });
      }
    }
    console.log(`[restore] Remote restore completed for D1=${d1Name}`);
  }
}

main().catch((err) => {
  console.error("[restore] Failed:", err);
  process.exit(1);
});
