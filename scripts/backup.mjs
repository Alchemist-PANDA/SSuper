import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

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

function walkDir(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkDir(full, out);
    else out.push(full);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv);
  const outDir = args.out || "./backups/latest";
  const r2OutDir = join(outDir, "r2_objects");
  mkdirSync(r2OutDir, { recursive: true });

  const manifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    d1File: "d1_export.sql",
    d1Sha256: "",
    r2Objects: [],
  };

  const sqlOut = join(outDir, manifest.d1File);

  if (args["local-sqlite"]) {
    // Isolated local SQLite backup mode (for testing & local dev)
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(args["local-sqlite"]);
    const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const lines = ["BEGIN TRANSACTION;"];
    for (const t of tables) {
      lines.push(`${t.sql};`);
      const rows = db.prepare(`SELECT * FROM "${t.name}"`).all();
      for (const r of rows) {
        const cols = Object.keys(r);
        const vals = cols.map((c) => {
          const v = r[c];
          if (v === null || v === undefined) return "NULL";
          if (typeof v === "number") return String(v);
          return `'${String(v).replace(/'/g, "''")}'`;
        });
        lines.push(`INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${vals.join(",")});`);
      }
    }
    lines.push("COMMIT;");
    writeFileSync(sqlOut, lines.join("\n"), "utf8");
    db.close();

    if (args["local-r2-dir"] && existsSync(args["local-r2-dir"])) {
      for (const f of walkDir(args["local-r2-dir"])) {
        const key = relative(args["local-r2-dir"], f).replace(/\\/g, "/");
        const dest = join(r2OutDir, key);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(f, dest);
        manifest.r2Objects.push({ key, size: statSync(dest).size, sha256: sha256File(dest) });
      }
    }
  } else {
    const d1Name = args.d1;
    const r2Bucket = args.r2;
    const configFlag = args.config && existsSync(args.config) ? ["-c", args.config] : [];
    if (!d1Name) throw new Error("--d1 <database_name> is required");

    execFileSync("npx", ["wrangler", "d1", "export", d1Name, "--remote", "--output", sqlOut, ...configFlag], {
      stdio: "inherit",
      shell: process.platform === "win32",
    });

    if (r2Bucket) {
      const mediaJsonPath = join(outDir, "media_keys.json");
      execFileSync(
        "npx",
        [
          "wrangler",
          "d1",
          "execute",
          d1Name,
          "--remote",
          "--json",
          "--command",
          "SELECT r2_object_key FROM property_media WHERE storage_kind = 'r2' AND r2_object_key IS NOT NULL",
          ...configFlag,
        ],
        { stdio: ["ignore", "pipe", "inherit"], shell: process.platform === "win32" },
      );
      writeFileSync(mediaJsonPath, JSON.stringify({ note: "Use wrangler r2 object get per key from D1 property_media" }, null, 2));
    }
  }

  manifest.d1Sha256 = sha256File(sqlOut);
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`[backup] Completed -> ${outDir} (D1 sha256=${manifest.d1Sha256.slice(0, 12)}..., R2 objects=${manifest.r2Objects.length})`);
}

main().catch((err) => {
  console.error("[backup] Failed:", err);
  process.exit(1);
});
