import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import YAML from "yaml";
import { loadNaming, reviewImport, typeOf } from "../core/import-review.mjs";

const root = path.resolve(process.env.AGENT_HARNESS_MANAGER_ROOT ?? path.resolve(import.meta.dirname, "../.."));
const args = Object.fromEntries(process.argv.slice(2).filter((_, index, all) => index % 2 === 0).map((key, index) => [key, process.argv.slice(2)[index * 2 + 1] ?? true]));
const sourceId = args["--source"];
const source = args["--from"];
const apply = args["--apply"] === true;
const forbidden = /(^|\/)(\.env(?:\..*)?|node_modules|\.git|\.DS_Store|.*\.(?:log|sqlite|db))$/i;
const ignored = new Set([".git", "node_modules", ".DS_Store"]);
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sourceId ?? "") || !source || !args["--ref"] || !args["--license"]) {
  console.error("使用法: npm run import -- --source <id> --from <directory> --ref <commit|ref> --license <license> [--repository <url|identifier>] [--apply]");
  process.exit(2);
}
const repository = args["--repository"] ?? `local:${sourceId}`;
if (typeof repository !== "string" || !repository.trim() || /^(?:~\/|\/|[A-Za-z]:[\\/]|file:\/\/)/.test(repository)) {
  console.error("--repository には絶対パスではない URL または識別子を指定してください。");
  process.exit(2);
}
const sourceRoot = path.resolve(source);
const records = [];
async function walk(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(sourceRoot, absolute);
    if (entry.isDirectory()) await walk(absolute);
    else if (entry.isFile()) records.push({ absolute, relative, forbidden: forbidden.test(relative) });
  }
}
await walk(sourceRoot);
const inventory = records.map((record) => ({ path: record.relative, kind: typeOf(record.relative), status: record.forbidden ? "除外" : "確認待ち" }));
const excluded = inventory.filter((record) => record.status === "除外");
const review = await reviewImport({ root: sourceRoot, files: records, naming: await loadNaming(root) });
console.log(`取り込み候補: ${records.length} 件、除外: ${excluded.length} 件`);
for (const record of inventory.filter((item) => item.kind || item.status === "除外")) console.log(`- ${record.status}: ${record.path}${record.kind ? ` (${record.kind})` : ""}`);
console.log(`可搬性検査: ${review.summary.candidates} 件、blocker: ${review.summary.blockers} 件、${review.promotion}`);
for (const issue of review.issues) console.log(`- ${issue.severity}: ${issue.path} — ${issue.message}`);
if (!apply) { console.log("dry-run のため書き込みません。書き込むには --apply を指定してください。"); process.exit(0); }
const target = path.join(root, "imports", sourceId);
try { await fs.access(target); throw new Error(`${path.relative(root, target)} は既に存在します。`); } catch (cause) { if (cause.code !== "ENOENT") throw cause; }
for (const record of records.filter((item) => !item.forbidden)) {
  const destination = path.join(target, "raw", record.relative);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(record.absolute, destination);
}
await fs.writeFile(path.join(target, "inventory.yaml"), YAML.stringify({ sourceId, generatedAt: new Date().toISOString(), files: inventory, portability: review }));
await fs.writeFile(path.join(target, "review.yaml"), YAML.stringify(review));
await fs.writeFile(path.join(target, "normalization.md"), `# 正規化記録\n\n- ソース: ${sourceId}\n- 参照: ${args["--ref"]}\n- 除外: ${excluded.length} 件\n- 可搬性 blocker: ${review.summary.blockers} 件\n\n正式コンポーネントへ昇格する前に、絶対パス、利用者／プロジェクト双方の導入スコープ、命名プレフィックス、シークレット、ソース固有の前提、必要能力を解消してください。\n`);
const registryPath = path.join(root, "catalog", "sources.yaml");
const registry = YAML.parse(await fs.readFile(registryPath, "utf8"));
if (registry.sources.some((item) => item.id === sourceId)) throw new Error(`catalog/sources.yaml に ${sourceId} が既に登録されています。`);
registry.sources.push({ id: sourceId, repository, ref: args["--ref"], license: args["--license"], trust: "unreviewed" });
await fs.writeFile(registryPath, YAML.stringify(registry));
console.log(`${path.relative(root, target)} を作成し、ソースを unreviewed として登録しました。${review.summary.blockers ? " blocker があるため、正式コンポーネントへは昇格できません。" : ""}`);
