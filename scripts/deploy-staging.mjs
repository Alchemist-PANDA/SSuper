import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  validateAccountOutput,
  validateDeployOutput,
  validateStagingConfig,
  STAGING_ENVIRONMENT,
} from "./staging_guard.mjs";

const root = new URL("..", import.meta.url);
const run = (command, args, env = process.env) => {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    encoding: "utf8",
    shell: true,
  });
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
  return `${result.stdout}\n${result.stderr}`;
};

const env = { ...process.env, CLOUDFLARE_ENV: STAGING_ENVIRONMENT };
if (env.CLOUDFLARE_ENV !== STAGING_ENVIRONMENT) throw new Error("CLOUDFLARE_ENV must be staging");

const whoami = run("npx", ["wrangler", "whoami"], env);
validateAccountOutput(whoami);
run("npm", ["run", "build"], env);

const generatedPath = fileURLToPath(
  new URL("../dist/ai_super_sales_agent_x_staging/wrangler.json", import.meta.url),
);
const generated = JSON.parse(await readFile(generatedPath, "utf8"));
validateStagingConfig(generated);

const deployEnv = { ...env };
delete deployEnv.CLOUDFLARE_ENV;

const deployed = run("npx", ["wrangler", "deploy", "--config", generatedPath], deployEnv);
validateDeployOutput(deployed);
process.stdout.write(deployed);
