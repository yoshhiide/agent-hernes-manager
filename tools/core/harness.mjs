import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

const kinds = new Map([["skill", ["skills", "skill.yaml"]], ["mcp", ["mcps", "mcp.yaml"]], ["subagent", ["subagents", "subagent.yaml"]], ["plugin", ["plugins", "harness.yaml"]], ["kit", ["kits", "kit.yaml"]]]);
const guidanceScopes = ["user", "project", "scoped"];
const resolutionActions = new Set(["keep", "replace", "merge"]);
export async function exists(file) { try { await fs.access(file); return true; } catch { return false; } }
export async function hash(file) { return crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex"); }
async function manifests(directory, filename) {
  const result = [];
  try { for (const entry of await fs.readdir(directory, { withFileTypes: true })) { const current = path.join(directory, entry.name); if (entry.isFile() && entry.name === filename) result.push(current); if (entry.isDirectory()) result.push(...await manifests(current, filename)); } }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  return result;
}
export async function loadCatalog(root) {
  const catalog = new Map();
  for (const [kind, [base, filename]] of kinds) for (const file of await manifests(path.join(root, base), filename)) {
    const data = YAML.parse(await fs.readFile(file, "utf8")); catalog.set(data.id, { ...data, kind, dir: path.dirname(file), manifest: file });
  }
  for (const scope of guidanceScopes) for (const file of await manifests(path.join(root, "guidance", scope), "guidance.yaml")) {
    const data = YAML.parse(await fs.readFile(file, "utf8")); catalog.set(data.id, { ...data, kind: "guidance", dir: path.dirname(file), manifest: file });
  }
  return catalog;
}
export function resolve(catalog, selected, scope) {
  const resolved = new Map(); const visiting = new Set(); const errors = [];
  function visit(id) {
    if (resolved.has(id)) return; if (visiting.has(id)) { errors.push(`依存関係が循環しています: ${[...visiting, id].join(" → ")}`); return; }
    const item = catalog.get(id); if (!item) { errors.push(`コンポーネント ${id} が見つかりません。`); return; }
    if (!item.install?.scopes?.includes(scope)) { errors.push(`${id} は ${scope} スコープへ導入できません。`); return; }
    visiting.add(id); for (const dependency of [...(item.dependencies ?? []), ...(item.components ?? [])]) visit(dependency); visiting.delete(id); resolved.set(id, item);
  }
  for (const id of selected) visit(id); return { items: [...resolved.values()], errors };
}
async function files(directory) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) { const current = path.join(directory, entry.name); if (entry.isDirectory()) result.push(...await files(current)); else if (entry.isFile() && entry.name !== "skill.yaml" && entry.name !== "guidance.yaml" && entry.name !== "harness.yaml") result.push(current); }
  return result;
}
function destination(item, source, target, scope) {
  if (item.kind === "guidance") return path.join(target, item.install.rename[path.relative(item.dir, source)]);
  if (item.kind === "skill") return path.join(target, scope === "project" ? ".agents/skills" : ".agents/skills", item.id, path.relative(item.dir, source));
  if (item.kind === "plugin") return path.join(target, "plugins", item.id, path.relative(item.dir, source));
  if (item.kind === "subagent" && path.basename(source) === item.codexConfig) return path.join(target, ".codex", "agents", `${item.id}.toml`);
  return path.join(target, ".agent-harness", item.kind, item.id, path.relative(item.dir, source));
}
function mergeCandidateDestination(target, originalTarget) {
  const digest = crypto.createHash("sha256").update(originalTarget).digest("hex").slice(0, 12);
  return path.join(target, ".agent-harness", "merge-candidates", `${path.basename(originalTarget)}.${digest}.incoming`);
}
function actionFor(resolutions, target) {
  const action = resolutions?.[target];
  return resolutionActions.has(action) ? action : undefined;
}
function recordFor(operation, plan) {
  return { id: operation.id, version: plan.components.find((item) => item.id === operation.id).version, hash: operation.hash, target: operation.target };
}
function upsertRecord(records, record) {
  const index = records.findIndex((candidate) => candidate.target === record.target);
  if (index >= 0) records[index] = record; else records.push(record);
}
export async function plan(root, target, scope, selected, resolutions = {}) {
  const catalog = await loadCatalog(root); const resolution = resolve(catalog, selected, scope); const lockPath = path.join(target, ".agent-harness.lock.json");
  const lock = await exists(lockPath) ? JSON.parse(await fs.readFile(lockPath, "utf8")) : { version: 1, components: [] };
  const operations = [];
  for (const item of resolution.items.filter((candidate) => candidate.kind !== "kit")) for (const source of (await files(item.dir)).filter((file) => item.kind !== "guidance" || path.basename(file) === item.entrypoint)) {
    const to = destination(item, source, target, scope); const fromHash = await hash(source); const originalTarget = path.relative(target, to); const managed = lock.components.find((entry) => entry.target === originalTarget);
    let status = "copy"; let reason = "導入先にファイルがありません。";
    let operationTarget = originalTarget; let selectedResolution;
    if (await exists(to)) {
      const current = await hash(to);
      if (current === fromHash) { status = "skip"; reason = "同じ内容が既にあります。"; }
      else {
        selectedResolution = actionFor(resolutions, originalTarget);
        if (selectedResolution === "replace") { status = "replace"; reason = "利用者の選択により、既存ファイルをカタログの内容で置き換えます。"; }
        else if (selectedResolution === "keep") { status = "keep"; reason = "利用者の選択により、既存ファイルを保持します。"; }
        else if (selectedResolution === "merge") {
          const candidate = mergeCandidateDestination(target, originalTarget); operationTarget = path.relative(target, candidate);
          if (await exists(candidate)) {
            if (await hash(candidate) === fromHash) { status = "skip"; reason = "同じ内容のマージ候補が既にあります。"; }
            else { status = "conflict"; reason = "既存のマージ候補ファイルが異なります。候補を確認してから名前を変更または削除してください。"; }
          } else { status = "merge"; reason = "既存ファイルを残し、確認用のマージ候補を作成します。"; }
        } else if (managed) { status = "conflict"; reason = "管理済みファイルがカタログと異なります。"; }
        else { status = "conflict"; reason = "管理外の既存ファイルを上書きできません。"; }
      }
    }
    operations.push({ id: item.id, kind: item.kind, source: path.relative(root, source), target: operationTarget, originalTarget: operationTarget === originalTarget ? undefined : originalTarget, resolution: selectedResolution, status, reason, hash: fromHash });
  }
  return { version: 1, root, target, scope, selected: [...selected].sort(), components: resolution.items.map(({ id, version, kind, capabilities, agentsMdRecommendations }) => ({ id, version, kind, capabilities, agentsMdRecommendations })), operations: operations.sort((a, b) => a.target.localeCompare(b.target)), errors: resolution.errors };
}
export async function applyPlan(plan) {
  if (plan.errors.length || plan.operations.some((operation) => operation.status === "conflict")) throw new Error("競合または解決エラーがあるため適用できません。");
  const lockPath = path.join(plan.target, ".agent-harness.lock.json"); const existing = await exists(lockPath) ? JSON.parse(await fs.readFile(lockPath, "utf8")) : { version: 1, components: [] };
  const records = [...(existing.components ?? [])]; let lockChanged = false;
  for (const operation of plan.operations) {
    if (["copy", "replace", "merge"].includes(operation.status)) {
      const to = path.join(plan.target, operation.target); await fs.mkdir(path.dirname(to), { recursive: true }); await fs.copyFile(path.join(plan.root, operation.source), to);
    }
    if (["copy", "replace", "skip"].includes(operation.status)) { upsertRecord(records, recordFor(operation, plan)); lockChanged = true; }
  }
  if (lockChanged) await fs.writeFile(lockPath, JSON.stringify({ version: 1, components: records }, null, 2) + "\n");
  return records;
}
