import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import YAML from "yaml";
import { loadNaming, reviewImport } from "../core/import-review.mjs";

const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
const args = Object.fromEntries(process.argv.slice(2).filter((_, index) => index % 2 === 0).map((key, index) => [key, process.argv.slice(2)[index * 2 + 1] ?? true]));
const sourceId = args["--source"];
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sourceId ?? "")) { console.error("使用法: mise run import-validate -- --source <source-id>"); process.exit(2); }
const importRoot = path.join(root, "imports", sourceId); const raw = path.join(importRoot, "raw"); const files = [];
async function walk(directory) { for (const entry of await fs.readdir(directory, { withFileTypes: true })) { const absolute = path.join(directory, entry.name); if (entry.isDirectory()) await walk(absolute); else if (entry.isFile()) files.push({ absolute, relative: path.relative(raw, absolute), forbidden: false }); } }
try { await walk(raw); } catch (error) { if (error.code === "ENOENT") { console.error(`imports/${sourceId}/raw が見つかりません。`); process.exit(2); } throw error; }
const review = await reviewImport({ root: raw, files, naming: await loadNaming(root) });
await fs.writeFile(path.join(importRoot, "review.yaml"), YAML.stringify(review));
console.log(`取り込み検査: ${sourceId} — ${review.summary.candidates} 件、blocker: ${review.summary.blockers} 件、${review.promotion}`);
for (const issue of review.issues) console.log(`- ${issue.severity}: ${issue.path} — ${issue.message}`);
if (review.summary.blockers) process.exitCode = 1;
