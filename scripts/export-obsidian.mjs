// Periodic backup export: app -> Obsidian, one direction only, never the reverse.
// Flattens every project into one .md file per project (no nested folders), with any
// "/" in the title turned into " - " so a title like "Business/TZD/00-Indice" keeps its
// hierarchy readable as "Business - TZD - 00 Indice" in the flat destination folder.
// Wikilinks and YAML-looking blocks the owner typed into a project's own content are
// written out completely verbatim: this script does no Markdown/Obsidian parsing, so
// there is nothing here that could misinterpret or rewrite them.
//
// PRIMARY LAPTOP ONLY. SUPABASE_SERVICE_ROLE_KEY bypasses Row Level Security entirely --
// it exists only in this local, git-ignored .env.local, used only by this standalone
// script, and must never be copied to another machine's .env.local.
//
// v1 scope: title, status, created_at, and summary-history entries (chronological,
// verbatim). Messages and actions are intentionally not included yet.
//
// This script only reads (SELECT) -- it never competes with the per-project
// pg_advisory_xact_lock write queue from digital_brain_private.lock_project_for_write().
//
// Existing files for projects that were renamed or deleted since the last run are left
// in place, not deleted: this folder is the owner's live Obsidian vault, not a disposable
// scratch directory, so this script only ever creates or overwrites -- it never removes.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const envFile = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const exportDir = process.env.OBSIDIAN_EXPORT_DIR;
if (!url) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL in .env.local first.");
if (!serviceRoleKey) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY in .env.local first (primary laptop only -- see scripts/export-obsidian.mjs).");
if (!exportDir) throw new Error("Set OBSIDIAN_EXPORT_DIR in .env.local first (absolute path to your Obsidian vault's export folder).");

const supabase = createClient(url, serviceRoleKey, { auth: { persistSession: false } });

const LISBON_TZ = "Europe/Lisbon";
function formatLisbonDate(iso) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: LISBON_TZ }).format(new Date(iso));
}
function formatLisbonDateTime(iso) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: LISBON_TZ }).format(new Date(iso));
}

function slugify(title) {
  const flattened = title.replace(/\//g, " - ");
  const safe = flattened.replace(/[\\:*?"<>|]/g, "-").replace(/\s+/g, " ").trim();
  return safe || "Untitled";
}

async function fetchAll(table, columns, orderColumn) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from(table).select(columns).order(orderColumn).range(offset, offset + 999);
    if (error) throw new Error(`Failed to read ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

function renderProject(name, project, entries) {
  const lines = [
    `# ${name}`, "",
    `Status: ${project.status}`,
    `Created: ${formatLisbonDate(project.created_at)}`, "",
    "## Summary history",
  ];
  if (!entries.length) lines.push("", "_No summary entries yet._");
  for (const entry of entries) {
    lines.push("", `### ${entry.title} — ${formatLisbonDateTime(entry.created_at)}`, "", entry.content || "_Empty entry._");
  }
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const projects = await fetchAll("projects", "id,title,status,created_at", "created_at");
  const summaries = await fetchAll("project_summary_log", "id,project_id,title,content,created_at", "created_at");

  const summariesByProject = new Map();
  for (const s of summaries) {
    if (!summariesByProject.has(s.project_id)) summariesByProject.set(s.project_id, []);
    summariesByProject.get(s.project_id).push(s);
  }

  mkdirSync(exportDir, { recursive: true });

  // Deterministic across runs: the earliest-created project with a given title keeps the
  // plain slug; any later project sharing that title gets a short id suffix, every run.
  const claimedBy = new Map();
  let written = 0;
  for (const project of projects) {
    const baseSlug = slugify(project.title);
    const owner = claimedBy.get(baseSlug);
    const name = !owner || owner === project.id ? baseSlug : `${baseSlug} (${project.id.slice(0, 8)})`;
    if (!owner) claimedBy.set(baseSlug, project.id);

    const entries = (summariesByProject.get(project.id) ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
    writeFileSync(join(exportDir, `${name}.md`), renderProject(name, project, entries), "utf8");
    written += 1;
  }

  console.log(`Exported ${written} project(s) to ${exportDir}.`);
}

main().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
