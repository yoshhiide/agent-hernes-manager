import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

const textExtensions = new Set([".json", ".md", ".mjs", ".js", ".sh", ".toml", ".ts", ".txt", ".yaml", ".yml"]);
const absolutePath = /(?:^|[\s"'`=:(,])((?:~\/|\/(?:Users|home|private|var|tmp|opt|Volumes)\/|[A-Za-z]:[\\/]|file:\/\/\/)[^\s"'`),\]}]+)/gm;
const manifestNames = ["harness.yaml", "skill.yaml", "subagent.yaml", "guidance.yaml", "mcp.yaml", "kit.yaml"];

export function typeOf(file) {
  const base = path.basename(file);
  if (base === "AGENTS.md") return "guidance";
  if (base === "SKILL.md") return "skill";
  if (base === "plugin.json" && file.includes(".codex-plugin")) return "plugin";
  if (base === ".mcp.json" || base === "mcp.json") return "mcp";
  if (base === "role.md") return "subagent";
  return null;
}
export function candidateName(relative, kind) {
  const directory = path.dirname(relative);
  if (kind === "plugin") return path.basename(path.dirname(directory));
  if (directory === ".") return null;
  return path.basename(directory);
}
async function readManifest(directory) {
  for (const name of manifestNames) {
    try { return YAML.parse(await fs.readFile(path.join(directory, name), "utf8")); }
    catch (error) { if (error.code !== "ENOENT") return null; }
  }
  return null;
}
function addIssue(issues, issue) { issues.push(issue); }
export async function reviewImport({ root, files, naming }) {
  const issues = []; const candidates = [];
  for (const file of files.filter((item) => !item.forbidden)) {
    const kind = typeOf(file.relative); if (!kind) continue;
    const name = candidateName(file.relative, kind); const directory = path.dirname(file.absolute);
    const candidate = { kind, name, path: file.relative, status: "review" }; candidates.push(candidate);
    const prefixes = naming.prefixes?.[kind] ?? [];
    if (!name || !prefixes.some((prefix) => name.startsWith(prefix))) addIssue(issues, { severity: "blocker", rule: "naming-prefix", path: file.relative, kind, message: `${name ?? "ルート直下"} は ${kind} の許可プレフィックス (${prefixes.join(", ") || "未定義"}) を使用していません。` });
    const manifest = await readManifest(directory);
    const scopes = manifest?.install?.scopes;
    if (!Array.isArray(scopes) || !scopes.includes("user") || !scopes.includes("project")) addIssue(issues, { severity: "blocker", rule: "portable-scope", path: file.relative, kind, message: "利用者・プロジェクト双方へ導入できる install.scopes: [user, project] の宣言がありません。" });
  }
  for (const file of files.filter((item) => !item.forbidden && textExtensions.has(path.extname(item.relative).toLowerCase()))) {
    let content; try { content = await fs.readFile(file.absolute, "utf8"); } catch { continue; }
    for (const match of content.matchAll(absolutePath)) addIssue(issues, { severity: "blocker", rule: "absolute-path", path: file.relative, message: `絶対パス ${match[1]} を含みます。相対パスまたは実行時に解決する変数へ置き換えてください。` });
  }
  const unique = issues.filter((issue, index, list) => index === list.findIndex((other) => `${other.rule}:${other.path}:${other.message}` === `${issue.rule}:${issue.path}:${issue.message}`));
  const blockers = unique.filter((issue) => issue.severity === "blocker");
  return { status: blockers.length ? "blocked" : "ready", summary: { candidates: candidates.length, blockers: blockers.length }, candidates, issues: unique, promotion: blockers.length ? "正式コンポーネントへの昇格不可" : "正式コンポーネントへの昇格候補" };
}
export async function loadNaming(root) { return YAML.parse(await fs.readFile(path.join(root, "catalog", "naming.yaml"), "utf8")); }
