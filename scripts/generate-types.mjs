import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const envFile = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL in .env.local first.");
const hostname = new URL(url).hostname;
if (!/^[a-z0-9]+\.supabase\.co$/.test(hostname)) {
  throw new Error("Expected the canonical hosted Supabase project URL.");
}
const projectRef = hostname.split(".")[0];
const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
const result = spawnSync(process.execPath, [
  cli, "gen", "types", "typescript", "--project-id", projectRef, "--schema", "public",
], { cwd: root, encoding: "utf8", maxBuffer: 20 * 1024 * 1024, timeout: 120000,
  env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" } });
if (result.error || result.status !== 0 || !result.stdout?.includes("export type Database")) {
  if (result.stderr) process.stderr.write(result.stderr);
  console.error("Type generation failed. Existing types were kept. Authenticate with npx supabase login.");
  process.exit(1);
}
const output = fileURLToPath(new URL("../src/types/database.ts", import.meta.url));
writeFileSync(output + ".tmp", result.stdout, "utf8");
renameSync(output + ".tmp", output);
console.log("Updated src/types/database.ts from project " + projectRef + ".");
